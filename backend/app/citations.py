from sqlalchemy import select
from .db import engine, access
from .models import (
    document_chunks as K,
    documents as D,
    document_pages as P,
    extracted_tables as T,
)
from .indexing import table_header, cell_text


def original(c, x):
    tid = x["metadata"]["table"]
    if tid:
        table = (
            c.execute(
                select(T).where(T.c.document_id == x["document_id"], T.c.id == tid)
            )
            .mappings()
            .first()
        )
        if not table:
            return False
        text = x["source_text"]
        header = table_header(table)
        if text.startswith(header + "\n"):
            return text[len(header) + 1 :] in "\n".join(
                " | ".join(row) for row in table["rows"]
            )
        return any(
            cell_text(
                table,
                table["headers"][i] if i < len(table["headers"]) else "",
                row[0],
                v,
            )
            == text
            for row in table["rows"]
            for i, v in enumerate(row[1:], 1)
        )
    page = c.scalar(
        select(P.c.cleaned_text).where(
            P.c.document_id == x["document_id"], P.c.page_number == x["page_start"]
        )
    )
    return page and " ".join(x["source_text"].split()) in " ".join(page.split())


def citations(uid, evidence):
    sources = []
    with engine.connect() as c:
        for x in evidence:
            content = c.scalar(
                select(K.c.content)
                .join(D, D.c.id == K.c.document_id)
                .where(
                    K.c.id == x["id"], K.c.document_id == x["document_id"], access(uid)
                )
            )
            if not content or x["source_text"] not in content or not original(c, x):
                raise ValueError("Evidence changed during generation")
            sources.append(
                dict(
                    number=x["number"],
                    document_id=x["document_id"],
                    chunk_id=x["id"],
                    document_title=x["original_filename"],
                    company=x["company_name"],
                    page_number=x["page_start"],
                    section_heading=x["section_heading"],
                    source_text=x["source_text"],
                    source_url=x["source_url"],
                    source_coordinates=x["metadata"]["location"],
                    similarity=x.get("similarity"),
                )
            )
    return sources
