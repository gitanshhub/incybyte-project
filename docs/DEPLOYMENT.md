# Operations

Run the [quick start](../README.md) from the checkout root. The web image serves compiled assets with Nginx on loopback port 3000. It forwards /api/ without buffering SSE. Port 8000 binds the API to loopback. PostgreSQL, Redis and optional Ollama communicate on the Compose network. API readiness gates the worker. Docker volumes persist database, queue, model caches, original reports and Ollama weights. The GitHub workflow builds local image targets only.

## Configuration

Use .env.example as the template. Do not commit .env. Recreate affected services after changes. Administrator settings are controlled by server filesystem access. Users cannot supply provider URLs.

| Variables | Effect |
| --- | --- |
| POSTGRES_PASSWORD | Required at database initialization. Use URL-safe alphanumerics. Changing this file alone does not rotate an existing database password. |
| SEC_USER_AGENT | Real identifying contact for optional official SEC requests. Server-side throttling allows one request per 400 ms with backoff and cache. |
| OLLAMA_URL, MODEL, ALLOWED_MODELS, JUDGE_EMBED | Trusted base URL, default model, comma-separated generation choices and optional judge embeddings |
| PROFILE, DEVICE, BATCH, WORKERS, CONCURRENCY | lightweight or advanced, cpu or cuda, embedding batch, Celery processes and per-process inference limit |
| EMBED_MODEL, DIMENSION, MODEL_VERSION, RERANK_MODEL | Encoder identity, vector width, index version and cross-encoder |
| CONTEXT, OUTPUT, THINK, TIMEOUT, REQUEST_TIMEOUT | Window ceiling, output budget, reasoning flag and HTTP timeouts in seconds |
| CACHE_TTL, MAX_MB, OCR | Embedding cache seconds, upload size and Tesseract fallback. Adjust Nginx body limit as well for larger uploads. |
| ORIGINS, COOKIE_SECURE | Comma-separated exact trusted frontend origins and HTTPS-only cookies |
| S3_BUCKET, S3_ENDPOINT, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY | Optional private object store. Use restricted credentials or a workload role. Leave the bucket unset for local disk. |

Compose provides DATABASE_URL, REDIS_URL, STORAGE and persistent model paths. For host development use Python 3.11, PostgreSQL 16 with pgvector 0.8+, Redis 7, Tesseract for OCR, Node 22 and Ollama. Create a database, enable extension creation for migration and export DATABASE_URL using postgresql+psycopg, REDIS_URL, OLLAMA_URL and other overrides in both Python shells. In backend, install requirements in a virtual environment with matching CPU Torch and torchvision wheels as in the Dockerfile. Run each persistent command in its own shell.

```sh
cd backend
python -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --no-access-log
```

```sh
cd backend
. .venv/bin/activate
celery -A app.queue:queue worker -B --concurrency=1
```

```sh
cd frontend
npm ci
npm run dev
```

Alternatively start live reload containers with `docker compose -f docker-compose.yml -f docker-compose.dev.yml --profile ollama up -d --build`. Restart the worker after editing its code. The Vite host server uses port 5173.

## Resource profiles

The default uses PyMuPDF, section chunks, CPU, a quantized Qwen3 tag, lazy model loading and one worker. The web process and worker share disk caches. Their in-memory encoders are process-local. Avoid increasing workers on a laptop. For advanced mode set PROFILE=advanced, increase CONTEXT if memory allows and enable semantic chunking and reranking for existing profiles in Settings. Advanced PDF extraction downloads Docling models. To use CUDA, build both Python targets with TORCH_INDEX set to a matching PyTorch CUDA wheel repository, provide GPU access through Docker's NVIDIA runtime and set DEVICE=cuda. Host Ollama can use its own GPU independently.

## Replace embeddings

Finish active jobs, back up PostgreSQL and report storage and retain the prior configuration. Stop the writers. Change EMBED_MODEL, increment MODEL_VERSION and set DIMENSION to the provider output width. The offline command loads the model first, locks writers, replaces the vector column and HNSW index in a transaction, and queues previously completed documents. It keeps original files. Documents remain unavailable until indexed. If recovery is needed, restore the backup and prior configuration together.

```sh
docker compose stop frontend worker backend
docker compose exec -T db pg_dump -U finlens -Fc finlens > finlens.dump
docker compose run --rm --no-deps backend python -m app.reindex --replace-index
docker compose --profile ollama up -d
```

Store backups outside source control. Ordinary chunk strategy changes need only a per-report reindex.

## Service boundaries

For a shared installation terminate TLS, enable secure cookies, set exact origins, restrict registration and API docs at the proxy, provision separate least-privilege database roles and protect network access to Redis, database, storage and Ollama. Restrict worker egress and resources when processing untrusted PDFs. Configure retention for snapshots and backups. Run a single scheduler if scaling workers. Run migrations once before scaling the API. No public deployment is configured.
