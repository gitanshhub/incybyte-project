import { Document, Page, pdfjs } from "react-pdf";
import { useEffect } from "react";
import { api, useData, useState, act, download, Status } from "./shared";
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();
export default function Viewer({ source: s }: any) {
  const path = "/documents/" + s.document_id,
    doc = useData(path),
    pdf = doc.data?.filename.endsWith(".pdf"),
    pages = useData(!pdf && doc.data ? path + "/pages" : "");
  const [page, set] = useState(s.page_number || 1),
    [total, count] = useState(1);
  const loc = s.source_coordinates || {},
    url = "/api/v1" + path + "/file";
  useEffect(() => {
    set(s.page_number || 1);
  }, [s]);
  useEffect(() => {
    document.getElementById("source-hit")?.scrollIntoView({ block: "nearest" });
  }, [pages.data, s]);
  const link = s.source_url || doc.data?.source_url;
  const original = link
    ? link + (loc.anchor ? "#" + encodeURIComponent(loc.anchor) : "")
    : url + (pdf ? "#page=" + page : "");
  return (
    <div className="stack">
      <strong>{s.document_title}</strong>
      <Status query={doc} />
      <small>
        {s.company} {s.section_heading}{" "}
        {s.similarity != null ? " · cosine " + s.similarity.toFixed(3) : ""}
      </small>
      <div className="row">
        <a href={original} target="_blank" rel="noreferrer">
          Open original ↗
        </a>
        <button onClick={() => download(path + "/file", s.document_title)}>
          Download
        </button>
      </div>
      {pdf ? (
        <>
          <div className="row">
            <button disabled={page <= 1} onClick={() => set(page - 1)}>
              ←
            </button>
            {page} / {total}
            <button disabled={page >= total} onClick={() => set(page + 1)}>
              →
            </button>
          </div>
          <div className="scroll">
            <Document file={url} onLoadSuccess={(x) => count(x.numPages)}>
              <div className="pdf">
                <Page
                  pageNumber={page}
                  width={Math.min(720, Math.max(310, innerWidth * 0.38))}
                  renderTextLayer={false}
                  renderAnnotationLayer={false}
                />
                {loc.box && page === s.page_number && (
                  <div
                    className="highlight"
                    style={{
                      left: (100 * loc.box[0]) / loc.width + "%",
                      top: (100 * loc.box[1]) / loc.height + "%",
                      width:
                        (100 * (loc.box[2] - loc.box[0])) / loc.width + "%",
                      height:
                        (100 * (loc.box[3] - loc.box[1])) / loc.height + "%",
                    }}
                  />
                )}
              </div>
            </Document>
          </div>
        </>
      ) : (
        <div className="scroll max-h-96">
          {pages.data?.flatMap((p: any) =>
            p.metadata.blocks.map((b: any, i: number) => {
              const hit =
                (loc.anchor && b.location.anchor === loc.anchor) ||
                s.source_text?.includes(b.text) ||
                (s.source_text && b.text.includes(s.source_text.slice(0, 80)));
              return (
                <p
                  className={hit ? "active" : ""}
                  id={hit ? "source-hit" : undefined}
                  key={i}
                >
                  {b.text}
                </p>
              );
            }),
          )}
        </div>
      )}
      {s.source_text && (
        <blockquote className="card">{s.source_text}</blockquote>
      )}
      {s.id && (
        <button
          onClick={() =>
            act(
              () =>
                api.post("/saved", {
                  citation_id: s.id,
                  message_id: s.message_id,
                }),
              "Citation bookmarked",
            )
          }
        >
          Bookmark citation
        </button>
      )}
    </div>
  );
}
