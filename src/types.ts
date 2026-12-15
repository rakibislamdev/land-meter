export type Pt = [number, number]; // [x, y] in ORIGINAL scan pixels (top-left origin)
export interface MapInfo { id: string; name: string; width: number; height: number; maxZoom: number; ppi: number; feetPerInch: number; }
export interface User { id: string; username: string; name: string; role: "admin" | "user"; }
export interface Dag { id: string; dag: string; pts: Pt[]; by?: string; byName?: string; updatedAt?: number; }
export interface Measure { id: string; kind: "poly" | "line"; pts: Pt[]; name?: string; }
export interface Plot { id: string; mapId: string; name: string; pts: Pt[]; createdAt: number; }
export interface SearchHit extends Dag { mapId: string; cal: number | null; }
export type Tool = "none" | "poly" | "rect" | "dag" | "cal" | "dist";
export interface DigitalPlot { id: number; pts: Pt[]; cx: number; cy: number; areaPx: number; }
export interface DigitalMapData {
  mapId: string;
  generatedAt: number;
  plotCount: number;
  totalAreaPx: number;
  bounds: [number, number, number, number];
  plots: DigitalPlot[];
}
