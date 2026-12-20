# Retrieval

```mermaid
flowchart LR
 Q[Question] --> S[Normalize and scope by company and year]
 S --> D[Cosine search]
 S --> B[BM25]
 D --> F[Weighted reciprocal rank fusion]
 B --> F
 F --> R[Optional BGE reranking]
 R --> C[Diversify and expand parents]
 C --> G[Budgeted context and Qwen3]
 G --> V[Validate and attach sources]
```

Authorization, completed status and filters constrain both candidate sets. Query analysis preserves the original question, expands common terms, recognizes dates, forms, companies and metric labels, and can reuse the previous question. Rewrites are optional and must preserve detected numbers, issuers and metrics.

The default dense provider uses 384 normalized dimensions and an English query instruction for BGE. HNSW supports iterative scanning. Exact mode changes the ordering expression to require exact distance ordering. BM25 computes scoped document frequencies over persisted token arrays with k1 = 1.5 and b = 0.75. Exact phrases receive a boost. Sparse scoring scans the authorized subset in memory and is intended for a modest library.

Each company-year search returns up to 20 candidates per enabled channel by default. A chunk earns weight / (60 + one-based rank) per channel. The sparse weight is one. Reranking scores query and passage pairs within each scope. Round-robin selection distributes context across documents. Duplicate word sets and nearly identical embeddings are suppressed. Parent expansion requires the parent strategy at indexing time.

Inspect Vector, BM25, Fusion, Ranking and Context in the playground. Compare two configurations against the same question. Playground and evaluation requests bypass result caching. Ordinary saved queries cache rankings for two minutes, partitioned by owner, corpus generation, model, filters, query variants and configuration. Embeddings use text and model fingerprints. Select another strategy and reindex to replace a document's current variant.
