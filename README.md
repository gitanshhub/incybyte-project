# FinLens

FinLens is a private workspace for researching listed companies across annual and quarterly reports, 10-K and 10-Q filings, financial statements, earnings calls, investor presentations and research papers. A number without the right period, reporting scale and source can mislead a reader. FinLens connects the answer to passages, source tables, formulas and the original filing.

## Local startup

Use Docker Engine with the Compose v2 plugin or Docker Desktop. Plan for a multi-GB image build, persistent model downloads and enough RAM for PostgreSQL, two Python processes and a quantized 4B model. For planning, consider a 16 GB laptop with 25 GB free disk. Actual resource needs depend on the models and corpus. Start with CPU defaults and one worker. The first download needs internet access. No paid API key is required.

From the repository root on Linux or macOS with OpenSSL installed, run

```sh
sh scripts/start.sh
```

On Windows with Docker Desktop running Linux containers, use PowerShell

```powershell
.\scripts\start.ps1
```

Both scripts create a local .env with a random database password if absent. They use Docker-hosted Ollama by default. For manual setup, copy .env.example to .env and set POSTGRES_PASSWORD to a long random alphanumeric value **before** starting. Then run

```sh
docker compose --profile ollama up -d --build
docker compose exec ollama ollama pull qwen3:4b
```

Open [FinLens](http://localhost:3000), register and upload a PDF, HTML filing or UTF-8 transcript. Choose the issuer, ticker, report type and fiscal period. Watch the library for completion. Start research, click a numbered citation and compare its passage with the original. No sample financial results are bundled.

- [API](http://localhost:8000/health) · [Swagger UI](http://localhost:8000/docs) · [OpenAPI](http://localhost:8000/openapi.json)
- The backend runs Alembic at startup. For a manual migration use `docker compose run --rm backend alembic upgrade head`.
- Sentence Transformers downloads BAAI/bge-small-en-v1.5 on demand. To prime both embedding and optional reranking models, run `docker compose exec -T backend python - --reranker < scripts/prefetch.py` in a POSIX shell.
- For optional Ragas scoring, run `docker compose exec ollama ollama pull nomic-embed-text`. Runs start only on request from Evaluations.
- For host Ollama, set `OLLAMA_URL=http://host.docker.internal:11434` and make the daemon reachable from the Docker bridge only. Start the daemon with `ollama serve` if needed, run `ollama pull qwen3:4b` and use `docker compose up -d --build`.
- Stop with `docker compose --profile ollama down`. Keep volumes to preserve research and models.

## Acquisition and analysis

Manual uploads are private. To enable public SEC imports, set SEC_USER_AGENT in .env to your actual organization or name and monitored contact email. Recreate the backend and worker with `docker compose up -d backend worker`. Search by company or ticker and select official reports. Discovery filters by report end year. Imported Inline XBRL fiscal focus fields take precedence during processing. See [EDGAR](https://www.sec.gov/edgar/search/) and [SEC access guidance](https://www.sec.gov/os/accessing-edgar-data).

Optional bulk import needs Python 3.11+ with HTTPX, a local account and the running API. Replace the shell variable with your registered email. The password is read interactively.

```sh
python -m pip install httpx
python scripts/import_sec.py --email "$FINLENS_EMAIL" --year 2024 --form 10-K AAPL MSFT NVDA
```

Example questions for a populated library

- How did Apple describe its supply chain risks in its 2024 10-K?
- Compare Microsoft and Alphabet research and development expenses in fiscal 2023 and 2024.
- What did management say about changes in operating cash flow?

Save answers and citations to collections. Export CSV, Markdown or PDF. Use Ctrl/Cmd + K for report search, Ctrl/Cmd + J for research and Ctrl/Cmd + B for navigation.

## Design

React 19, TypeScript, Vite, Tailwind, source-owned shadcn-style components with Radix, React Router, TanStack Query, Zustand, Axios, Lucide, Motion, Recharts, React-PDF and React Markdown form the client. Nginx serves the bundle and forwards API streams. FastAPI, Pydantic, SQLAlchemy Core, Alembic, PostgreSQL with pgvector, Redis and Celery share one Python application. Original documents live in a Docker volume or S3-compatible bucket.

PyMuPDF, optional OCR, Docling and HTML parsing feed six chunking strategies. Sentence Transformers embeddings and persisted BM25 terms feed rank fusion. Optional BGE cross-encoding precedes context selection. Ollama returns schema-constrained JSON. Source checks and Decimal arithmetic run in Python. The playground displays intermediate results. Evaluations import FinanceBench or private datasets, compute retrieval and generation metrics and support an optional local judge. No agents, trading, fine-tuning or model tool calls are involved.

| Path | Responsibility |
| --- | --- |
| frontend/src | Application shell, research, documents, comparisons, evaluation and settings |
| backend/app | API, security, SQL access, jobs, ingestion, retrieval, generation and evaluation |
| backend/alembic | PostgreSQL schema revisions |
| docker-compose*.yml, frontend/nginx.conf | Local services and development overrides |
| scripts, docs | Operations and design references |

[Architecture](ARCHITECTURE.md) · [Database](docs/DATABASE_DESIGN.md) · [RAG pipeline](docs/RAG_PIPELINE.md) · [Retrieval](docs/RETRIEVAL.md) · [Evaluation](docs/EVALUATION.md) · [API](docs/API_DOCUMENTATION.md) · [Configuration and deployment](docs/DEPLOYMENT.md) · [Decisions](DECISIONS.md)

## Limits

Treat results as research aids. A valid quotation does not establish the financial correctness of an interpretation. Complex multi-level headers, footnotes, scanned tables and unusual accounting labels can cause omissions or misalignment. Inspect source rows before relying on a calculation. There is no currency conversion. A bare dollar symbol is ambiguous. Cross-company differences require a resolved currency. Structured calculations use recognized tables, while prose-only values remain searchable. Retrieval covers selected passages and cannot guarantee exhaustive summaries. Missing model access can prevent indexing or reduce answers to extracts. This is a local development configuration with open registration. Review [deployment guidance](docs/DEPLOYMENT.md) before sharing a server.
