import { useEffect, useMemo, useRef, useState } from "react";
import { Download, FileCode, Printer, X } from "lucide-react";
import DigitalPlotSvg, { formatEdgeLen, SideUnit } from "./DigitalPlotSvg";
import { analyzePolygon } from "./geometry";
import { MapInfo, Pt } from "./types";
import { areaRows, lenFeetInch, lenShort } from "./units";

interface Props {
  info: MapInfo;
  title: string;
  pts: Pt[];
  sqft: number;
  perimeterFt: number;
  ftPerPx: number;
  calibrated: boolean;
  by?: string;
  initialMode?: "digital" | "scan" | "both";
  onClose: () => void;
}

const NICE = [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
const load = (src: string) =>
  new Promise<HTMLImageElement | null>((res) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => res(null);
    i.src = src;
  });

export default function Report(p: Props) {
  const cv = useRef<HTMLCanvasElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [mode, setMode] = useState<"digital" | "scan" | "both">(p.initialMode ?? "digital");
  const [unit, setUnit] = useState<SideUnit>("ft");
  const [showAngles, setShowAngles] = useState(true);
  const [showDiagonals, setShowDiagonals] = useState(true);
  const [showDirections, setShowDirections] = useState(true);
  const [showGrid, setShowGrid] = useState(true);

  const analysis = useMemo(() => analyzePolygon(p.pts, p.ftPerPx), [p.pts, p.ftPerPx]);
  const showScan = mode === "scan" || mode === "both";
  const showDigital = mode === "digital" || mode === "both";

  useEffect(() => {
    if (!showScan) return;
    let cancelled = false;
    (async () => {
      const { width: W, height: H, maxZoom: N, id } = p.info;
      const xs = p.pts.map((q) => q[0]), ys = p.pts.map((q) => q[1]);
      const bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
      const pad = 0.35 * Math.max(bw, bh) + 80;
      const x0 = Math.max(0, Math.min(...xs) - pad), y0 = Math.max(0, Math.min(...ys) - pad);
      const x1 = Math.min(W, Math.max(...xs) + pad), y1 = Math.min(H, Math.max(...ys) + pad);
      let z = N;
      for (; z > 0; z--) {
        const f = 2 ** (N - z);
        if (Math.max(x1 - x0, y1 - y0) / f <= 1400) break;
      }
      const f = 2 ** (N - z), cw = Math.ceil((x1 - x0) / f), ch = Math.ceil((y1 - y0) / f);
      const c = cv.current;
      if (!c || cancelled) return;
      c.width = cw;
      c.height = ch;
      const g = c.getContext("2d")!;
      g.fillStyle = "#fff";
      g.fillRect(0, 0, cw, ch);
      const jobs: Promise<void>[] = [];
      for (let ty = Math.floor(y0 / f / 256); ty <= Math.floor(y1 / f / 256); ty++)
        for (let tx = Math.floor(x0 / f / 256); tx <= Math.floor(x1 / f / 256); tx++)
          jobs.push(
            load(`${import.meta.env.BASE_URL}maps/${id}/${z}/${tx}/${ty}.jpg`).then((im) => {
              if (im && !cancelled) g.drawImage(im, tx * 256 - x0 / f, ty * 256 - y0 / f);
            })
          );
      await Promise.all(jobs);
      if (cancelled) return;

      // Polygon fill & outline
      g.beginPath();
      p.pts.forEach(([x, y], i) => {
        const X = (x - x0) / f, Y = (y - y0) / f;
        i ? g.lineTo(X, Y) : g.moveTo(X, Y);
      });
      g.closePath();
      g.fillStyle = "rgba(15,118,110,.16)";
      g.fill();
      g.lineWidth = Math.max(2.5, cw / 380);
      g.strokeStyle = "#e11d48";
      g.stroke();

      // Draw side length pills on the scan canvas
      const fontSize = Math.max(11, Math.round(cw / 65));
      g.font = `700 ${fontSize}px sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      analysis.edges.forEach((e) => {
        const mx = (e.mid[0] - x0) / f + e.normal[0] * (fontSize * 1.1);
        const my = (e.mid[1] - y0) / f + e.normal[1] * (fontSize * 1.1);
        const label = formatEdgeLen(e.ft, unit);
        const tw = g.measureText(label).width + 12;
        const th = fontSize + 8;
        g.fillStyle = "rgba(255,255,255,0.92)";
        g.strokeStyle = "#0f766e";
        g.lineWidth = 1.2;
        g.beginPath();
        g.roundRect(mx - tw / 2, my - th / 2, tw, th, 4);
        g.fill();
        g.stroke();
        g.fillStyle = "#0b5a54";
        g.fillText(label, mx, my);
      });

      // Draw vertex badges (A, B, C...)
      const r = Math.max(9, Math.round(cw / 85));
      g.font = `700 ${Math.max(10, Math.round(r * 1.15))}px sans-serif`;
      analysis.vertices.forEach((v) => {
        const vx = (v.pt[0] - x0) / f;
        const vy = (v.pt[1] - y0) / f;
        g.beginPath();
        g.arc(vx, vy, r, 0, Math.PI * 2);
        g.fillStyle = "#1c2321";
        g.fill();
        g.strokeStyle = "#ffffff";
        g.lineWidth = 1.5;
        g.stroke();
        g.fillStyle = "#ffffff";
        g.fillText(v.label, vx, vy + 0.5);
      });

      // Scale bar
      const ft = NICE.find((n) => n / p.ftPerPx / f >= cw * 0.12) ?? 100;
      const len = ft / p.ftPerPx / f, bx = 16, by = ch - 22;
      g.textAlign = "left";
      g.textBaseline = "alphabetic";
      g.fillStyle = "rgba(255,255,255,.92)";
      g.fillRect(bx - 8, by - 24, len + 68, 40);
      g.fillStyle = "#111";
      g.fillRect(bx, by, len, 5);
      g.font = "600 13px sans-serif";
      g.fillText(`${ft} ft`, bx, by - 8);
    })();
    return () => {
      cancelled = true;
    };
  }, [showScan, p.info, p.pts, p.ftPerPx, analysis, unit]);

  const safeFile = p.title.replace(/[^\w\u0980-\u09FF-]+/g, "_") || "digital-map";

  const downloadSvg = () => {
    const el = svgRef.current;
    if (!el) return;
    const xml = new XMLSerializer().serializeToString(el);
    const blob = new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${xml}`], { type: "image/svg+xml;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${safeFile}-digital-map.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const downloadPng = () => {
    if (mode === "scan" && cv.current) {
      const a = document.createElement("a");
      a.href = cv.current.toDataURL("image/png");
      a.download = `${safeFile}-mouza-map.png`;
      a.click();
      return;
    }
    const el = svgRef.current;
    if (!el) return;
    const xml = new XMLSerializer().serializeToString(el);
    const blob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const out = document.createElement("canvas");
      out.width = 1800;
      out.height = 1280;
      const ctx = out.getContext("2d")!;
      ctx.fillStyle = "#fcfbf7";
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(img, 0, 0, out.width, out.height);
      URL.revokeObjectURL(url);
      const a = document.createElement("a");
      a.href = out.toDataURL("image/png");
      a.download = `${safeFile}-digital-map.png`;
      a.click();
    };
    img.src = url;
  };

  const rows = areaRows(p.sqft);
  const f = (n: number, d = 2) => n.toLocaleString("en-US", { maximumFractionDigits: d });

  return (
    <div className="report-wrap">
      <div className="report-bar no-print">
        <b>ডিজিটাল ম্যাপ ও রিপোর্ট</b>
        <div className="seg">
          <button className={mode === "digital" ? "on" : ""} onClick={() => setMode("digital")}>ডিজিটাল নকশা</button>
          <button className={mode === "scan" ? "on" : ""} onClick={() => setMode("scan")}>মৌজা ম্যাপ</button>
          <button className={mode === "both" ? "on" : ""} onClick={() => setMode("both")}>দুটোই</button>
        </div>
        <button className="btn" onClick={downloadPng}><Download size={16} /> PNG</button>
        {showDigital && <button className="btn" onClick={downloadSvg}><FileCode size={16} /> SVG</button>}
        <button className="btn primary" onClick={() => window.print()}><Printer size={16} /> প্রিন্ট / PDF</button>
        <button className="btn" onClick={p.onClose}><X size={16} /> বন্ধ</button>
      </div>

      {showDigital && (
        <div className="report-controls no-print">
          <label>
            বাহুর একক:
            <select value={unit} onChange={(e) => setUnit(e.target.value as SideUnit)}>
              <option value="ft">ফুট (ft)</option>
              <option value="ftin">ফুট-ইঞ্চি (ft-in)</option>
              <option value="m">মিটার (m)</option>
              <option value="link">লিঙ্ক (link)</option>
            </select>
          </label>
          <label className="chk"><input type="checkbox" checked={showDirections} onChange={(e) => setShowDirections(e.target.checked)} /> দিক (উত্তর/দক্ষিণ)</label>
          <label className="chk"><input type="checkbox" checked={showAngles} onChange={(e) => setShowAngles(e.target.checked)} /> কোণ (°)</label>
          {analysis.diagonals.length > 0 && (
            <label className="chk"><input type="checkbox" checked={showDiagonals} onChange={(e) => setShowDiagonals(e.target.checked)} /> কর্ণ (Diagonals)</label>
          )}
          <label className="chk"><input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} /> গ্রিড</label>
        </div>
      )}

      <div className="report">
        <h1>জমির ডিজিটাল ম্যাপ ও পরিমাপ রিপোর্ট</h1>
        <div className="meta">
          <span><b>{p.title}</b></span>
          <span>{p.info.name}</span>
          <span>{new Date().toLocaleDateString("bn-BD", { dateStyle: "long" })}</span>
        </div>

        {showDigital && (
          <div className="report-visual">
            <DigitalPlotSvg
              ref={svgRef}
              info={p.info}
              title={p.title}
              pts={p.pts}
              ftPerPx={p.ftPerPx}
              calibrated={p.calibrated}
              unit={unit}
              showAngles={showAngles}
              showDiagonals={showDiagonals}
              showDirections={showDirections}
              showGrid={showGrid}
            />
          </div>
        )}

        {showScan && (
          <div className="report-visual">
            {mode === "both" && <h3 className="subhead">মৌজা ম্যাপের অবস্থান (স্ক্যান ওভারলে)</h3>}
            <canvas ref={cv} />
          </div>
        )}

        <div className="report-grid">
          <div>
            <h3 className="subhead">মোট জমির পরিমাণ</h3>
            <table>
              <tbody>
                {rows.map(([k, v]) => <tr key={k}><td>{k}</td><td>{v}</td></tr>)}
                <tr><td>পরিসীমা (Perimeter)</td><td>{lenShort(p.perimeterFt)}</td></tr>
                <tr><td>Scale</td><td>1 px = {p.ftPerPx.toFixed(4)} ft {p.calibrated ? "(calibrated)" : "(auto)"}</td></tr>
                {p.by && <tr><td>প্রস্তুতকারী</td><td>{p.by}</td></tr>}
              </tbody>
            </table>
          </div>

          <div>
            <h3 className="subhead">সব দিকের বাহুর দৈর্ঘ্য ({analysis.edges.length}টি বাহু)</h3>
            <table className="sides-table">
              <thead>
                <tr>
                  <th>বাহু</th>
                  <th>দিক</th>
                  <th>ফুট</th>
                  <th>ফুট-ইঞ্চি</th>
                  <th>মিটার</th>
                  <th>লিঙ্ক</th>
                </tr>
              </thead>
              <tbody>
                {analysis.edges.map((e) => (
                  <tr key={e.name}>
                    <td><b>{e.name}</b></td>
                    <td>{e.sideBn}</td>
                    <td>{f(e.ft, 2)}</td>
                    <td>{lenFeetInch(e.ft)}</td>
                    <td>{f(e.m, 2)}</td>
                    <td>{f(e.link, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {analysis.diagonals.length > 0 && (
              <>
                <h3 className="subhead" style={{ marginTop: 14 }}>কর্ণের দৈর্ঘ্য (Diagonals)</h3>
                <table className="sides-table">
                  <thead>
                    <tr>
                      <th>কর্ণ</th>
                      <th>ফুট</th>
                      <th>ফুট-ইঞ্চি</th>
                      <th>মিটার</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analysis.diagonals.map((d) => (
                      <tr key={d.name}>
                        <td><b>{d.name}</b></td>
                        <td>{f(d.ft, 2)}</td>
                        <td>{lenFeetInch(d.ft)}</td>
                        <td>{f(d.m, 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </div>
        </div>

        <p className="disc">⚠ এটি স্ক্যান করা মৌজা ম্যাপ থেকে প্রাপ্ত আনুমানিক ডিজিটাল পরিমাপ। আইনি/রেজিস্ট্রেশন কাজে সরকারি জরিপ বা লাইসেন্সধারী সার্ভেয়ারের মাপই চূড়ান্ত।</p>
      </div>
    </div>
  );
}
