import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "@geoman-io/leaflet-geoman-free";
import "@geoman-io/leaflet-geoman-free/dist/leaflet-geoman.css";
import { analyzePolygon } from "./geometry";
import { Dag, MapInfo, Pt, Tool } from "./types";
import { lenCompact } from "./units";

export interface MeasureView { id: string; kind: "poly" | "line"; pts: Pt[]; label: string; }
interface Props {
  info: MapInfo; tool: Tool; dags: Dag[]; measures: MeasureView[];
  ftPerPx: number; selectedPts?: Pt[];
  highlightId: string | null; editId: string | null; focus: { key: number; pts: Pt[] | null };
  onShape: (pts: Pt[]) => void; onTwoPts: (a: Pt, b: Pt) => void; onPick: (id: string) => void; onPickMeasure?: (id: string) => void; onEdit: (id: string, pts: Pt[]) => void;
}

export default function MapViewer(p: Props) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const dagLayer = useRef(L.layerGroup());
  const msLayer = useRef(L.layerGroup());
  const sideLayer = useRef(L.layerGroup());
  const cb = useRef(p); cb.current = p;
  const S = 2 ** p.info.maxZoom;
  const toLL = (q: Pt) => L.latLng(-q[1] / S, q[0] / S);
  const fromLL = (l: L.LatLng): Pt => [l.lng * S, -l.lat * S];

  useEffect(() => {
    const { id, width, height, maxZoom } = p.info;
    const m = L.map(el.current!, { crs: L.CRS.Simple, minZoom: 0, maxZoom: maxZoom + 2, zoomSnap: 0.25, zoomControl: false, attributionControl: false, doubleClickZoom: false });
    L.control.zoom({ position: "bottomright" }).addTo(m);
    const bounds = L.latLngBounds(toLL([0, height]), toLL([width, 0]));
    L.tileLayer(`${import.meta.env.BASE_URL}maps/${id}/{z}/{x}/{y}.jpg`, { tileSize: 256, noWrap: true, bounds, minNativeZoom: 0, maxNativeZoom: maxZoom, maxZoom: maxZoom + 2 }).addTo(m);
    m.fitBounds(bounds); m.setMaxBounds(bounds.pad(0.3));
    dagLayer.current.addTo(m); msLayer.current.addTo(m); sideLayer.current.addTo(m);
    m.pm.setGlobalOptions({ snappable: false, allowSelfIntersection: true, pathOptions: { color: "#e11d48" }, templineStyle: { color: "#e11d48" }, hintlineStyle: { color: "#e11d48", dashArray: [5, 5] } } as any);
    m.on("pm:create" as any, (e: any) => {
      const ll = e.layer.getLatLngs()[0] as L.LatLng[];
      e.layer.remove();
      cb.current.onShape(ll.map(fromLL));
    });
    mapRef.current = m;
    return () => { m.remove(); mapRef.current = null; dagLayer.current.clearLayers(); msLayer.current.clearLayers(); sideLayer.current.clearLayers(); };
  }, [p.info.id]);

  useEffect(() => {
    const m = mapRef.current; if (!m) return;
    m.pm.disableDraw();
    const clicks: Pt[] = []; let temp: L.Polyline | null = null;
    const onClick = (e: L.LeafletMouseEvent) => {
      clicks.push(fromLL(e.latlng));
      if (clicks.length === 1) temp = L.polyline([e.latlng], { color: "#e11d48", dashArray: "4" }).addTo(m);
      if (clicks.length === 2) { temp?.remove(); cb.current.onTwoPts(clicks[0], clicks[1]); clicks.length = 0; }
    };
    const onMove = (e: L.LeafletMouseEvent) => { if (clicks.length === 1 && temp) temp.setLatLngs([toLL(clicks[0]), e.latlng]); };
    if (p.tool === "poly" || p.tool === "dag") m.pm.enableDraw("Polygon");
    if (p.tool === "rect") m.pm.enableDraw("Rectangle");
    if (p.tool === "cal" || p.tool === "dist") { m.on("click", onClick); m.on("mousemove", onMove); m.getContainer().style.cursor = "crosshair"; }
    return () => { m.off("click", onClick); m.off("mousemove", onMove); temp?.remove(); m.getContainer().style.cursor = ""; m.pm.disableDraw(); };
  }, [p.tool, p.info.id]);

  useEffect(() => {
    dagLayer.current.clearLayers();
    p.dags.forEach((d) => {
      const hl = d.id === p.highlightId; const ed = d.id === p.editId;
      const poly = L.polygon(d.pts.map(toLL), { color: ed ? "#7c3aed" : hl ? "#f59e0b" : "#0f766e", weight: hl || ed ? 4 : 1.5, fillOpacity: hl || ed ? 0.35 : 0.1 });
      poly.bindTooltip(d.dag, { permanent: true, direction: "center", className: hl ? "dag-tip hl" : "dag-tip" });
      poly.on("click", () => cb.current.onPick(d.id));
      dagLayer.current.addLayer(poly);
      if (ed) {
        poly.pm.enable({ allowSelfIntersection: true, snappable: false, draggable: true } as any);
        const done = () => cb.current.onEdit(d.id, (poly.getLatLngs()[0] as L.LatLng[]).map(fromLL));
        poly.on("pm:edit" as any, done); poly.on("pm:dragend" as any, done);
      }
    });
    msLayer.current.clearLayers();
    p.measures.forEach((q) => {
      const layer = q.kind === "poly" ? L.polygon(q.pts.map(toLL), { color: "#e11d48", weight: 2.5, fillOpacity: 0.2 }) : L.polyline(q.pts.map(toLL), { color: "#e11d48", weight: 3 });
      layer.bindTooltip(q.label, { permanent: true, direction: "center", className: "ms-tip" });
      if (q.kind === "poly") layer.on("click", () => cb.current.onPickMeasure?.(q.id));
      msLayer.current.addLayer(layer);
    });
    sideLayer.current.clearLayers();
    if (p.selectedPts && p.selectedPts.length >= 3) {
      const { edges, vertices } = analyzePolygon(p.selectedPts, p.ftPerPx);
      edges.forEach((e) => {
        const icon = L.divIcon({
          className: "edge-label-wrap",
          html: `<span class="edge-label">${lenCompact(e.ft)}</span>`,
          iconSize: [0, 0],
        });
        L.marker(toLL(e.mid), { icon, interactive: false, zIndexOffset: 500 }).addTo(sideLayer.current);
      });
      if (!p.editId) {
        vertices.forEach((v) => {
          const icon = L.divIcon({
            className: "vtx-label-wrap",
            html: `<span class="vtx-label">${v.label}</span>`,
            iconSize: [0, 0],
          });
          L.marker(toLL(v.pt), { icon, interactive: false, zIndexOffset: 600 }).addTo(sideLayer.current);
        });
      }
    }
  }, [p.dags, p.measures, p.highlightId, p.editId, p.info.id, p.selectedPts, p.ftPerPx]);

  useEffect(() => {
    const m = mapRef.current;
    if (m && p.focus.pts) m.fitBounds(L.latLngBounds(p.focus.pts.map(toLL)).pad(1.2), { maxZoom: p.info.maxZoom + 1, paddingBottomRight: window.innerWidth < 800 ? [0, window.innerHeight * 0.45] : [0, 0] });
  }, [p.focus.key]);

  return <div ref={el} className="map" />;
}
