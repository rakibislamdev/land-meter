import { Dag, Plot, Pt, SearchHit, User } from "./types";
let token = localStorage.getItem("lm-token") || "";
export const setToken = (t: string) => { token = t; t ? localStorage.setItem("lm-token", t) : localStorage.removeItem("lm-token"); };
export const hasToken = () => !!token;
async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Server error");
  return j as T;
}
export const api = {
  me: () => req<{ user: User }>("GET", "/api/me"),
  login: (username: string, password: string) => req<{ token: string; user: User }>("POST", "/api/login", { username, password }),
  register: (username: string, name: string, password: string) => req<{ token: string; user: User }>("POST", "/api/register", { username, name, password }),
  dags: (m: string) => req<{ dags: Dag[]; cal: number | null }>("GET", `/api/maps/${m}/dags`),
  addDag: (m: string, dag: string, pts: Pt[]) => req<Dag>("POST", `/api/maps/${m}/dags`, { dag, pts }),
  bulk: (m: string, dags: { dag: string; pts: Pt[] }[]) => req<{ added: number }>("POST", `/api/maps/${m}/dags/bulk`, { dags }),
  updDag: (m: string, id: string, patch: Partial<Pick<Dag, "dag" | "pts">>) => req<Dag>("PUT", `/api/maps/${m}/dags/${id}`, patch),
  delDag: (m: string, id: string) => req("DELETE", `/api/maps/${m}/dags/${id}`),
  search: (dag: string) => req<SearchHit[]>("GET", `/api/search?dag=${encodeURIComponent(dag)}`),
  setCal: (m: string, ftPerPx: number | null) => req("PUT", `/api/maps/${m}/cal`, { ftPerPx }),
  plots: () => req<Plot[]>("GET", "/api/plots"),
  addPlot: (mapId: string, name: string, pts: Pt[]) => req<Plot>("POST", "/api/plots", { mapId, name, pts }),
  delPlot: (id: string) => req("DELETE", `/api/plots/${id}`),
};
