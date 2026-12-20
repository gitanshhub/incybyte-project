# HTTP interface

Open [interactive docs](http://localhost:8000/docs) or [the schema](http://localhost:8000/openapi.json). The application uses /api/v1. Health checks are GET /health and GET /ready at the root.

```mermaid
sequenceDiagram
 participant UI as React
 participant API as FastAPI
 participant DB as PostgreSQL
 participant Cache as Redis
 participant LM as Ollama
 UI->>API: POST research/stream with cookies and CSRF
 API->>DB: Verify session and conversation
 API->>Cache: Rate limit and scoped ranking lookup
 API->>DB: Retrieve authorized evidence
 API-->>UI: SSE progress events
 API->>LM: Bounded prompt and JSON schema
 LM-->>API: JSON fragments
 API->>DB: Check sources and persist response
 API-->>UI: SSE result or error
```

POST /auth/register with name, email and password (minimum ten characters), or POST /auth/login with email and password. Retain cookies. Include the csrf cookie value as X-CSRF-Token on subsequent mutations. POST /auth/refresh rotates all tokens. POST /auth/logout revokes the session. GET or PATCH /auth/me manages profile fields. Password and email changes require current_password. GET /settings returns preferences. Submit the full updated object via PATCH.

| Resource | Operations |
| --- | --- |
| /dashboard/summary, /dashboard/activity | GET indexed counts, years and recent processing |
| /companies | GET visible issuers, /search?q= for SEC lookup, /{id}, /{id}/metrics, /{cik}/filings?kind=10-K&year=2024 |
| /documents | GET with q, company_id, kind, year, status, sort, page and limit. POST /upload as multipart or /import with ticker, url and year |
| /documents/{id} | GET, PATCH metadata, DELETE. GET /file, /status, /pages, /tables or /chunks. POST /cancel, /retry or /reindex |
| /research | POST /query, /stream, /summarize, /compare, /export or /cancel?request_id= |
| /conversations | GET with optional q or POST title. GET, PATCH or DELETE /{id} |
| /messages/{id}/feedback | POST with rating=up or down |
| /citations/{id} | GET source information or /source for the authorized original |
| /saved | GET or POST notes, collection, message_id or citation_id. PATCH or DELETE /{id} |
| /retrieval | POST /search without synthesis, /debug with trace, /compare with two question objects |
| /evaluations | GET runs, GET or POST /datasets, POST /run, GET /{id}, POST /{id}/cancel, GET /{id}/export?format=csv |
| /system | GET /status and /models |

Example research body

```json
{"question":"Which risks relate to operating expenses?","task":"risk","types":["10-K"],"config":{"mode":"hybrid","final":6}}
```

Additional filters are companies and documents (UUID arrays), years (integers) and strategies. Supply conversation_id for follow-ups. Pass a unique request_id for cancellation. SSE sends data frames containing stage, result or error. /research/compare accepts scope filters for Decimal calculations. Natural language comparisons use task compare with /research/query. Exports accept conversation_id and format md, pdf or csv. Errors use detail and a correlation identifier in X-Request-ID. Use the same browser origin as the application for authenticated requests.
