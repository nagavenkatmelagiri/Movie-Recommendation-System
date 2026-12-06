import logging
import os
import time
from contextlib import asynccontextmanager
from typing import Any

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Path, Query, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, StrictFloat, StrictInt, TypeAdapter, ValidationError, field_validator

from api.security import verify_ml_service_key
from model.recommender import (
    ModelUnavailableError,
    get_model_state,
    hybrid_recommend,
    is_model_ready,
    recommend_by_prompt,
    recommend_for_profile,
    search_movies,
)

# Load local .env safely without overriding explicit environment variables
load_dotenv(override=False)

logger = logging.getLogger("ml_service")


class ProfileRatingItem(BaseModel):
    movieId: StrictInt = Field(..., gt=0)
    rating: StrictFloat | StrictInt = Field(..., ge=1.0, le=5.0)


class ProfileRecommendRequest(BaseModel):
    ratings: list[ProfileRatingItem] = Field(..., min_length=1, max_length=1000)
    top_n: StrictInt = Field(default=10, ge=1, le=50)


class PromptRequest(BaseModel):
    prompt: str = Field(..., min_length=1, max_length=500)
    top_n: StrictInt = Field(default=8, ge=1, le=50)

    @field_validator("prompt")
    @classmethod
    def validate_prompt_not_blank(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Prompt must not be blank.")
        return stripped


class RecommendationItem(BaseModel):
    movieId: int = Field(..., gt=0)
    title: str = Field(..., min_length=1)
    genres: list[str]
    releaseYear: int = Field(..., ge=0)
    averageRating: float = Field(..., ge=0.0, le=5.0)


class AiRecommendationItem(RecommendationItem):
    matchScore: int = Field(..., ge=0, le=100)
    rationale: str = Field(..., min_length=1)


_RECOMMENDATION_LIST_ADAPTER = TypeAdapter(list[RecommendationItem])
_AI_RECOMMENDATION_LIST_ADAPTER = TypeAdapter(list[AiRecommendationItem])


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if os.environ.get("ML_LOAD_ON_STARTUP", "false").strip().lower() == "true":
        try:
            get_model_state()
            logger.info("ML model artifacts loaded on startup.")
        except ModelUnavailableError:
            logger.warning("ML model artifacts unavailable on startup.")
    yield


app = FastAPI(title="MovieZone ML Recommendation API", lifespan=lifespan)

cors_origins = [
    origin.strip()
    for origin in os.environ.get("ML_CORS_ORIGINS", "http://localhost:8000,http://127.0.0.1:8000").split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "X-ML-Service-Key"],
)


def _validate_output(adapter: TypeAdapter, payload: Any, category: str) -> list[dict[str, Any]]:
    if not isinstance(payload, list):
        logger.error("ml_invalid_output category=%s reason=non_list", category)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Invalid model output.",
        )
    try:
        validated = adapter.validate_python(payload)
    except ValidationError:
        logger.error("ml_invalid_output category=%s reason=schema_mismatch", category)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Invalid model output.",
        )
    return [item.model_dump() for item in validated]


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/ready")
def ready():
    if is_model_ready():
        return {"status": "ready", "model_loaded": True}
    return JSONResponse(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        content={"status": "not_ready", "model_loaded": False},
    )


@app.post("/recommend/profile", dependencies=[Depends(verify_ml_service_key)])
def recommend_profile(req: ProfileRecommendRequest):
    start = time.monotonic()
    try:
        raw = recommend_for_profile(
            [item.model_dump() for item in req.ratings],
            top_n=req.top_n,
        )
    except ModelUnavailableError:
        logger.warning("ml_request category=recommend_profile status=503 duration_ms=%.2f", (time.monotonic() - start) * 1000)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Recommendation model is currently unavailable.",
        )

    validated = _validate_output(_RECOMMENDATION_LIST_ADAPTER, raw, "recommend_profile")
    logger.info(
        "ml_request category=recommend_profile status=200 count=%d duration_ms=%.2f",
        len(validated),
        (time.monotonic() - start) * 1000,
    )
    return validated


@app.get("/recommend/{user_id}", dependencies=[Depends(verify_ml_service_key)])
def recommend(user_id: int = Path(..., gt=0)):
    """Legacy MovieLens-1M dataset user recommendation endpoint."""
    start = time.monotonic()
    try:
        raw = hybrid_recommend(user_id)
    except ModelUnavailableError:
        logger.warning("ml_request category=recommend status=503 duration_ms=%.2f", (time.monotonic() - start) * 1000)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Recommendation model is currently unavailable.",
        )

    validated = _validate_output(_RECOMMENDATION_LIST_ADAPTER, raw, "recommend")
    logger.info(
        "ml_request category=recommend status=200 count=%d duration_ms=%.2f",
        len(validated),
        (time.monotonic() - start) * 1000,
    )
    return validated


@app.get("/search", dependencies=[Depends(verify_ml_service_key)])
def search(
    q: str = Query(..., min_length=1, max_length=200),
    limit: int = Query(30, ge=1, le=100),
):
    normalized = q.strip()
    if not normalized:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Query parameter 'q' must not be blank.",
        )

    start = time.monotonic()
    try:
        raw = search_movies(normalized, limit)
    except ModelUnavailableError:
        logger.warning("ml_request category=search status=503 duration_ms=%.2f", (time.monotonic() - start) * 1000)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Recommendation model is currently unavailable.",
        )

    validated = _validate_output(_RECOMMENDATION_LIST_ADAPTER, raw, "search")
    logger.info(
        "ml_request category=search status=200 count=%d duration_ms=%.2f",
        len(validated),
        (time.monotonic() - start) * 1000,
    )
    return validated


@app.post("/ai-recommend", dependencies=[Depends(verify_ml_service_key)])
@app.post("/ml/ai-recommend", dependencies=[Depends(verify_ml_service_key)])
def ai_recommend(req: PromptRequest):
    start = time.monotonic()
    try:
        raw = recommend_by_prompt(req.prompt, req.top_n)
    except ModelUnavailableError:
        logger.warning("ml_request category=ai_recommend status=503 duration_ms=%.2f", (time.monotonic() - start) * 1000)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Recommendation model is currently unavailable.",
        )

    validated = _validate_output(_AI_RECOMMENDATION_LIST_ADAPTER, raw, "ai_recommend")
    logger.info(
        "ml_request category=ai_recommend status=200 count=%d duration_ms=%.2f",
        len(validated),
        (time.monotonic() - start) * 1000,
    )
    return validated
