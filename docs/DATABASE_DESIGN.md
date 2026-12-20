# Data model

```mermaid
erDiagram
 USERS ||--o{ SESSIONS : owns
 USERS ||--o| USER_SETTINGS : configures
 USERS ||--o{ DOCUMENTS : imports
 COMPANIES ||--o{ DOCUMENTS : publishes
 DOCUMENTS ||--o{ INGESTION_JOBS : processes
 DOCUMENTS ||--o{ DOCUMENT_PAGES : contains
 DOCUMENTS ||--o{ DOCUMENT_CHUNKS : indexes
 DOCUMENT_CHUNKS ||--o| EMBEDDINGS : represents
 DOCUMENT_CHUNKS ||--o{ DOCUMENT_CHUNKS : expands
 DOCUMENTS ||--o{ EXTRACTED_TABLES : contains
 EXTRACTED_TABLES ||--o{ FINANCIAL_METRICS : supplies
 DOCUMENT_CHUNKS ||--o{ FINANCIAL_METRICS : supports
 USERS ||--o{ CONVERSATIONS : owns
 CONVERSATIONS ||--o{ MESSAGES : groups
 MESSAGES ||--o{ CITATIONS : cites
 DOCUMENT_CHUNKS ||--o{ CITATIONS : grounds
 MESSAGES ||--o| RETRIEVAL_LOGS : traces
 USERS ||--o{ SAVED_RESEARCH : saves
 USERS ||--o{ EVALUATION_DATASETS : imports
 EVALUATION_DATASETS ||--o{ EVALUATION_QUESTIONS : contains
 EVALUATION_DATASETS ||--o{ EVALUATION_RUNS : evaluates
 EVALUATION_RUNS ||--o{ EVALUATION_RESULTS : produces
 EVALUATION_QUESTIONS ||--o{ EVALUATION_RESULTS : scores
```

Revision 001 enables vector, creates UUID primary keys, timestamptz fields, JSONB metadata, exact numeric values and a cosine HNSW index. Unique keys cover user email, ticker, per-owner checksum and SEC URL, chunk order, embedding per leaf and result per question per run. Visibility and owner filters are applied before ranking. An issuer is a shared directory entry. Keep confidential information out of its name.

Only completed documents participate in retrieval. Reindexing replaces the prior chunks, tables, metrics and embeddings in one transaction. Old citation rows and their bookmarks cascade with the source chunks. The original remains available for a retry. Deleting a document cascades through its relational index and removes the backing object separately. Revision 002 adds a durable removal queue. A worker retries failed file deletions during recovery. Object stores and PostgreSQL cannot commit atomically. Retain backups and reconcile storage after interruptions. Generated messages, logs and evaluation results are historical snapshots and can contain excerpts after source deletion. Delete related research and purge retained snapshots separately for data erasure.

See [maintenance instructions](DEPLOYMENT.md) for model changes.
