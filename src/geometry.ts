import { Pt } from "./types";

/** Signed shoelace area in px^2 (positive = clockwise in screen/top-left coords) */
export function signedAreaPx(p: Pt[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length];
    s += x1 * y2 - x2 * y1;
  }
  return s / 2;
}

/** Shoelace formula, result in px^2 */
export function polyAreaPx(p: Pt[]): number {
  return Math.abs(signedAreaPx(p));
}

export const distPx = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function perimeterPx(p: Pt[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) s += distPx(p[i], p[(i + 1) % p.length]);
  return s;
}

/** Area-weighted polygon centroid (falls back to vertex mean for degenerate shapes) */
export function centroid(p: Pt[]): Pt {
  if (p.length === 0) return [0, 0];
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length];
    const cross = x1 * y2 - x2 * y1;
    a += cross;
    cx += (x1 + x2) * cross;
    cy += (y1 + y2) * cross;
  }
  if (Math.abs(a) < 1e-6) {
    return [p.reduce((acc, q) => acc + q[0], 0) / p.length, p.reduce((acc, q) => acc + q[1], 0) / p.length];
  }
  return [cx / (3 * a), cy / (3 * a)];
}

export function vertexLabel(i: number): string {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  if (i < 26) return letters[i];
  return `${letters[Math.floor(i / 26) - 1]}${letters[i % 26]}`;
}

export interface EdgeMetric {
  index: number;
  from: string;
  to: string;
  name: string;
  a: Pt;
  b: Pt;
  mid: Pt;
  px: number;
  ft: number;
  m: number;
  link: number;
  chain: number;
  /** Outward unit normal in screen coords (+x East, +y South) */
  normal: Pt;
  /** Edge direction angle in radians */
  angleRad: number;
  /** Boundary compass side in Bangla (based on outward normal) */
  sideBn: string;
  sideEn: string;
}

export interface VertexMetric {
  index: number;
  label: string;
  pt: Pt;
  /** Interior angle in degrees */
  angleDeg: number;
}

export interface DiagonalMetric {
  from: string;
  to: string;
  name: string;
  a: Pt;
  b: Pt;
  mid: Pt;
  ft: number;
  m: number;
}

const COMPASS_8: [string, string][] = [
  ["উত্তর", "North"],
  ["উত্তর-পূর্ব", "NE"],
  ["পূর্ব", "East"],
  ["দক্ষিণ-পূর্ব", "SE"],
  ["দক্ষিণ", "South"],
  ["দক্ষিণ-পশ্চিম", "SW"],
  ["পশ্চিম", "West"],
  ["উত্তর-পশ্চিম", "NW"],
];

/** Convert outward normal vector (nx, ny) in screen coords (+x=E, -y=N) to 8-way compass label */
function normalToCompass(nx: number, ny: number): [string, string] {
  // Compass bearing where 0° = North (0, -1), 90° = East (1, 0)
  const deg = ((Math.atan2(nx, -ny) * 180) / Math.PI + 360) % 360;
  const sector = Math.round(deg / 45) % 8;
  return COMPASS_8[sector];
}

export function analyzePolygon(pts: Pt[], ftPerPx: number): {
  edges: EdgeMetric[];
  vertices: VertexMetric[];
  diagonals: DiagonalMetric[];
  areaSqft: number;
  perimeterFt: number;
  center: Pt;
} {
  const n = pts.length;
  const sArea = signedAreaPx(pts);
  // In screen coords (x right, y down), signedArea > 0 means clockwise (e.g. top-left -> top-right -> bottom-right -> bottom-left).
  // For CW edge (dx, dy), outward normal is (dy, -dx). For CCW, outward normal is (-dy, dx).
  const outSign = sArea >= 0 ? 1 : -1;

  const edges: EdgeMetric[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const px = Math.hypot(dx, dy);
    const ft = px * ftPerPx;
    const lenSafe = px || 1;
    const nx = (outSign * dy) / lenSafe;
    const ny = (-outSign * dx) / lenSafe;
    const [sideBn, sideEn] = normalToCompass(nx, ny);
    const from = vertexLabel(i), to = vertexLabel((i + 1) % n);
    edges.push({
      index: i,
      from,
      to,
      name: `${from}–${to}`,
      a,
      b,
      mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      px,
      ft,
      m: ft * 0.3048,
      link: ft / 0.66,
      chain: ft / 66,
      normal: [nx, ny],
      angleRad: Math.atan2(dy, dx),
      sideBn,
      sideEn,
    });
  }

  const vertices: VertexMetric[] = [];
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    const v1x = prev[0] - curr[0], v1y = prev[1] - curr[1];
    const v2x = next[0] - curr[0], v2y = next[1] - curr[1];
    const l1 = Math.hypot(v1x, v1y) || 1;
    const l2 = Math.hypot(v2x, v2y) || 1;
    const dot = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2)));
    let angleDeg = (Math.acos(dot) * 180) / Math.PI;
    // Check reflex corner using winding order
    const cross = v1x * v2y - v1y * v2x;
    if ((sArea >= 0 && cross > 0) || (sArea < 0 && cross < 0)) {
      angleDeg = 360 - angleDeg;
    }
    vertices.push({ index: i, label: vertexLabel(i), pt: curr, angleDeg });
  }

  const diagonals: DiagonalMetric[] = [];
  if (n === 4) {
    const pairs: [number, number][] = [[0, 2], [1, 3]];
    for (const [i, j] of pairs) {
      const a = pts[i], b = pts[j];
      const ft = distPx(a, b) * ftPerPx;
      const from = vertexLabel(i), to = vertexLabel(j);
      diagonals.push({
        from,
        to,
        name: `${from}–${to}`,
        a,
        b,
        mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        ft,
        m: ft * 0.3048,
      });
    }
  }

  return {
    edges,
    vertices,
    diagonals,
    areaSqft: Math.abs(sArea) * ftPerPx * ftPerPx,
    perimeterFt: edges.reduce((acc, e) => acc + e.ft, 0),
    center: centroid(pts),
  };
}
