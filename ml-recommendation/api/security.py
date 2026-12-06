import hmac
import os
from fastapi import Header, HTTPException, status


def verify_ml_service_key(
    x_ml_service_key: str | None = Header(default=None, alias="X-ML-Service-Key"),
) -> None:
    """Validate the internal service-to-service API key using constant-time comparison."""
    expected_key = os.environ.get("ML_SERVICE_API_KEY", "").strip()
    if not expected_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="ML service authentication is not configured.",
        )

    if not x_ml_service_key or not hmac.compare_digest(x_ml_service_key, expected_key):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing ML service key.",
        )
