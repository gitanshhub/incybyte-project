import io, json, math, re, csv, httpx, os
import numpy as np
import pandas as pd
from fastapi import APIRouter, Depends, File, Form, UploadFile, HTTPException
from sqlalchemy import select, func
from .db import engine, one, rows, add, owned, cache
from .models import (
    evaluation_datasets as D,
    evaluation_questions as Q,
    evaluation_runs as R,
    evaluation_results as T,
)
from .auth import identity, Body, Options, Field
from .research import Question, run, checked
from .history import csvfile
from .queue import queue
from .indexing import terms

router = APIRouter(prefix="/evaluations")


def normalize(s):
    return " ".join(terms(str(s)))


def overlap(a, b):
    a, b = set(terms(a)), set(terms(b))
    return len(a & b) / max(1, len(a))


def judged(question, response, opt):
    from datasets import Dataset
    from ragas import evaluate
    from ragas.metrics import faithfulness, answer_relevancy, answer_correctness
    from langchain_ollama import ChatOllama, OllamaEmbeddings

    url = os.getenv("OLLAMA_URL", "http://localhost:11434")
    data = Dataset.from_list(
        [
            dict(
                question=question["question"],
                answer=response["answer"],
                contexts=response["retrieval_metadata"]["context"],
                ground_truth=question["expected_answer"],
            )
        ]
    )
    score = evaluate(
        data,
        metrics=[faithfulness, answer_relevancy, answer_correctness],
        llm=ChatOllama(model=opt.model, base_url=url, temperature=0),
        embeddings=OllamaEmbeddings(
            model=os.getenv("JUDGE_EMBED", "nomic-embed-text"), base_url=url
        ),
        raise_exceptions=True,
    )
    return {
        "ragas_" + k: float(v)
        for k, v in score.to_pandas().iloc[0].items()
        if k in ("faithfulness", "answer_relevancy", "answer_correctness")
        and np.isfinite(v)
    }


def score(q, r, k):
    log = r["retrieval_metadata"]
    context = " ".join(log["context"])
    refs = q["expected_evidence"]
    doc = q["expected_document"]
    hits = []
    found = set()
    for x in log["ranked"][:k]:
        matches = {
            i
            for i, s in enumerate(refs)
            if normalize(s) and normalize(s) in normalize(x["content"])
        }
        if not refs and doc and doc.lower() in x["original_filename"].lower():
            matches = {0}
        hits.append(int(bool(matches - found)))
        found.update(matches)
    result = {
        key: log[key]
        for key in (
            "embedding_ms",
            "retrieval_ms",
            "reranking_ms",
            "generation_ms",
            "total_ms",
        )
    }
    if refs or doc:
        discount = lambda i: 1 / math.log2(i + 2)
        ideal = sum(discount(i) for i in range(min(k, len(refs) or 1)))
        result.update(
            precision_at_k=sum(hits) / k,
            recall_at_k=len(found) / (len(refs) or 1),
            hit_rate_at_k=int(any(hits)),
            mrr=1 / (hits.index(1) + 1) if any(hits) else 0,
            ndcg_at_k=min(1, sum(h * discount(i) for i, h in enumerate(hits)) / ideal),
        )
    a = r["answer"]
    expected = q["expected_answer"]
    sentences = [s for s in re.split(r"(?<=[.!?])\s+", a) if s]
    result.update(
        faithfulness=overlap(a, context),
        answer_relevance=overlap(q["question"], a),
        unsupported_claim_rate=sum(overlap(s, context) < 0.5 for s in sentences)
        / max(len(sentences), 1),
    )
    if expected:
        result["answer_correctness"] = overlap(expected, a)
        if re.search(
            r"(?i)not (available|provided|disclosed)|insufficient|cannot answer",
            expected,
        ):
            result["correct_refusal_rate"] = int(
                r["evidence_status"] == "missing" or bool(r["missing_information"])
            )
        numbers = lambda s: set(
            re.findall(r"-?\d+(?:\.\d+)?%?", re.sub(r"\[\d+\]", "", s.replace(",", "")))
        )
        if numbers(expected):
            result["numerical_accuracy"] = len(numbers(expected) & numbers(a)) / len(
                numbers(expected)
            )
    if refs:
        cited = set(
            map(int, re.findall(r"\[(\d+)\]", " ".join([a, *r["key_findings"]])))
        )
        sources = [x for x in r["citations"] if x["number"] in cited]
        result["citation_correctness"] = sum(
            any(
                normalize(s) and normalize(s) in normalize(x["source_text"])
                for s in refs
            )
            for x in sources
        ) / max(1, len(cited))
    if log["token_usage"]:
        result["tokens"] = sum(v or 0 for v in log["token_usage"].values())
    return result


@router.get("/datasets")
def datasets(uid=Depends(identity)):
    with engine.connect() as c:
        return rows(
            c,
            select(D, func.count(Q.c.id).label("count"))
            .join(Q)
            .where(D.c.user_id == uid)
            .group_by(D.c.id),
        )


