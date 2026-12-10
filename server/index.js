// Simple multi-user API: accounts (JWT), shared dag database, per-user saved plots. Storage: data/db.json
import express from "express";
import cors from "cors";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(__dirname, "..", "data");
fs.mkdirSync(DATA, { recursive: true });
const DB_FILE = path.join(DATA, "db.json");
const SECRET_FILE = path.join(DATA, "secret.txt");
const SECRET =
  process.env.JWT_SECRET ||
  (fs.existsSync(SECRET_FILE)
    ? fs.readFileSync(SECRET_FILE, "utf8")
    : (() => { const s = crypto.randomBytes(32).toString("hex"); fs.writeFileSync(SECRET_FILE, s); return s; })());

let db = fs.existsSync(DB_FILE) ? JSON.parse(fs.readFileSync(DB_FILE, "utf8")) : { users: [], dags: {}, cal: {}, plots: [] };
const save = () => { fs.writeFileSync(DB_FILE + ".tmp", JSON.stringify(db)); fs.renameSync(DB_FILE + ".tmp", DB_FILE); };
const uid = () => crypto.randomBytes(5).toString("hex");

const app = express();
app.use(cors());
app.use(express.json({ limit: "10mb" }));

const pub = (u) => ({ id: u.id, username: u.username, name: u.name, role: u.role });
const sign = (u) => jwt.sign({ id: u.id }, SECRET, { expiresIn: "30d" });
function auth(req, _res, next) {
  const h = req.headers.authorization || "";
  if (h.startsWith("Bearer ")) {
    try { const { id } = jwt.verify(h.slice(7), SECRET); req.user = db.users.find((u) => u.id === id) || null; } catch { req.user = null; }
  }
  next();
}
const need = (req, res, next) => (req.user ? next() : res.status(401).json({ error: "আগে লগইন করুন" }));
app.use(auth);

const validPts = (p) => Array.isArray(p) && p.length >= 3 && p.length <= 3000 && p.every((q) => Array.isArray(q) && q.length === 2 && q.every(Number.isFinite));
const cleanDag = (s) => String(s ?? "").trim().replace(/\s+/g, "").slice(0, 30);

// ---- auth
app.post("/api/register", (req, res) => {
  const username = String(req.body.username || "").trim().toLowerCase();
  const name = String(req.body.name || "").trim().slice(0, 60) || username;
  const password = String(req.body.password || "");
  if (!/^[a-z0-9_.]{3,30}$/.test(username)) return res.status(400).json({ error: "Username: ৩-৩০ অক্ষর, a-z 0-9 _ ." });
  if (password.length < 6) return res.status(400).json({ error: "Password কমপক্ষে ৬ অক্ষর হতে হবে" });
  if (db.users.some((u) => u.username === username)) return res.status(409).json({ error: "এই username আগেই নেওয়া হয়েছে" });
  const u = { id: uid(), username, name, hash: bcrypt.hashSync(password, 10), role: db.users.length === 0 ? "admin" : "user" };
  db.users.push(u); save();
  res.json({ token: sign(u), user: pub(u) });
});
app.post("/api/login", (req, res) => {
  const u = db.users.find((x) => x.username === String(req.body.username || "").trim().toLowerCase());
  if (!u || !bcrypt.compareSync(String(req.body.password || ""), u.hash)) return res.status(401).json({ error: "Username বা password ভুল" });
  res.json({ token: sign(u), user: pub(u) });
});
app.get("/api/me", need, (req, res) => res.json({ user: pub(req.user) }));

