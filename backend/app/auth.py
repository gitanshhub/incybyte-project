import hashlib, secrets, os
from datetime import datetime, timezone, timedelta
from argon2 import PasswordHasher
from fastapi import APIRouter, HTTPException, Request, Response, Depends
from pydantic import BaseModel, Field, EmailStr, ConfigDict
from typing import Literal
from .db import *
from .schemas import ProfileView
from .models import users as U, sessions as S, user_settings as P

router = APIRouter()
hasher = PasswordHasher()


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=False)


class Credentials(Body):
    email: EmailStr
    password: str = Field(min_length=10, max_length=128)


class Register(Credentials):
    name: str = Field(min_length=1, max_length=90, pattern=r"\S")


class Profile(Body):
    name: str | None = Field(None, min_length=1, max_length=90, pattern=r"\S")
    email: EmailStr | None = None
    password: str | None = Field(None, min_length=10, max_length=128)
    current_password: str = ""


advanced = os.getenv("PROFILE") == "advanced"


class Options(Body):
    theme: Literal["light", "dark"] = "light"
    mode: Literal["vector", "bm25", "hybrid", "rerank", "parent"] = "hybrid"
    strategy: Literal[
        "fixed", "recursive", "semantic", "section", "table", "parent"
    ] = ("semantic" if advanced else "section")
    size: int = Field(400, ge=64, le=512)
    overlap: int = Field(45, ge=0, le=200)
    minimum: int = Field(70, ge=1, le=512)
    candidates: int = Field(40 if advanced else 20, ge=1, le=100)
    final: int = Field(6, ge=1, le=20)
    rrf: int = Field(60, ge=1, le=500)
    weight: float = Field(1, ge=0.01, le=10)
    threshold: float = Field(0.25, ge=-1, le=1)
    rerank: bool = advanced
    parent: bool = False
    exact: bool = False
    rewrite: bool = False
    temperature: float = Field(0.1, ge=0, le=1)
    context: int = Field(int(os.getenv("CONTEXT", "8192")), ge=2048, le=65536)
    output: int = Field(int(os.getenv("OUTPUT", "1024")), ge=128, le=8192)
    model: str = os.getenv("MODEL", "qwen3:4b")


def options(uid):
    with engine.connect() as c:
        return Options(
            **(c.scalar(select(P.c.preferences).where(P.c.user_id == uid)) or {})
        )


def digest(s):
    return hashlib.sha256(s.encode()).hexdigest()


def profile(u):
    return {k: u[k] for k in ("id", "email", "name")}


def issue(c, response, u):
    tokens = {k: secrets.token_urlsafe(32) for k in ("access", "refresh", "csrf")}
    expiry = datetime.now(timezone.utc) + timedelta(days=14)
    add(
        c,
        S,
        user_id=u["id"],
        expires=expiry,
        **{k: digest(v) for k, v in tokens.items()}
    )
    for k, v in tokens.items():
        response.set_cookie(
            k,
            v,
            max_age=900 if k == "access" else 1209600,
            httponly=k != "csrf",
            secure=os.getenv("COOKIE_SECURE") == "true",
            samesite="lax",
        )
    return profile(u)


def identity(request: Request):
    if not getattr(request.state, "uid", None):
        raise HTTPException(401, "Sign in required")
    return request.state.uid


def authenticate(request):
    path = request.url.path.rstrip("/")
    if not path.startswith("/api/v1/") or path in (
        "/api/v1/auth/login",
        "/api/v1/auth/register",
    ):
        return
    kind = "refresh" if path.endswith(("/auth/refresh", "/auth/logout")) else "access"
    with engine.connect() as c:
        row = (
            c.execute(
                select(S).where(
                    S.c[kind] == digest(request.cookies.get(kind, "")),
                    S.c.expires > datetime.now(timezone.utc),
                    S.c.created_at
                    > datetime.now(timezone.utc)
                    - timedelta(seconds=900 if kind == "access" else 1209600),
                )
            )
            .mappings()
            .first()
        )
    if not row:
        raise HTTPException(401, "Session expired")
    if request.method not in ("GET", "HEAD") and not secrets.compare_digest(
        row.csrf, digest(request.headers.get("x-csrf-token", ""))
    ):
        raise HTTPException(403, "Invalid CSRF token")
    request.state.uid = row.user_id
    request.state.sid = row.id


def verify(u, password):
    try:
        hasher.verify(u["password_hash"], password)
    except Exception:
        raise HTTPException(401, "Invalid credentials")


@router.post("/auth/register", response_model=ProfileView)
def register(data: Register, response: Response):
    with engine.begin() as c:
        return issue(
            c,
            response,
            add(
                c,
                U,
                name=data.name.strip(),
                email=data.email.lower(),
                password_hash=hasher.hash(data.password),
            ),
        )


@router.post("/auth/login", response_model=ProfileView)
def login(data: Credentials, response: Response):
    with engine.begin() as c:
        u = (
            c.execute(select(U).where(U.c.email == data.email.lower()))
            .mappings()
            .first()
        )
        verify(u, data.password)
        return issue(c, response, u)


@router.post("/auth/logout")
def logout(request: Request, response: Response):
    with engine.begin() as c:
        c.execute(S.delete().where(S.c.id == request.state.sid))
    for key in ("access", "refresh", "csrf"):
        response.delete_cookie(key)
    return {"ok": True}


@router.post("/auth/refresh", response_model=ProfileView)
def refresh(request: Request, response: Response):
    with engine.begin() as c:
        if not c.execute(S.delete().where(S.c.id == request.state.sid)).rowcount:
            raise HTTPException(401)
        return issue(c, response, one(c, select(U).where(U.c.id == request.state.uid)))


@router.get("/auth/me", response_model=ProfileView)
def me(uid=Depends(identity)):
    with engine.connect() as c:
        return profile(one(c, select(U).where(U.c.id == uid)))


@router.patch("/auth/me", response_model=ProfileView)
def edit(data: Profile, response: Response, uid=Depends(identity)):
    with engine.begin() as c:
        u = one(c, select(U).where(U.c.id == uid).with_for_update())
        changes = data.model_dump(
            exclude_none=True, exclude={"current_password", "password"}
        )
        if data.password or data.email:
            verify(u, data.current_password)
            if data.password:
                changes["password_hash"] = hasher.hash(data.password)
            if data.email:
                changes["email"] = data.email.lower()
            c.execute(S.delete().where(S.c.user_id == uid))
        if changes:
            u = one(c, U.update().where(U.c.id == uid).values(**changes).returning(U))
        return issue(c, response, u) if data.password or data.email else profile(u)


@router.get("/settings", response_model=Options)
def settings(uid=Depends(identity)):
    return options(uid)


@router.patch("/settings", response_model=Options)
def update(data: Options, uid=Depends(identity)):
    from sqlalchemy.dialects.postgresql import insert

    if data.minimum > data.size and data.strategy == "semantic":
        raise HTTPException(422, "Semantic minimum exceeds chunk size")
    if (
        data.overlap >= data.size
        or data.output >= data.context - 512
        or data.context > int(os.getenv("CONTEXT", "8192"))
    ):
        raise HTTPException(422, "Check overlap and context limits")
    if data.model not in os.getenv(
        "ALLOWED_MODELS", os.getenv("MODEL", "qwen3:4b")
    ).split(","):
        raise HTTPException(422, "Model not enabled by administrator")
    with engine.begin() as c:
        c.execute(
            insert(P)
            .values(user_id=uid, preferences=data.model_dump())
            .on_conflict_do_update(
                index_elements=["user_id"], set_={"preferences": data.model_dump()}
            )
        )
    return data
