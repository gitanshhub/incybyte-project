import os, time, json, hashlib, re, httpx, tempfile
from pathlib import Path
from fastapi import HTTPException
from .db import cache
from functools import lru_cache

root = Path(os.getenv("STORAGE", "storage"))
bucket = os.getenv("S3_BUCKET")
limit = int(os.getenv("MAX_MB", "100")) * 1048576


@lru_cache
def s3():
    import boto3

    return boto3.client("s3", endpoint_url=os.getenv("S3_ENDPOINT") or None)


def put(key, data):
    if bucket:
        return s3().put_object(Bucket=bucket, Key=key, Body=data)
    root.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=root, delete=False) as tmp:
        try:
            tmp.write(data)
            tmp.flush()
            os.replace(tmp.name, root / key)
        finally:
            Path(tmp.name).unlink(missing_ok=True)


def read(key):
    if bucket:
        return s3().get_object(Bucket=bucket, Key=key)["Body"].read()
    return (root / key).read_bytes()


def remove(key):
    if not key:
        return
    if bucket:
        s3().delete_object(Bucket=bucket, Key=key)
    else:
        (root / key).unlink(missing_ok=True)


def validate(data, suffix):
    if not data or len(data) > limit:
        raise HTTPException(413, "Empty or oversized file")
    if suffix == ".pdf" and data.startswith(b"%PDF-"):
        return
    if suffix == ".txt" and b"\x00" not in data:
        try:
            data.decode("utf8")
            return
        except UnicodeError:
            pass
    if suffix in (".html", ".htm") and re.search(
        b"<(html|body|div|table)\\b", data[:65536], re.I
    ):
        return
    raise HTTPException(422, "Expected PDF, HTML filing or UTF-8 transcript")


def sec(url):
    agent = os.getenv("SEC_USER_AGENT", "")
    if "@" not in agent:
        raise HTTPException(503, "Configure SEC_USER_AGENT with your contact email")
    if not url.startswith(
        (
            "https://www.sec.gov/Archives/edgar/data/",
            "https://data.sec.gov/submissions/",
            "https://www.sec.gov/files/company_tickers.json",
        )
    ):
        raise ValueError("Invalid SEC URL")
    key = "sec:" + hashlib.sha256(url.encode()).hexdigest()
    cached = cache.get(key)
    if cached:
        return cached
    for attempt in range(5):
        try:
            while not cache.set("sec:gate", 1, nx=True, px=400):
                time.sleep(0.15)
            with httpx.stream(
                "GET", url, headers={"User-Agent": agent}, timeout=45
            ) as r:
                r.raise_for_status()
                data = bytearray()
                for piece in r.iter_bytes():
                    data.extend(piece)
                    if len(data) > limit:
                        raise ValueError("SEC response too large")
            result = data.decode("utf8", "replace")
            if len(data) < 8000000:
                cache.setex(key, 3600, result)
            return result
        except httpx.HTTPError:
            if attempt == 4:
                raise HTTPException(502, "SEC unavailable or request denied")
            time.sleep(2**attempt)


def directory(q):
    data = json.loads(sec("https://www.sec.gov/files/company_tickers.json"))
    return sorted(
        [
            dict(
                company_name=x["title"],
                ticker=x["ticker"],
                cik=str(x["cik_str"]).zfill(10),
            )
            for x in data.values()
            if q.upper() in x["title"].upper() or q.upper() in x["ticker"]
        ],
        key=lambda x: x["ticker"] != q.upper(),
    )[:30]


def filings(cik, kind=None, year=None):
    if not re.fullmatch(r"\d{10}", cik or ""):
        raise HTTPException(422, "Resolve the ticker with SEC search first")
    data = json.loads(sec(f"https://data.sec.gov/submissions/CIK{cik}.json"))

    def records(block):
        for i, form in enumerate(block["form"]):
            if form not in ("10-K", "10-Q") or kind and form != kind:
                continue
            date = block["reportDate"][i]
            if not date or year and int(date[:4]) != year:
                continue
            accession = block["accessionNumber"][i].replace("-", "")
            filename = block["primaryDocument"][i]
            if not re.fullmatch(r"[\w.-]+", filename):
                continue
            yield dict(
                document_type=form,
                fiscal_year=int(date[:4]),
                fiscal_period="FY" if form == "10-K" else date,
                publication_date=block["filingDate"][i],
                source_url=f"https://www.sec.gov/Archives/edgar/data/{int(cik)}/{accession}/{filename}",
                industry=data.get("sicDescription"),
                exchange=next(iter(data.get("exchanges") or []), None),
                report_date=date,
            )

    yield from records(data["filings"]["recent"])
    if year:
        for archive in data["filings"]["files"]:
            if (
                int(archive["filingFrom"][:4]) - 1
                <= year
                <= int(archive["filingTo"][:4])
            ):
                yield from records(
                    json.loads(
                        sec("https://data.sec.gov/submissions/" + archive["name"])
                    )
                )
