# FinLens implementation log
- [x] 01–02 · Monorepo, dependencies, schema, migration, pool and authorization queries
- [x] 03 · Authentication, profile, token rotation, CSRF and preferences
- [x] 04 · Original storage, validation, SEC discovery, caching and queue configuration
- [x] 05 · PDF, OCR, Docling, HTML and transcript parsing with table and passage locations
- [x] 06 · Chunk variants, normalized embedding cache and financial tokenization
- [x] 07 · Scoped BM25, cosine HNSW and exact search, RRF, reranking and context selection
- [x] 08 · Query analysis, evidence context, Ollama streaming, validation, fallback and citations
- [x] 09 · Source-linked table extraction, Decimal normalization, margins, differences and growth
- [x] 10 · Document lifecycle, job recovery, research streams, history, notes and exports
- [x] 11 · Design system, navigation, login, dashboard, filters, uploads, SEC and library
- [x] 12 · Research workspace, evidence reader, scoped company views, comparison tables and charts
- [x] 13 · Retrieval trace comparison, dataset import, evaluation jobs and metrics, settings and collections
- [x] 14 · Connected API routes, session middleware, system status, live stage streams and candidate inspection
- [x] 15 · Cache invalidation, resource controls, request limits, reindex tooling, Docker services and build-only CI
- [x] 16 · Startup scripts, installation guide, API reference, architecture diagrams and operational limits

## Handoff

The source is in the checkout root. The Vite production bundle was built. Run sh scripts/start.sh or the Windows equivalent from README.md for a new installation. Neither backend containers nor migrations, models, external imports or evaluation jobs have been run here. Nothing was published.

The operator supplies any SEC contact and optional object store configuration. The local startup scripts generate the database password. The initial model downloads require network access.

Known boundaries include one active chunking variant per report, scope-local in-memory BM25 scoring, heuristic financial extraction, byte-estimated generation budgets, process-local AI model memory and historical answer snapshots. See DECISIONS.md and docs/DEPLOYMENT.md.
