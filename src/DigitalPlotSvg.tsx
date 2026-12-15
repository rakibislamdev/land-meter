import { forwardRef, useMemo } from "react";
import { analyzePolygon } from "./geometry";
import { MapInfo, Pt } from "./types";
import { lenFeetInch, SQFT } from "./units";

export type SideUnit = "ft" | "ftin" | "m" | "link";

interface Props {
  info: MapInfo;
  title: string;
  pts: Pt[];
  ftPerPx: number;
  calibrated: boolean;
  unit?: SideUnit;
  showAngles?: boolean;
  showDiagonals?: boolean;
  showGrid?: boolean;
  showDirections?: boolean;
}

const NICE = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];
const fmt = (n: number, d = 1) => n.toLocaleString("en-US", { maximumFractionDigits: d });

export function formatEdgeLen(ft: number, unit: SideUnit): string {
  if (unit === "ftin") return lenFeetInch(ft);
  if (unit === "m") return `${fmt(ft * 0.3048, 2)} m`;
  if (unit === "link") return `${fmt(ft / 0.66, 1)} link`;
  return `${fmt(ft, 1)} ft`;
}

const DigitalPlotSvg = forwardRef<SVGSVGElement, Props>(function DigitalPlotSvg(
  {
    info,
    title,
    pts,
    ftPerPx,
    calibrated,
    unit = "ft",
    showAngles = true,
    showDiagonals = true,
    showGrid = true,
    showDirections = true,
  },
  ref
) {
  const W = 900;
  const H = 640;
  const padL = 96;
  const padR = 96;
  const padT = 104;
  const padB = 112;

  const model = useMemo(() => {
    const analysis = analyzePolygon(pts, ftPerPx);
    const xs = pts.map((q) => q[0]);
    const ys = pts.map((q) => q[1]);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const bw = Math.max(maxX - minX, 1);
    const bh = Math.max(maxY - minY, 1);

    const drawW = W - padL - padR;
    const drawH = H - padT - padB;
    const scale = Math.min(drawW / bw, drawH / bh); // svg px per original px
    const ox = padL + (drawW - bw * scale) / 2 - minX * scale;
    const oy = padT + (drawH - bh * scale) / 2 - minY * scale;

    const toSvg = (q: Pt): Pt => [q[0] * scale + ox, q[1] * scale + oy];
    const svgPts = pts.map(toSvg);
    const svgCenter = toSvg(analysis.center);

    // SVG pixels per real-world foot
    const pxPerFt = scale / ftPerPx;

    // Choose a nice grid spacing in feet (~45-90 svg px)
    const gridFt = NICE.find((n) => n * pxPerFt >= 48) ?? 100;
    const gridPx = gridFt * pxPerFt;

    // Choose a nice scale bar length (~110-200 svg px)
    const barFt = NICE.find((n) => n * pxPerFt >= 110) ?? 100;
    const barPx = barFt * pxPerFt;

    // Vertex outward bisectors for clean A/B/C label placement
    const n = svgPts.length;
    const vertexPos = analysis.vertices.map((v, i) => {
      const prevEdge = analysis.edges[(i - 1 + n) % n];
      const currEdge = analysis.edges[i];
      let bx = prevEdge.normal[0] + currEdge.normal[0];
      let by = prevEdge.normal[1] + currEdge.normal[1];
      const bl = Math.hypot(bx, by);
      if (bl < 1e-4) {
        bx = currEdge.normal[0];
        by = currEdge.normal[1];
      } else {
        bx /= bl;
        by /= bl;
      }
      const p = svgPts[i];
      return {
        ...v,
        svg: p,
        badge: [p[0] + bx * 20, p[1] + by * 20] as Pt,
        anglePos: [p[0] - bx * 24, p[1] - by * 24] as Pt,
      };
    });

    const edges = analysis.edges.map((e) => {
      const a = toSvg(e.a);
      const b = toSvg(e.b);
      const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const svgLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let deg = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
      // Keep text right-side up
      if (deg > 90) deg -= 180;
      if (deg < -90) deg += 180;
      const offset = 24;
      const labelPos: Pt = [mid[0] + e.normal[0] * offset, mid[1] + e.normal[1] * offset];
      const dimA: Pt = [a[0] + e.normal[0] * 12, a[1] + e.normal[1] * 12];
      const dimB: Pt = [b[0] + e.normal[0] * 12, b[1] + e.normal[1] * 12];
      return { ...e, svgA: a, svgB: b, svgMid: mid, svgLen, deg, labelPos, dimA, dimB };
    });

    const diagonals = analysis.diagonals.map((d, idx) => {
      const a = toSvg(d.a);
      const b = toSvg(d.b);
      const t = idx === 0 ? 0.28 : 0.72;
      const labelPos: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      let deg = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
      if (deg > 90) deg -= 180;
      if (deg < -90) deg += 180;
      return { ...d, svgA: a, svgB: b, labelPos, deg };
    });

    const polyPoints = svgPts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

    return {
      analysis,
      svgPts,
      svgCenter,
      polyPoints,
      edges,
      vertexPos,
      diagonals,
      gridFt,
      gridPx,
      barFt,
      barPx,
      bboxFtW: bw * ftPerPx,
      bboxFtH: bh * ftPerPx,
    };
  }, [pts, ftPerPx]);

  const { analysis, polyPoints, edges, vertexPos, diagonals, svgCenter, gridFt, gridPx, barFt, barPx } = model;
  const decimal = analysis.areaSqft / SQFT.decimal;
  const katha = analysis.areaSqft / SQFT.katha;

  // Grid lines inside inner frame (x: 20..880, y: 62..582)
  const gridLines = useMemo(() => {
    if (!showGrid || gridPx < 12) return { xs: [] as number[], ys: [] as number[] };
    const xs: number[] = [];
    const ys: number[] = [];
    const cx = svgCenter[0], cy = svgCenter[1];
    for (let x = cx; x <= W - 24; x += gridPx) xs.push(x);
    for (let x = cx - gridPx; x >= 24; x -= gridPx) xs.push(x);
    for (let y = cy; y <= H - 62; y += gridPx) ys.push(y);
    for (let y = cy - gridPx; y >= 66; y -= gridPx) ys.push(y);
    return { xs, ys };
  }, [showGrid, gridPx, svgCenter]);

  return (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${W} ${H}`}
      className="digital-svg"
      role="img"
      aria-label={`${title} ডিজিটাল ম্যাপ`}
    >
      <defs>
        <linearGradient id="plotFill" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#0f766e" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#14b8a6" stopOpacity="0.08" />
        </linearGradient>
        <clipPath id="gridClip">
          <rect x="20" y="62" width={W - 40} height={H - 122} rx="4" />
        </clipPath>
      </defs>

      {/* Paper background & architectural frame */}
      <rect x="0" y="0" width={W} height={H} fill="#fcfbf7" />
      <rect x="10" y="10" width={W - 20} height={H - 20} fill="none" stroke="#0f766e" strokeWidth="2" rx="6" />
      <rect x="16" y="16" width={W - 32} height={H - 32} fill="none" stroke="#cbd5cf" strokeWidth="1" rx="4" />

      {/* Header bar */}
      <rect x="20" y="20" width={W - 40} height="40" fill="#eef6f4" rx="3" />
      <text x="34" y="45" fill="#0b5a54" fontSize="18" fontWeight="700" fontFamily="Hind Siliguri, Noto Sans Bengali, sans-serif">
        ডিজিটাল জমির নকশা — {title}
      </text>
      <text x={W - 34} y="44" textAnchor="end" fill="#4b5c57" fontSize="12.5" fontFamily="Hind Siliguri, Noto Sans Bengali, sans-serif">
        {info.name} · মোট: {fmt(decimal, 3)} শতাংশ ({fmt(analysis.areaSqft, 1)} sq ft)
      </text>

      {/* Scaled Grid */}
      {showGrid && (
        <g clipPath="url(#gridClip)" opacity="0.55">
          {gridLines.xs.map((x, i) => (
            <line key={`gx${i}`} x1={x} y1={62} x2={x} y2={H - 60} stroke="#d4e3df" strokeWidth="0.8" />
          ))}
          {gridLines.ys.map((y, i) => (
            <line key={`gy${i}`} x1={20} y1={y} x2={W - 20} y2={y} stroke="#d4e3df" strokeWidth="0.8" />
          ))}
        </g>
      )}

      {/* North Arrow Compass (top-right inside drawing area) */}
      <g transform={`translate(${W - 64}, 112)`}>
        <circle cx="0" cy="0" r="24" fill="#ffffff" fillOpacity="0.92" stroke="#0f766e" strokeWidth="1.2" />
        <polygon points="0,-18 -6,4 0,0" fill="#0f766e" />
        <polygon points="0,-18 6,4 0,0" fill="#99d5cc" />
        <polygon points="0,16 -4,4 0,0 4,4" fill="#cbd5cf" />
        <text x="0" y="-27" textAnchor="middle" fill="#0b5a54" fontSize="12" fontWeight="700" fontFamily="Hind Siliguri, sans-serif">
          উত্তর (N)
        </text>
      </g>

      {/* Diagonals (for 4-sided plots) */}
      {showDiagonals && diagonals.length > 0 && (
        <g>
          {diagonals.map((d) => {
            const label = formatEdgeLen(d.ft, unit);
            const pillW = Math.max(88, (`কর্ণ ${d.name}: ${label}`).length * 6.2 + 14);
            return (
              <g key={d.name}>
                <line
                  x1={d.svgA[0]}
                  y1={d.svgA[1]}
                  x2={d.svgB[0]}
                  y2={d.svgB[1]}
                  stroke="#64748b"
                  strokeWidth="1.2"
                  strokeDasharray="6 5"
                  opacity="0.7"
                />
                <g transform={`translate(${d.labelPos[0]}, ${d.labelPos[1]}) rotate(${d.deg})`}>
                  <rect x={-pillW / 2} y="-9" width={pillW} height="18" rx="4" fill="#ffffff" fillOpacity="0.92" stroke="#cbd5e1" strokeWidth="0.9" />
                  <text x="0" y="3.5" textAnchor="middle" fill="#475569" fontSize="10.5" fontWeight="600" fontFamily="Hind Siliguri, sans-serif">
                    কর্ণ {d.name}: {label}
                  </text>
                </g>
              </g>
            );
          })}
        </g>
      )}

      {/* Plot Polygon */}
      <polygon
        points={polyPoints}
        fill="url(#plotFill)"
        stroke="#0b5a54"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />

      {/* Architectural dimension lines & side length labels */}
      {edges.map((e) => {
        const lenStr = formatEdgeLen(e.ft, unit);
        const text = showDirections ? `${e.sideBn}: ${lenStr}` : lenStr;
        const pillW = Math.max(66, text.length * 6.8 + 16);
        return (
          <g key={e.name}>
            {/* Subtle outward dimension guide line */}
            {e.svgLen > 36 && (
              <g stroke="#0f766e" strokeOpacity="0.45" strokeWidth="0.9">
                <line x1={e.svgA[0]} y1={e.svgA[1]} x2={e.dimA[0]} y2={e.dimA[1]} />
                <line x1={e.svgB[0]} y1={e.svgB[1]} x2={e.dimB[0]} y2={e.dimB[1]} />
                <line x1={e.dimA[0]} y1={e.dimA[1]} x2={e.dimB[0]} y2={e.dimB[1]} strokeDasharray="3 3" />
              </g>
            )}
            {/* Edge length pill */}
            <g transform={`translate(${e.labelPos[0]}, ${e.labelPos[1]}) rotate(${e.deg})`}>
              <rect
                x={-pillW / 2}
                y="-11"
                width={pillW}
                height="21"
                rx="6"
                fill="#ffffff"
                stroke="#0f766e"
                strokeWidth="1.1"
              />
              <text
                x="0"
                y="3.5"
                textAnchor="middle"
                fill="#0b5a54"
                fontSize="11.5"
                fontWeight="700"
                fontFamily="Hind Siliguri, Noto Sans Bengali, sans-serif"
              >
                {text}
              </text>
            </g>
          </g>
        );
      })}

      {/* Vertices (A, B, C, ...) & Interior Angles */}
      {vertexPos.map((v) => (
        <g key={v.label}>
          <circle cx={v.svg[0]} cy={v.svg[1]} r="4.2" fill="#e11d48" stroke="#ffffff" strokeWidth="1.5" />
          <g transform={`translate(${v.badge[0]}, ${v.badge[1]})`}>
            <circle cx="0" cy="0" r="10" fill="#1c2321" />
            <text x="0" y="3.8" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="700" fontFamily="sans-serif">
              {v.label}
            </text>
          </g>
          {showAngles && (
            <text
              x={v.anglePos[0]}
              y={v.anglePos[1] + 3}
              textAnchor="middle"
              fill="#475569"
              fontSize="10"
              fontWeight="600"
              fontFamily="sans-serif"
            >
              {v.angleDeg.toFixed(1)}°
            </text>
          )}
        </g>
      ))}

      {/* Center Area Summary Badge (when not obscured by diagonals) */}
      <g transform={`translate(${svgCenter[0]}, ${svgCenter[1]})`}>
        <rect x="-82" y="-26" width="164" height="52" rx="10" fill="#ffffff" fillOpacity="0.93" stroke="#0f766e" strokeWidth="1.2" />
        <text x="0" y="-7" textAnchor="middle" fill="#0b5a54" fontSize="14.5" fontWeight="700" fontFamily="Hind Siliguri, Noto Sans Bengali, sans-serif">
          {fmt(decimal, 3)} শতাংশ
        </text>
        <text x="0" y="10" textAnchor="middle" fill="#334155" fontSize="11" fontWeight="600" fontFamily="Hind Siliguri, sans-serif">
          {fmt(analysis.areaSqft, 1)} sq ft · {fmt(katha, 2)} কাঠা
        </text>
      </g>

      {/* Footer / Scale Bar / Metadata */}
      <rect x="20" y={H - 58} width={W - 40} height="38" fill="#f4f1ea" rx="3" />
      {/* Graphic scale bar */}
      <g transform={`translate(34, ${H - 36})`}>
        <rect x="0" y="0" width={barPx / 2} height="6" fill="#0b5a54" />
        <rect x={barPx / 2} y="0" width={barPx / 2} height="6" fill="#ffffff" stroke="#0b5a54" strokeWidth="1" />
        <line x1="0" y1="-4" x2="0" y2="8" stroke="#0b5a54" strokeWidth="1.2" />
        <line x1={barPx / 2} y1="-2" x2={barPx / 2} y2="7" stroke="#0b5a54" strokeWidth="1" />
        <line x1={barPx} y1="-4" x2={barPx} y2="8" stroke="#0b5a54" strokeWidth="1.2" />
        <text x="0" y="-7" fill="#1c2321" fontSize="10.5" fontWeight="600" fontFamily="sans-serif">0</text>
        <text x={barPx / 2} y="-7" textAnchor="middle" fill="#1c2321" fontSize="10.5" fontFamily="sans-serif">
          {fmt(barFt / 2, 1)} ft
        </text>
        <text x={barPx} y="-7" textAnchor="middle" fill="#1c2321" fontSize="10.5" fontWeight="700" fontFamily="sans-serif">
          {fmt(barFt, 0)} ft ({fmt(barFt * 0.3048, 1)} m)
        </text>
      </g>

      {/* Right footer meta */}
      <text x={W - 34} y={H - 41} textAnchor="end" fill="#1c2321" fontSize="11.5" fontWeight="600" fontFamily="Hind Siliguri, sans-serif">
        পরিসীমা: {fmt(analysis.perimeterFt, 1)} ft ({fmt(analysis.perimeterFt * 0.3048, 1)} m) · বাহু: {edges.length}টি
      </text>
      <text x={W - 34} y={H - 26} textAnchor="end" fill="#6b7570" fontSize="10.5" fontFamily="sans-serif">
        {showGrid ? `Grid: ${gridFt} ft · ` : ""}Scale: 1 px = {ftPerPx.toFixed(4)} ft {calibrated ? "(Calibrated)" : `(${info.feetPerInch} ft/in @ ${info.ppi} ppi)`}
      </text>
    </svg>
  );
});

export default DigitalPlotSvg;