@router.post("/datasets")
def dataset(file: UploadFile | None = File(None), uid=Depends(identity)):
    if file:
        name = file.filename
        data = file.file.read(10000001)
    else:
        name = "FinanceBench.jsonl"
        data = (
            httpx.get(
                "https://raw.githubusercontent.com/patronus-ai/financebench/main/data/financebench_open_source.jsonl",
                timeout=45,
            )
            .raise_for_status()
            .content
        )
    if len(data) > 10000000:
        raise HTTPException(413, "Dataset exceeds 10 MB")
    try:
        raw = data.decode("utf-8-sig")
        items = (
            list(csv.DictReader(io.StringIO(raw)))
            if name.endswith(".csv")
            else (
                [json.loads(s) for s in raw.splitlines() if s.strip()]
                if name.endswith(".jsonl")
                else json.loads(raw)
            )
        )
        if not items or not isinstance(items, list):
            raise ValueError()
        with engine.begin() as c:
            ds = add(c, D, user_id=uid, name=name)
            for x in items:
                ev = x.get("expected_evidence") or x.get("evidence") or []
                if isinstance(ev, str):
                    ev = [ev]
                q = Question(question=x["question"])
                add(
                    c,
                    Q,
                    dataset_id=ds["id"],
                    question=q.question,
                    expected_answer=str(x.get("expected_answer", x.get("answer", ""))),
                    expected_evidence=[
                        s["evidence_text"] if isinstance(s, dict) else str(s)
                        for s in ev
                    ],
                    expected_document=x.get("expected_document") or x.get("doc_name"),
                    company=x.get("company"),
                    fiscal_year=int(x.get("fiscal_year") or x.get("doc_period") or 0)
                    or None,
                    category=x.get("category") or x.get("question_type"),
                )
            return ds
    except (KeyError, ValueError, TypeError):
        raise HTTPException(422, "Invalid dataset rows")


class Run(Body):
    dataset_id: str
    config: Options
    k: int = Field(5, ge=1, le=100)
    judge: bool = False


@router.post("/run")
def create(b: Run, uid=Depends(identity)):
    checked(b.config)
    with engine.begin() as c:
        owned(c, D, b.dataset_id, uid)
        record = add(
            c,
            R,
            user_id=uid,
            dataset_id=b.dataset_id,
            status="Queued",
            config=b.model_dump(),
            progress=0,
            summary={},
        )
    try:
        evaluate_run.delay(record["id"])
    except Exception:
        with engine.begin() as c:
            c.execute(
                R.update()
                .where(R.c.id == record["id"])
                .values(status="Failed", summary={"error": "Queue unavailable"})
            )
        raise HTTPException(503, "Queue unavailable")
    return record


@queue.task(name="evaluate_run")
def evaluate_run(id):
    try:
        with engine.begin() as c:
            record = one(
                c,
                R.update()
                .where(R.c.id == id, R.c.status.in_(["Queued", "Running"]))
                .values(status="Running")
                .returning(R),
            )
            questions = rows(c, select(Q).where(Q.c.dataset_id == record["dataset_id"]))
            existing = {
                x["question_id"]: x["result"]["metrics"]
                for x in rows(c, select(T).where(T.c.run_id == id))
            }
        cfg = Run(**record["config"])

        def cancelled():
            return cache.exists("cancel-eval:" + id)

        for q in questions:
            if cancelled():
                return
            if q["id"] in existing:
                continue
            b = Question(
                question=q["question"],
                config=cfg.config,
                years=[q["fiscal_year"]] if q["fiscal_year"] else [],
            )
            if q["company"]:
                b.question = q["company"] + " · " + b.question
            response = run(record["user_id"], b, cancel=cancelled)
            scores = score(q, response, cfg.k)
            if cfg.judge:
                scores.update(judged(q, response, cfg.config))
            existing[q["id"]] = scores
            with engine.begin() as c:
                add(
                    c,
                    T,
                    run_id=id,
                    question_id=q["id"],
                    result=dict(
                        metrics=scores,
                        question=q["question"],
                        expected=q["expected_answer"],
                        answer=response["answer"],
                        sources=response["citations"],
                    ),
                )
                c.execute(
                    R.update()
                    .where(R.c.id == id)
                    .values(progress=int(len(existing) * 100 / len(questions)))
                )
        frame = pd.DataFrame(list(existing.values()))
        summary = frame.mean().to_dict()
        for p in (50, 95):
            summary[f"p{p}_ms"] = float(frame.total_ms.quantile(p / 100))
        with engine.begin() as c:
            c.execute(
                R.update()
                .where(R.c.id == id, R.c.status == "Running")
                .values(status="Completed", summary=summary)
            )
    except Exception as exc:
        with engine.begin() as c:
            c.execute(
                R.update()
                .where(R.c.id == id, R.c.status != "Cancelled")
                .values(status="Failed", summary={"error": type(exc).__name__})
            )


@router.get("")
def runs(uid=Depends(identity)):
    with engine.connect() as c:
        return rows(
            c, select(R).where(R.c.user_id == uid).order_by(R.c.created_at.desc())
        )


@router.get("/{id}")
def detail(id: str, uid=Depends(identity)):
    with engine.connect() as c:
        return dict(
            **owned(c, R, id, uid),
            results=[r["result"] for r in rows(c, select(T).where(T.c.run_id == id))],
        )


@router.post("/{id}/cancel")
def cancel(id: str, uid=Depends(identity)):
    with engine.begin() as c:
        owned(c, R, id, uid)
        c.execute(
            R.update()
            .where(R.c.id == id, R.c.status.in_(["Queued", "Running"]))
            .values(status="Cancelled")
        )
    cache.setex("cancel-eval:" + id, 86400, 1)
    return {"ok": True}


@router.get("/{id}/export")
def export(id: str, format: str = "json", uid=Depends(identity)):
    data = detail(id, uid)
    return (
        csvfile(
            [
                dict(
                    **x["metrics"],
                    question=x["question"],
                    answer=x["answer"],
                    expected=x["expected"],
                )
                for x in data["results"]
            ]
        )
        if format == "csv"
        else data
    )
