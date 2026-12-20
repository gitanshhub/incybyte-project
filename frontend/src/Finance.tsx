import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  useData,
  api,
  Ask,
  Pick,
  Grid,
  Empty,
  Status,
  useState,
  Modal,
  download,
} from "./shared";
import { Chart, Scope } from "./Research";
import Viewer from "./Viewer";
export default function Finance({ compare = false }) {
  const { id } = useParams(),
    go = useNavigate(),
    companies = useData("/companies"),
    co = useData(id ? "/companies/" + id : ""),
    docs = useData(id ? "/documents?limit=500&company_id=" + id : ""),
    metrics = useData(id ? "/companies/" + id + "/metrics" : "");
  const [scope, set] = useState<any>(id ? { companies: [id] } : {}),
    [names, choose] = useState<string[]>([]),
    [source, open] = useState<any>();
  const results = useQuery<any[]>({
    queryKey: ["compare", scope],
    enabled: !!scope.companies?.length,
    queryFn: async () => (await api.post("/research/compare", scope)).data,
  });
  const list = results.data || [],
    filtered = list.filter(
      (x) => !names.length || names.includes(x.metric_name),
    );
  const selected =
    companies.data?.filter((x: any) => scope.companies?.includes(x.id)) || [];
  const openMetric = async (x: any) => {
    const company = selected.find((c: any) => c.ticker === x.ticker);
    const raw = (
      await api.get("/companies/" + company.id + "/metrics")
    ).data.find((v: any) => v.source_chunk_id === x.source);
    if (raw)
      open({
        document_id: raw.document_id,
        document_title: raw.original_filename,
        page_number: raw.page_start,
        source_coordinates: raw.metadata.location,
        source_text: raw.content,
      });
  };
  if (!compare && !id)
    return (
      <div className="cards">
        {companies.data?.map((x: any) => (
          <Link key={x.id} className="card stack" to={"/companies/" + x.id}>
            <small>
              {x.ticker} · {x.exchange}
            </small>
            <h2>{x.company_name}</h2>
            <p>
              {x.industry} · {x.reports} reports
            </p>
          </Link>
        ))}
        {!companies.data?.length && (
          <Empty>Upload a report or import a filing to add companies.</Empty>
        )}
      </div>
    );
  const groups = Array.from(
    new Set(
      filtered.map((x) =>
        [x.metric_name, x.unit, x.fiscal_period, x.document_type].join(" · "),
      ),
    ),
  );
  return (
    <div className="stack">
      <h1>{compare ? "Compare companies" : co.data?.company_name}</h1>
      {compare ? (
        <div className="card filters">
          <Scope value={scope} set={set} />
        </div>
      ) : (
        <>
          <p>
            {co.data?.ticker} · {co.data?.industry || "Industry unavailable"} ·{" "}
            {co.data?.sector || "Sector unavailable"}
          </p>
          <div className="card stack">
            <h2>Report timeline</h2>
            {docs.data?.items
              .slice()
              .sort((a: any, b: any) => b.fiscal_year - a.fiscal_year)
              .map((d: any) => (
                <Link key={d.id} to={"/library/" + d.id}>
                  {d.fiscal_year} · {d.fiscal_period} · {d.original_filename} ↗
                </Link>
              ))}
          </div>
        </>
      )}
      <Ask
        go={(question: string) =>
          go("/research", {
            state: { question, scope, task: compare ? "compare" : "qa" },
          })
        }
      />
      <Status query={results} />
      <Pick
        multiple
        label="Financial metrics"
        items={[...new Set(list.map((x) => x.metric_name))]}
        value={names}
        onChange={choose}
      />
      <div className="cards">
        {filtered
          .filter((x) =>
            ["Revenue", "Net income", "Operating margin", "R&D"].includes(
              x.metric_name,
            ),
          )
          .sort((a, b) => b.fiscal_year - a.fiscal_year)
          .slice(0, 4)
          .map((x, i) => (
            <section key={i} className="card stack">
              <small>
                {x.ticker} · {x.fiscal_year} {x.fiscal_period}
              </small>
              <h3>{x.metric_name}</h3>
              <code>
                {Number(x.value).toLocaleString()} {x.unit}
              </code>
              <button onClick={() => openMetric(x.inputs[0])}>Source ↗</button>
            </section>
          ))}
      </div>
      <div className="row">
        <h2>Reported and calculated values</h2>
        {["csv", "pdf"].map((format) => (
          <button
            disabled={!filtered.length}
            key={format}
            onClick={() =>
              download("/research/export", "comparison." + format, {
                format,
                records: filtered,
              })
            }
          >
            Export {format.toUpperCase()}
          </button>
        ))}
      </div>
      {!filtered.length && <Empty>No comparable values in this scope.</Empty>}
      {groups.map((group) => {
        const items = filtered
          .filter(
            (x) =>
              [x.metric_name, x.unit, x.fiscal_period, x.document_type].join(
                " · ",
              ) === group,
          )
          .sort((a, b) => a.fiscal_year - b.fiscal_year);
        const years = scope.years?.length
          ? scope.years
          : [...new Set(items.map((x) => x.fiscal_year))];
        return (
          <div key={group} className="stack">
            <h3>{group}</h3>
            <Grid
              items={years.map((year: any) =>
                Object.fromEntries([
                  ["Year", year],
                  ...selected.map((c: any) => {
                    const x = items.find(
                      (v) => v.ticker === c.ticker && v.fiscal_year == year,
                    );
                    return [
                      c.ticker,
                      x ? (
                        <div>
                          {Number(x.value).toLocaleString(undefined, {
                            maximumFractionDigits: 4,
                          })}
                          <details>
                            <summary>Sources</summary>
                            {x.formula}
                            {x.inputs.map((i: any) => (
                              <button
                                key={i.source}
                                onClick={() => openMetric(i)}
                              >
                                {i.ticker} {i.year} · {i.reported} {i.unit}
                              </button>
                            ))}
                          </details>
                        </div>
                      ) : (
                        "Missing"
                      ),
                    ];
                  }),
                ]),
              )}
            />
            {items.length > 1 && (
              <Chart
                trend={selected.length === 1}
                chart={{
                  title: items[0].metric_name,
                  units: items[0].unit,
                  labels: items.map((x) => x.ticker + " " + x.fiscal_year),
                  series: items.map((x) => x.value),
                }}
              />
            )}
          </div>
        );
      })}
      {id && (
        <details>
          <summary>Original statement rows</summary>
          <Grid
            items={metrics.data?.map((x: any) => ({
              Metric: x.metric_name,
              Value: x.metric_value,
              Period: x.fiscal_year,
              Report: (
                <Link to={"/library/" + x.document_id}>
                  {x.original_filename}
                </Link>
              ),
            }))}
          />
        </details>
      )}
      {source && (
        <Modal title="Source report" close={() => open(null)}>
          <Viewer source={source} />
        </Modal>
      )}
    </div>
  );
}
