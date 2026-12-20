import re, os, json, hashlib, threading
from functools import lru_cache
from typing import Protocol
import numpy as np
from .db import cache
from .models import dimension

model = os.getenv("EMBED_MODEL", "BAAI/bge-small-en-v1.5")
version = os.getenv("MODEL_VERSION", "1")
batch = int(os.getenv("BATCH", 8))
device = os.getenv("DEVICE", "cpu")
ttl = int(os.getenv("CACHE_TTL", 900))
inference = threading.BoundedSemaphore(int(os.getenv("CONCURRENCY", "1")))


class Provider(Protocol):
    def encode(self, texts: list[str], query: bool = False) -> list: ...
class SentenceProvider:
    def __init__(self):
        from sentence_transformers import SentenceTransformer

        self.net = SentenceTransformer(model, device=device)
        if self.net.get_sentence_embedding_dimension() != dimension:
            raise ValueError(
                "Embedding dimension mismatch. Migrate the vector column first."
            )
        self.tokenizer = self.net.tokenizer
        self.limit = self.net.max_seq_length - 4

    def encode(self, texts, query=False):
        prefix = (
            "Represent this sentence for searching relevant passages: "
            if query and "bge-small-en" in model
            else ""
        )
        values = [prefix + x for x in texts]
        keys = [
            "vec:"
            + hashlib.sha256(
                json.dumps([model, version, dimension, x]).encode()
            ).hexdigest()
            for x in values
        ]
        out = [json.loads(x) if x else None for x in cache.mget(keys)] if keys else []
        missing = [i for i, v in enumerate(out) if v is None]
        if missing:
            with inference:
                vectors = self.net.encode(
                    [values[i] for i in missing],
                    batch_size=batch,
                    normalize_embeddings=True,
                    show_progress_bar=False,
                )
            pipe = cache.pipeline()
            for i, v in zip(missing, vectors):
                out[i] = v.tolist()
                pipe.setex(keys[i], ttl, json.dumps(out[i]))
            pipe.execute()
        return out


lock = threading.Lock()


@lru_cache
def instance():
    return SentenceProvider()


def provider():
    with lock:
        return instance()


def embedding_text(x):
    net = provider()
    prefix = x["metadata"]["prefix"] + " " + x["section_heading"]
    tokens = net.tokenizer.encode(prefix, add_special_tokens=False)
    available = max(0, net.limit - x["token_count"] - 2)
    return net.tokenizer.decode(tokens[:available]) + " " + x["content"]


def terms(s):
    return re.findall(
        r"[a-z]+(?:&[a-z]+)?|[-(]?[$€£]?\d[\d,]*(?:\.\d+)?%?\)?", s.lower()
    )


def chunks(doc, pages, tables, opt):
    net = provider()

    def count(s):
        return len(net.tokenizer.encode(s, add_special_tokens=False, verbose=False))

    prefix = f"{doc['ticker']} {doc['company_name']} {doc['document_type']} {doc['fiscal_year']} {doc['fiscal_period']}"
    size = min(opt.size, net.limit - min(count(prefix), 64))
    if size < 16 or opt.overlap >= size:
        raise ValueError("Reduce overlap or change embedding model")

    def windows(text, n):
        offsets = net.tokenizer(
            text, return_offsets_mapping=True, add_special_tokens=False, verbose=False
        )["offset_mapping"]
        for start in range(0, len(offsets), max(1, n - min(opt.overlap, n // 2))):
            end = min(start + n, len(offsets))
            yield text[offsets[start][0] : offsets[end - 1][1]]
            if end == len(offsets):
                break

    result = []

    def emit(s, kind, page, title, loc, parent=None, table=None):
        result.append(
            dict(
                chunk_index=len(result),
                content=s,
                token_count=count(s),
                section_heading=title,
                page_start=page,
                page_end=page,
                chunk_type=kind,
                chunking_strategy=opt.strategy,
                metadata={"location": loc, "table": table, "prefix": prefix},
                terms=terms(prefix + " " + title + " " + s),
                parent=parent,
            )
        )

    for page in pages:
        blocks = page["metadata"]["blocks"]
        groups = []
        for b in blocks:
            if opt.strategy == "table" and b["location"].get("table") and tables:
                continue
            same = groups and groups[-1]["section"] == b["section"]
            if (
                same
                and count(groups[-1]["text"]) < size * 3
                and opt.strategy not in ("recursive", "table")
            ):
                loc = groups[-1]["location"]
                other = b["location"]
                if loc.get("box") and other.get("box"):
                    loc = {
                        **loc,
                        "box": [
                            f(a, b)
                            for f, a, b in zip(
                                (min, min, max, max), loc["box"], other["box"]
                            )
                        ],
                    }
                elif loc.get("anchor") != other.get("anchor"):
                    groups.append(dict(b))
                    continue
                groups[-1]["text"] += "\n" + b["text"]
                groups[-1]["location"] = loc
            else:
                groups.append(dict(b))
        for b in groups:
            text = b["text"]
            args = page["page_number"], b["section"], b["location"]
            if opt.strategy == "parent":
                for parent in windows(text, size * 2):
                    index = len(result)
                    emit(parent, "parent", *args)
                    for child in windows(parent, max(16, size // 2)):
                        emit(child, "text", *args, parent=index)
                continue
            if opt.strategy == "fixed":
                for s in windows(text, size):
                    emit(s, "text", *args)
                continue
            sentences = [s for s in re.split(r"(?<=[.!?])\s+|\n+", text) if s]
            vectors = net.encode(sentences) if opt.strategy == "semantic" else None
            buf = ""
            for i, s in enumerate(sentences):
                shift = (
                    vectors is not None
                    and i
                    and count(buf) >= opt.minimum
                    and np.dot(vectors[i - 1], vectors[i]) < 0.62
                )
                if buf and (shift or count(buf + " " + s) > size):
                    emit(buf, "text", *args)
                    buf = ""
                pieces = list(windows(s, size))
                for part in pieces[:-1]:
                    emit(part, "text", *args)
                if pieces:
                    buf = (buf + " " + pieces[-1]).strip()
            if buf:
                emit(buf, "text", *args)
    for t in tables:
        title = t["table_title"] or "Financial statement"
        header = table_header(t)
        group = header
        for row in t["rows"]:
            line = " | ".join(row)
            if count(header + "\n" + line) > size:
                if group != header:
                    emit(
                        group,
                        "table",
                        t["page_number"],
                        title,
                        t["source_coordinates"],
                        table=t["id"],
                    )
                group = header
                for i, value in enumerate(row[1:], 1):
                    if not value:
                        continue
                    label = t["headers"][i] if i < len(t["headers"]) else ""
                    cell = cell_text(t, label, row[0], value)
                    if count(cell) <= size:
                        emit(
                            cell,
                            "table",
                            t["page_number"],
                            title,
                            t["source_coordinates"],
                            table=t["id"],
                        )
                continue
            if (
                opt.strategy == "table" or count(group + "\n" + line) > size
            ) and group != header:
                emit(
                    group,
                    "table",
                    t["page_number"],
                    title,
                    t["source_coordinates"],
                    table=t["id"],
                )
                group = header
            group += "\n" + line
        if group != header:
            emit(
                group,
                "table",
                t["page_number"],
                title,
                t["source_coordinates"],
                table=t["id"],
            )
    return result


def table_header(t):
    return (
        f"{t['table_title'][-100:]} {t['currency'] or ''} {t['units'] or ''}\n"
        + " | ".join(t["headers"])
    )


def cell_text(t, label, name, value):
    return f"{t['currency'] or ''} {t['units'] or ''}\n{label} | {name} | {value}"
