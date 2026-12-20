from datetime import date
from pathlib import Path
from uuid import uuid4, UUID
from fastapi import (
    APIRouter,
    Depends,
    UploadFile,
    File,
    Form,
    HTTPException,
    Response,
    Query,
)
from sqlalchemy import select, func, or_, delete
from sqlalchemy.dialects.postgresql import insert
from .auth import Body, identity, options, Field
from .models import (
    documents as D,
    companies as C,
    ingestion_jobs as J,
    document_pages as P,
    document_chunks as K,
    extracted_tables as T,
    pending_removals as Removals,
)
from .db import engine, rows, one, add, owned, access, document, cache
from .jobs import schedule, dispatch, cleanup
from . import sources, finance, schemas
import hashlib, re

router = APIRouter()


def company(c, name, ticker, **extra):
    ticker = ticker.strip().upper()
    if not re.fullmatch(r"[A-Z0-9.-]{1,16}", ticker) or not name.strip():
        raise HTTPException(422, "Company and ticker required")
    stmt = insert(C).values(company_name=name.strip(), ticker=ticker, **extra)
    if extra:
        stmt = stmt.on_conflict_do_update(
            index_elements=["ticker"], set_={**extra, "company_name": name}
        )
    else:
        stmt = stmt.on_conflict_do_nothing()
    c.execute(stmt)
    return one(c, select(C).where(C.c.ticker == ticker))


@router.get("/companies/search")
def lookup(q: str = Query(min_length=1, max_length=100)):
    return sources.directory(q)


@router.get("/companies", response_model=list[schemas.CompanyView])
def companies(uid=Depends(identity)):
    with engine.connect() as c:
        return rows(
            c,
            select(C, func.count(D.c.id).label("reports"))
            .join(D)
            .where(access(uid))
            .group_by(C.c.id)
            .order_by(C.c.ticker),
        )


@router.get("/companies/{id}", response_model=schemas.CompanyView)
def detail(id: UUID, uid=Depends(identity)):
    with engine.connect() as c:
        return one(c, select(C).join(D).where(access(uid), C.c.id == str(id)))


@router.get("/companies/{id}/filings")
def filings(
    id: str, kind: str | None = None, year: int | None = None, uid=Depends(identity)
):
    if not id.isdigit():
        id = detail(UUID(id), uid)["cik"]
    return list(sources.filings(id, kind, year))


@router.get("/companies/{id}/metrics")
def metrics(id: UUID, uid=Depends(identity)):
    with engine.connect() as c:
        return finance.metrics(c, uid, {"companies": [str(id)]})


class Import(Body):
    ticker: str
    url: str
    year: int
    period: str | None = None


@router.post("/documents/import", response_model=schemas.DocumentView)
def import_filing(body: Import, uid=Depends(identity)):
    item = next(
        (
            x
            for x in sources.directory(body.ticker)
            if x["ticker"] == body.ticker.upper()
        ),
        None,
    )
    if not item:
        raise HTTPException(404, "Unknown ticker")
    filing = next(
        (
            x
            for x in sources.filings(item["cik"], year=body.year)
            if x["source_url"] == body.url
        ),
        None,
    )
    if not filing:
        raise HTTPException(422, "Choose an official filing")
    with engine.begin() as c:
        co = company(
            c,
            **dict(
                name=item["company_name"],
                ticker=item["ticker"],
                cik=item["cik"],
                industry=filing.pop("industry"),
                exchange=filing.pop("exchange"),
            )
        )
        filing.pop("report_date")
        filing["publication_date"] = date.fromisoformat(filing["publication_date"])
        doc = add(
            c,
            D,
            user_id=uid,
            company_id=co["id"],
            filename=str(uuid4()) + ".html",
            original_filename=body.url.split("/")[-1],
            processing_status="Uploaded",
            visibility="public",
            **filing
        )
        job = schedule(c, doc["id"], options(uid))
    dispatch(job)
    return {**doc, "processing_status": "Queued"}


@router.post("/documents/upload", response_model=schemas.DocumentView)
def upload(
    file: UploadFile,
    company_name: str = Form(...),
    ticker: str = Form(...),
    document_type: str = Form(...),
    fiscal_year: int = Form(..., ge=1900, le=2200),
    fiscal_period: str = Form("FY"),
    publication_date: date | None = Form(None),
    uid=Depends(identity),
):
    name = Path(file.filename or "").name[:220]
    suffix = Path(name).suffix.lower()
    data = file.file.read(sources.limit + 1)
    sources.validate(data, suffix)
    key = str(uuid4()) + suffix
    try:
        with engine.begin() as c:
            co = company(c, company_name, ticker)
            doc = add(
                c,
                D,
                user_id=uid,
                company_id=co["id"],
                filename=key,
                original_filename=name,
                file_path=key,
                document_type=document_type,
                fiscal_year=fiscal_year,
                fiscal_period=fiscal_period,
                publication_date=publication_date,
                checksum=hashlib.sha256(data).hexdigest(),
                file_size=len(data),
                processing_status="Uploaded",
                visibility="private",
            )
            job = schedule(c, doc["id"], options(uid))
            sources.put(key, data)
    except Exception:
        sources.remove(key)
        raise
    dispatch(job)
    return {**doc, "processing_status": "Queued"}


def base(uid):
    return select(D, C.c.ticker, C.c.company_name).join(C).where(access(uid))


