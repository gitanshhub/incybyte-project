import re
from .indexing import cell_text
from decimal import Decimal, localcontext
from collections import defaultdict
from sqlalchemy import select
from .db import rows, access
from .models import (
    financial_metrics as M,
    documents as D,
    companies as C,
    document_chunks as K,
)

labels = {
    "Revenue": r"(?:total )?(?:net sales|revenues?|net revenues?)",
    "Net income": r"net (?:income|earnings|loss)",
    "Gross profit": r"gross profit",
    "Operating income": r"(?:income from operations|operating income)",
    "Operating expenses": r"(?:total )?operating expenses",
    "R&D": r"(?:research (?:and|&) development|r&d)(?: expenses)?",
    "Total assets": r"total assets",
    "Total liabilities": r"total liabilities",
    "Equity": r"(?:total )?(?:stockholders|shareholders)[’']? equity",
    "Operating cash flow": r"(?:net )?cash (?:provided by|from) operating activities|operating cash flow",
    "Capital expenditure": r"(?:capital expenditures?|purchases of property,? plant and equipment)",
    "Free cash flow": r"free cash flow",
    "EPS": r"(?:diluted )?earnings per share|diluted eps",
}


def amount(raw):
    s = re.sub(r"[$£€,\s]", "", raw).replace("−", "-")
    if re.fullmatch(r"\(\d+(?:\.\d+)?\)", s):
        s = "-" + s[1:-1]
    if re.fullmatch(r"-?\d+(?:\.\d+)?", s):
        return Decimal(s)


scales = {"thousands": 1000, "millions": 10**6, "billions": 10**9}


def extract(doc, table, chunk):
    header = table["headers"]
    for row in table["rows"]:
        if not row:
            continue
        label = next((cell for cell in row if cell.strip()), "")
        name = next(
            (k for k, v in labels.items() if re.fullmatch(v, label.strip(" :"), re.I)),
            None,
        )
        if not name:
            continue
        for col, raw in enumerate(row[1:], 1):
            # SEC tables sometimes place accounting parentheses in adjacent cells.
            if (
                row[col - 1].strip() == "("
                and col + 1 < len(row)
                and row[col + 1].strip() == ")"
            ):
                value = amount("(" + raw + ")")
            else:
                value = amount(raw)
            if value is None or col >= len(header):
                continue
            if (
                " | ".join(row) not in chunk["content"]
                and cell_text(table, header[col], row[0], raw) != chunk["content"]
            ):
                continue
            years = re.findall(r"\b(?:19|20)\d\d\b", header[col])
            if len(years) != 1:
                continue
            year = int(years[0])
            if year != doc["fiscal_year"] and doc["fiscal_period"] != "FY":
                continue
            period = doc["fiscal_period"]
            duration = re.search(r"(?i)\b(three|six|nine|3|6|9) months", header[col])
            if duration:
                months = {"three": "3", "six": "6", "nine": "9"}.get(
                    duration[1].lower(), duration[1]
                )
                if months != "3" or period == "FY":
                    period = months + "M " + period
            yield dict(
                company_id=doc["company_id"],
                document_id=doc["id"],
                metric_name=name,
                metric_value=value,
                currency=table["currency"],
                unit="per share" if name == "EPS" else table["units"] or "reported",
                fiscal_period=period,
                fiscal_year=year,
                source_chunk_id=chunk["id"],
                source_table_id=table["id"],
            )


def metrics(c, uid, filters):
    q = (
        select(
            M,
            C.c.ticker,
            C.c.company_name,
            D.c.publication_date,
            D.c.document_type,
            D.c.original_filename,
            K.c.page_start,
            K.c.section_heading,
            K.c.content,
            K.c.metadata,
        )
        .select_from(
            M.join(C)
            .join(D, M.c.document_id == D.c.id)
            .join(K, K.c.id == M.c.source_chunk_id)
        )
        .where(access(uid), D.c.processing_status == "Completed")
    )
    for key, col in [
        ("companies", M.c.company_id),
        ("documents", D.c.id),
        ("years", M.c.fiscal_year),
        ("types", D.c.document_type),
    ]:
        if filters.get(key):
            q = q.where(col.in_(filters[key]))
    return rows(
        c, q.order_by(D.c.publication_date.desc().nullslast(), D.c.created_at.desc())
    )


