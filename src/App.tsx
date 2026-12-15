import { useEffect, useMemo, useRef, useState } from "react";
import { Bookmark, Check, ChevronDown, ChevronUp, Compass, Crosshair, Download, Eye, Layers, List, LogOut, Map as MapIcon, Pencil, Pentagon, Plus, Printer, Ruler, Save, Search, Square, Trash2, Upload, User as UserIcon, X, Eraser } from "lucide-react";
import MapViewer, { MeasureView } from "./MapViewer";
import DigitalMapViewer from "./DigitalMapViewer";
import { SideUnit } from "./DigitalPlotSvg";
import Report from "./Report";
import AuthModal from "./AuthModal";
import { api, hasToken, setToken } from "./api";
import { Dag, DigitalMapData, DigitalPlot, MapInfo, Measure, Plot, Pt, SearchHit, Tool, User } from "./types";
import { analyzePolygon, distPx, perimeterPx, polyAreaPx } from "./geometry";
import { areaRows, areaShort, lenFeetInch, lenShort, normalizeDag, SQFT, UNIT_FT } from "./units";

type Tab = "search" | "measure" | "dags" | "plots" | "digital";
type Sel = { kind: "dag" | "ms"; id: string } | null;
const uid = () => Math.random().toString(36).slice(2, 9);
const TOOL_HINT: Record<Tool, string> = {
  none: "", poly: "প্রতি কোণায় ক্লিক/ট্যাপ করুন, শেষে প্রথম বিন্দুতে ট্যাপ করে বন্ধ করুন",
  rect: "আয়তক্ষেত্রের দুই বিপরীত কোণা ক্লিক/ট্যাপ করুন", dag: "দাগের সীমানা আঁকুন (প্রথম বিন্দুতে ট্যাপ করে শেষ করুন), তারপর নম্বর দিন",
  cal: "ম্যাপের জানা দূরত্বের দুই প্রান্তে ক্লিক/ট্যাপ করুন", dist: "যে দুই বিন্দুর দূরত্ব মাপবেন সেগুলো ক্লিক/ট্যাপ করুন",
};

