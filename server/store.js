// Storage layer. MONGODB_URI set  -> MongoDB (use this on Vercel).  Not set -> local JSON file (data/db.json, dev only).
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const URI = process.env.MONGODB_URI;
export const backend = URI ? "mongo" : "file";
const NO_ID = { projection: { _id: 0 } };

/* ───────────── MongoDB ───────────── */
function mongoStore() {
  let clientP, idxP;
  const getDb = async () => {
    const { MongoClient } = await import("mongodb");
    if (!clientP) {
      clientP = new MongoClient(URI, { maxPoolSize: 5, serverSelectionTimeoutMS: 8000 })
        .connect()
        .catch((e) => { clientP = null; idxP = null; throw e; });
    }
    const d = (await clientP).db(process.env.MONGODB_DB || "landmap");
    if (!idxP) {
      idxP = Promise.all([
        d.collection("users").createIndex({ username: 1 }, { unique: true }),
        d.collection("users").createIndex({ id: 1 }, { unique: true }),
        d.collection("dags").createIndex({ mapId: 1, id: 1 }),
        d.collection("dags").createIndex({ dag: 1 }),
        d.collection("plots").createIndex({ userId: 1 }),
      ]).catch((e) => { idxP = null; throw e; });
    }
    await idxP;
    return d;
  };
  const strip = ({ mapId, ...r } = {}) => r;
  return {
    userByName: async (u) => (await getDb()).collection("users").findOne({ username: u }, NO_ID),
    userById: async (id) => (await getDb()).collection("users").findOne({ id }, NO_ID),
    userCount: async () => (await getDb()).collection("users").countDocuments(),
    addUser: async (u) => { await (await getDb()).collection("users").insertOne({ ...u }); return u; },
    listDags: async (m) => (await (await getDb()).collection("dags").find({ mapId: m }, NO_ID).toArray()).map(strip),
    addDags: async (m, arr) => { if (arr.length) await (await getDb()).collection("dags").insertMany(arr.map((x) => ({ ...x, mapId: m }))); return arr; },
    getDag: async (m, id) => { const r = await (await getDb()).collection("dags").findOne({ mapId: m, id }, NO_ID); return r ? strip(r) : null; },
    updDag: async (m, id, set) => { const r = await (await getDb()).collection("dags").findOneAndUpdate({ mapId: m, id }, { $set: set }, { returnDocument: "after", ...NO_ID }); return r ? strip(r) : null; },
    delDag: async (m, id) => { await (await getDb()).collection("dags").deleteOne({ mapId: m, id }); },
    search: async (q) => {
      const d = await getDb();
      const esc = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const hits = await d.collection("dags").find({ dag: { $regex: esc, $options: "i" } }, NO_ID).limit(60).toArray();
      hits.sort((a, b) => (a.dag === q ? -1 : b.dag === q ? 1 : a.dag.localeCompare(b.dag, undefined, { numeric: true })));
      const cals = Object.fromEntries((await d.collection("cal").find({ _id: { $in: [...new Set(hits.map((h) => h.mapId))] } }).toArray()).map((c) => [c._id, c.v]));
      return hits.map((h) => ({ ...h, cal: cals[h.mapId] ?? null }));
    },
    getCal: async (m) => (await (await getDb()).collection("cal").findOne({ _id: m }))?.v ?? null,
    setCal: async (m, v) => { const c = (await getDb()).collection("cal"); if (v === null) await c.deleteOne({ _id: m }); else await c.updateOne({ _id: m }, { $set: { v } }, { upsert: true }); },
    listPlots: async (userId) => (await getDb()).collection("plots").find({ userId }, NO_ID).toArray(),
    addPlot: async (p) => { await (await getDb()).collection("plots").insertOne({ ...p }); return p; },
    delPlot: async (id, userId) => { await (await getDb()).collection("plots").deleteOne({ id, userId }); },
  };
}

/* ───────────── Local JSON file (dev) ───────────── */
function fileStore() {
  const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
  fs.mkdirSync(DATA, { recursive: true });
  const F = path.join(DATA, "db.json");
  const db = fs.existsSync(F) ? JSON.parse(fs.readFileSync(F, "utf8")) : { users: [], dags: {}, cal: {}, plots: [] };
  const save = () => { fs.writeFileSync(F + ".tmp", JSON.stringify(db)); fs.renameSync(F + ".tmp", F); };
  return {
    userByName: async (u) => db.users.find((x) => x.username === u) || null,
    userById: async (id) => db.users.find((x) => x.id === id) || null,
    userCount: async () => db.users.length,
    addUser: async (u) => { db.users.push(u); save(); return u; },
    listDags: async (m) => db.dags[m] || [],
    addDags: async (m, arr) => { (db.dags[m] ||= []).push(...arr); save(); return arr; },
    getDag: async (m, id) => (db.dags[m] || []).find((d) => d.id === id) || null,
    updDag: async (m, id, set) => { const d = (db.dags[m] || []).find((x) => x.id === id); if (!d) return null; Object.assign(d, set); save(); return d; },
    delDag: async (m, id) => { db.dags[m] = (db.dags[m] || []).filter((d) => d.id !== id); save(); },
    search: async (q) => Object.entries(db.dags)
      .flatMap(([mapId, l]) => l.filter((d) => d.dag.includes(q)).map((d) => ({ mapId, cal: db.cal[mapId] ?? null, ...d })))
      .sort((a, b) => (a.dag === q ? -1 : b.dag === q ? 1 : a.dag.localeCompare(b.dag, undefined, { numeric: true })))
      .slice(0, 60),
    getCal: async (m) => db.cal[m] ?? null,
    setCal: async (m, v) => { if (v === null) delete db.cal[m]; else db.cal[m] = v; save(); },
    listPlots: async (userId) => db.plots.filter((p) => p.userId === userId),
    addPlot: async (p) => { db.plots.push(p); save(); return p; },
    delPlot: async (id, userId) => { db.plots = db.plots.filter((p) => !(p.id === id && p.userId === userId)); save(); },
    _dir: DATA,
  };
}

export default backend === "mongo" ? mongoStore() : fileStore();
