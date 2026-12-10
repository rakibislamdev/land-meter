import { useEffect, useRef } from "react";
import { Printer, X } from "lucide-react";
import { MapInfo, Pt } from "./types";
import { areaRows, lenShort } from "./units";

interface Props { info: MapInfo; title: string; pts: Pt[]; sqft: number; perimeterFt: number; ftPerPx: number; calibrated: boolean; by?: string; onClose: () => void; }
const NICE = [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
const load = (src: string) => new Promise<HTMLImageElement | null>((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });

export default function Report(p: Props) {
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    (async () => {
      const { width: W, height: H, maxZoom: N, id } = p.info;
      const xs = p.pts.map((q) => q[0]), ys = p.pts.map((q) => q[1]);
      const bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
      const pad = 0.35 * Math.max(bw, bh) + 60;
      const x0 = Math.max(0, Math.min(...xs) - pad), y0 = Math.max(0, Math.min(...ys) - pad);
      const x1 = Math.min(W, Math.max(...xs) + pad), y1 = Math.min(H, Math.max(...ys) + pad);
      let z = N; for (; z > 0; z--) { const f = 2 ** (N - z); if (Math.max(x1 - x0, y1 - y0) / f <= 1400) break; }
      const f = 2 ** (N - z), cw = Math.ceil((x1 - x0) / f), ch = Math.ceil((y1 - y0) / f);
      const c = cv.current!; c.width = cw; c.height = ch;
      const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, cw, ch);
      const jobs: Promise<void>[] = [];
      for (let ty = Math.floor(y0 / f / 256); ty <= Math.floor(y1 / f / 256); ty++)
        for (let tx = Math.floor(x0 / f / 256); tx <= Math.floor(x1 / f / 256); tx++)
          jobs.push(load(`${import.meta.env.BASE_URL}maps/${id}/${z}/${tx}/${ty}.jpg`).then((im) => { if (im) g.drawImage(im, tx * 256 - x0 / f, ty * 256 - y0 / f); }));
      await Promise.all(jobs);
      g.beginPath(); p.pts.forEach(([x, y], i) => { const X = (x - x0) / f, Y = (y - y0) / f; i ? g.lineTo(X, Y) : g.moveTo(X, Y); }); g.closePath();
      g.fillStyle = "rgba(225,29,72,.18)"; g.fill(); g.lineWidth = Math.max(2, cw / 450); g.strokeStyle = "#e11d48"; g.stroke();
      // scale bar
      const ft = NICE.find((n) => n / p.ftPerPx / f >= cw * 0.12) ?? 100, len = ft / p.ftPerPx / f, bx = 16, by = ch - 22;
      g.fillStyle = "rgba(255,255,255,.9)"; g.fillRect(bx - 8, by - 24, len + 60, 40);
      g.fillStyle = "#111"; g.fillRect(bx, by, len, 5); g.font = "600 13px sans-serif"; g.fillText(`${ft} ft`, bx, by - 8);
    })();
  }, []);
  const rows = areaRows(p.sqft);
  return (
    <div className="report-wrap">
      <div className="report-bar no-print"><b>রিপোর্ট প্রিভিউ</b>
        <button className="btn primary" onClick={() => window.print()}><Printer size={16} /> প্রিন্ট / PDF সেভ</button>
        <button className="btn" onClick={p.onClose}><X size={16} /> বন্ধ</button></div>
      <div className="report">
        <h1>জমির পরিমাপ রিপোর্ট</h1>
        <div className="meta"><span><b>{p.title}</b></span><span>{p.info.name}</span><span>{new Date().toLocaleDateString("bn-BD", { dateStyle: "long" })}</span></div>
        <canvas ref={cv} />
        <table><tbody>
          {rows.map(([k, v]) => <tr key={k}><td>{k}</td><td>{v}</td></tr>)}
          <tr><td>পরিসীমা</td><td>{lenShort(p.perimeterFt)}</td></tr>
          <tr><td>Scale</td><td>1 px = {p.ftPerPx.toFixed(4)} ft {p.calibrated ? "(calibrated)" : "(auto: ম্যাপ scale ÷ scan PPI)"}</td></tr>
          {p.by && <tr><td>প্রস্তুতকারী</td><td>{p.by}</td></tr>}
        </tbody></table>
        <p className="disc">⚠ এটি স্ক্যান করা মৌজা ম্যাপ থেকে প্রাপ্ত আনুমানিক পরিমাপ। আইনি/রেজিস্ট্রেশন কাজে সরকারি জরিপ বা লাইসেন্সধারী সার্ভেয়ারের মাপই চূড়ান্ত।</p>
      </div>
    </div>
  );
}
