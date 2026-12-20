import json, time, re, uuid, threading, hashlib, os
from concurrent.futures import ThreadPoolExecutor
from queue import Queue
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from fastapi.encoders import jsonable_encoder
from sqlalchemy import select, delete
from .auth import Body, Options, identity, options, Field, Literal
from .models import (
    conversations as V,
    messages as M,
    citations as A,
    retrieval_logs as L,
    saved_research as S,
    companies as C,
    documents as D,
)
from .db import engine, one, rows, owned, add, cache, access, document
from .retrieval import analyze, search, context
from . import indexing
from .schemas import ResearchResult, Calculation
from .generation import generator, answer, Rewrite
from .citations import citations
from .finance import calculate, metrics

router = APIRouter()
streams = ThreadPoolExecutor(max_workers=int(os.getenv("CONCURRENCY", "1")) + 1)
capacity = threading.BoundedSemaphore(8)


class Filters(Body):
    companies: list[str] = Field(default_factory=list, max_length=5)
    documents: list[str] = []
    years: list[int] = Field(default_factory=list, max_length=15)
    types: list[str] = []
    strategies: list[str] = []


class Question(Filters):
    question: str = Field(min_length=1, max_length=2000, pattern=r"\S")
    conversation_id: str | None = None
    request_id: str = Field(default_factory=lambda: str(uuid.uuid4()), max_length=80)
    config: Options | None = None
    task: Literal["qa", "risk", "metrics", "compare", "summarize"] = "qa"


def encode(x):
    return jsonable_encoder(x)


def checked(opt):
    import os

    if (
        opt.model
        not in os.getenv("ALLOWED_MODELS", os.getenv("MODEL", "qwen3:4b")).split(",")
        or opt.output >= opt.context - 512
        or opt.context > int(os.getenv("CONTEXT", "8192"))
    ):
        raise HTTPException(422, "Model or context unavailable")
    return opt


def run(uid, b, stage=lambda x: None, save=False, generate=True, cancel=None):
    start = time.perf_counter()
    stopped = cancel or (lambda: cache.exists("stop:" + uid + b.request_id))

    def step(x):
        if stopped():
            raise InterruptedError()
        stage(x)

    step("Understanding question")
    opt = checked(b.config or options(uid))
    history = ""
    with engine.connect() as c:
        companies = rows(c, select(C).join(D).where(access(uid)).distinct())
        if b.conversation_id:
            owned(c, V, b.conversation_id, uid)
            history = (
                c.scalar(
                    select(M.c.content)
                    .where(M.c.conversation_id == b.conversation_id, M.c.role == "user")
                    .order_by(M.c.created_at.desc())
                    .limit(1)
                )
                or ""
            )
    analysis = analyze(b.question, companies)
    filters = b.model_dump(include=set(Filters.model_fields))
    previous = analyze(history, companies)
    if not filters["companies"]:
        filters["companies"] = (analysis.companies or previous.companies)[:5]
    if not filters["years"]:
        filters["years"] = (analysis.years or previous.years)[:15]
    if len(analysis.dates) == 2:
        filters["dates"] = analysis.dates
        if not b.years:
            filters["years"] = []
    if not filters["types"] and analysis.report_type:
        filters["types"] = [analysis.report_type]
    if history and not analysis.metrics:
        analysis.queries.append(previous.processed + " " + analysis.processed)
    if opt.rewrite:
        try:
            rewrite, _ = generator.generate(
                "followup" if history else "rewrite",
                history + "\n" + b.question,
                opt,
                stopped,
                Rewrite,
            )
            candidate = analyze(rewrite.text, companies)
            if (
                candidate.companies,
                candidate.metrics,
                re.findall(r"\d+", rewrite.text),
            ) == (analysis.companies, analysis.metrics, re.findall(r"\d+", b.question)):
                analysis.queries.append(rewrite.text)
        except Exception:
            pass
    step("Searching documents")
    key = (
        "search:"
        + hashlib.sha256(
            json.dumps(
                [
                    uid,
                    cache.get("corpus"),
                    indexing.version,
                    indexing.model,
                    indexing.dimension,
                    filters,
                    analysis.queries,
                    opt.model_dump(),
                ],
                sort_keys=True,
            ).encode()
        ).hexdigest()
    )
    hit = cache.get(key) if save else None
    if hit:
        step("Retrieving evidence")
        ranked, log = json.loads(hit)
        with engine.connect() as c:
            for d in {x["document_id"] for x in ranked}:
                document(c, d, uid)
        step("Ranking sources")
        log.update(cache_hit=True, embedding_ms=0, retrieval_ms=0, reranking_ms=0)
    else:
        ranked, log = search(uid, analysis.queries, filters, opt, step)
        if save:
            cache.setex(key, 120, json.dumps(encode([ranked, log])))
    step("Building context")
    history = history[:400]
    budget = opt.context - opt.output - 500 - len((history + b.question).encode())
    evidence = context(uid, ranked, opt, budget)
    step("Generating answer")
    gen = time.perf_counter()
    result, usage = (
        answer(b.task, b.question, history, evidence, opt, stopped)
        if generate
        else ({}, {})
    )
    log["generation_ms"] = (time.perf_counter() - gen) * 1000
    step("Preparing citations")
    sources = citations(uid, evidence)
    with engine.connect() as c:
        values = metrics(c, uid, filters) if sources else []
    ids = {s["chunk_id"]: s["number"] for s in sources}
    values = [
        x
        for x in values
        if x["source_chunk_id"] in ids
        and str(x["metric_value"])
        in sources[ids[x["source_chunk_id"]] - 1]["source_text"]
        .replace(",", "")
        .replace("(", "-")
    ]
    computed = calculate(values)
    for v in values:
        v.update(
            source_ids=[ids[v["source_chunk_id"]]], metric_value=str(v["metric_value"])
        )
    charts = []
    for name, unit, period, kind in sorted(
        {
            (x["metric_name"], x["unit"], x["fiscal_period"], x["document_type"])
            for x in computed
        }
    ):
        group = [
            x
            for x in computed
            if (x["metric_name"], x["unit"], x["fiscal_period"], x["document_type"])
            == (name, unit, period, kind)
        ]
        if len(group) > 1:
            charts.append(
                dict(
                    type="bar",
                    title=name,
                    labels=[
                        str(x["fiscal_year"])
                        + " "
                        + x["ticker"]
                        + " "
                        + x["fiscal_period"]
                        for x in group
                    ],
                    series=[x["value"] for x in group],
                    units=unit,
                    source_ids=sorted(
                        {ids[i["source"]] for x in group for i in x["inputs"]}
                    ),
                )
            )
    log.update(
        analysis=analysis.model_dump(),
        filters=filters,
        context=[x["block"] for x in evidence],
        token_usage=usage,
        total_ms=(time.perf_counter() - start) * 1000,
    )
    result = encode(
        dict(
            **result,
            citations=sources,
            financial_metrics=values,
            comparison_tables=computed,
            charts=charts,
            retrieval_metadata=log
        )
    )
    if generate:
        ResearchResult.model_validate(result)
    if stopped():
        raise InterruptedError()
    if save:
        with engine.begin() as c:
            if b.conversation_id:
                conv = owned(c, V, b.conversation_id, uid)
                c.execute(
                    V.update()
                    .where(V.c.id == conv["id"])
                    .values(
                        selected_companies=filters["companies"],
                        selected_documents=b.documents,
                    )
                )
            else:
                conv = add(
                    c,
                    V,
                    user_id=uid,
                    title=b.question[:100],
                    selected_companies=filters["companies"],
                    selected_documents=b.documents,
                )
            add(
                c,
                M,
                conversation_id=conv["id"],
                role="user",
                content=b.question,
                structured_response={},
            )
            msg = add(
                c,
                M,
                conversation_id=conv["id"],
                role="assistant",
                content=result["answer"],
                structured_response={},
            )
            for s in result["citations"]:
                record = add(
                    c,
                    A,
                    message_id=msg["id"],
                    **{k: v for k, v in s.items() if k in A.c}
                )
                s["id"] = record["id"]
            result.update(conversation_id=conv["id"], message_id=msg["id"])
            c.execute(
                M.update().where(M.c.id == msg["id"]).values(structured_response=result)
            )
            add(
                c,
                L,
                message_id=msg["id"],
                original_query=b.question,
                processed_query=analysis.processed,
                retrieval_strategy=opt.mode,
                retrieved_chunks=[x["id"] for x in ranked],
                ranking_scores=encode(log["ranked"]),
                selected_context=log["context"],
                retrieval_latency=log["retrieval_ms"],
                generation_latency=log["generation_ms"],
                token_usage=usage,
            )
    return result


