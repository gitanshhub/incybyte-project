import React, { lazy, Suspense, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Routes,
  Route,
  Link,
  NavLink,
  useNavigate,
  useLocation,
} from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  LayoutDashboard,
  BookOpen,
  Library,
  Building2,
  Columns3,
  Bookmark,
  Workflow,
  ChartNoAxesCombined,
  Settings,
  PanelLeft,
  Plus,
  Upload,
  Sun,
  Moon,
  Bell,
  LogOut,
  ScanLine,
  Search,
  ArrowUpRight,
  Files,
  Layers,
  CalendarDays,
} from "lucide-react";
import { motion } from "motion/react";
import {
  api,
  act,
  client,
  useData,
  useUI,
  Button,
  Ask,
  Empty,
  Status,
  useState,
  Modal,
} from "./shared";
import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import "@fontsource/jetbrains-mono/400.css";
import "./style.css";
const LibraryPage = lazy(() => import("./Library"));
const Research = lazy(() => import("./Research"));
const Finance = lazy(() => import("./Finance"));
const Tools = lazy(() => import("./Tools"));
const nav: any[] = [
  ["", "Dashboard", LayoutDashboard],
  ["research", "Research", BookOpen],
  ["library", "Document Library", Library],
  ["companies", "Companies", Building2],
  ["compare", "Compare", Columns3],
  ["saved", "Saved Research", Bookmark],
  ["playground", "Retrieval Playground", Workflow],
  ["evaluations", "Evaluations", ChartNoAxesCombined],
  ["settings", "Settings", Settings],
];
function Logo() {
  return (
    <strong className="logo">
      <ScanLine />
      FinLens
    </strong>
  );
}
function Login() {
  const [register, set] = useState(false);
  return (
    <div className="login">
      <form
        className="card stack"
        onSubmit={(e) => {
          e.preventDefault();
          const body = Object.fromEntries(new FormData(e.currentTarget));
          act(async () => {
            const r = await api.post(
              register ? "/auth/register" : "/auth/login",
              body,
            );
            client.clear();
            client.setQueryData(["/auth/me"], r.data);
          }, "Welcome to FinLens");
        }}
      >
        <Logo />
        <h1>
          {register ? "Create your workspace" : "Sign in to your workspace"}
        </h1>
        {register && (
          <label>
            Name
            <input name="name" required />
          </label>
        )}
        <label>
          Email
          <input type="email" name="email" required />
        </label>
        <label>
          Password
          <input
            type="password"
            name="password"
            minLength={10}
            required
            placeholder="10 characters minimum"
          />
        </label>
        <Button>{register ? "Create account" : "Sign in"}</Button>
        <button type="button" onClick={() => set(!register)}>
          {register ? "Already registered? Sign in" : "Create an account"}
        </button>
      </form>
    </div>
  );
}
function Dashboard() {
  const stats = useData("/dashboard/summary", 8000),
    recent = useData("/dashboard/activity", 8000),
    history = useData("/conversations"),
    companies = useData("/companies"),
    system = useData("/system/status", 30000);
  const navigate = useNavigate(),
    ui = useUI(),
    go = (q: string) => navigate("/research", { state: { question: q } });
  const frequent = (companies.data || [])
    .map((x: any) => ({
      ...x,
      visits:
        history.data?.filter((h: any) => h.selected_companies.includes(x.id))
          .length || 0,
    }))
    .filter((x: any) => x.visits)
    .sort((a: any, b: any) => b.visits - a.visits);
  return (
    <div className="stack">
      <div className="row">
        <h1>Research overview</h1>
        <button onClick={() => ui.set({ modal: "sec" })}>
          Import SEC filing <ArrowUpRight />
        </button>
      </div>
      <Status query={stats} />
      <div className="stats">
        {[Building2, Files, BookOpen, Layers].map((Icon, i) => {
          const key = ["companies", "documents", "pages", "chunks"][i];
          return (
            <div className="card" key={key}>
              <Icon />
              <p>Indexed {key}</p>
              <b>{stats.data?.[key]?.toLocaleString() ?? "—"}</b>
            </div>
          );
        })}
      </div>
      <section className="card stack">
        <h2>Start research</h2>
        <Ask go={go} />
        <div className="flex flex-wrap gap-2">
          {[
            "How did revenue change year over year?",
            "Summarize risk factors",
            "Compare operating margins",
          ].map((q) => (
            <button key={q} onClick={() => go(q)}>
              {q}
            </button>
          ))}
        </div>
      </section>
      <div className="split">
        {[
          ["Recent research", history.data, "research"],
          ["Recently added", recent.data?.items, "library"],
          ["Processing", stats.data?.active, "library"],
          ["Frequently researched", frequent, "companies"],
        ].map(([name, data, path]) => (
          <section className="card stack" key={name}>
            <div className="row">
              <h2>{name}</h2>
              <Link to={"/" + path}>View all ↗</Link>
            </div>
            {data?.slice(0, 5).map((x: any) => (
              <Link className="line" to={"/" + path + "/" + x.id} key={x.id}>
                {x.title || x.original_filename || x.company_name}
                <small>{x.processing_status || x.ticker}</small>
              </Link>
            ))}
            {!data?.length && (
              <Empty>
                {path === "library"
                  ? "No documents here yet."
                  : "No activity yet."}
              </Empty>
            )}
          </section>
        ))}
      </div>
      <div className="card row">
        <span>
          Fiscal years · {stats.data?.years?.join(", ") || "None indexed"}
        </span>
        <span>
          {system.data?.model} ·{" "}
          {system.data?.available ? "Available" : "Offline"}
        </span>
        <Link to="/compare">Compare companies ↗</Link>
      </div>
    </div>
  );
}
function Shell({ user }: any) {
  const ui = useUI(),
    loc = useLocation(),
    navigate = useNavigate(),
    history = useData("/conversations"),
    sys = useData("/system/status", 30000),
    settings = useData("/settings");
  const [q, set] = useState("");
  const path = loc.pathname.split("/")[1],
    dark = settings.data?.theme === "dark";
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey) {
        if (!["k", "b", "j"].includes(e.key)) return;
        e.preventDefault();
        if (e.key === "k") document.getElementById("global")?.focus();
        if (e.key === "b") ui.set({ collapsed: !ui.collapsed });
        if (e.key === "j") navigate("/research");
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [ui.collapsed]);
  return (
    <div className={"app " + (ui.collapsed ? "collapsed" : "")}>
      <aside>
        <Logo />
        <Button
          onClick={() =>
            navigate("/research", { state: { fresh: Date.now() } })
          }
        >
          <Plus />
          New research
        </Button>
        <nav>
          {nav.map(([to, label, Icon]) => (
            <NavLink
              end={!to}
              key={to}
              to={"/" + to}
              onClick={() => {
                if (innerWidth < 850) ui.set({ collapsed: true });
              }}
            >
              <Icon />
              {label}
            </NavLink>
          ))}
        </nav>
        <small>Recent conversations</small>
        {history.data?.slice(0, 4).map((x: any) => (
          <Link className="truncate" key={x.id} to={"/research/" + x.id}>
            {x.title}
          </Link>
        ))}
        <div className="mt-auto stack">
          <small>
            {sys.data ? "● API connected" : "○ API offline"} ·{" "}
            {sys.data?.available ? "Model ready" : "Model offline"}
          </small>
          <Link to="/settings">{user.name}</Link>
        </div>
      </aside>
      <main>
        <header>
          <button
            aria-label="Toggle navigation"
            onClick={() => ui.set({ collapsed: !ui.collapsed })}
          >
            <PanelLeft />
          </button>
          <strong>{nav.find((n) => n[0] === path)?.[1]}</strong>
          <form
            className="search"
            onSubmit={(e) => {
              e.preventDefault();
              navigate("/library?q=" + encodeURIComponent(q));
            }}
          >
            <Search />
            <input
              id="global"
              value={q}
              onChange={(e) => set(e.target.value)}
              placeholder="Search reports   ⌘ K"
            />
          </form>
          <Button onClick={() => ui.set({ modal: "upload" })}>
            <Upload />
            <span>Upload</span>
          </Button>
          <button
            aria-label="Theme"
            onClick={() =>
              act(() =>
                api.patch("/settings", {
                  ...settings.data,
                  theme: dark ? "light" : "dark",
                }),
              )
            }
          >
            {dark ? <Sun /> : <Moon />}
          </button>
          <button
            aria-label="Notifications"
            onClick={() => ui.set({ modal: "alerts" })}
          >
            <Bell />
          </button>
          <button
            title={user.email}
            onClick={() => ui.set({ modal: "account" })}
          >
            {user.name[0]}
          </button>
        </header>
        <motion.div
          className="content"
          key={loc.key}
          initial={{ opacity: 0.6 }}
          animate={{ opacity: 1 }}
        >
          <Suspense fallback={<div className="skeleton" />}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/library/:id?" element={<LibraryPage />} />
              <Route path="/research/:id?" element={<Research />} />
              <Route path="/companies/:id?" element={<Finance />} />
              <Route path="/compare" element={<Finance compare />} />
              <Route path="*" element={<Tools page={path} />} />
            </Routes>
          </Suspense>
        </motion.div>
      </main>
      {["upload", "sec"].includes(ui.modal) && (
        <Suspense>
          <LibraryPage modal={ui.modal} />
        </Suspense>
      )}
      {["alerts", "account"].includes(ui.modal) && (
        <Modal
          title={ui.modal === "alerts" ? "Notifications" : user.name}
          close={() => ui.set({ modal: "" })}
        >
          {ui.modal === "alerts" ? (
            ui.alerts.join(" · ") || "No notifications"
          ) : (
            <div className="stack">
              <Link to="/settings" onClick={() => ui.set({ modal: "" })}>
                Profile & settings
              </Link>
              <button
                onClick={() =>
                  act(async () => {
                    await api.post("/auth/logout");
                    location.assign("/");
                  }, "Signed out")
                }
              >
                <LogOut />
                Sign out
              </button>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
function App() {
  const me = useData("/auth/me"),
    ui = useUI();
  return (
    <>
      {me.isLoading ? (
        <div className="skeleton" />
      ) : me.data ? (
        <Shell user={me.data} />
      ) : (
        <Login />
      )}
      {ui.notice && (
        <div role="status" className="toast">
          {ui.notice}
        </div>
      )}
    </>
  );
}
useUI.setState({ collapsed: innerWidth < 850 });
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </QueryClientProvider>,
);
