FROM python:3.11-slim-bookworm AS runtime
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 HF_HOME=/models/hf XDG_CACHE_HOME=/models/cache TOKENIZERS_PARALLELISM=false OMP_NUM_THREADS=2 RAGAS_DO_NOT_TRACK=true
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libgomp1 tesseract-ocr curl && rm -rf /var/lib/apt/lists/* && useradd --create-home --uid 10001 finlens && mkdir -p /storage /models /srv && chown finlens /storage /models /srv
WORKDIR /srv
ARG TORCH_INDEX=https://download.pytorch.org/whl/cpu
COPY requirements.txt .
RUN pip install --no-cache-dir --index-url "$TORCH_INDEX" torch==2.7.1 torchvision==0.22.1 && pip install --no-cache-dir -r requirements.txt
COPY --chown=finlens . .
USER finlens
FROM runtime AS worker
CMD ["sh","-c","exec celery -A app.queue:queue worker -B --schedule=/tmp/beat --loglevel=INFO --concurrency=${WORKERS:-1}"]
FROM runtime AS api
CMD ["sh","-c","alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --no-access-log"]
