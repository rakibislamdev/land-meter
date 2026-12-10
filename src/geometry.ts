import { Pt } from "./types";
/** Shoelace formula, result in px^2 */
export function polyAreaPx(p: Pt[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; s += x1 * y2 - x2 * y1; }
  return Math.abs(s) / 2;
}
export const distPx = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export function perimeterPx(p: Pt[]): number {
  let s = 0; for (let i = 0; i < p.length; i++) s += distPx(p[i], p[(i + 1) % p.length]); return s;
}
export function centroid(p: Pt[]): Pt {
  return [p.reduce((a, q) => a + q[0], 0) / p.length, p.reduce((a, q) => a + q[1], 0) / p.length];
}
