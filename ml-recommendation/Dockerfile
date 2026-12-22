FROM python:3.11-slim

WORKDIR /app

# Prevent Python from writing pyc files and buffering stdout
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

# Install requirements
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Normally the dataset is mounted when the container starts. Free hosting has no disk to mount, so
# there the build downloads it. Keep such an image private: the licence forbids redistribution.
ARG FETCH_MOVIELENS=false
COPY fetch_movielens.py .
RUN if [ "$FETCH_MOVIELENS" = "true" ]; then python fetch_movielens.py dataset/ml-1m; fi

# Copy source code, never the dataset (see .dockerignore)
COPY . .

RUN useradd --system --no-create-home app
USER app

EXPOSE 8001

CMD ["python", "-m", "uvicorn", "api.app:app", "--host", "0.0.0.0", "--port", "8001", "--no-access-log"]
