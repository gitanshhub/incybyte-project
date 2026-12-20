import os, redis
from sqlalchemy import create_engine, select, or_
from fastapi import HTTPException
from .models import documents

engine = create_engine(
    os.environ["DATABASE_URL"], pool_pre_ping=True, pool_size=5, max_overflow=5
)
cache = redis.Redis.from_url(
    os.environ["REDIS_URL"], decode_responses=True, socket_timeout=10
)


def one(c, q):
    row = c.execute(q).mappings().first()
    if not row:
        raise HTTPException(404, "Resource unavailable")
    return dict(row)


def rows(c, q):
    return [dict(r) for r in c.execute(q).mappings()]


def add(c, t, **data):
    return one(c, t.insert().values(**data).returning(t))


def access(uid):
    return or_(documents.c.user_id == uid, documents.c.visibility == "public")


def owned(c, t, key, uid):
    return one(c, select(t).where(t.c.id == key, t.c.user_id == uid))


def document(c, key, uid):
    return one(c, select(documents).where(documents.c.id == key, access(uid)))
