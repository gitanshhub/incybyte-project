import io, os, re, tempfile
from collections import Counter
from pathlib import Path
from bs4 import BeautifulSoup
import pymupdf as pdf


def clean(s):
    return re.sub(r"[ \t]+", " ", s.replace("\u00ad", "")).strip()


def section(s):
    return bool(
        len(s) < 140
        and (
            s.isupper()
            or re.match(
                r"(?i)^(item\s+\d|risk factors|business overview|management.s discussion|financial statements|revenue|operating expenses|research and development|cash flows?|balance sheets?|notes to|consolidated |part [IVX])",
                s,
            )
        )
    )


def make_table(grid, title, loc, page):
    grid = [[clean(str(x or "")) for x in row] for row in grid if any(row)]
    if len(grid) < 2:
        return None
    # Merge stacked period labels only before the first numerical data row.
    start = 1
    for i, row in enumerate(grid[:8]):
        if (
            i
            and row[0]
            and any(re.search(r"\d", v) for v in row[1:])
            and not any(re.search(r"\b(?:19|20)\d\d\b", v) for v in row[1:])
        ):
            break
        if any(re.search(r"\b(?:19|20)\d\d\b", v) for v in row[1:]):
            start = i + 1
        if i and any(
            re.fullmatch(r"[$(−-]?\d[\d,.]*\)?", v)
            and not re.fullmatch("20[0-9]{2}", v)
            for v in row
        ):
            break
    if start >= len(grid):
        return None
    headers = [
        " ".join(dict.fromkeys(r[i] for r in grid[:start] if i < len(r) and r[i]))
        for i in range(max(map(len, grid)))
    ]
    meta = title + " " + " ".join(headers)
    symbols = " ".join(" ".join(row) for row in grid[: start + 4])
    unit = re.search(r"(?i)thousands?|millions?|billions?", meta)
    text = meta + " " + symbols
    currencies = set(
        re.findall(r"\b(?:USD|EUR|GBP|AUD|CAD|INR|JPY|CNY|HKD|SGD|NZD)\b", text)
    )
    for symbol, code in [
        ("€", "EUR"),
        ("£", "GBP"),
        ("₹", "INR"),
        ("C$", "CAD"),
        ("A$", "AUD"),
        ("HK$", "HKD"),
        ("US$", "USD"),
    ]:
        if symbol in text:
            currencies.add(code)
    currency = next(iter(currencies)) if len(currencies) == 1 else None
    if not currencies and "$" in text:
        currency = "$"
    return dict(
        page_number=page,
        table_title=title,
        headers=headers,
        rows=grid[start:],
        currency=currency,
        units=unit[0].lower() if unit else None,
        structured_data={
            "grid": grid,
            "markdown": "\n".join(
                "| " + " | ".join(r) + " |"
                for r in [headers, ["---"] * len(headers), *grid[start:]]
            ),
        },
        source_coordinates=loc,
    )


