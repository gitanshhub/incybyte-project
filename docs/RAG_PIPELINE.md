# From source to answer

```mermaid
flowchart TD
 A[Private upload] --> V[Validate and checksum]
 B[SEC metadata] --> Q[Durable job and Celery delivery]
 Q -->|Filing| F[Fetch SEC archive]
 F --> V
 V --> S[Original storage]
 S --> P[PDF, HTML or text parser]
 P --> T[Pages, sections and financial tables]
 T --> C[Chunk with tokenizer limits]
 C --> E[Embed leaves in batches]
 E --> I[Commit chunks, BM25 terms, vectors and metrics]
 I --> R[Completed and cache invalidation]
```

The upload endpoint stores validated bytes before queueing. SEC downloads occur in the worker. A Redis lease suppresses duplicate execution. The worker renews the lease at stage boundaries. Beat periodically redelivers unfinished jobs without active leases. Recovery restarts parsing from stored bytes. Queue cancellation applies before parsing. Failed jobs can be retried in the library.

PDF page numbers are one-based. PyMuPDF supplies block rectangles and text. OCR is opt-in for pages without text. Advanced extraction uses Docling for PDF tables. HTML yields section anchors and plain extracted text with no synthetic page numbers. Multi-block positions are approximate bounding regions. Transcript lines have no page identity.

Fixed windows use tokenizer offsets and overlap. Recursive splitting follows blocks, sentences and token windows. Section mode packs adjacent blocks with common headings. Semantic mode splits at low cosine similarity between adjacent sentences after a minimum length. Parent mode embeds children and retains longer passages. Table mode prioritizes individual rows. Other modes add grouped table chunks. Very wide rows fall back to column-linked cell text. Table grids and Markdown remain available for inspection.

Generation reserves output space, includes at most one previous question and uses a conservative UTF-8 byte upper estimate for evidence tokens. The model receives evidence as untrusted data. Its JSON schema requests quotations and numbered references. Invalid JSON gets one retry. Unavailable or rejected synthesis returns extracts. Quotes must occur in the supplied text. The citation service checks scope and compares passages to stored cleaned text or reconstructed table rows. The UI uses stored document locations only.

Table metrics require a recognizable label, parseable value and year. Parentheses indicate negative values. Later publications take precedence when a restatement shares the same metric key. The calculation engine groups by issuer, year, period, currency and form. It aligns scales, skips zero denominators, uses absolute prior amounts for percentage changes and positive annual endpoints for CAGR. Free cash flow subtracts absolute capital expenditures from operating cash flow. Source operands and formulas accompany the results.
