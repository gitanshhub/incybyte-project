import io, json, csv
from datetime import date
from html import escape
from fastapi import APIRouter, Depends, Response, HTTPException
from sqlalchemy import select
from .research import (
    Body,
    Field,
    Literal,
    identity,
    engine,
    owned,
    one,
    rows,
    add,
    document,
    V,
    M,
    A,
    S,
)
from .library import file

router = APIRouter()


class Title(Body):
    title: str = Field(min_length=1, max_length=150)


@router.get("/conversations")
def history(q: str = "", uid=Depends(identity)):
    with engine.connect() as c:
        return rows(
            c,
            select(V)
            .where(V.c.user_id == uid, V.c.title.ilike("%" + q + "%"))
            .order_by(V.c.updated_at.desc()),
        )


@router.post("/conversations")
def create(b: Title, uid=Depends(identity)):
    with engine.begin() as c:
        return add(
            c,
            V,
            user_id=uid,
            title=b.title,
            selected_documents=[],
            selected_companies=[],
        )


@router.get("/conversations/{id}")
def conversation(id: str, uid=Depends(identity)):
    with engine.connect() as c:
        v = owned(c, V, id, uid)
        v["messages"] = rows(
            c,
            select(M)
            .where(M.c.conversation_id == id)
            .order_by(M.c.created_at, M.c.role.desc()),
        )
        return v


@router.patch("/conversations/{id}")
def rename(id: str, b: Title, uid=Depends(identity)):
    with engine.begin() as c:
        return one(
            c,
            V.update()
            .where(V.c.id == id, V.c.user_id == uid)
            .values(title=b.title)
            .returning(V),
        )


@router.delete("/conversations/{id}")
def delete(id: str, uid=Depends(identity)):
    with engine.begin() as c:
        c.execute(V.delete().where(V.c.id == id, V.c.user_id == uid))
    return {"ok": True}


def message(c, id, uid):
    return one(c, select(M).join(V).where(M.c.id == id, V.c.user_id == uid))


@router.post("/messages/{id}/feedback")
def feedback(id: str, rating: Literal["up", "down"], uid=Depends(identity)):
    with engine.begin() as c:
        message(c, id, uid)
        c.execute(M.update().where(M.c.id == id).values(feedback=rating))
    return {"ok": True}


@router.get("/citations/{id}")
def citation(id: str, uid=Depends(identity)):
    with engine.connect() as c:
        s = one(c, select(A).join(M).join(V).where(A.c.id == id, V.c.user_id == uid))
        document(c, s["document_id"], uid)
        return {
            **s,
            "document_title": document(c, s["document_id"], uid)["original_filename"],
        }


@router.get("/citations/{id}/source")
def source(id: str, uid=Depends(identity)):
    return file(citation(id, uid)["document_id"], uid)


class Save(Body):
    message_id: str | None = None
    citation_id: str | None = None
    collection: str = "Reading list"
    notes: str = ""


@router.get("/saved")
def saved(uid=Depends(identity)):
    with engine.connect() as c:
        return rows(
            c,
            select(S, M.c.content, M.c.conversation_id, A.c.source_text)
            .outerjoin(M, S.c.message_id == M.c.id)
            .outerjoin(A, S.c.citation_id == A.c.id)
            .where(S.c.user_id == uid)
            .order_by(S.c.created_at.desc()),
        )


@router.post("/saved")
def save(b: Save, uid=Depends(identity)):
    with engine.begin() as c:
        if b.message_id:
            message(c, b.message_id, uid)
        if b.citation_id:
            citation(b.citation_id, uid)
        return add(c, S, user_id=uid, **b.model_dump())


@router.patch("/saved/{id}")
def change(id: str, b: Save, uid=Depends(identity)):
    with engine.begin() as c:
        return one(
            c,
            S.update()
            .where(S.c.id == id, S.c.user_id == uid)
            .values(notes=b.notes, collection=b.collection)
            .returning(S),
        )


@router.delete("/saved/{id}")
def unsave(id: str, uid=Depends(identity)):
    with engine.begin() as c:
        c.execute(S.delete().where(S.c.id == id, S.c.user_id == uid))
    return {"ok": True}


def csvfile(items):
    out = io.StringIO()
    writer = csv.writer(out)
    keys = list(dict.fromkeys(k for r in items for k in r))
    writer.writerow(keys)
    for r in items:
        cells = [str(r.get(k, "")) for k in keys]
        writer.writerow(
            [
                "'" + s if s.lstrip().startswith(("=", "+", "@", "-")) else s
                for s in cells
            ]
        )
    return Response(out.getvalue(), media_type="text/csv")


class Export(Body):
    conversation_id: str | None = None
    format: Literal["md", "pdf", "csv"] = "md"
    title: str = "Financial comparison"
    records: list[dict] = []


@router.post("/research/export")
def export(b: Export, uid=Depends(identity)):
    lines = ["# " + b.title, str(date.today())]
    charts = []
    if b.conversation_id:
        v = conversation(b.conversation_id, uid)
        lines[0] = "# " + v["title"]
        for m in v["messages"]:
            lines += ["## " + m["role"].title(), m["content"]]
            s = m["structured_response"]
            lines.extend(s.get("key_findings", []))
            b.records.extend(s.get("comparison_tables", []))
            for m in s.get("financial_metrics", []):
                b.records.append(
                    {
                        k: m[k]
                        for k in (
                            "ticker",
                            "metric_name",
                            "metric_value",
                            "currency",
                            "unit",
                            "fiscal_year",
                            "fiscal_period",
                            "source_ids",
                            "original_filename",
                        )
                    }
                )
            charts.extend(s.get("charts", []))
            for a in s.get("citations", []):
                lines.append(
                    f"[{a['number']}] {a['document_title']} · {a['page_number'] or a['section_heading']} {a.get('source_url') or ''}\n{a['source_text']}"
                )
    if b.format == "csv":
        return csvfile(b.records)
    for r in b.records:
        lines.append(" · ".join(f"{k} {v}" for k, v in r.items()))
    if b.format == "md":
        return Response("\n\n".join(lines), media_type="text/markdown")
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.graphics.shapes import Drawing, String
    from reportlab.graphics.charts.barcharts import VerticalBarChart

    out = io.BytesIO()
    styles = getSampleStyleSheet()
    story = []
    for line in lines:
        story.extend(
            [
                Paragraph(
                    escape(line.lstrip("# ")),
                    styles["Heading2" if line.startswith("#") else "BodyText"],
                ),
                Spacer(1, 8),
            ]
        )
    for chart in charts:
        drawing = Drawing(420, 180)
        bars = VerticalBarChart()
        bars.x = 55
        bars.y = 35
        bars.width = 335
        bars.height = 110
        bars.data = [[float(v) for v in chart["series"]]]
        bars.categoryAxis.categoryNames = chart["labels"]
        bars.categoryAxis.labels.fontSize = 6
        drawing.add(String(20, 160, chart["title"] + " " + chart["units"]))
        drawing.add(bars)
        story.append(drawing)
    SimpleDocTemplate(out).build(story)
    return Response(out.getvalue(), media_type="application/pdf")