export default function App() {
  const [maps, setMaps] = useState<MapInfo[]>([]);
  const [mapId, setMapId] = useState("");
  const [user, setUser] = useState<User | null>(null);
  const [showAuth, setShowAuth] = useState(false);
  const [dags, setDags] = useState<Dag[]>([]);
  const [serverCal, setServerCal] = useState<number | null>(null);
  const [localCal, setLocalCal] = useState<Record<string, number>>({});
  const [measures, setMeasures] = useState<Measure[]>([]);
  const [plots, setPlots] = useState<Plot[]>([]);
  const [tool, setTool] = useState<Tool>("none");
  const [sel, setSel] = useState<Sel>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ key: number; pts: Pt[] | null }>({ key: 0, pts: null });
  const [tab, setTab] = useState<Tab>("search");
  const [open, setOpen] = useState(true);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [filter, setFilter] = useState("");
  const [calDist, setCalDist] = useState(""); const [calUnit, setCalUnit] = useState("ft");
  const [reportMode, setReportMode] = useState<"digital" | "scan" | "both" | null>(null);
  const [reportCustom, setReportCustom] = useState<{ title: string; pts: Pt[] } | null>(null);
  const [toast, setToast] = useState("");
  // Digital Map tab state
  const [allDigital, setAllDigital] = useState<Record<string, DigitalMapData>>({});
  const [digitalLoading, setDigitalLoading] = useState(false);
  const [digSelId, setDigSelId] = useState<number | null>(null);
  const [digMultiIds, setDigMultiIds] = useState<number[]>([]);
  const [digMultiMode, setDigMultiMode] = useState(false);
  const [digSideUnit, setDigSideUnit] = useState<SideUnit>("ft");
  const [digScanOpacity, setDigScanOpacity] = useState(0);
  const [digFilter, setDigFilter] = useState("");
  const [digSort, setDigSort] = useState<"id" | "desc" | "asc">("id");
  const [digFocus, setDigFocus] = useState<{ key: number; pts: Pt[] | null }>({ key: 0, pts: null });
  const fileRef = useRef<HTMLInputElement>(null);
  const toolRef = useRef(tool); toolRef.current = tool;
  const say = (m: string) => { setToast(m); setTimeout(() => setToast(""), 3200); };
  const fail = (e: any) => say(e.message || "ত্রুটি হয়েছে");

  useEffect(() => { fetch(`${import.meta.env.BASE_URL}maps.json`).then((r) => r.json()).then((m: MapInfo[]) => { setMaps(m); setMapId(m[0]?.id ?? ""); }); if (hasToken()) api.me().then((r) => setUser(r.user)).catch(() => setToken("")); }, []);
  useEffect(() => { if (user) api.plots().then(setPlots).catch(() => {}); else setPlots([]); }, [user]);
  useEffect(() => { if (mapId) api.dags(mapId).then((r) => { setDags(r.dags); setServerCal(r.cal); }).catch(fail); }, [mapId]);
  useEffect(() => {
    if (!maps.length) return;
    let alive = true;
    setDigitalLoading(true);
    Promise.all(
      maps.map((m) =>
        fetch(`${import.meta.env.BASE_URL}maps/${m.id}-digital.json`)
          .then((r) => (r.ok ? r.json() : null))
          .then((d: DigitalMapData | null) => [m.id, d] as const)
          .catch(() => [m.id, null] as const)
      )
    )
      .then((entries) => {
        if (!alive) return;
        const next: Record<string, DigitalMapData> = {};
        entries.forEach(([id, d]) => { if (d) next[id] = d; });
        setAllDigital(next);
      })
      .finally(() => { if (alive) setDigitalLoading(false); });
    return () => { alive = false; };
  }, [maps]);
  useEffect(() => {
    setDigSelId(null);
    setDigMultiIds([]);
  }, [mapId]);
  const digitalData = allDigital[mapId] ?? null;
  useEffect(() => {
    const q = normalizeDag(query); if (!q) { setHits([]); return; }
    const t = setTimeout(() => {
      api.search(q)
        .then(setHits)
        .catch(() => {
          // Local fallback if API is unreachable
          setHits(dags.filter((d) => d.dag.includes(q)).map((d) => ({ ...d, mapId, cal: serverCal })));
        });
    }, 200);
    return () => clearTimeout(t);
  }, [query, dags, mapId, serverCal]);

  const info = maps.find((m) => m.id === mapId);
  const defFt = (m?: MapInfo) => (m ? m.feetPerInch / m.ppi : 1);
  const ftPerPx = localCal[mapId] ?? serverCal ?? defFt(info);
  const calibrated = localCal[mapId] != null || serverCal != null;
  const sqft = (pts: Pt[], f = ftPerPx) => polyAreaPx(pts) * f * f;
  const canEdit = (d: Dag) => !!user && (user.role === "admin" || d.by === user.id);

  const mv: MeasureView[] = useMemo(() => measures.map((m) => {
    const area = m.kind === "poly" ? areaShort(sqft(m.pts)) : lenShort(distPx(m.pts[0], m.pts[1]) * ftPerPx);
    return { ...m, label: m.name ? `${m.name} · ${area}` : area };
  }), [measures, ftPerPx]);

  const selDag = sel?.kind === "dag" ? dags.find((d) => d.id === sel.id) : undefined;
  const selMs = sel?.kind === "ms" ? measures.find((m) => m.id === sel.id) : undefined;
  const selPts = selDag?.pts ?? (selMs?.kind === "poly" ? selMs.pts : undefined);
  const selAnalysis = useMemo(() => (selPts && selPts.length >= 3 ? analyzePolygon(selPts, ftPerPx) : null), [selPts, ftPerPx]);

  const digSelPlot = useMemo(() => digitalData?.plots.find((p) => p.id === digSelId) ?? null, [digitalData, digSelId]);
  const digSelAnalysis = useMemo(() => (digSelPlot ? analyzePolygon(digSelPlot.pts, ftPerPx) : null), [digSelPlot, ftPerPx]);
  const digTotalSqft = digitalData ? digitalData.totalAreaPx * ftPerPx * ftPerPx : 0;
  const digMultiSqft = useMemo(() => {
    if (!digitalData || digMultiIds.length === 0) return 0;
    const set = new Set(digMultiIds);
    return digitalData.plots.reduce((acc, p) => (set.has(p.id) ? acc + p.areaPx * ftPerPx * ftPerPx : acc), 0);
  }, [digitalData, digMultiIds, ftPerPx]);
  const shownDigPlots = useMemo(() => {
    if (!digitalData) return [];
    const q = normalizeDag(digFilter);
    let list = q ? digitalData.plots.filter((p) => String(p.id).includes(q)) : [...digitalData.plots];
    if (digSort === "desc") list.sort((a, b) => b.areaPx - a.areaPx);
    else if (digSort === "asc") list.sort((a, b) => a.areaPx - b.areaPx);
    else list.sort((a, b) => a.id - b.id);
    if (q) list.sort((a, b) => (String(a.id) === q ? -1 : String(b.id) === q ? 1 : 0));
    return list;
  }, [digitalData, digFilter, digSort]);

  const digSearchHits = useMemo(() => {
    const q = normalizeDag(query);
    if (!q) return [];
    const out: { mapId: string; plot: DigitalPlot }[] = [];
    for (const m of maps) {
      const dd = allDigital[m.id];
      if (!dd) continue;
      for (const plot of dd.plots) {
        if (String(plot.id).includes(q)) out.push({ mapId: m.id, plot });
      }
    }
    out.sort((a, b) => {
      const ae = String(a.plot.id) === q ? 0 : 1;
      const be = String(b.plot.id) === q ? 0 : 1;
      if (ae !== be) return ae - be;
      return a.plot.id - b.plot.id;
    });
    return out.slice(0, 30);
  }, [query, maps, allDigital]);

  const gotoDigHit = (targetMapId: string, plot: DigitalPlot) => {
    const switching = targetMapId !== mapId;
    if (switching) { setMapId(targetMapId); setMeasures([]); }
    setTab("digital");
    setTimeout(() => {
      setDigSelId(plot.id);
      setDigFocus({ key: Date.now(), pts: plot.pts });
    }, switching ? 250 : 60);
    if (window.innerWidth < 800) setOpen(true);
  };

  const onSelectDigitalPlot = (plot: DigitalPlot, zoom = false) => {
    setDigSelId(plot.id);
    if (digMultiMode) {
      setDigMultiIds((prev) => (prev.includes(plot.id) ? prev.filter((x) => x !== plot.id) : [...prev, plot.id]));
    }
    if (zoom) setDigFocus({ key: Date.now(), pts: plot.pts });
    if (window.innerWidth < 800) setOpen(true);
  };
  const saveDigitalAsDag = (plot: DigitalPlot) => {
    if (!user) return setShowAuth(true);
    const n = normalizeDag(window.prompt(`প্লট #${plot.id}-এর দাগ নম্বর লিখুন:`) || "");
    if (n) api.addDag(mapId, n, plot.pts).then((d) => { setDags((x) => [...x, d]); say(`দাগ ${d.dag} সংরক্ষিত হয়েছে`); }).catch(fail);
  };

  const select = (s: Sel, pts?: Pt[] | null) => { setSel(s); setEditId(null); if (pts) setFocus({ key: Date.now(), pts }); if (s) { setTab("measure"); setOpen(true); } };
  const startTool = (t: Tool) => {
    if (t === "dag" && !user) { setShowAuth(true); return; }
    setEditId(null); setTool(tool === t ? "none" : t); if (window.innerWidth < 800) setOpen(false);
  };

  const onShape = (pts: Pt[]) => {
    if (toolRef.current === "dag") {
      const n = normalizeDag(window.prompt("এই দাগের নম্বর (Dag number) লিখুন:") || "");
      if (n) api.addDag(mapId, n, pts).then((d) => { setDags((x) => [...x, d]); select({ kind: "dag", id: d.id }); }).catch(fail);
    } else { const id = uid(); setMeasures((m) => [...m, { id, kind: "poly", pts }]); select({ kind: "ms", id }); }
    setTool("none");
  };
  const onTwoPts = (a: Pt, b: Pt) => {
    if (toolRef.current === "cal") {
      const real = parseFloat(calDist) * UNIT_FT[calUnit];
      if (real > 0) {
        const v = real / distPx(a, b); setLocalCal((c) => ({ ...c, [mapId]: v }));
        if (user?.role === "admin") api.setCal(mapId, v).then(() => { setServerCal(v); say("Scale সবার জন্য সেভ হয়েছে"); }).catch(fail); else say("Scale শুধু আপনার জন্য প্রযোজ্য (admin সেভ করলে সবার জন্য হবে)");
      } else say("আগে real দূরত্ব লিখুন");
    } else setMeasures((m) => [...m, { id: uid(), kind: "line", pts: [a, b] }]);
    setTool("none");
  };
  const onEdit = (id: string, pts: Pt[]) => { setDags((l) => l.map((d) => (d.id === id ? { ...d, pts } : d))); api.updDag(mapId, id, { pts }).catch((e) => { fail(e); api.dags(mapId).then((r) => setDags(r.dags)); }); };
  const rename = (d: Dag) => { const n = normalizeDag(window.prompt("নতুন দাগ নম্বর:", d.dag) || ""); if (n) api.updDag(mapId, d.id, { dag: n }).then((u) => setDags((l) => l.map((x) => (x.id === d.id ? u : x)))).catch(fail); };
  const remove = (d: Dag) => { if (window.confirm(`দাগ ${d.dag} মুছবেন?`)) api.delDag(mapId, d.id).then(() => { setDags((l) => l.filter((x) => x.id !== d.id)); setSel(null); setEditId(null); }).catch(fail); };
  const savePlot = (pts: Pt[]) => {
    if (!user) return setShowAuth(true);
    const name = window.prompt("জমির নাম দিন:", "আমার জমি"); if (name) api.addPlot(mapId, name, pts).then((p) => { setPlots((l) => [...l, p]); say("সংরক্ষিত হয়েছে"); }).catch(fail);
  };
  const gotoHit = (h: SearchHit) => { if (h.mapId !== mapId) { setMapId(h.mapId); setMeasures([]); } setSel({ kind: "dag", id: h.id }); setTab("measure"); setTimeout(() => setFocus({ key: Date.now(), pts: h.pts }), h.mapId !== mapId ? 700 : 0); };
  const openPlot = (p: Plot) => {
    if (p.mapId !== mapId) { setMapId(p.mapId); setMeasures([]); }
    setMeasures((m) => (m.some((x) => x.id === p.id) ? m : [...m, { id: p.id, kind: "poly", pts: p.pts, name: p.name }]));
    setTimeout(() => select({ kind: "ms", id: p.id }, p.pts), p.mapId !== mapId ? 700 : 0);
  };
  const exportJson = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify({ mapId, dags: dags.map((d) => ({ dag: d.dag, pts: d.pts })) }, null, 1)], { type: "application/json" })); a.download = `dags-${mapId}.json`; a.click(); };
  const importJson = async (f?: File) => { if (!f) return; if (!user) return setShowAuth(true); try { const j = JSON.parse(await f.text()); const r = await api.bulk(mapId, j.dags ?? []); say(`${r.added}টি দাগ যোগ হয়েছে`); setDags((await api.dags(mapId)).dags); } catch (e: any) { fail(e); } };
  const logout = () => { setToken(""); setUser(null); setEditId(null); };

  if (!info) return <div className="loading">লোড হচ্ছে…</div>;
  const T = (t: Tool, icon: JSX.Element, label: string) => <button className={"tool" + (tool === t ? " on" : "")} onClick={() => startTool(t)} title={label}>{icon}<span>{label}</span></button>;
  const TabB = (t: Tab, icon: JSX.Element, label: string) => <button className={"tab" + (tab === t ? " on" : "")} onClick={() => { setTab(t); setOpen(true); }}>{icon}<span>{label}</span></button>;
  const shownDags = [...dags].filter((d) => !filter || d.dag.includes(normalizeDag(filter))).sort((a, b) => a.dag.localeCompare(b.dag, undefined, { numeric: true }));

  return (
    <div className="app">
      <header className="top">
        <div className="brand"><MapIcon size={20} /><b>মৌজা ম্যাপ</b></div>
        <select value={mapId} onChange={(e) => { setMapId(e.target.value); setMeasures([]); setSel(null); setTool("none"); setEditId(null); }}>{maps.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
        {user ? <div className="who"><span className="avatar">{user.name[0]?.toUpperCase()}</span><span className="uname">{user.name}{user.role === "admin" ? " · admin" : ""}</span><button className="icon-btn" onClick={logout} title="লগআউট"><LogOut size={18} /></button></div>
          : <button className="btn primary" onClick={() => setShowAuth(true)}><UserIcon size={16} /> লগইন</button>}
      </header>

      <div className="body">
        <section className={"panel" + (open ? " open" : "")}>
          <nav className="tabs">{TabB("digital", <Layers size={18} />, "ডিজিটাল")}{TabB("search", <Search size={18} />, "খুঁজুন")}{TabB("measure", <Ruler size={18} />, "পরিমাপ")}{TabB("dags", <List size={18} />, "দাগ")}{TabB("plots", <Bookmark size={18} />, "আমার জমি")}
            <button className="icon-btn toggle" onClick={() => setOpen(!open)}>{open ? <ChevronDown size={20} /> : <ChevronUp size={20} />}</button></nav>
          <div className="content">
            {tab === "digital" && <>
              {digitalLoading && <div className="empty"><Layers size={28} /><p>ডিজিটাল ম্যাপ লোড হচ্ছে…</p></div>}
              {!digitalLoading && !digitalData && <div className="empty"><Layers size={28} /><p>এই শিটের ডিজিটাল ম্যাপ এখনো তৈরি করা হয়নি।</p></div>}
              {digitalData && <>
                <div className="card dig-summary">
                  <div className="row between"><b>পুরো ম্যাপের ডিজিটাল হিসাব</b><span className="chip">{digitalData.plotCount}টি প্লট</span></div>
                  <div className="big">{(digTotalSqft / SQFT.acre).toLocaleString("en-US", { maximumFractionDigits: 2 })} <small>একর</small></div>
                  <div className="muted sm">
                    {(digTotalSqft / SQFT.decimal).toLocaleString("en-US", { maximumFractionDigits: 1 })} শতাংশ · {(digTotalSqft / SQFT.bigha).toLocaleString("en-US", { maximumFractionDigits: 2 })} বিঘা · {(digTotalSqft / SQFT.katha).toLocaleString("en-US", { maximumFractionDigits: 1 })} কাঠা
                  </div>
                </div>

                {digMultiIds.length > 0 && (
                  <div className="card sel">
                    <div className="row between"><b>একসাথে নির্বাচিত ({digMultiIds.length}টি প্লট)</b><button className="icon-btn" onClick={() => setDigMultiIds([])}><X size={16} /></button></div>
                    <div className="big">{(digMultiSqft / SQFT.decimal).toLocaleString("en-US", { maximumFractionDigits: 3 })} <small>শতাংশ</small></div>
                    <div className="muted sm">
                      {digMultiSqft.toLocaleString("en-US", { maximumFractionDigits: 1 })} sq ft · {(digMultiSqft / SQFT.katha).toLocaleString("en-US", { maximumFractionDigits: 2 })} কাঠা · {(digMultiSqft / SQFT.bigha).toLocaleString("en-US", { maximumFractionDigits: 3 })} বিঘা
                    </div>
                  </div>
                )}

                {digSelPlot && digSelAnalysis ? (
                  <div className="card">
                    <div className="row between">
                      <b>প্লট #{digSelPlot.id}</b>
                      <button className="icon-btn" onClick={() => setDigSelId(null)}><X size={16} /></button>
                    </div>
                    <div className="big">{areaRows(digSelAnalysis.areaSqft)[2][1]} <small>শতাংশ</small></div>
                    <table><tbody>
                      {areaRows(digSelAnalysis.areaSqft).map(([k, v]) => <tr key={k}><td>{k}</td><td>{v}</td></tr>)}
                      <tr><td>পরিসীমা</td><td>{lenShort(digSelAnalysis.perimeterFt)}</td></tr>
                    </tbody></table>
                    <div className="row wrap">
                      <button className="btn primary" onClick={() => { setReportCustom({ title: `প্লট #${digSelPlot.id}`, pts: digSelPlot.pts }); setReportMode("digital"); }}><Compass size={16} /> ডিজিটাল নকশা</button>
                      <button className="btn" onClick={() => { setReportCustom({ title: `প্লট #${digSelPlot.id}`, pts: digSelPlot.pts }); setReportMode("both"); }}><Printer size={16} /> রিপোর্ট PDF</button>
                      <button className="btn" onClick={() => saveDigitalAsDag(digSelPlot)}><Save size={16} /> দাগ সেভ</button>
                    </div>
                    <div className="sides-box">
                      <div className="row between"><b>সব দিকের বাহুর দৈর্ঘ্য</b><span className="muted sm">{digSelAnalysis.edges.length}টি বাহু</span></div>
                      <table className="sides-mini">
                        <thead><tr><th>বাহু</th><th>দিক</th><th>ফুট</th><th>ফুট-ইঞ্চি</th></tr></thead>
                        <tbody>
                          {digSelAnalysis.edges.map((e) => (
                            <tr key={e.name}>
                              <td><b>{e.name}</b></td>
                              <td>{e.sideBn}</td>
                              <td>{e.ft.toFixed(1)} ft</td>
                              <td>{lenFeetInch(e.ft)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {digSelAnalysis.diagonals.length > 0 && (
                        <div className="diag-row">
                          {digSelAnalysis.diagonals.map((d) => (
                            <span key={d.name} className="chip">কর্ণ {d.name}: {d.ft.toFixed(1)} ft</span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="card">
                    <p className="muted sm" style={{ margin: 0 }}>ম্যাপের যেকোনো প্লটে ক্লিক/ট্যাপ করলে সাথে সাথে ওই জমির সব দিকের বাহুর দৈর্ঘ্য ও মোট পরিমাণ দেখাবে — আলাদা করে আঁকতে হবে না!</p>
                  </div>
                )}

                <div className="row">
                  <div className="field grow">
                    <Search size={15} />
                    <input
                      inputMode="numeric"
                      placeholder="প্লট # খুঁজুন (Enter চাপুন)"
                      value={digFilter}
                      onChange={(e) => setDigFilter(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter" && shownDigPlots[0]) onSelectDigitalPlot(shownDigPlots[0], true); }}
                    />
                    {digFilter && <button className="icon-btn" onClick={() => setDigFilter("")}><X size={15} /></button>}
                  </div>
                  <select value={digSort} onChange={(e) => setDigSort(e.target.value as any)} title="সাজান">
                    <option value="id">নম্বর (#)</option>
                    <option value="desc">বড় → ছোট</option>
                    <option value="asc">ছোট → বড়</option>
                  </select>
                </div>
                <div className="dig-list">
                  {shownDigPlots.slice(0, 120).map((pl) => {
                    const sq = pl.areaPx * ftPerPx * ftPerPx;
                    return (
                      <div key={pl.id} className={"card click slim" + (digSelId === pl.id ? " sel" : "")} onClick={() => onSelectDigitalPlot(pl, true)}>
                        <div><b>প্লট #{pl.id}</b><span className="muted sm"> · {pl.pts.length} বাহু</span></div>
                        <span className="chip">{areaShort(sq)}</span>
                      </div>
                    );
                  })}
                  {shownDigPlots.length > 120 && <p className="muted sm" style={{ textAlign: "center" }}>আরও {shownDigPlots.length - 120}টি প্লট আছে — সরাসরি ম্যাপে ক্লিক করুন বা নম্বর দিয়ে খুঁজুন।</p>}
                </div>
              </>}
            </>}

            {tab === "search" && <>
              <div className="field">
                <Search size={16} />
                <input
                  inputMode="numeric"
                  placeholder="দাগ বা প্লট নম্বর লিখুন (১২৩ / 123)"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      if (hits[0]) gotoHit(hits[0]);
                      else if (digSearchHits[0]) gotoDigHit(digSearchHits[0].mapId, digSearchHits[0].plot);
                    }
                  }}
                />
                {query && <button className="icon-btn" onClick={() => setQuery("")}><X size={16} /></button>}
              </div>
              {normalizeDag(query) && hits.length === 0 && digSearchHits.length === 0 && (
                <p className="muted">এই দাগ বা প্লট নম্বর পাওয়া যায়নি। ম্যাপে "দাগ আঁকুন" দিয়ে যোগ করুন।</p>
              )}
              {hits.length > 0 && <>
                <div className="muted sm" style={{ fontWeight: 600 }}>সংরক্ষিত দাগ ({hits.length}টি)</div>
                {hits.map((h) => <div key={h.mapId + h.id} className={"card click" + (sel?.id === h.id ? " sel" : "")} onClick={() => gotoHit(h)}>
                  <div><b>দাগ {h.dag}</b><div className="muted sm">{maps.find((m) => m.id === h.mapId)?.name}</div></div>
                  <span className="chip">{areaShort(sqft(h.pts, h.cal ?? defFt(maps.find((m) => m.id === h.mapId))))}</span></div>)}
              </>}
              {digSearchHits.length > 0 && <>
                <div className="muted sm" style={{ fontWeight: 600 }}>ডিজিটাল ম্যাপের প্লট ({digSearchHits.length}টি)</div>
                {digSearchHits.map(({ mapId: mid, plot }) => {
                  const mInfo = maps.find((m) => m.id === mid);
                  const fpx = mid === mapId ? ftPerPx : defFt(mInfo);
                  return (
                    <div key={mid + "-" + plot.id} className={"card click" + (mid === mapId && digSelId === plot.id ? " sel" : "")} onClick={() => gotoDigHit(mid, plot)}>
                      <div><b>প্লট #{plot.id}</b><div className="muted sm">{mInfo?.name} · {plot.pts.length} বাহু</div></div>
                      <span className="chip">{areaShort(plot.areaPx * fpx * fpx)}</span>
                    </div>
                  );
                })}
              </>}
              {!query && <div className="empty"><Search size={30} /><p>দাগ বা প্লট নম্বর লিখে খুঁজুন (বাংলা বা ইংরেজি), অথবা "ডিজিটাল" ট্যাবে যেকোনো প্লটে ক্লিক করুন।</p></div>}
            </>}

            {tab === "measure" && <>
              {selPts ? <div className="card">
                <div className="row between"><b>{selDag ? `দাগ ${selDag.dag}` : selMs?.name || "পরিমাপকৃত এলাকা"}</b><button className="icon-btn" onClick={() => { setSel(null); setEditId(null); }}><X size={16} /></button></div>
                {selDag?.byName && <div className="muted sm">যোগ করেছেন: {selDag.byName}</div>}
                <div className="big">{areaRows(sqft(selPts))[2][1]} <small>শতাংশ</small></div>
                <table><tbody>{areaRows(sqft(selPts)).map(([k, v]) => <tr key={k}><td>{k}</td><td>{v}</td></tr>)}<tr><td>পরিসীমা</td><td>{lenShort(perimeterPx(selPts) * ftPerPx)}</td></tr></tbody></table>
                <div className="row wrap">
                  <button className="btn primary" onClick={() => setReportMode("digital")}><Compass size={16} /> ডিজিটাল ম্যাপ</button>
                  <button className="btn" onClick={() => setReportMode("both")}><Printer size={16} /> রিপোর্ট PDF</button>
                  {selDag && canEdit(selDag) && <>
                    <button className={"btn" + (editId === selDag.id ? " on" : "")} onClick={() => { setEditId(editId ? null : selDag.id); if (window.innerWidth < 800) setOpen(false); }}>{editId ? <><Check size={16} /> এডিট শেষ</> : <><Pencil size={16} /> আকৃতি এডিট</>}</button>
                    <button className="btn" onClick={() => rename(selDag)}>নম্বর বদলান</button>
                    <button className="btn danger" onClick={() => remove(selDag)}><Trash2 size={16} /></button></>}
                  {selMs && <><button className="btn" onClick={() => savePlot(selMs.pts)}><Save size={16} /> সংরক্ষণ</button>
                    <button className="btn danger" onClick={() => { setMeasures((m) => m.filter((x) => x.id !== selMs.id)); setSel(null); }}><Trash2 size={16} /></button></>}
                </div>
                {editId && <p className="muted sm">বেগুনি কোণার বিন্দু টেনে আকৃতি ঠিক করুন, মাঝের বিন্দু টেনে নতুন কোণা যোগ করুন, পুরো আকৃতি সরাতে ভেতরে ধরে টানুন। স্বয়ংক্রিয়ভাবে সেভ হয়।</p>}
                {selAnalysis && (
                  <div className="sides-box">
                    <div className="row between"><b>সব দিকের বাহুর দৈর্ঘ্য</b><span className="muted sm">{selAnalysis.edges.length}টি বাহু</span></div>
                    <table className="sides-mini">
                      <thead><tr><th>বাহু</th><th>দিক</th><th>ফুট</th><th>ফুট-ইঞ্চি</th></tr></thead>
                      <tbody>
                        {selAnalysis.edges.map((e) => (
                          <tr key={e.name}>
                            <td><b>{e.name}</b></td>
                            <td>{e.sideBn}</td>
                            <td>{e.ft.toFixed(1)} ft</td>
                            <td>{lenFeetInch(e.ft)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {selAnalysis.diagonals.length > 0 && (
                      <div className="diag-row">
                        {selAnalysis.diagonals.map((d) => (
                          <span key={d.name} className="chip">কর্ণ {d.name}: {d.ft.toFixed(1)} ft</span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div> : <div className="empty"><Ruler size={30} /><p>ম্যাপে এলাকা আঁকুন বা কোনো দাগ সিলেক্ট করুন — এখানে মাপ দেখাবে।</p></div>}

              <div className="card">
                <b>Scale calibration</b>
                <p className="muted sm">এখন: 1 px = {ftPerPx.toFixed(4)} ft {calibrated ? "(calibrated)" : `(auto: ${info.feetPerInch} ft/inch ÷ ${info.ppi} ppi)`}. ম্যাপের scale bar বা জানা দূরত্বের দুই প্রান্তে ক্লিক করুন।</p>
                <div className="row"><input className="grow" inputMode="decimal" placeholder="real দূরত্ব" value={calDist} onChange={(e) => setCalDist(e.target.value)} />
                  <select value={calUnit} onChange={(e) => setCalUnit(e.target.value)}><option value="ft">ft</option><option value="m">m</option><option value="chain">chain</option></select>
                  <button className={"btn" + (tool === "cal" ? " on" : "")} onClick={() => startTool("cal")}><Crosshair size={16} /> ২ বিন্দু</button></div>
                {calibrated && <button className="link" onClick={() => { setLocalCal((c) => { const n = { ...c }; delete n[mapId]; return n; }); if (user?.role === "admin") api.setCal(mapId, null).then(() => setServerCal(null)).catch(fail); else setServerCal(null); }}>↩ auto scale-এ ফিরুন</button>}
              </div>
            </>}

            {tab === "dags" && <>
              <div className="field"><Search size={16} /><input placeholder="এই শিটের দাগ ফিল্টার" value={filter} onChange={(e) => setFilter(e.target.value)} /></div>
              <div className="row"><button className="btn" onClick={exportJson}><Download size={16} /> Export</button><button className="btn" onClick={() => fileRef.current?.click()}><Upload size={16} /> Import</button><span className="muted sm grow right">মোট {dags.length}টি</span></div>
              <input ref={fileRef} type="file" accept=".json" hidden onChange={(e) => { importJson(e.target.files?.[0]); e.target.value = ""; }} />
              {shownDags.map((d) => <div key={d.id} className={"card click slim" + (sel?.id === d.id ? " sel" : "")} onClick={() => select({ kind: "dag", id: d.id }, d.pts)}><b>দাগ {d.dag}</b><span className="chip">{areaShort(sqft(d.pts))}</span></div>)}
              {dags.length === 0 && <div className="empty"><List size={30} /><p>এই শিটে এখনো কোনো দাগ নেই। লগইন করে "দাগ আঁকুন" দিয়ে যোগ করুন।</p></div>}
            </>}

            {tab === "plots" && <>
              {!user && <div className="empty"><Bookmark size={30} /><p>নিজের জমি সংরক্ষণ করতে লগইন করুন।</p><button className="btn primary" onClick={() => setShowAuth(true)}>লগইন</button></div>}
              {user && plots.length === 0 && <div className="empty"><Bookmark size={30} /><p>কোনো সংরক্ষিত জমি নেই। এলাকা এঁকে "সংরক্ষণ" চাপুন।</p></div>}
              {plots.map((p) => <div key={p.id} className="card click" onClick={() => openPlot(p)}><div><b>{p.name}</b><div className="muted sm">{maps.find((m) => m.id === p.mapId)?.name}</div></div>
                <div className="row"><span className="chip">{areaShort(sqft(p.pts, p.mapId === mapId ? ftPerPx : defFt(maps.find((m) => m.id === p.mapId))))}</span>
                  <button className="icon-btn" onClick={(e) => { e.stopPropagation(); api.delPlot(p.id).then(() => setPlots((l) => l.filter((x) => x.id !== p.id))); }}><Trash2 size={16} /></button></div></div>)}
            </>}
          </div>
        </section>

        <div className="mapbox">
          {tab === "digital" && digitalData ? (
            <>
              <div className="toolbar dig-toolbar">
                <button className={"tool" + (digMultiMode ? " on" : "")} onClick={() => { setDigMultiMode(!digMultiMode); if (digMultiMode) setDigMultiIds([]); }} title="একাধিক প্লট একসাথে যোগ করুন">
                  <Plus size={17} /><span>একাধিক প্লট</span>
                </button>
                <select className="tb-select" value={digSideUnit} onChange={(e) => setDigSideUnit(e.target.value as SideUnit)} title="বাহুর একক">
                  <option value="ft">ফুট (ft)</option>
                  <option value="ftin">ফুট-ইঞ্চি</option>
                  <option value="m">মিটার (m)</option>
                  <option value="link">লিঙ্ক</option>
                </select>
                <label className="tb-slider" title="মূল মৌজা স্ক্যান ব্যাকগ্রাউন্ড">
                  <Eye size={16} />
                  <span>স্ক্যান</span>
                  <input type="range" min={0} max={65} value={Math.round(digScanOpacity * 100)} onChange={(e) => setDigScanOpacity(Number(e.target.value) / 100)} />
                </label>
              </div>
              <DigitalMapViewer
                info={info}
                data={digitalData}
                ftPerPx={ftPerPx}
                selectedId={digSelId}
                multiIds={digMultiIds}
                sideUnit={digSideUnit}
                scanOpacity={digScanOpacity}
                focus={digFocus}
                onSelect={(pl) => onSelectDigitalPlot(pl, false)}
              />
            </>
          ) : (
            <>
              <div className="toolbar">
                {T("poly", <Pentagon size={18} />, "এলাকা")}{T("rect", <Square size={18} />, "আয়তক্ষেত্র")}{T("dist", <Ruler size={18} />, "দূরত্ব")}{T("dag", <Plus size={18} />, "দাগ আঁকুন")}
                <button className="tool" onClick={() => { setMeasures([]); setSel(selDag ? sel : null); }} title="মাপ মুছুন"><Eraser size={18} /><span>মুছুন</span></button>
              </div>
              {(tool !== "none" || editId) && <div className="hint-bar"><span>{editId ? "এডিট মোড: কোণা টেনে আকৃতি ঠিক করুন" : TOOL_HINT[tool]}</span><button className="icon-btn" onClick={() => { setTool("none"); setEditId(null); }}><X size={16} /></button></div>}
              <MapViewer info={info} tool={tool} dags={dags} measures={mv} ftPerPx={ftPerPx} selectedPts={selPts} highlightId={selDag?.id ?? null} editId={editId} focus={focus} onShape={onShape} onTwoPts={onTwoPts} onPick={(id) => select({ kind: "dag", id })} onPickMeasure={(id) => select({ kind: "ms", id })} onEdit={onEdit} />
            </>
          )}
        </div>
      </div>

      {toast && <div className="toast">{toast}</div>}
      {showAuth && <AuthModal onClose={() => setShowAuth(false)} onDone={(u) => { setUser(u); setShowAuth(false); say(`স্বাগতম, ${u.name}`); }} />}
      {reportMode && (reportCustom?.pts ?? selPts) && (
        <Report
          info={info}
          title={reportCustom?.title ?? (selDag ? `দাগ নং ${selDag.dag}` : selMs?.name || "পরিমাপকৃত এলাকা")}
          pts={(reportCustom?.pts ?? selPts)!}
          sqft={sqft((reportCustom?.pts ?? selPts)!)}
          perimeterFt={perimeterPx((reportCustom?.pts ?? selPts)!) * ftPerPx}
          ftPerPx={ftPerPx}
          calibrated={calibrated}
          by={user?.name}
          initialMode={reportMode}
          onClose={() => { setReportMode(null); setReportCustom(null); }}
        />
      )}
    </div>
  );
}
