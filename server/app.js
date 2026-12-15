// Express app (no listen) – used by local server/index.js AND Vercel api/index.js
import express from "express";
import cors from "cors";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import store, { backend } from "./store.js";

const uid = () => crypto.randomBytes(5).toString("hex");
function secret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (backend === "mongo") throw new Error("JWT_SECRET environment variable is not set");
  const f = path.join(store._dir, "secret.txt");
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(32).toString("hex"));
  return fs.readFileSync(f, "utf8");
}
const app = express();
app.use(cors());
app.use(express.json({ limit: "4mb" }));

const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch((e) => { console.error(e); res.status(500).json({ error: e.message?.includes("JWT_SECRET") ? "Server config: JWT_SECRET missing" : "Server error – পরে আবার চেষ্টা করুন" }); });
const pub = (u) => ({ id: u.id, username: u.username, name: u.name, role: u.role });
const sign = (u) => jwt.sign({ id: u.id }, secret(), { expiresIn: "30d" });
const validPts = (p) => Array.isArray(p) && p.length >= 3 && p.length <= 3000 && p.every((q) => Array.isArray(q) && q.length === 2 && q.every(Number.isFinite));
const BN = "০১২৩৪৫৬৭৮৯";
const cleanDag = (s) =>
  String(s ?? "")
    .trim()
    .replace(/[০-৯]/g, (d) => String(BN.indexOf(d)))
    .replace(/\s+/g, "")
    .slice(0, 30);

app.use(h(async (req, _res, next) => {
  const t = (req.headers.authorization || "").startsWith("Bearer ") ? req.headers.authorization.slice(7) : "";
  if (t) { try { req.user = await store.userById(jwt.verify(t, secret()).id); } catch (e) { if (String(e.message).includes("JWT_SECRET")) throw e; req.user = null; } }
  next();
}));
const need = (req, res, next) => (req.user ? next() : res.status(401).json({ error: "আগে লগইন করুন" }));

app.get("/api/health", (_q, res) => res.json({ ok: true, backend }));

app.post("/api/register", h(async (req, res) => {
  const username = String(req.body.username || "").trim().toLowerCase();
  const name = String(req.body.name || "").trim().slice(0, 60) || username;
  const password = String(req.body.password || "");
  if (!/^[a-z0-9_.]{3,30}$/.test(username)) return res.status(400).json({ error: "Username: ৩-৩০ অক্ষর, a-z 0-9 _ ." });
  if (password.length < 6) return res.status(400).json({ error: "Password কমপক্ষে ৬ অক্ষর হতে হবে" });
  if (await store.userByName(username)) return res.status(409).json({ error: "এই username আগেই নেওয়া হয়েছে" });
  const u = { id: uid(), username, name, hash: bcrypt.hashSync(password, 10), role: (await store.userCount()) === 0 ? "admin" : "user" };
  try { await store.addUser(u); } catch { return res.status(409).json({ error: "এই username আগেই নেওয়া হয়েছে" }); }
  res.json({ token: sign(u), user: pub(u) });
}));
app.post("/api/login", h(async (req, res) => {
  const u = await store.userByName(String(req.body.username || "").trim().toLowerCase());
  if (!u || !bcrypt.compareSync(String(req.body.password || ""), u.hash)) return res.status(401).json({ error: "Username বা password ভুল" });
  res.json({ token: sign(u), user: pub(u) });
}));
app.get("/api/me", need, (req, res) => res.json({ user: pub(req.user) }));

// dags: shared; anyone reads, logged-in adds, owner/admin edits
app.get("/api/maps/:mapId/dags", h(async (req, res) => res.json({ dags: await store.listDags(req.params.mapId), cal: await store.getCal(req.params.mapId) })));
app.post("/api/maps/:mapId/dags", need, h(async (req, res) => {
  const dag = cleanDag(req.body.dag);
  if (!dag || !validPts(req.body.pts)) return res.status(400).json({ error: "Invalid dag data" });
  const d = { id: uid(), dag, pts: req.body.pts, by: req.user.id, byName: req.user.name, updatedAt: Date.now() };
  await store.addDags(req.params.mapId, [d]); res.json(d);
}));
app.post("/api/maps/:mapId/dags/bulk", need, h(async (req, res) => {
  const list = Array.isArray(req.body.dags) ? req.body.dags.slice(0, 3000) : [];
  const added = list.filter((x) => cleanDag(x.dag) && validPts(x.pts)).map((x) => ({ id: uid(), dag: cleanDag(x.dag), pts: x.pts, by: req.user.id, byName: req.user.name, updatedAt: Date.now() }));
  await store.addDags(req.params.mapId, added); res.json({ added: added.length });
}));
const canEdit = (u, d) => u.role === "admin" || d.by === u.id;
app.put("/api/maps/:mapId/dags/:id", need, h(async (req, res) => {
  const d = await store.getDag(req.params.mapId, req.params.id); if (!d) return res.status(404).json({ error: "Not found" });
  if (!canEdit(req.user, d)) return res.status(403).json({ error: "এই দাগ এডিট করার অনুমতি নেই" });
  const set = { updatedAt: Date.now() };
  if (req.body.dag !== undefined) { const n = cleanDag(req.body.dag); if (!n) return res.status(400).json({ error: "Invalid dag" }); set.dag = n; }
  if (req.body.pts !== undefined) { if (!validPts(req.body.pts)) return res.status(400).json({ error: "Invalid shape" }); set.pts = req.body.pts; }
  res.json(await store.updDag(req.params.mapId, req.params.id, set));
}));
app.delete("/api/maps/:mapId/dags/:id", need, h(async (req, res) => {
  const d = await store.getDag(req.params.mapId, req.params.id); if (!d) return res.status(404).json({ error: "Not found" });
  if (!canEdit(req.user, d)) return res.status(403).json({ error: "মুছার অনুমতি নেই" });
  await store.delDag(req.params.mapId, req.params.id); res.json({ ok: true });
}));
app.get("/api/search", h(async (req, res) => { const q = cleanDag(req.query.dag); res.json(q ? await store.search(q) : []); }));

app.put("/api/maps/:mapId/cal", need, h(async (req, res) => {
  if (req.user.role !== "admin") return res.status(403).json({ error: "শুধু admin scale সেভ করতে পারে" });
  const v = req.body.ftPerPx;
  if (v !== null && !(Number.isFinite(v) && v > 0)) return res.status(400).json({ error: "Invalid" });
  await store.setCal(req.params.mapId, v); res.json({ ok: true });
}));

app.get("/api/plots", need, h(async (req, res) => res.json(await store.listPlots(req.user.id))));
app.post("/api/plots", need, h(async (req, res) => {
  if (!validPts(req.body.pts) || !req.body.mapId) return res.status(400).json({ error: "Invalid" });
  res.json(await store.addPlot({ id: uid(), userId: req.user.id, mapId: String(req.body.mapId), name: String(req.body.name || "আমার জমি").slice(0, 60), pts: req.body.pts, createdAt: Date.now() }));
}));
app.delete("/api/plots/:id", need, h(async (req, res) => { await store.delPlot(req.params.id, req.user.id); res.json({ ok: true }); }));

app.use("/api", (_req, res) => res.status(404).json({ error: "API route not found" }));
export default app;
