# Evaluation workspace

Import [FinanceBench](https://github.com/patronus-ai/financebench) using the built-in public JSONL download, or upload a UTF-8 JSON array, JSONL file or CSV with headers. Maximum size is 10 MB. Each row needs question. Optional fields are expected_answer, expected_evidence (text or JSON array of passages), expected_document, company, fiscal_year and category. Reference answers stay in evaluation tables. Index corresponding filings independently. Missing reports affect results.

Choose the dataset and K. Use vector, bm25, hybrid, rerank or parent as the mode. Parent comparisons require a parent-child index. For a fair comparison keep filters, corpus, model and K constant. The worker records results as it progresses. Cancel requests are cooperative and may wait for a model call. Select two runs to compare their summaries. Individual rows expose questions, predictions, references, sources and scores. JSON includes configuration and source details. CSV flattens the numerical measures.

## Interpretation

- A hit covers at least one previously unseen normalized evidence string within a chunk. If evidence is absent, the expected filename can act as a single target. Precision divides hits by K. Recall divides distinct evidence found by targets. Hit rate is binary per question. MRR averages inverse first-hit rank. NDCG uses log2 discounts and binary relevance. Long evidence split across chunks and renamed files can produce false misses.
- Baseline generation scores are lexical proxies. Faithfulness measures answer terms found in context. Relevance measures question terms found in the answer. Correctness measures expected terms recovered. Sentences with less than half their terms in context count toward unsupported claims. Citation correctness matches referenced passages to evidence. Numerical accuracy measures exact expected-number coverage after removing commas and reference markers. Refusal scoring uses explicit missing-answer phrases. Scores without reference data may be omitted.
- Enable Ragas for separate model-based faithfulness, answer relevancy and correctness. The optional adapter uses LangChain Ollama wrappers only inside Ragas. It requires the local judge model and JUDGE_EMBED. Ragas increases memory and inference costs. Model scores are estimates.
- Latencies use monotonic wall time in milliseconds. Retrieval includes query embedding. Reranking and generation are separate. Total covers the answer pipeline before database persistence and judge scoring. P50 and P95 use per-question totals. Token counts use Ollama usage when available. Averages omit unavailable observations.

No runs or synthetic scores ship with FinLens.