@router.post("/research/query", response_model=ResearchResult)
def query(b: Question, uid=Depends(identity)):
    return run(uid, b, save=True)


@router.post("/research/summarize", response_model=ResearchResult)
def summary(b: Question, uid=Depends(identity)):
    b.task = "summarize"
    return run(uid, b, save=True)


@router.post("/research/compare", response_model=list[Calculation])
def compare(b: Filters, uid=Depends(identity)):
    if not b.companies:
        raise HTTPException(422, "Choose companies")
    with engine.connect() as c:
        return calculate(metrics(c, uid, b.model_dump()))


@router.post("/research/stream")
def stream(b: Question, uid=Depends(identity)):
    if not capacity.acquire(False):
        raise HTTPException(429, "Research queue is full")
    events = Queue()

    def work():
        try:
            events.put(
                {"result": run(uid, b, lambda s: events.put({"stage": s}), True)}
            )
        except InterruptedError:
            events.put({"error": "Stopped"})
        except Exception:
            events.put(
                {"error": "Research failed. Check scope and model availability."}
            )
        finally:
            capacity.release()
            events.put(None)

    streams.submit(work)

    def emit():
        for event in iter(events.get, None):
            yield "data: " + json.dumps(event) + "\n\n"

    return StreamingResponse(
        emit(), media_type="text/event-stream", headers={"X-Accel-Buffering": "no"}
    )


@router.post("/research/cancel")
def stop(request_id: str, uid=Depends(identity)):
    cache.setex("stop:" + uid + request_id, 600, 1)
    return {"ok": True}


@router.post("/retrieval/search")
def lookup(b: Question, uid=Depends(identity)):
    return run(uid, b, generate=False)


@router.post("/retrieval/debug", response_model=ResearchResult)
def debug(b: Question, uid=Depends(identity)):
    return run(uid, b)


@router.post("/retrieval/compare", response_model=list[ResearchResult])
def experiment(body: list[Question], uid=Depends(identity)):
    return [run(uid, b) for b in body[:2]]
