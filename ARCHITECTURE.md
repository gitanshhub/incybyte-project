# Architecture
```mermaid
flowchart LR
 Browser --> Nginx --> FastAPI
 FastAPI --> PostgreSQL
 FastAPI --> Redis --> Celery
 Celery --> PostgreSQL
 Celery --> SEC
 FastAPI --> Ollama
 Celery --> Ollama
 FastAPI --> Storage
 Celery --> Storage
```
The API owns access checks. Workers publish complete document indexes in a transaction. PostgreSQL is authoritative for job state and evidence. Redis carries disposable caches, rate limits, cancellation markers, locks and jobs.

## Process boundaries

The Vite client uses React Router for navigation, TanStack Query for server state and Zustand for transient shell state. Nginx serves static assets and passes unbuffered streams to the backend. The browser never connects to PostgreSQL, Redis or Ollama.

FastAPI calls synchronous domain services in worker threads. The research stream uses a bounded executor and a per-request event queue. Authentication runs before protected routes. The application uses SQLAlchemy Core table definitions, owner-scoped reads and explicit transactions. Only enabled models can be requested. Uploaded HTML is exposed as plain text, and original SEC links come from validated filing metadata.

Celery shares the same Python modules for document processing and evaluations. One worker process and embedded scheduler are the default. Models are lazy per process. Redis-backed queues support redelivery. SQL tracks job state. Pending file removals survive API restarts. Background work never relies on model-directed orchestration.

## Module map

| Module | Boundary |
| --- | --- |
| main, auth, schemas | HTTP lifecycle, sessions and request contracts |
| db, models, alembic | Engine pool, SQL tables, access predicates and migrations |
| library, sources, jobs, queue | Document lifecycle, file adapters, SEC access and jobs |
| parsers, indexing, reindex | Extraction, chunking, normalized embeddings, offline maintenance |
| retrieval, generation, citations, finance | Search, schema-constrained generation, source checks, deterministic math |
| research, history, evaluation | Streaming orchestration, snapshots, exports and isolated reference datasets |

See the [request lifecycle](docs/API_DOCUMENTATION.md), [relationships](docs/DATABASE_DESIGN.md), [ingestion](docs/RAG_PIPELINE.md) and [retrieval](docs/RETRIEVAL.md) diagrams.
