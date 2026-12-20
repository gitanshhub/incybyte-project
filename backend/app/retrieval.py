from datetime import date
from collections import Counter, defaultdict
from time import perf_counter
from functools import lru_cache
from typing import Protocol
from pydantic import BaseModel, Field
import math, re, os, numpy as np
from sqlalchemy import select, text
from .models import (
    documents as D,
    companies as C,
    document_chunks as K,
    embeddings as E,
)
from .db import engine, access, rows
from .indexing import provider, terms, model, version, batch, device, inference


class Analysis(BaseModel):
    original: str
    processed: str
    queries: list[str]
    companies: list[str]
    years: list[int]
    dates: list[str]
    metrics: list[str]
    report_type: str | None


class Ranker(Protocol):
    def predict(self, pairs: list, **kwargs): ...
@lru_cache
def ranker():
    from sentence_transformers import CrossEncoder

    return CrossEncoder(
        os.getenv("RERANK_MODEL", "BAAI/bge-reranker-base"), device=device
    )


def analyze(q, companies):
    from .finance import labels

    normalized = " ".join(q.split())
    expanded = re.sub(r"(?i)\br&d\b", "research and development", normalized)
    expanded = re.sub(r"(?i)\beps\b", "earnings per share", expanded)
    hits = [
        x["id"]
        for x in companies
        if any(
            re.search(r"(?<!\w)" + re.escape(s) + r"(?!\w)", q, re.I)
            for s in [x["ticker"], x["company_name"], x["company_name"].split()[0]]
            if len(s) > 1
        )
    ]
    kind = re.search(r"10-?[KQ]", q, re.I)
    variants = [normalized, expanded]
    synonym = re.sub(r"(?i)\brevenue\b", "net sales", expanded)
    synonym = re.sub(r"(?i)\bspend on\b", "expenses for", synonym)
    variants.append(synonym)
    return Analysis(
        original=q,
        processed=expanded,
        queries=list(dict.fromkeys(variants)),
        companies=hits,
        years=sorted(set(map(int, re.findall(r"(?<!\d)20\d\d(?!\d)", q)))),
        dates=re.findall(r"\d{4}-\d\d-\d\d", q),
        metrics=[k for k, v in labels.items() if re.search(v, expanded, re.I)],
        report_type="10-" + kind[0][-1].upper() if kind else None,
    )


def sparse(corpus, q):
    words = set(terms(q))
    frequencies = [Counter(x.pop("terms")) for x in corpus]
    n = len(corpus)
    average = sum(sum(f.values()) for f in frequencies) / max(n, 1) or 1
    df = Counter(w for f in frequencies for w in words if f[w])
    for item, f in zip(corpus, frequencies):
        norm = 1.5 * (0.25 + 0.75 * sum(f.values()) / average)
        score = sum(
            math.log(1 + (n - df[w] + 0.5) / (df[w] + 0.5)) * f[w] * 2.5 / (f[w] + norm)
            for w in words
            if f[w]
        )
        if q.lower() in item["content"].lower():
            score *= 1.25
        item["bm25"] = score
    return sorted((x for x in corpus if x["bm25"]), key=lambda x: -x["bm25"])