def parse(data, suffix):
    pages, tables = [], []
    if suffix == ".pdf":
        with pdf.open(stream=data, filetype="pdf") as doc:
            if doc.needs_pass:
                raise ValueError("Encrypted PDF requires an unlocked copy")
            for p in doc:
                blocks = p.get_text("blocks", sort=True)
                if not blocks and os.getenv("OCR") == "true":
                    blocks = p.get_text(
                        "blocks", textpage=p.get_textpage_ocr(full=True), sort=True
                    )
                parts = [
                    (
                        b[4],
                        {
                            "box": list(b[:4]),
                            "width": p.rect.width,
                            "height": p.rect.height,
                        },
                    )
                    for b in blocks
                    if b[6] == 0
                ]
                raw = "\n".join(x for x, _ in parts)
                pages.append((p.number + 1, parts, raw))
                if os.getenv("PROFILE") != "advanced":
                    for table in p.find_tables().tables:
                        above = [
                            s for s, loc in parts if loc["box"][3] <= table.bbox[1]
                        ]
                        tables.append(
                            make_table(
                                table.extract(),
                                " ".join(above[-2:])[-300:],
                                {
                                    "box": list(table.bbox),
                                    "width": p.rect.width,
                                    "height": p.rect.height,
                                },
                                p.number + 1,
                            )
                        )
        if os.getenv("PROFILE") == "advanced":
            from docling.document_converter import DocumentConverter

            with tempfile.TemporaryDirectory() as directory:
                path = Path(directory) / "report.pdf"
                path.write_bytes(data)
                layout = DocumentConverter().convert(path).document
                for t in layout.tables:
                    df = t.export_to_dataframe(doc=layout).fillna("")
                    tables.append(
                        make_table(
                            [list(df.columns), *df.values.tolist()],
                            t.caption_text(layout),
                            {},
                            t.prov[0].page_no if t.prov else None,
                        )
                    )
    elif suffix == ".txt":
        raw = data.decode("utf8")
        pages.append((None, [(s, {}) for s in raw.splitlines()], raw))
    else:
        soup = BeautifulSoup(data, "lxml")
        for node in soup.select("script,style,noscript,head,[hidden]"):
            node.decompose()
        # Inline XBRL monetary units disambiguate dollar symbols on SEC reports.
        units = {}
        for node in soup.find_all(["xbrli:unit", "unit"], id=True):
            codes = set(re.findall(r"iso4217:([A-Z]{3})", node.get_text(" ")))
            if len(codes) == 1:
                units[node["id"]] = next(iter(codes))
        parts = []
        anchor = ""
        for n in soup.find_all(True):
            anchor = n.get("id") or n.get("name") or anchor
            loc = {"anchor": anchor}
            if n.name == "table":
                grid = []
                for tr in n.find_all("tr"):
                    if tr.find_parent("table") is not n:
                        continue
                    row = []
                    for cell in tr.find_all(["td", "th"], recursive=False):
                        value = cell.get_text(" ", strip=True)
                        span = str(cell.get("colspan", "1"))
                        width = (
                            min(64, int(span))
                            if span.isdigit() and len(span) < 4
                            else 1
                        )
                        row.extend(
                            [value] * max(width, 1)
                            if len(grid) < 5
                            and re.search(r"(?:19|20)\d\d|ended", value, re.I)
                            else [value] + [""] * (width - 1)
                        )
                    if row:
                        grid.append(row)
                title = (
                    n.caption.get_text(" ", strip=True)
                    if n.caption
                    else " ".join(x for x, _ in parts[-2:])[-300:]
                )
                table = make_table(grid, title, loc, None)
                codes = {
                    units[tag["unitref"]]
                    for tag in n.find_all(attrs={"unitref": True})
                    if tag["unitref"] in units
                }
                if table and len(codes) == 1 and table["currency"] in (None, "$"):
                    table["currency"] = next(iter(codes))
                tables.append(table)
                parts.extend(
                    (" | ".join(r), dict(loc, table=bool(tables[-1]))) for r in grid
                )
            elif (
                not n.find_parent("table")
                and n.name
                in ["h1", "h2", "h3", "h4", "p", "li", "div", "pre", "section"]
                and not n.find(["div", "p", "table", "li", "section"])
            ):
                parts.append(
                    (
                        n.get_text(" ", strip=True),
                        dict(
                            loc,
                            heading=n.name.startswith("h"),
                            level=int(n.name[1]) if n.name.startswith("h") else None,
                        ),
                    )
                )
        if not parts:
            parts = [(s, {}) for s in soup.stripped_strings]
        pages.append((None, parts, "\n".join(s for s, _ in parts)))
    repeated = Counter(
        clean(s)
        for _, parts, _ in pages
        for s, _ in parts[:1] + parts[-1:]
        if len(s) < 100
    )
    output = []
    heading = "Overview"
    hierarchy = {}
    for number, parts, raw in pages:
        kept = []
        for i, (s, loc) in enumerate(parts):
            s = clean(s)
            if not s:
                continue
            if (
                len(pages) > 3
                and i in (0, len(parts) - 1)
                and repeated[s] > len(pages) * 0.65
                and not re.search(r"[$%()]|\d[,\d]+", s)
            ):
                continue
            if loc.get("heading") or section(s.splitlines()[0]):
                label = s.splitlines()[0][:180]
                level = loc.get("level") or (
                    1 if re.match(r"(?i)^(item |part )", label) else 2
                )
                hierarchy = {k: v for k, v in hierarchy.items() if k < level}
                hierarchy[level] = label
                heading = " › ".join(hierarchy.values())
            kept.append(dict(text=s, section=heading, location=loc))
        output.append(
            dict(
                page_number=number,
                raw_text=raw,
                cleaned_text="\n".join(x["text"] for x in kept),
                metadata={"blocks": kept},
            )
        )
    if not any(p["cleaned_text"] for p in output):
        raise ValueError("No readable text. Enable OCR for scanned PDFs.")
    if suffix in (".htm", ".html"):
        facts = {}
        for node in soup.find_all(attrs={"name": True}):
            field = node["name"].split(":")[-1].lower()
            if field in ("documentfiscalyearfocus", "documentfiscalperiodfocus"):
                facts[field] = node.get_text(strip=True)
        output[0]["metadata"]["fiscal"] = facts
    return output, [t for t in tables if t]
