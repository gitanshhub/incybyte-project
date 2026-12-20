import asyncio, json, os, time, uuid, logging
from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException, Request, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from starlette.concurrency import run_in_threadpool
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, DataError
from . import (
    auth,
    library,
    research,
    history,
    evaluation,
    generation,
    indexing,
    sources,
)
from .db import engine, cache

log = logging.getLogger("uvicorn.error")
origins = os.getenv("ORIGINS", "http://localhost:3000,http://localhost:5173").split(",")


@asynccontextmanager
async def lifespan(app):
    yield
    research.streams.shutdown(wait=True)
    generation.client.close()
    engine.dispose()
    cache.close()


app = FastAPI(title="FinLens Research API", version="1.0.0", lifespan=lifespan)
for module in [auth, library, research, history, evaluation]:
    app.include_router(
        module.router, prefix="/api/v1", tags=[module.__name__.split(".")[-1]]
    )


def error(code, message):
    return JSONResponse({"detail": message}, status_code=code)


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    return error(
        422,
        ", ".join(
            ".".join(map(str, e["loc"])) + " · " + e["msg"] for e in exc.errors()[:5]
        ),
    )


@app.exception_handler(IntegrityError)
async def duplicate(request, exc):
    return error(409, "Duplicate record or changed source")


@app.exception_handler(DataError)
async def bad_data(request, exc):
    return error(422, "Invalid field or identifier")


@app.exception_handler(ValueError)
async def invalid_value(request, exc):
    return error(422, "Invalid data or incompatible model configuration")


def guard(request):
    if request.method not in ("GET", "HEAD"):
        origin = request.headers.get("origin")
        if origin and origin not in origins:
            raise HTTPException(403, "Origin not enabled")
        if request.headers.get("sec-fetch-site") == "cross-site":
            raise HTTPException(403, "Cross-site request denied")
        if int(request.headers.get("content-length", "0")) > sources.limit + 1048576:
            raise HTTPException(413, "Request too large")
    auth.authenticate(request)
    host = request.client.host if request.client else "unknown"
    login = request.url.path.endswith(("/login", "/register"))
    key = f"rate:{login}:{getattr(request.state,'uid',host)}:{int(time.time()/60)}"
    count, _ = cache.pipeline().incr(key).expire(key, 65).execute()
    if count > (20 if login else 300):
        raise HTTPException(429, "Too many requests. Retry in one minute.")


@app.middleware("http")
async def handle(request: Request, call_next):
    rid = uuid.uuid4().hex
    start = time.monotonic()
    try:
        if request.url.path.startswith("/api/"):
            await run_in_threadpool(guard, request)
        response = await asyncio.wait_for(
            call_next(request), timeout=int(os.getenv("REQUEST_TIMEOUT", "600"))
        )
    except HTTPException as exc:
        response = error(exc.status_code, exc.detail)
    except asyncio.TimeoutError:
        response = error(504, "Request timed out")
    except Exception as exc:
        log.error(json.dumps(dict(request_id=rid, error=type(exc).__name__)))
        response = error(500, "Request failed. Reference " + rid)
    response.headers["X-Request-ID"] = rid
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    log.info(
        json.dumps(
            dict(
                request_id=rid,
                method=request.method,
                route=getattr(request.scope.get("route"), "path", "unknown"),
                status=response.status_code,
                ms=round((time.monotonic() - start) * 1000),
            )
        )
    )
    return response


app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Content-Type", "X-CSRF-Token"],
)


@app.get("/health")
def health():
    return {"status": "up"}


@app.get("/ready")
def ready():
    try:
        with engine.connect() as c:
            c.execute(text("SELECT id FROM documents LIMIT 1"))
        cache.ping()
    except Exception:
        raise HTTPException(503, "Dependencies unavailable")
    return {"status": "ready"}


@app.get("/api/v1/system/status")
def status(uid=Depends(auth.identity)):
    model = auth.options(uid).model
    return dict(
        model=model,
        available=model in generation.models(),
        sec="@" in os.getenv("SEC_USER_AGENT", ""),
    )


@app.get("/api/v1/system/models")
def models(uid=Depends(auth.identity)):
    from urllib.parse import urlsplit

    url = urlsplit(str(generation.client.base_url))
    return dict(
        ollama=url.hostname,
        installed=generation.models(),
        enabled=os.getenv("ALLOWED_MODELS", os.getenv("MODEL", "qwen3:4b")),
        embedding=indexing.model,
        version=indexing.version,
        dimension=indexing.dimension,
        reranker=os.getenv("RERANK_MODEL", "BAAI/bge-reranker-base"),
        profile=os.getenv("PROFILE", "lightweight"),
        device=indexing.device,
        batch=indexing.batch,
        workers=os.getenv("WORKERS", "1"),
        inference=os.getenv("CONCURRENCY", "1"),
        max_context=os.getenv("CONTEXT", "8192"),
    )
