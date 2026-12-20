# Decisions
Use opaque revocable cookie sessions and a double-submit CSRF token. Keep sparse token lists beside vector rows so deletion and reindex are atomic. Use a small-corpus BM25 scorer with scoped statistics. Prefer exact decimal arithmetic over generated numbers. Model output is untrusted. Keep originals outside the web root.

## Tradeoffs

- One backend image has distinct API and Celery targets. This shares dependencies and keeps ingestion off request threads. It makes first builds large.
- PostgreSQL stores the full index. Computing BM25 statistics after permission filters keeps private terms out of other users’ rankings. A large corpus would need indexed postings or a dedicated search backend.
- Context budgeting uses byte counts as a conservative approximation for local generation. This can use less of the window than an exact model tokenizer. Embedding windows use the actual tokenizer.
- The first implementation maintains one active chunking variant per document. The playground can filter documents by indexed strategy. Reindexing replaces the old variant.
- Separate Ragas adapters are used only for the optional judge. Core search and generation call model providers directly.
- Source ownership is checked independently of generated text. Quote checks can reject valid paraphrases. Extractive fallback keeps the original passages accessible.
- Decimal calculations only use aligned operands. A currency symbol alone is insufficient for cross-company dollar differences. No exchange rates are assumed.
- Infrastructure configuration requires deployment access. Personal preferences cannot redirect inference to arbitrary hosts.
- First-party code is local. Publishing, cloud deployment, model downloads and evaluation runs are separate operator actions.
