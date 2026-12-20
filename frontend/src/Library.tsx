import {
  useParams,
  useNavigate,
  Link,
  useSearchParams,
} from "react-router-dom";
import {
  useUI,
  act,
  api,
  useData,
  useState,
  Button,
  Pick,
  Modal,
  Grid,
  Status,
  Empty,
  types,
  download,
} from "./shared";
import { FileText, Grid2X2, List, Download } from "lucide-react";
import { lazy, Suspense } from "react";
const Evidence = lazy(() => import("./Viewer"));
function Upload({ close }: any) {
  const [files, set] = useState<File[]>([]),
    [progress, update] = useState<any>({}),
    [busy, run] = useState(false);
  return (
    <Modal title="Upload reports" close={close}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          if (!data.get("publication_date")) data.delete("publication_date");
          run(true);
          for (const [i, f] of files.entries()) {
            data.set("file", f);
            const r = await act(
              () =>
                api.post("/documents/upload", data, {
                  onUploadProgress: (p) =>
                    update((x: any) => ({
                      ...x,
                      [i]: Math.round((p.progress || 0) * 100),
                    })),
                }),
              "Queued " + f.name,
            );
            update((x: any) => ({ ...x, [i]: r ? r.data.id : "Failed" }));
          }
          run(false);
        }}
      >
        <div
          className="drop"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            set(Array.from(e.dataTransfer.files));
          }}
        >
          Drop PDF, HTML or TXT files here
          <input
            type="file"
            multiple
            accept=".pdf,.txt,.html,.htm"
            onChange={(e) => set(Array.from(e.target.files || []))}
          />
        </div>
        <div className="split">
          {[
            "Company name",
            "Ticker",
            "Fiscal year",
            "Fiscal period",
            "Publication date",
          ].map((x) => (
            <label key={x}>
              {x}
              <input
                name={x.toLowerCase().replace(" ", "_")}
                required={x !== "Publication date"}
                type={
                  x === "Fiscal year"
                    ? "number"
                    : x === "Publication date"
                      ? "date"
                      : "text"
                }
                defaultValue={x === "Fiscal period" ? "FY" : undefined}
              />
            </label>
          ))}
          <label>
            Document type
            <select name="document_type">
              {types.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        </div>
        {files.map((f, i) => (
          <div key={i}>
            {f.name}{" "}
            {typeof progress[i] === "string" ? (
              progress[i] === "Failed" ? (
                "Failed"
              ) : (
                <Progress id={progress[i]} />
              )
            ) : (
              <progress max="100" value={progress[i] || 0} />
            )}
          </div>
        ))}
        <Button disabled={busy || !files.length}>
          Upload {files.length} private reports
        </Button>
      </form>
    </Modal>
  );
}
function SEC({ close }: any) {
  const [q, set] = useState(""),
    [lookup, find] = useState(""),
    [co, pick] = useState<any>(),
    [kind, type] = useState("10-K"),
    [year, fy] = useState(""),
    [jobs, track] = useState<string[]>([]);
  const matches = useData(
      lookup ? "/companies/search?q=" + encodeURIComponent(lookup) : "",
    ),
    reports = useData(
      co
        ? "/companies/" +
            co.cik +
            "/filings?kind=" +
            kind +
            (year ? "&year=" + year : "")
        : "",
    );
  return (
    <Modal title="Import a public SEC filing" close={close}>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          find(q);
        }}
      >
        <input
          className="flex-1"
          value={q}
          onChange={(e) => set(e.target.value)}
          placeholder="Ticker or company"
        />
        <Button>Search SEC</Button>
      </form>
      <div className="flex flex-wrap gap-2">
        {[
          "AAPL",
          "MSFT",
          "NVDA",
          "AMZN",
          "GOOGL",
          "META",
          "TSLA",
          "NFLX",
          "ADBE",
          "INTC",
        ].map((t) => (
          <button
            key={t}
            onClick={() => {
              find(t);
              set(t);
            }}
          >
            {t}
          </button>
        ))}
      </div>
      {matches.isError && (
        <p>SEC lookup unavailable. Check SEC_USER_AGENT and connectivity.</p>
      )}
      {matches.data?.map((x: any) => (
        <button key={x.ticker} onClick={() => pick(x)}>
          {x.ticker} · {x.company_name}
        </button>
      ))}
      {co && (
        <>
          <h3>{co.company_name}</h3>
          <Pick
            label="Filing"
            items={types.slice(0, 2)}
            value={kind}
            onChange={type}
          />
          <label>
            Report year
            <input
              type="number"
              value={year}
              onChange={(e) => fy(e.target.value)}
            />
          </label>
          <Status query={reports} />
          {reports.data?.map((x: any) => (
            <div className="row" key={x.source_url}>
              {x.document_type} · {x.report_date}
              <button
                onClick={async () => {
                  const r = await act(
                    () =>
                      api.post("/documents/import", {
                        ticker: co.ticker,
                        url: x.source_url,
                        year: x.fiscal_year,
                      }),
                    "Import queued",
                  );
                  if (r) track([...jobs, r.data.id]);
                }}
              >
                Import
              </button>
            </div>
          ))}
        </>
      )}
      {jobs.map((id) => (
        <Progress key={id} id={id} />
      ))}
    </Modal>
  );
}
function Progress({ id }: any) {
  const job = useData("/documents/" + id + "/status", 3000).data;
  return (
    job && (
      <div>
        <small>
          {job.status} ·{" "}
          {job.current_stage !== job.status ? job.current_stage + " · " : null}{" "}
          {job.progress}% {job.error_message}
        </small>
        <progress max="100" value={job.progress} />
      </div>
    )
  );
}
function Detail({ id }: any) {
  const [tab, set] = useState("Preview"),
    [edit, show] = useState(false),
    [remove, confirm] = useState(false);
  const doc = useData("/documents/" + id, 5000),
    d = doc.data,
    me = useData("/auth/me"),
    navigate = useNavigate(),
    path = "/documents/" + id;
  const content = useData(
    tab === "Preview" ? "" : path + "/" + tab.toLowerCase(),
  );
  if (!d) return <Status query={doc} />;
  const action = (s: string) =>
    act(() => api.post(path + "/" + s), "Request accepted");
  return (
    <div className="stack">
      <Link to="/library">← Document Library</Link>
      <h1>{d.original_filename}</h1>
      <p>
        {d.company_name} · {d.document_type} · {d.fiscal_year} {d.fiscal_period}{" "}
        · {d.visibility}
      </p>
      <Progress id={id} />
      <div className="row">
        <button onClick={() => download(path + "/file", d.original_filename)}>
          <Download />
          Download
        </button>
        {me.data?.id === d.user_id && (
          <>
            {d.visibility === "private" && (
              <button onClick={() => show(true)}>Edit metadata</button>
            )}
            {d.processing_status === "Queued" ? (
              <button onClick={() => action("cancel")}>Cancel queue</button>
            ) : (
              <button
                onClick={() =>
                  action(d.processing_status === "Failed" ? "retry" : "reindex")
                }
              >
                {d.processing_status === "Failed" ? "Retry" : "Reindex"}
              </button>
            )}
            <button onClick={() => confirm(true)}>Delete</button>
          </>
        )}
      </div>
      {remove && (
        <Modal title="Delete report and indexes?" close={() => confirm(false)}>
          <Button
            onClick={async () => {
              if (await act(() => api.delete(path), "Deleted"))
                navigate("/library");
            }}
          >
            Delete permanently
          </Button>
        </Modal>
      )}
      {edit && (
        <Modal title="Edit and reindex" close={() => show(false)}>
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const b: any = Object.fromEntries(new FormData(e.currentTarget));
              if (!b.publication_date) b.publication_date = null;
              if (await act(() => api.patch(path, b))) show(false);
            }}
          >
            {[
              "document_type",
              "fiscal_year",
              "fiscal_period",
              "publication_date",
            ].map((k) => (
              <label key={k}>
                {k}
                <input
                  name={k}
                  defaultValue={d[k]}
                  type={k === "publication_date" ? "date" : "text"}
                />
              </label>
            ))}
            <Button>Save changes</Button>
          </form>
        </Modal>
      )}
      <div className="tabs">
        {["Preview", "Pages", "Tables", "Chunks", "Status"].map((x) => (
          <button
            className={tab === x ? "active" : ""}
            key={x}
            onClick={() => set(x)}
          >
            {x}
          </button>
        ))}
      </div>
      {tab === "Preview" ? (
        <Suspense>
          <Evidence
            source={{ document_id: id, document_title: d.original_filename }}
          />
        </Suspense>
      ) : (
        <>
          <Status query={content} />
          {tab === "Tables" ? (
            content.data?.map((t: any) => (
              <div className="card" key={t.id}>
                <h3>{t.table_title}</h3>
                <Grid
                  items={t.rows.map((r: string[]) =>
                    Object.fromEntries(
                      r.map((v, i) => [i + " " + (t.headers[i] || ""), v]),
                    ),
                  )}
                />
              </div>
            ))
          ) : (
            <pre>{JSON.stringify(content.data, null, 2)}</pre>
          )}
        </>
      )}
    </div>
  );
}
export default function LibraryPage({ modal }: any) {
  const { id } = useParams(),
    ui = useUI(),
    [params] = useSearchParams(),
    [q, set] = useState(params.get("q") || ""),
    [page, to] = useState(1),
    [grid, view] = useState(false),
    [filters, change] = useState<any>({});
  const companies = useData("/companies"),
    query = useData(
      !id && !modal
        ? "/documents?" +
            new URLSearchParams({
              q,
              page: String(page),
              limit: "12",
              ...filters,
            })
        : "",
      5000,
    );
  const close = () => ui.set({ modal: "" });
  if (modal)
    return modal === "sec" ? <SEC close={close} /> : <Upload close={close} />;
  if (id) return <Detail id={id} />;
  const items = query.data?.items || [];
  return (
    <div className="stack">
      <div className="row">
        <h1>Documents</h1>
        <button onClick={() => ui.set({ modal: "sec" })}>
          Import from SEC
        </button>
        <button aria-label="Change view" onClick={() => view(!grid)}>
          {grid ? <List /> : <Grid2X2 />}
        </button>
      </div>
      <input
        placeholder="Search by report, company or ticker"
        value={q}
        onChange={(e) => {
          set(e.target.value);
          to(1);
        }}
      />
      <div className="filters">
        {Object.entries({
          company_id:
            companies.data?.map((c: any) => ({ id: c.id, label: c.ticker })) ||
            [],
          kind: types,
          status: [
            "Queued",
            "Parsing",
            "Extracting tables",
            "Chunking",
            "Generating embeddings",
            "Indexing",
            "Completed",
            "Failed",
            "Cancelled",
          ],
          sort: ["newest", "oldest", "year", "name"],
        }).map(([k, values]) => (
          <Pick
            key={k}
            label={k.replace("_id", "")}
            items={values}
            value={filters[k] || ""}
            onChange={(v: string) => {
              change({ ...filters, [k]: v });
              to(1);
            }}
          />
        ))}
        <label>
          Fiscal year
          <input
            type="number"
            onChange={(e) => {
              const f = { ...filters };
              if (e.target.value) f.year = e.target.value;
              else delete f.year;
              change(f);
              to(1);
            }}
          />
        </label>
      </div>
      <Status query={query} />
      {grid ? (
        <div className="cards">
          {items.map((d: any) => (
            <Link to={"/library/" + d.id} key={d.id} className="card stack">
              <FileText />
              {d.original_filename}
              <small>
                {d.ticker} · {d.fiscal_year} · {d.document_type}
              </small>
              <Progress id={d.id} />
            </Link>
          ))}
        </div>
      ) : (
        <Grid
          items={items.map((d: any) => ({
            Report: <Link to={"/library/" + d.id}>{d.original_filename}</Link>,
            Company: d.ticker,
            Year: d.fiscal_year,
            Type: d.document_type,
            Status: d.processing_status,
          }))}
        />
      )}
      <div className="row">
        <button disabled={page === 1} onClick={() => to(page - 1)}>
          Previous
        </button>
        Page {page} · {query.data?.total ?? "—"} reports
        <button
          disabled={page * 12 >= query.data?.total}
          onClick={() => to(page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}