@router.get("/documents", response_model=schemas.Documents)
def documents(
    q: str = "",
    company_id: str = "",
    year: int | None = None,
    kind: str = "",
    status: str = "",
    sort: str = "newest",
    page: int = Query(1, ge=1),
    limit: int = Query(30, ge=1, le=500),
    uid=Depends(identity),
):
    stmt = base(uid)
    if q:
        stmt = stmt.where(
            or_(
                *[
                    col.ilike("%" + q + "%")
                    for col in (D.c.original_filename, C.c.ticker, C.c.company_name)
                ]
            )
        )
    for field, value in [
        (D.c.company_id, company_id),
        (D.c.fiscal_year, year),
        (D.c.document_type, kind),
        (D.c.processing_status, status),
    ]:
        if value:
            stmt = stmt.where(field == value)
    order = {
        "name": D.c.original_filename,
        "year": D.c.fiscal_year.desc(),
        "oldest": D.c.created_at,
    }.get(sort, D.c.created_at.desc())
    with engine.connect() as c:
        return {
            "items": rows(
                c, stmt.order_by(order, D.c.id).offset((page - 1) * limit).limit(limit)
            ),
            "total": c.scalar(select(func.count()).select_from(stmt.subquery())),
        }


@router.get("/documents/{id}", response_model=schemas.DocumentView)
def info(id: UUID, uid=Depends(identity)):
    with engine.connect() as c:
        return one(c, base(uid).where(D.c.id == str(id)))


@router.get("/documents/{id}/file")
def file(id: UUID, uid=Depends(identity)):
    doc = info(id, uid)
    if not doc["file_path"]:
        raise HTTPException(409, "File still downloading")
    suffix = Path(doc["filename"]).suffix
    return Response(
        sources.read(doc["file_path"]),
        media_type="application/pdf" if suffix == ".pdf" else "text/plain",
        headers={
            "Content-Disposition": 'inline; filename="' + doc["filename"] + '"',
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "sandbox",
        },
    )


def contents(id, uid, t):
    with engine.connect() as c:
        document(c, str(id), uid)
        return rows(
            c,
            select(t)
            .where(t.c.document_id == str(id))
            .order_by(K.c.chunk_index if t is K else t.c.page_number),
        )


@router.get("/documents/{id}/pages")
def pages(id: UUID, uid=Depends(identity)):
    return contents(id, uid, P)


@router.get("/documents/{id}/chunks")
def chunks(id: UUID, uid=Depends(identity)):
    return contents(id, uid, K)


@router.get("/documents/{id}/tables")
def tables(id: UUID, uid=Depends(identity)):
    return contents(id, uid, T)


@router.get("/documents/{id}/status", response_model=schemas.Job)
def status(id: UUID, uid=Depends(identity)):
    with engine.connect() as c:
        document(c, str(id), uid)
        return one(
            c,
            select(J).where(J.c.document_id == str(id)).order_by(J.c.created_at.desc()),
        )


class Edit(Body):
    document_type: str = Field(min_length=1, max_length=80)
    fiscal_year: int = Field(ge=1900, le=2200)
    fiscal_period: str = Field(min_length=1, max_length=32)
    publication_date: date | None = None


def reschedule(id, uid, changes=None):
    with engine.begin() as c:
        doc = one(
            c, select(D).where(D.c.id == str(id), D.c.user_id == uid).with_for_update()
        )
        if doc["processing_status"] not in ("Completed", "Failed", "Cancelled"):
            raise HTTPException(409, "Already processing")
        if changes and doc["visibility"] == "public":
            raise HTTPException(403, "SEC metadata is read-only")
        if changes:
            c.execute(D.update().where(D.c.id == str(id)).values(**changes))
        job = schedule(c, str(id), options(uid))
    cache.incr("corpus")
    dispatch(job)
    return job


@router.patch("/documents/{id}")
def edit(id: UUID, body: Edit, uid=Depends(identity)):
    return reschedule(id, uid, body.model_dump())


@router.post("/documents/{id}/retry")
@router.post("/documents/{id}/reindex")
def retry(id: UUID, uid=Depends(identity)):
    return reschedule(id, uid)


@router.post("/documents/{id}/cancel")
def cancel(id: UUID, uid=Depends(identity)):
    with engine.begin() as c:
        owned(c, D, str(id), uid)
        if not c.execute(
            J.update()
            .where(J.c.document_id == str(id), J.c.status == "Queued")
            .values(status="Cancelled", current_stage="Cancelled")
        ).rowcount:
            raise HTTPException(409, "Only queued jobs can be cancelled")
        c.execute(
            D.update().where(D.c.id == str(id)).values(processing_status="Cancelled")
        )
    return {"ok": True}


@router.delete("/documents/{id}")
def drop(id: UUID, uid=Depends(identity)):
    with engine.begin() as c:
        doc = one(
            c, D.delete().where(D.c.id == str(id), D.c.user_id == uid).returning(D)
        )
        if doc["file_path"]:
            c.execute(Removals.insert().values(file_path=doc["file_path"]))
    cache.incr("corpus")
    cleanup(doc["file_path"])
    return {"ok": True}


@router.get("/dashboard/activity", response_model=schemas.Documents)
def activity(uid=Depends(identity)):
    return documents(page=1, limit=10, uid=uid)


@router.get("/dashboard/summary")
def summary(uid=Depends(identity)):
    with engine.connect() as c:
        scope = [access(uid), D.c.processing_status == "Completed"]
        stats = one(
            c,
            select(
                func.count(D.c.company_id.distinct()).label("companies"),
                func.count().label("documents"),
                func.coalesce(func.sum(D.c.page_count), 0).label("pages"),
                func.array_agg(D.c.fiscal_year.distinct()).label("years"),
            )
            .select_from(D)
            .where(*scope),
        )
        stats["chunks"] = c.scalar(
            select(func.count()).select_from(K.join(D)).where(*scope)
        )
        stats["active"] = rows(
            c,
            base(uid).where(
                D.c.processing_status.notin_(["Completed", "Failed", "Cancelled"])
            ),
        )
        return stats