// ---- dags (shared, anyone can read, logged-in can add, owner/admin can edit)
app.get("/api/maps/:mapId/dags", (req, res) => res.json({ dags: db.dags[req.params.mapId] || [], cal: db.cal[req.params.mapId] ?? null }));
app.post("/api/maps/:mapId/dags", need, (req, res) => {
  const dag = cleanDag(req.body.dag);
  if (!dag || !validPts(req.body.pts)) return res.status(400).json({ error: "Invalid dag data" });
  const d = { id: uid(), dag, pts: req.body.pts, by: req.user.id, byName: req.user.name, updatedAt: Date.now() };
  (db.dags[req.params.mapId] ||= []).push(d); save(); res.json(d);
});
app.post("/api/maps/:mapId/dags/bulk", need, (req, res) => {
  const list = Array.isArray(req.body.dags) ? req.body.dags.slice(0, 5000) : [];
  const added = list.filter((x) => cleanDag(x.dag) && validPts(x.pts)).map((x) => ({ id: uid(), dag: cleanDag(x.dag), pts: x.pts, by: req.user.id, byName: req.user.name, updatedAt: Date.now() }));
  (db.dags[req.params.mapId] ||= []).push(...added); save(); res.json({ added: added.length });
});
const findDag = (req) => (db.dags[req.params.mapId] || []).find((d) => d.id === req.params.id);
const canEdit = (u, d) => u.role === "admin" || d.by === u.id;
app.put("/api/maps/:mapId/dags/:id", need, (req, res) => {
  const d = findDag(req); if (!d) return res.status(404).json({ error: "Not found" });
  if (!canEdit(req.user, d)) return res.status(403).json({ error: "এই দাগ এডিট করার অনুমতি নেই" });
  if (req.body.dag !== undefined) { const n = cleanDag(req.body.dag); if (!n) return res.status(400).json({ error: "Invalid dag" }); d.dag = n; }
  if (req.body.pts !== undefined) { if (!validPts(req.body.pts)) return res.status(400).json({ error: "Invalid shape" }); d.pts = req.body.pts; }
  d.updatedAt = Date.now(); save(); res.json(d);
});
app.delete("/api/maps/:mapId/dags/:id", need, (req, res) => {
  const d = findDag(req); if (!d) return res.status(404).json({ error: "Not found" });
  if (!canEdit(req.user, d)) return res.status(403).json({ error: "মুছার অনুমতি নেই" });
  db.dags[req.params.mapId] = db.dags[req.params.mapId].filter((x) => x.id !== d.id); save(); res.json({ ok: true });
});
app.get("/api/search", (req, res) => {
  const q = cleanDag(req.query.dag); if (!q) return res.json([]);
  res.json(Object.entries(db.dags).flatMap(([mapId, l]) => l.filter((d) => d.dag === q).map((d) => ({ mapId, cal: db.cal[mapId] ?? null, ...d }))));
});

// ---- calibration (admin saves for everyone)
app.put("/api/maps/:mapId/cal", need, (req, res) => {
  if (req.user.role !== "admin") return res.status(403).json({ error: "শুধু admin scale সেভ করতে পারে" });
  const v = req.body.ftPerPx;
  if (v === null) delete db.cal[req.params.mapId]; else if (Number.isFinite(v) && v > 0) db.cal[req.params.mapId] = v; else return res.status(400).json({ error: "Invalid" });
  save(); res.json({ ok: true });
});

// ---- saved plots (private to each user)
app.get("/api/plots", need, (req, res) => res.json(db.plots.filter((p) => p.userId === req.user.id)));
app.post("/api/plots", need, (req, res) => {
  if (!validPts(req.body.pts) || !req.body.mapId) return res.status(400).json({ error: "Invalid" });
  const p = { id: uid(), userId: req.user.id, mapId: String(req.body.mapId), name: String(req.body.name || "আমার জমি").slice(0, 60), pts: req.body.pts, createdAt: Date.now() };
  db.plots.push(p); save(); res.json(p);
});
app.delete("/api/plots/:id", need, (req, res) => {
  db.plots = db.plots.filter((p) => !(p.id === req.params.id && p.userId === req.user.id)); save(); res.json({ ok: true });
});

// ---- serve built frontend (npm run build && npm start)
const dist = path.join(__dirname, "..", "dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}
const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`API ready on http://localhost:${PORT}`));
