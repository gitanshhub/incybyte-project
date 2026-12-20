"""Offline maintenance command. Stop workers and API before running."""

import argparse
from sqlalchemy import select, text
from .models import dimension, documents as D, ingestion_jobs as J
from .db import engine, cache, rows
from .auth import options
from .jobs import schedule, dispatch
from .indexing import provider


def rebuild():
    if not 1 <= dimension <= 2000:
        raise ValueError("HNSW requires 1–2000 dimensions")
    provider()
    with engine.begin() as c:
        c.execute(
            text("LOCK TABLE documents, ingestion_jobs IN ACCESS EXCLUSIVE MODE NOWAIT")
        )
        if c.scalar(
            select(J.c.id)
            .where(J.c.status.notin_(["Completed", "Failed", "Cancelled"]))
            .limit(1)
        ):
            raise ValueError("Finish or cancel outstanding jobs first")
        docs = rows(c, select(D).where(D.c.processing_status == "Completed"))
        c.execute(text("DROP INDEX embedding_cosine"))
        c.execute(text("TRUNCATE TABLE embeddings"))
        c.execute(
            text(
                f"ALTER TABLE embeddings ALTER COLUMN embedding TYPE vector({dimension}) USING NULL::vector({dimension})"
            )
        )
        c.execute(
            text(
                "CREATE INDEX embedding_cosine ON embeddings USING hnsw (embedding vector_cosine_ops)"
            )
        )
        jobs = [schedule(c, d["id"], options(d["user_id"])) for d in docs]
    cache.incr("corpus")
    for job in jobs:
        dispatch(job)
    print(f"Scheduled {len(jobs)} documents")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--replace-index", action="store_true", required=True)
    parser.parse_args()
    rebuild()