def search(uid, queries, filters, opt, stage):
    start = perf_counter()
    columns = [
        K.c.id,
        K.c.document_id,
        K.c.content,
        K.c.section_heading,
        K.c.parent_chunk_id,
        K.c.page_start,
        K.c.metadata,
        K.c.chunk_type,
        K.c.chunking_strategy,
        K.c.chunk_index,
        K.c.token_count,
        D.c.original_filename,
        D.c.document_type,
        D.c.fiscal_year,
        D.c.fiscal_period,
        D.c.source_url,
        C.c.company_name,
        C.c.ticker,
        C.c.id.label("company_id"),
    ]
    base = K.join(D, K.c.document_id == D.c.id).join(C, D.c.company_id == C.c.id)
    where = [
        access(uid),
        D.c.processing_status == "Completed",
        K.c.chunk_type != "parent",
    ]
    for col, key in [
        (D.c.id, "documents"),
        (D.c.document_type, "types"),
        (K.c.chunking_strategy, "strategies"),
    ]:
        if filters.get(key):
            where.append(col.in_(filters[key]))
    if filters.get("dates"):
        where.append(
            D.c.publication_date.between(
                *[date.fromisoformat(x) for x in filters["dates"]]
            )
        )
    n = opt.candidates
    warning = None
    try:
        vectors = provider().encode(queries, True) if opt.mode != "bm25" else []
    except Exception:
        if opt.mode == "vector":
            raise
        vectors = []
        warning = "Embedding model unavailable. Using BM25."

    embedding_ms = (perf_counter() - start) * 1000
    stage("Retrieving evidence")
    rankings = []
    dense_trace, sparse_trace = [], []
    with engine.begin() as c:
        if opt.exact:
            c.execute(text("SET LOCAL enable_indexscan=off"))
        else:
            c.execute(text("SET LOCAL hnsw.iterative_scan='strict_order'"))
        for company in filters.get("companies") or [None]:
            for year in filters.get("years") or [None]:
                scope = where.copy()
                if company:
                    scope.append(D.c.company_id == company)
                if year:
                    scope.append(D.c.fiscal_year == year)
                dense = {}
                for v in vectors:
                    dist = E.c.embedding.cosine_distance(v)
                    stmt = (
                        select(*columns, dist.label("distance"))
                        .select_from(base.join(E, K.c.id == E.c.chunk_id))
                        .where(
                            *scope,
                            E.c.model_name == model,
                            E.c.model_version == version,
                        )
                        .order_by(dist + 0.0 if opt.exact else dist)
                        .limit(n)
                    )
                    for x in rows(c, stmt):
                        x["similarity"] = 1 - x.pop("distance")
                        if x["similarity"] >= opt.threshold and x[
                            "similarity"
                        ] > dense.get(x["id"], {}).get("similarity", -2):
                            dense[x["id"]] = x
                dense = sorted(dense.values(), key=lambda x: -x["similarity"])[:n]
                lexical = []
                if opt.mode != "vector":
                    corpus = rows(
                        c, select(*columns, K.c.terms).select_from(base).where(*scope)
                    )
                    lexical = sparse(corpus, " ".join(queries))[:n]
                dense_trace.extend(dict(x) for x in dense)
                sparse_trace.extend(dict(x) for x in lexical)
                merged = {}
                for key, items, weight in [
                    ("dense", dense, opt.weight),
                    ("sparse", lexical, 1),
                ]:
                    for rank, x in enumerate(items, 1):
                        m = merged.setdefault(x["id"], {"rrf": 0})
                        m.update(x)
                        m[key + "_rank"] = rank
                        m["rrf"] += weight / (opt.rrf + rank)
                rankings.append(sorted(merged.values(), key=lambda x: -x["rrf"])[:n])
    retrieval_ms = (perf_counter() - start) * 1000
    stage("Ranking sources")
    before = perf_counter()
    fused = [[dict(x) for x in group] for group in rankings]
    if opt.rerank or opt.mode == "rerank":
        try:
            for group in rankings:
                if not group:
                    continue
                with inference:
                    scores = ranker().predict(
                        [(queries[0], x["content"]) for x in group], batch_size=batch
                    )
                for x, v in zip(group, scores):
                    x["rerank"] = float(v)
                group.sort(key=lambda x: -x["rerank"])
        except Exception:
            rankings = fused
            warning = "Reranker unavailable. Using fused ranking."
    from itertools import zip_longest

    ranked = [x for slot in zip_longest(*rankings) for x in slot if x]
    return ranked, dict(
        mode=opt.mode,
        dense=dense_trace,
        sparse=sparse_trace,
        fused=fused,
        ranked=ranked,
        warning=warning,
        embedding_ms=embedding_ms,
        retrieval_ms=retrieval_ms,
        reranking_ms=(perf_counter() - before) * 1000,
    )


def context(uid, ranked, opt, budget):
    chosen = []
    semantic = []
    seen = []
    used = set()
    buckets = defaultdict(list)
    for x in ranked:
        buckets[x["document_id"]].append(x)
    from itertools import zip_longest

    with engine.connect() as c:
        for slot in zip_longest(*buckets.values()):
            for x in slot:
                if len(chosen) >= opt.final or budget < 80:
                    return chosen
                if not x:
                    continue
                x = dict(x)
                parent = x["parent_chunk_id"]
                if parent and (opt.parent or opt.mode == "parent"):
                    if parent in used:
                        continue
                    passage = c.scalar(
                        select(K.c.content)
                        .join(D, D.c.id == K.c.document_id)
                        .where(K.c.id == parent, access(uid))
                    )
                    if passage and len(passage.encode()) < budget // 2:
                        x["content"] = passage
                        x["id"] = parent
                        used.add(parent)
                words = set(terms(x["content"]))
                if any(
                    doc == x["document_id"]
                    and len(words & prev) / max(1, len(words | prev)) > 0.84
                    for doc, prev in seen
                ):
                    continue
                if opt.mode != "bm25":
                    vector = c.scalar(
                        select(E.c.embedding).where(E.c.chunk_id == x["id"])
                    )
                    if vector is not None:
                        if any(
                            d == x["document_id"]
                            and np.dot(v, vector) > 0.985
                            and len(words & w) / max(1, len(words | w)) > 0.6
                            for d, v, w in semantic
                        ):
                            continue
                        semantic.append((x["document_id"], vector, words))
                seen.append((x["document_id"], words))
                number = len(chosen) + 1
                heading = " | ".join(
                    str(x[k])
                    for k in (
                        "company_name",
                        "original_filename",
                        "document_type",
                        "fiscal_year",
                        "fiscal_period",
                        "section_heading",
                    )
                )
                where = x["page_start"] or x["metadata"]["location"].get("anchor", "")
                label = f"[{number}] {heading} {where}\n"
                available = budget - len(label.encode()) - 4
                if available < 80:
                    continue
                passage = (
                    x["content"]
                    .encode()[
                        : min(
                            available,
                            max(550, budget // max(1, opt.final - number + 1)),
                        )
                    ]
                    .decode(errors="ignore")
                )
                if x["chunk_type"] == "table" and passage != x["content"]:
                    passage = passage.rsplit("\n", 1)[0]
                    if "\n" not in passage:
                        continue
                x.update(number=number, source_text=passage, block=label + passage)
                budget -= len(x["block"].encode()) + 2
                chosen.append(x)
    return chosen
