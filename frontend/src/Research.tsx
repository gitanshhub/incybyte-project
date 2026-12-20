import { useEffect, useRef } from "react";
import { Link, useNavigate, useLocation, useParams } from "react-router-dom";
import Markdown from "react-markdown";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  LineChart,
  Line,
  CartesianGrid,
} from "recharts";
import {
  useState,
  api,
  act,
  useData,
  notify,
  csrf,
  client,
  Ask,
  Grid,
  Pick,
  types,
  modes,
  Button,
  Empty,
  Status,
  download,
} from "./shared";
import Viewer from "./Viewer";
import {
  TooltipProvider,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "./components/ui/tooltip";
export function Chart({ chart, trend }: any) {
  const Wrapper = trend ? LineChart : BarChart;
  return (
    <div className="card">
      <h3>
        {chart.title} · {chart.units}
      </h3>
      <ResponsiveContainer width="100%" height={245}>
        <Wrapper
          data={chart.labels.map((x: string, i: number) => ({
            label: x,
            value: Number(chart.series[i]),
          }))}
        >
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis dataKey="label" fontSize={10} />
          <YAxis width={85} fontSize={10} />
          <Tooltip contentStyle={{ background: "var(--surface)" }} />
          {trend ? (
            <Line dataKey="value" stroke="#0d9488" />
          ) : (
            <Bar dataKey="value" fill="#0d9488" radius={[3, 3, 0, 0]} />
          )}
        </Wrapper>
      </ResponsiveContainer>
    </div>
  );
}
export function Scope({ value, set, max = 5 }: any) {
  const companies = useData("/companies"),
    docs = useData("/documents?limit=500"),
    stats = useData("/dashboard/summary");
  return (
    <>
      {Object.entries({
        companies:
          companies.data?.map((x: any) => ({
            id: x.id,
            label: x.ticker + " · " + x.company_name,
          })) || [],
        documents:
          docs.data?.items?.map((d: any) => ({
            id: d.id,
            label: d.original_filename,
          })) || [],
        years: stats.data?.years || [],
        types,
      }).map(([k, items]) => (
        <Pick
          multiple
          key={k}
          label={k}
          items={items}
          value={value[k] || []}
          onChange={(v: string[]) =>
            set({ ...value, [k]: k === "companies" ? v.slice(0, max) : v })
          }
        />
      ))}
    </>
  );
}
export function Result({ result: r, open, question, repeat }: any) {
  const cite = (s: any) => (
    <TooltipProvider key={s.number} delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            className="cite"
            aria-label={"Open source " + s.number}
            onClick={() => open({ ...s, message_id: r.message_id })}
          >
            [{s.number}]
          </button>
        </TooltipTrigger>
        <TooltipContent>
          {s.document_title} · {s.page_number || s.section_heading}
          <br />
          {s.source_text.slice(0, 160)}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
  function prose(text: string) {
    return (
      <Markdown
        skipHtml
        disallowedElements={["img"]}
        components={{
          a: ({ href, children }) => {
            const i = href?.match(/^#evidence-(\d+)$/)?.[1];
            const source = i && r.citations[Number(i) - 1];
            return source ? cite(source) : <span>{children}</span>;
          },
        }}
      >
        {text.replace(/\[(\d+)\]/g, "[$1](#evidence-$1)")}
      </Markdown>
    );
  }
  return (
    <article className="answer stack">
      <small>
        {r.evidence_status} · {r.retrieval_metadata?.total_ms?.toFixed(0)} ms
      </small>
      {prose(r.answer)}
      {r.key_findings?.map((x: string, i: number) => (
        <div key={i}>{prose(x)}</div>
      ))}
      {r.financial_metrics?.length > 0 && (
        <Grid
          items={r.financial_metrics.map((m: any) => ({
            Metric: m.metric_name,
            Company: m.ticker,
            Period: m.fiscal_year + " " + m.fiscal_period,
            Value: m.metric_value,
            Units: [m.currency, m.unit].join(" "),
            Source: cite(r.citations[m.source_ids[0] - 1]),
          }))}
        />
      )}
      {r.comparison_tables?.length > 0 && <Grid items={r.comparison_tables} />}
      {r.charts?.map((chart: any, i: number) => (
        <Chart key={i} chart={chart} />
      ))}
      {r.missing_information?.map((x: string) => (
        <small key={x}>Missing · {x}</small>
      ))}
      {r.citations?.map((s: any) => (
        <div key={s.number}>
          {cite(s)} {s.document_title} · {s.page_number || s.section_heading}
        </div>
      ))}
      {r.message_id && (
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() =>
              act(() => navigator.clipboard.writeText(r.answer), "Copied")
            }
          >
            Copy
          </button>
          <button
            onClick={() =>
              act(() => api.post("/saved", { message_id: r.message_id }))
            }
          >
            Save
          </button>
          <button onClick={() => repeat(question)}>Regenerate</button>
          {["up", "down"].map((x) => (
            <button
              key={x}
              onClick={() =>
                act(
                  () =>
                    api.post(
                      "/messages/" + r.message_id + "/feedback?rating=" + x,
                    ),
                  "Feedback recorded",
                )
              }
            >
              {x === "up" ? "Helpful" : "Unhelpful"}
            </button>
          ))}
        </div>
      )}
    </article>
  );
}
export default function Research() {
  const { id } = useParams(),
    navigate = useNavigate(),
    loc = useLocation(),
    history = useData("/conversations"),
    conv = useData(id ? "/conversations/" + id : ""),
    settings = useData("/settings");
  const [scope, set] = useState<any>(loc.state?.scope || {}),
    [mode, choose] = useState(loc.state?.mode || ""),
    [task, change] = useState(loc.state?.task || "qa"),
    [left, toggle] = useState(innerWidth > 1050),
    [right, show] = useState(false),
    [source, select] = useState<any>(),
    [filter, find] = useState(""),
    [stage, update] = useState(""),
    [pending, ask] = useState("");
  const current = useRef(""),
    started = useRef(false);
  const open = (x: any) => {
    select(x);
    show(true);
  };
  async function send(question: string) {
    if (!question || current.current) return;
    current.current = crypto.randomUUID();
    ask(question);
    update("Understanding question");
    try {
      await api.get("/auth/me");
      const response = await fetch("/api/v1/research/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf() },
        body: JSON.stringify({
          ...scope,
          config: mode ? { ...settings.data, mode } : undefined,
          request_id: current.current,
          question,
          conversation_id: id,
          task,
        }),
      });
      if (!response.ok)
        throw Error("Request failed. Check filters or sign in again.");
      const reader = response
        .body!.pipeThrough(new TextDecoderStream())
        .getReader();
      let buffer = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const events = buffer.split("\n\n");
        buffer = events.pop() || "";
        for (const event of events) {
          const data = JSON.parse(event.slice(6));
          if (data.error) throw Error(data.error);
          if (data.stage) update(data.stage);
          if (data.result) {
            await client.invalidateQueries();
            navigate("/research/" + data.result.conversation_id, {
              replace: true,
              state: { scope, task, mode },
            });
          }
        }
      }
    } catch (e: any) {
      notify(e.message);
    } finally {
      current.current = "";
      update("");
      ask("");
    }
  }
  useEffect(() => {
    if (loc.state?.question && !started.current) {
      started.current = true;
      send(loc.state.question);
    }
  }, []);
  useEffect(() => {
    if (conv.data && !loc.state?.scope)
      set({
        companies: conv.data.selected_companies,
        documents: conv.data.selected_documents,
      });
  }, [conv.data?.id]);
  return (
    <div className="workspace">
      {left && (
        <div className="card stack pane">
          <div className="row">
            <Link to="/research">＋ New research</Link>
            <button onClick={() => toggle(false)}>Hide</button>
          </div>
          <Scope value={scope} set={set} />
          <Pick
            label="Retrieval"
            items={modes}
            value={mode}
            onChange={choose}
          />
          <input
            placeholder="Find conversations"
            value={filter}
            onChange={(e) => find(e.target.value)}
          />
          {history.data
            ?.filter((v: any) =>
              v.title.toLowerCase().includes(filter.toLowerCase()),
            )
            .map((v: any) => (
              <Link key={v.id} to={"/research/" + v.id}>
                {v.title}
              </Link>
            ))}
        </div>
      )}
      <div className="center card stack">
        <div className="row">
          <button onClick={() => toggle(!left)}>Scope</button>
          <select
            className="w-32"
            value={task}
            onChange={(e) => change(e.target.value)}
          >
            {["qa", "compare", "summarize", "risk", "metrics"].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <button onClick={() => show(!right)}>Evidence</button>
        </div>
        <h2>{conv.data?.title || "New research"}</h2>
        <Status query={conv} />
        {id && (
          <div className="flex gap-2 flex-wrap">
            <button
              onClick={() => {
                const title = prompt("Conversation title", conv.data?.title);
                if (title)
                  act(() => api.patch("/conversations/" + id, { title }));
              }}
            >
              Rename
            </button>
            <button
              onClick={async () => {
                if (
                  confirm("Delete this conversation?") &&
                  (await act(
                    () => api.delete("/conversations/" + id),
                    "Deleted",
                  ))
                )
                  navigate("/research");
              }}
            >
              Delete
            </button>
            {["pdf", "md", "csv"].map((format) => (
              <button
                key={format}
                onClick={() =>
                  download("/research/export", "research." + format, {
                    format,
                    conversation_id: id,
                  })
                }
              >
                {format.toUpperCase()}
              </button>
            ))}
          </div>
        )}
        {conv.data?.messages.map((m: any, i: number) =>
          m.role === "user" ? (
            <h3 className="border-t pt-4" key={m.id}>
              {m.content}
            </h3>
          ) : (
            <Result
              key={m.id}
              result={m.structured_response}
              question={conv.data.messages[i - 1]?.content}
              open={open}
              repeat={send}
            />
          ),
        )}
        {!id && !pending && (
          <>
            <Empty>Select reports or search all accessible filings.</Empty>
            {[
              "What changed in revenue?",
              "Which risks does management identify?",
              "Compare R&D as a percentage of revenue.",
            ].map((q) => (
              <button key={q} onClick={() => send(q)}>
                {q}
              </button>
            ))}
          </>
        )}
        {stage ? (
          <>
            <strong>{pending}</strong>
            <p role="status">{stage}…</p>
            <button
              onClick={() =>
                api.post("/research/cancel?request_id=" + current.current)
              }
            >
              Stop generation
            </button>
          </>
        ) : (
          <div className="mt-auto">
            <Ask go={send} />
          </div>
        )}
      </div>
      {right && (
        <div className="pane reader card stack">
          <button onClick={() => show(false)}>Close evidence</button>
          {source ? (
            <Viewer source={source} />
          ) : (
            <Empty>Choose an inline citation.</Empty>
          )}
        </div>
      )}
    </div>
  );
}
