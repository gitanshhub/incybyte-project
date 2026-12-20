import React, { useState } from "react";
import axios from "axios";
import { QueryClient, useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import * as Dialog from "@radix-ui/react-dialog";
import { X, Files, ArrowUpRight, Search } from "lucide-react";
import { Button } from "./components/ui/button";
export { Button, useState };
export const client = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 15000 } },
});
export const api = axios.create({ baseURL: "/api/v1", withCredentials: true });
export const csrf = () =>
  document.cookie.match(/(?:^|; )csrf=([^;]+)/)?.[1] || "";
api.interceptors.request.use((c) => {
  c.headers["X-CSRF-Token"] = csrf();
  return c;
});
let refreshing: Promise<any> | undefined;
api.interceptors.response.use(
  (x) => x,
  async (e) => {
    const c = e.config;
    if (
      e.response?.status === 401 &&
      !c.retry &&
      !["/auth/refresh", "/auth/login", "/auth/register"].includes(c.url) &&
      csrf()
    ) {
      c.retry = true;
      try {
        await (refreshing ??= api
          .post("/auth/refresh")
          .finally(() => (refreshing = undefined)));
        return api(c);
      } catch {
        client.setQueryData(["/auth/me"], null);
      }
    }
    return Promise.reject(e);
  },
);
export const useUI = create<any>((set) => ({
  modal: "",
  collapsed: false,
  notice: "",
  alerts: [],
  set: (obj: any) => set(obj),
}));
export function notify(text: string) {
  const s = useUI.getState();
  s.set({ notice: text, alerts: [text, ...s.alerts].slice(0, 30) });
  setTimeout(() => {
    if (useUI.getState().notice === text) s.set({ notice: "" });
  }, 4300);
}
export async function act(fn: () => Promise<any>, msg = "Saved") {
  try {
    const value = await fn();
    client.invalidateQueries();
    if (msg) notify(msg);
    return value ?? true;
  } catch (e: any) {
    const d = e.response?.data?.detail;
    notify(
      typeof d === "string" ? d : e.message || "Unable to complete request",
    );
    return null;
  }
}
export function useData(path: string, interval?: number) {
  return useQuery<any>({
    queryKey: [path],
    queryFn: async () => (await api.get(path)).data,
    enabled: !!path,
    refetchInterval: interval,
  });
}
export function Modal({ title, children, close }: any) {
  return (
    <Dialog.Root open onOpenChange={(o) => !o && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content aria-describedby={undefined} className="modal">
          <div className="row">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close aria-label="Close">
              <X />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function Empty({ children }: any) {
  return (
    <div className="empty">
      <Files />
      {children}
    </div>
  );
}
export function Status({ query }: any) {
  return query.isLoading ? (
    <div className="skeleton animate-pulse" />
  ) : query.isError ? (
    <div role="alert">
      Unable to load data.{" "}
      <button onClick={() => query.refetch()}>Retry</button>
    </div>
  ) : null;
}
export function Pick({ items, value, onChange, label, multiple = false }: any) {
  return (
    <label>
      {label}
      <select
        multiple={multiple}
        value={value}
        onChange={(e) =>
          onChange(
            multiple
              ? Array.from(e.target.selectedOptions, (x) => x.value)
              : e.target.value,
          )
        }
      >
        {!multiple && <option value="">All</option>}
        {items.map((x: any) => (
          <option key={x.id ?? x} value={x.id ?? x}>
            {x.label ?? x}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Grid({ items, open }: any) {
  if (!items?.length) return <Empty>No records in this scope.</Empty>;
  const keys = Object.keys(items[0]);
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {keys.map((k) => (
              <th key={k}>{k.replaceAll("_", " ")}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((r: any, i: number) => (
            <tr key={i}>
              {keys.map((k) => (
                <td key={k}>
                  {React.isValidElement(r[k])
                    ? r[k]
                    : typeof r[k] === "object" && r[k] != null
                      ? JSON.stringify(r[k])
                      : (r[k] ?? "—")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export async function download(path: string, name: string, body?: any) {
  await act(async () => {
    const { data } = await api({
      method: body ? "POST" : "GET",
      url: path,
      data: body,
      responseType: "blob",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(data);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, "Export ready");
}
export const types = [
  "10-K",
  "10-Q",
  "Annual report",
  "Quarterly report",
  "Financial statements",
  "Earnings transcript",
  "Investor presentation",
  "Research",
];
export const modes = ["hybrid", "vector", "bm25", "rerank", "parent"];
export const strategies = [
  "fixed",
  "recursive",
  "semantic",
  "section",
  "table",
  "parent",
];
export function Ask({ go }: any) {
  const [q, set] = useState("");
  return (
    <form
      className="ask"
      onSubmit={(e) => {
        e.preventDefault();
        if (q.trim()) {
          go(q);
          set("");
        }
      }}
    >
      <Search />
      <input
        required
        value={q}
        onChange={(e) => set(e.target.value)}
        placeholder="Ask about revenue, margins, risks…"
      />
      <Button aria-label="Ask question">
        <ArrowUpRight />
      </Button>
    </form>
  );
}
