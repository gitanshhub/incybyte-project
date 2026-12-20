import hashlib, uuid, os
from datetime import datetime, timezone, timedelta
from sqlalchemy import select, delete, update
from .models import (
    documents as D,
    ingestion_jobs as J,
    companies as C,
    document_chunks as K,
    document_pages as P,
    embeddings as E,
    extracted_tables as T,
    financial_metrics as M,
    pending_removals as Removals,
)
from .queue import queue
from .db import engine, one, add, cache
from .auth import Options
from . import sources
from .parsers import parse
from .indexing import chunks, provider, model, version, batch, embedding_text
from .finance import extract
from pathlib import Path
from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError


def now():
    return datetime.now(timezone.utc)


def schedule(c, d, opt):
    c.execute(D.update().where(D.c.id == d).values(processing_status="Queued"))
    return add(
        c,
        J,
        document_id=d,
        status="Queued",
        current_stage="Queued",
        progress=0,
        options=opt.model_dump(),
    )


def dispatch(job):
    try:
        queue.send_task("ingest", args=[job["id"]], retry=False)
    except Exception:
        pass


def cleanup(key):
    if not key:
        return
    try:
        sources.remove(key)
    except Exception:
        # The durable outbox lets the next scheduled recovery try again.
        return
    with engine.begin() as c:
        c.execute(Removals.delete().where(Removals.c.file_path == key))


@queue.task(name="recover")
def recover():
    with engine.connect() as c:
        pending = list(c.scalars(select(Removals.c.file_path).limit(100)))
    for key in pending:
        cleanup(key)
    with engine.connect() as c:
        for id in c.scalars(
            select(J.c.id)
            .join(D)
            .where(
                J.c.status.notin_(["Completed", "Failed", "Cancelled"]),
                D.c.updated_at < now() - timedelta(minutes=1),
            )
        ):
            if not cache.exists("ingest:" + id):
                queue.send_task("ingest", args=[id])


@queue.task(bind=True, name="ingest", max_retries=2)
def ingest(self, id):
    lock = cache.lock("ingest:" + id, timeout=3600, blocking=False)
    if not lock.acquire():
        return
    try:
        with engine.begin() as c:
            job = one(c, select(J).where(J.c.id == id).with_for_update())
            if job["status"] in ("Completed", "Failed", "Cancelled"):
                return
            d = job["document_id"]
            doc = one(
                c, select(D, C.c.ticker, C.c.company_name).join(C).where(D.c.id == d)
            )
            c.execute(
                J.update()
                .where(J.c.id == id)
                .values(status="Parsing", started_at=now())
            )

        def stage(status, progress):
            with engine.begin() as c:
                one(
                    c,
                    J.update()
                    .where(J.c.id == id)
                    .values(status=status, current_stage=status, progress=progress)
                    .returning(J.c.id),
                )
                c.execute(
                    D.update().where(D.c.id == d).values(processing_status=status)
                )
            lock.reacquire()

        stage("Parsing", 10)
        suffix = Path(doc["filename"]).suffix
        if not doc["file_path"]:
            data = sources.sec(doc["source_url"]).encode()
            sources.validate(data, suffix)
            key = doc["filename"]
            try:
                with engine.begin() as c:
                    one(
                        c,
                        D.update()
                        .where(D.c.id == d)
                        .values(
                            file_path=key,
                            file_size=len(data),
                            checksum=hashlib.sha256(data).hexdigest(),
                        )
                        .returning(D.c.id),
                    )
                    sources.put(key, data)
            except Exception:
                sources.remove(key)
                raise
        else:
            data = sources.read(doc["file_path"])
        stage("Extracting tables", 20)
        pages, tables = parse(data, suffix)
        if doc["source_url"]:
            fiscal = pages[0]["metadata"].get("fiscal", {})
            year = fiscal.get("documentfiscalyearfocus", "")
            period = fiscal.get("documentfiscalperiodfocus", "")
            if len(year) == 4 and year.isdigit():
                doc["fiscal_year"] = int(year)
            if period in ("FY", "Q1", "Q2", "Q3", "Q4"):
                doc["fiscal_period"] = period
        for t in tables:
            t["id"] = str(uuid.uuid4())
        stage("Chunking", 40)
        parts = chunks(doc, pages, tables, Options(**job["options"]))
        if not parts:
            raise ValueError("Document has no indexable passages")
        vectors = []
        net = provider()
        for i, x in enumerate(parts):
            x.update(id=str(uuid.uuid4()), document_id=d)
            parent = x.pop("parent")
            x["parent_chunk_id"] = parts[parent]["id"] if parent is not None else None
        leaves = [x for x in parts if x["chunk_type"] != "parent"]
        for i in range(0, len(leaves), batch):
            stage("Generating embeddings", 50 + int(40 * i / len(leaves)))
            group = leaves[i : i + batch]
            vs = net.encode([embedding_text(x) for x in group])
            vectors.extend(
                dict(
                    chunk_id=x["id"],
                    embedding=v,
                    model_name=model,
                    model_version=version,
                )
                for x, v in zip(group, vs)
            )
        stage("Indexing", 94)
        with engine.begin() as c:
            one(c, select(D).where(D.c.id == d).with_for_update())
            for table in (P, K, T):
                c.execute(delete(table).where(table.c.document_id == d))
            c.execute(P.insert(), [dict(document_id=d, **p) for p in pages])
            if tables:
                c.execute(T.insert(), [dict(document_id=d, **t) for t in tables])
            c.execute(K.insert(), parts)
            if vectors:
                c.execute(E.insert(), vectors)
            mapping = {t["id"]: t for t in tables}
            for x in leaves:
                if tid := x["metadata"]["table"]:
                    for m in extract(doc, mapping[tid], x):
                        add(c, M, **m)
            c.execute(
                D.update()
                .where(D.c.id == d)
                .values(
                    processing_status="Completed",
                    fiscal_year=doc["fiscal_year"],
                    fiscal_period=doc["fiscal_period"],
                    page_count=len(pages) if suffix == ".pdf" else None,
                )
            )
            c.execute(
                J.update()
                .where(J.c.id == id)
                .values(
                    status="Completed",
                    progress=100,
                    current_stage="Completed",
                    completed_at=now(),
                    error_message=None,
                )
            )
        cache.incr("corpus")
    except Exception as exc:
        if self.request.retries < 2 and not isinstance(
            exc, (ValueError, IntegrityError, HTTPException)
        ):
            raise self.retry(
                exc=RuntimeError(type(exc).__name__),
                countdown=10 * 2**self.request.retries,
            )
        message = (
            "Duplicate report"
            if isinstance(exc, IntegrityError)
            else (
                str(exc.detail)
                if isinstance(exc, HTTPException)
                else (
                    str(exc)[:250]
                    if isinstance(exc, ValueError)
                    else type(exc).__name__ + " during processing"
                )
            )
        )
        with engine.begin() as c:
            key = c.scalar(
                J.update()
                .where(J.c.id == id, J.c.status != "Completed")
                .values(status="Failed", error_message=message, completed_at=now())
                .returning(J.c.document_id)
            )
            if key:
                c.execute(
                    D.update().where(D.c.id == key).values(processing_status="Failed")
                )
    finally:
        if lock.owned():
            lock.release()