def calculate(records):
    groups = defaultdict(dict)
    for m in records:
        key = (
            m["ticker"],
            m["fiscal_year"],
            m["fiscal_period"],
            m["currency"],
            m["document_type"],
        )
        if not key[3]:
            continue
        item = dict(m)
        item["value"] = Decimal(str(m["metric_value"])) * scales.get(
            m["unit"].rstrip("s") + "s", 1
        )
        groups[key].setdefault(m["metric_name"], item)
    results = []

    def record(key, name, value, unit, formula, inputs):
        ticker, year, period, currency, kind = key
        results.append(
            dict(
                ticker=ticker,
                fiscal_year=year,
                fiscal_period=period,
                currency=currency,
                document_type=kind,
                metric_name=name,
                value=str(value),
                unit=unit,
                formula=formula,
                inputs=[
                    dict(
                        ticker=x["ticker"],
                        metric=x["metric_name"],
                        year=x["fiscal_year"],
                        reported=str(x["metric_value"]),
                        unit=x["unit"],
                        source=x["source_chunk_id"],
                    )
                    for x in inputs
                ],
            )
        )

    for key, values in groups.items():
        ticker, year, period, currency, kind = key
        revenue = values.get("Revenue")
        for name, label in [
            ("Gross profit", "Gross margin"),
            ("Operating income", "Operating margin"),
            ("Net income", "Net margin"),
            ("R&D", "R&D / revenue"),
        ]:
            if (
                revenue
                and revenue["value"]
                and name in values
                and (revenue["unit"] == "reported")
                == (values[name]["unit"] == "reported")
            ):
                x = values[name]
                record(
                    key,
                    label,
                    100 * x["value"] / revenue["value"],
                    "%",
                    name + " / revenue × 100",
                    [x, revenue],
                )
        if (
            "Operating cash flow" in values
            and "Capital expenditure" in values
            and "Free cash flow" not in values
        ):
            a, b = values["Operating cash flow"], values["Capital expenditure"]
            if (a["unit"] == "reported") == (b["unit"] == "reported"):
                record(
                    key,
                    "Free cash flow",
                    a["value"] - abs(b["value"]),
                    currency,
                    "Operating cash flow − |capital expenditure|",
                    [a, b],
                )
        for name, x in values.items():
            record(
                key,
                name,
                x["value"],
                currency + ("/share" if name == "EPS" else ""),
                "Reported × unit scale",
                [x],
            )
            for k, others in groups.items():
                if k[2:] != key[2:] or name not in others:
                    continue
                peer = k[0] != ticker and k[1] == year
                years = year - k[1]
                if not peer and (k[0] != ticker or years <= 0):
                    continue
                if peer and currency == "$":
                    continue
                y = others[name]
                if (x["unit"] == "reported") != (y["unit"] == "reported"):
                    continue
                a, b = x["value"], y["value"]
                vs = f" vs {k[0]}" if peer else f" vs {k[1]}"
                if peer or years == 1:
                    record(
                        key,
                        name + " difference" + vs,
                        a - b,
                        currency + ("/share" if name == "EPS" else ""),
                        "A − B",
                        [x, y],
                    )
                    if b:
                        record(
                            key,
                            name + (" change" if peer else " YoY") + vs,
                            100 * (a - b) / abs(b),
                            "%",
                            "(A − B) / |B| × 100",
                            [x, y],
                        )
                if not peer and years > 1 and period == "FY" and a > 0 and b > 0:
                    record(
                        key,
                        name + " CAGR" + vs,
                        100 * ((a / b) ** (Decimal(1) / years) - 1),
                        "%",
                        "((A / B) ^ (1 / years) − 1) × 100",
                        [x, y],
                    )
    return results
