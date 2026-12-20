import { Link } from "react-router-dom";
import {
  act,
  api,
  Button,
  Grid,
  Pick,
  Modal,
  Status,
  Empty,
  useData,
  useState,
  modes,
  strategies,
  download,
} from "./shared";
import { Scope, Result } from "./Research";
import Viewer from "./Viewer";

function Controls({ value, set, fields }: any) {
  const lists: any = {
    mode: modes,
    strategy: strategies,
    theme: ["light", "dark"],
  };
  const labels: any = {
    rrf: "RRF constant",
    weight: "Vector weight",
    size: "Chunk tokens",
    minimum: "Semantic minimum",
    context: "Context window",
    final: "Final chunks",
    output: "Output tokens",
    candidates: "Top K",
    threshold: "Cosine threshold",
    parent: "Expand parents",
    exact: "Exact vectors",
    rewrite: "Query rewrite",
  };
  return (
    <div className="filters">
      {fields.split(" ").map((key: string) => {
        const v = value[key],
          change = (x: any) => set({ ...value, [key]: x });
        return (
          <label key={key}>
            {labels[key] || key}
            {lists[key] ? (
              <select value={v} onChange={(e) => change(e.target.value)}>
                {lists[key].map((x: string) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            ) : typeof v === "boolean" ? (
              <input
                type="checkbox"
                checked={v}
                onChange={(e) => change(e.target.checked)}
              />
            ) : (
              <input
                required
                type={typeof v === "number" ? "number" : "text"}
                step="any"
                value={v}
                onChange={(e) =>
                  change(
                    typeof v === "number"
                      ? Number(e.target.value)
                      : e.target.value,
                  )
                }
              />
            )}
          </label>
        );
      })}
    </div>
  );
}
const retrieval =
  "mode candidates final rrf weight threshold rerank parent exact rewrite";
function Settings({ defaults }: any) {
  const [value, set] = useState(defaults),
    me = useData("/auth/me"),
    sys = useData("/system/models");
  return (
    <div className="stack">
      <form
        className="card stack"
        onSubmit={(e) => {
          e.preventDefault();
          const body = Object.fromEntries(new FormData(e.currentTarget));
          if (!body.password) delete body.password;
          if (body.email === me.data.email) delete body.email;
          act(() => api.patch("/auth/me", body));
        }}
      >
        <h2>Profile</h2>
        <div className="filters">
          {["name", "email", "current_password", "password"].map((x) => (
            <label key={x}>
              {x === "password" ? "New password" : x.replace("_", " ")}
              <input
                type={
                  x.includes("password")
                    ? "password"
                    : x === "email"
                      ? "email"
                      : "text"
                }
                defaultValue={me.data?.[x]}
                name={x}
              />
            </label>
          ))}
        </div>
        <small>Enter your current password to change email or password.</small>
        <Button>Update profile</Button>
      </form>
      <form
        className="card stack"
        onSubmit={(e) => {
          e.preventDefault();
          act(() => api.patch("/settings", value));
        }}
      >
        {[
          ["Appearance & generation", "theme model temperature context output"],
          ["Retrieval", retrieval],
          [
            "Chunking · reindex existing documents to apply",
            "strategy size overlap minimum",
          ],
        ].map(([name, fields]) => (
          <section key={name}>
            <h2>{name}</h2>
            <Controls {...{ value, set, fields }} />
          </section>
        ))}
        <Button>Save preferences</Button>
      </form>
      <section className="card stack">
        <h2>Server resources</h2>
        <p>
          Managed by the server administrator in .env. Embedding changes require
          a full reindex.
        </p>
        <Grid
          items={Object.entries(sys.data || {}).map(([setting, value]) => ({
            setting,
            value,
          }))}
        />
      </section>
    </div>
  );
}
function Saved() {
  const list = useData("/saved"),
    [group, set] = useState(""),
    [source, open] = useState<any>();
  const groups = Array.from(new Set(list.data?.map((x: any) => x.collection)));
  function editor(x: any) {
    return (
      <form
        key={x.id || "new"}
        className="card stack"
        onSubmit={(e) => {
          e.preventDefault();
          const body = Object.fromEntries(new FormData(e.currentTarget));
          act(() =>
            x.id ? api.patch("/saved/" + x.id, body) : api.post("/saved", body),
          );
        }}
      >
        {x.content && <p>{x.content}</p>}
        {x.source_text && (
          <button
            type="button"
            onClick={() =>
              act(
                async () =>
                  open((await api.get("/citations/" + x.citation_id)).data),
                "",
              )
            }
          >
            {x.source_text}
          </button>
        )}
        <label>
          Collection
          <input
            required
            name="collection"
            list="groups"
            defaultValue={x.collection || group}
          />
        </label>
        <textarea
          name="notes"
          defaultValue={x.notes}
          placeholder="Personal notes"
        />
        <div className="row">
          <Button>{x.id ? "Save changes" : "Create collection"}</Button>
          {x.conversation_id && (
            <Link to={"/research/" + x.conversation_id}>Open research</Link>
          )}
          {x.id && (
            <button
              type="button"
              onClick={() =>
                confirm("Remove saved item?") &&
                act(() => api.delete("/saved/" + x.id), "Removed")
              }
            >
              Remove
            </button>
          )}
        </div>
      </form>
    );
  }
  return (
    <div className="stack">
      <Pick items={groups} label="Collection" value={group} onChange={set} />
      <datalist id="groups">
        {groups.map((g: any) => (
          <option key={g}>{g}</option>
        ))}
      </datalist>
      <Status query={list} />
      {editor({})}
      {list.data
        ?.filter((x: any) => !group || group === x.collection)
        .map(editor)}
      {source && (
        <Modal title="Bookmark" close={() => open(null)}>
          <Viewer source={source} />
        </Modal>
      )}
    </div>
  );
}
function Trace({ result }: any) {
  const log = result.retrieval_metadata,
    [source, open] = useState<any>(),
    [tab, set] = useState("Fusion");
  const groups: any = {
    Vector: log.dense,
    BM25: log.sparse,
    Fusion: log.fused.flat(),
    Ranking: log.ranked,
    Context: log.context,
  };
  return (
    <section className="card stack min-w-0">
      <h2>
        {log.mode} · {log.total_ms.toFixed(0)} ms
      </h2>
      <Grid
        items={Object.entries(log.analysis).map(([field, value]) => ({
          field,
          value,
        }))}
      />
      <div className="flex gap-2 flex-wrap">
        {Object.keys(groups).map((x) => (
          <button
            className={x === tab ? "cite" : ""}
            onClick={() => set(x)}
            key={x}
          >
            {x} · {groups[x]?.length} →
          </button>
        ))}
      </div>
      {log.warning && <p>{log.warning}</p>}
      <div className="max-h-96 overflow-auto">
        {groups[tab]?.map((x: any, i: number) =>
          typeof x === "string" ? (
            <pre key={i}>{x}</pre>
          ) : (
            <details key={i}>
              <summary>
                {i + 1} · {x.ticker} {x.section_heading} ·{" "}
                {Number(x.rerank ?? x.rrf ?? x.similarity ?? x.bm25).toFixed(4)}
              </summary>
              <pre>{JSON.stringify(x, null, 2)}</pre>
            </details>
          ),
        )}
      </div>
      <Grid
        items={Object.entries(log)
          .filter(
            ([k]) =>
              k.endsWith("_ms") ||
              ["cache_hit", "token_usage", "filters"].includes(k),
          )
          .map(([field, value]) => ({ field, value }))}
      />
      <Result result={result} open={open} />
      {source && (
        <Modal title="Evidence" close={() => open(null)}>
          <Viewer source={source} />
        </Modal>
      )}
    </section>
  );
}
function Playground({ defaults }: any) {
  const [scope, set] = useState<any>({}),
    [configs, edit] = useState([
      defaults,
      { ...defaults, mode: "bm25", rerank: false },
    ]),
    [dual, toggle] = useState(false),
    [busy, wait] = useState(false),
    [results, show] = useState<any[]>([]);
  return (
    <div className="stack">
      <form
        className="card stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const question = new FormData(e.currentTarget).get("question");
          const bodies = configs.map((config) => ({
            ...scope,
            question,
            config,
          }));
          wait(true);
          await act(async () => {
            const r = await api.post(
              dual ? "/retrieval/compare" : "/retrieval/debug",
              dual ? bodies : bodies[0],
            );
            show(dual ? r.data : [r.data]);
          }, "");
          wait(false);
        }}
      >
        <input
          name="question"
          required
          placeholder="Inspect a financial question"
        />
        <div className="filters">
          <Scope value={scope} set={set} />
          <Pick
            multiple
            label="Indexed strategies"
            items={strategies}
            value={scope.strategies || []}
            onChange={(strategies: any) => set({ ...scope, strategies })}
          />
        </div>
        <label>
          <input
            type="checkbox"
            checked={dual}
            onChange={() => toggle(!dual)}
          />{" "}
          Compare configurations
        </label>
        <div className={dual ? "split" : ""}>
          {configs.slice(0, dual ? 2 : 1).map((v, i) => (
            <Controls
              key={i}
              value={v}
              fields={retrieval + " context output"}
              set={(x: any) => edit(configs.map((a, j) => (j === i ? x : a)))}
            />
          ))}
        </div>
        <Button disabled={busy}>
          {busy ? "Retrieving and generating…" : "Inspect pipeline"}
        </Button>
      </form>
      <div className={results.length === 2 ? "split" : ""}>
        {results.map((r, i) => (
          <Trace result={r} key={i} />
        ))}
      </div>
    </div>
  );
}
function Run({ item }: any) {
  const path = "/evaluations/" + item.id,
    q = useData(
      path,
      ["Running", "Queued"].includes(item.status) ? 4000 : undefined,
    );
  return (
    <div className="card stack min-w-0">
      <h2>
        {item.config.config.mode} · {item.status}
      </h2>
      <progress value={item.progress} max="100" />
      {["Queued", "Running"].includes(item.status) && (
        <button
          onClick={() =>
            act(() => api.post(path + "/cancel"), "Cancellation requested")
          }
        >
          Cancel run
        </button>
      )}
      <details>
        <summary>Configuration</summary>
        <pre>{JSON.stringify(item.config, null, 2)}</pre>
      </details>
      <Grid
        items={Object.entries(item.summary).map(([metric, value]) => ({
          metric,
          value,
        }))}
      />
      <div className="row">
        {["json", "csv"].map((f) => (
          <button
            key={f}
            onClick={() =>
              download(path + "/export?format=" + f, item.id + "." + f)
            }
          >
            Export {f}
          </button>
        ))}
      </div>
      <Status query={q} />
      {q.data?.results.map((r: any, i: number) => (
        <details key={i}>
          <summary>{r.question}</summary>
          <pre>{JSON.stringify(r, null, 2)}</pre>
        </details>
      ))}
    </div>
  );
}
function Evaluations({ defaults }: any) {
  const datasets = useData("/evaluations/datasets"),
    runs = useData("/evaluations", 5000),
    [ids, select] = useState<string[]>([]),
    [config, set] = useState({ ...defaults, rerank: false, parent: false });
  function upload(file?: File) {
    const form = new FormData();
    if (file) form.append("file", file);
    act(() => api.post("/evaluations/datasets", form), "Dataset imported");
  }
  return (
    <div className="stack">
      <section className="card stack">
        <h2>Reference datasets</h2>
        <div className="row">
          <input
            type="file"
            accept=".json,.jsonl,.csv"
            onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
          />
          <button onClick={() => upload()}>Import FinanceBench</button>
        </div>
        <small>
          Index corresponding reports separately. References never enter
          retrieval.
        </small>
        <Status query={datasets} />
      </section>
      <form
        className="card stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const r = await act(
            () =>
              api.post("/evaluations/run", {
                dataset_id: f.get("dataset"),
                config,
                k: Number(f.get("k")),
                judge: f.has("judge"),
              }),
            "Run queued",
          );
          if (r) select([r.data.id]);
        }}
      >
        <label>
          Dataset
          <select required name="dataset">
            {datasets.data?.map((d: any) => (
              <option key={d.id} value={d.id}>
                {d.name} · {d.count} questions
              </option>
            ))}
          </select>
        </label>
        <Controls value={config} set={set} fields="mode candidates final rrf" />
        <label>
          Evaluate at K
          <input name="k" type="number" defaultValue={5} min={1} max={100} />
        </label>
        <label>
          <input type="checkbox" name="judge" /> Add local Ragas judge
        </label>
        <small>
          Default generation scores use word and number overlap as proxies.
          Parent expansion needs parent-indexed documents.
        </small>
        <Button>Start evaluation</Button>
      </form>
      <Status query={runs} />
      {!runs.data?.length ? (
        <Empty>No evaluation runs yet.</Empty>
      ) : (
        <Pick
          multiple
          label="Inspect or compare two runs"
          items={runs.data.map((r: any) => ({
            id: r.id,
            label:
              new Date(r.created_at).toLocaleString() +
              " · " +
              r.config.config.mode +
              " · " +
              r.status +
              " " +
              r.progress +
              "%",
          }))}
          value={ids}
          onChange={(v: string[]) => select(v.slice(-2))}
        />
      )}
      <div className={ids.length > 1 ? "split" : ""}>
        {runs.data
          ?.filter((r: any) => ids.includes(r.id))
          .map((r: any) => (
            <Run key={r.id} item={r} />
          ))}
      </div>
    </div>
  );
}
export default function Tools({ page }: any) {
  const settings = useData("/settings");
  if (!settings.data) return <Status query={settings} />;
  const Page = (
    {
      evaluations: Evaluations,
      settings: Settings,
      saved: Saved,
      playground: Playground,
    } as any
  )[page];
  return Page ? (
    <Page defaults={settings.data} />
  ) : (
    <Link to="/">Return to dashboard</Link>
  );
}
