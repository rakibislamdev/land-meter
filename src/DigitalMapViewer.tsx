import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { analyzePolygon } from "./geometry";
import { DigitalMapData, DigitalPlot, MapInfo, Pt } from "./types";
import { areaShort } from "./units";
import { formatEdgeLen, SideUnit } from "./DigitalPlotSvg";

interface Props {
  info: MapInfo;
  data: DigitalMapData;
  ftPerPx: number;
  selectedId: number | null;
  multiIds: number[];
  sideUnit: SideUnit;
  scanOpacity: number;
  focus: { key: number; pts: Pt[] | null };
  onSelect: (plot: DigitalPlot) => void;
}

const PALETTE = ["#0f766e", "#0d9488", "#0284c7", "#059669", "#0e7490"];

export default function DigitalMapViewer(p: Props) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const plotLayer = useRef(L.layerGroup());
  const overlayLayer = useRef(L.layerGroup());
  const polyMap = useRef<Map<number, L.Polygon>>(new Map());
  const cb = useRef(p);
  cb.current = p;

  const S = 2 ** p.info.maxZoom;
  const toLL = (q: Pt) => L.latLng(-q[1] / S, q[0] / S);

  // Initialize Leaflet canvas map
  useEffect(() => {
    const { id, width, height, maxZoom } = p.info;
    const m = L.map(el.current!, {
      crs: L.CRS.Simple,
      preferCanvas: true,
      minZoom: 0,
      maxZoom: maxZoom + 2,
      zoomSnap: 0.25,
      zoomControl: false,
      attributionControl: false,
    });
    L.control.zoom({ position: "bottomright" }).addTo(m);

    const sheetBounds = L.latLngBounds(toLL([0, height]), toLL([width, 0]));
    const tl = L.tileLayer(`${import.meta.env.BASE_URL}maps/${id}/{z}/{x}/{y}.jpg`, {
      tileSize: 256,
      noWrap: true,
      bounds: sheetBounds,
      minNativeZoom: 0,
      maxNativeZoom: maxZoom,
      maxZoom: maxZoom + 2,
      opacity: p.scanOpacity,
    }).addTo(m);
    tileRef.current = tl;

    plotLayer.current.addTo(m);
    overlayLayer.current.addTo(m);

    const [bx0, by0, bx1, by1] = p.data.bounds;
    const dataBounds = L.latLngBounds(toLL([bx0, by1]), toLL([bx1, by0]));
    m.fitBounds(dataBounds.pad(0.06));
    m.setMaxBounds(sheetBounds.pad(0.3));

    mapRef.current = m;
    return () => {
      m.remove();
      mapRef.current = null;
      tileRef.current = null;
      plotLayer.current.clearLayers();
      overlayLayer.current.clearLayers();
      polyMap.current.clear();
    };
  }, [p.info.id, p.data.mapId]);

  // Update scan underlay opacity live
  useEffect(() => {
    tileRef.current?.setOpacity(p.scanOpacity);
  }, [p.scanOpacity]);

  // Render all auto-extracted plots once per dataset
  useEffect(() => {
    plotLayer.current.clearLayers();
    polyMap.current.clear();

    p.data.plots.forEach((plot, idx) => {
      const baseColor = PALETTE[idx % PALETTE.length];
      const poly = L.polygon(plot.pts.map(toLL), {
        color: "#0b5a54",
        weight: 1.2,
        fillColor: baseColor,
        fillOpacity: 0.11,
      });

      poly.on("mouseover", () => {
        const isSel = cb.current.selectedId === plot.id;
        const isMulti = cb.current.multiIds.includes(plot.id);
        if (!isSel && !isMulti) {
          poly.setStyle({ fillOpacity: 0.28, weight: 2 });
        }
        const sqft = plot.areaPx * cb.current.ftPerPx * cb.current.ftPerPx;
        poly.bindTooltip(`প্লট #${plot.id} · ${areaShort(sqft)}`, { sticky: true, className: "dig-tip" }).openTooltip();
      });

      poly.on("mouseout", () => {
        const isSel = cb.current.selectedId === plot.id;
        const isMulti = cb.current.multiIds.includes(plot.id);
        if (!isSel && !isMulti) {
          poly.setStyle({ fillOpacity: 0.11, weight: 1.2 });
        }
        poly.unbindTooltip();
      });

      poly.on("click", () => cb.current.onSelect(plot));
      plotLayer.current.addLayer(poly);
      polyMap.current.set(plot.id, poly);
    });
  }, [p.data]);

  // Update selection styling + edge length labels & corner badges
  useEffect(() => {
    const multiSet = new Set(p.multiIds);
    p.data.plots.forEach((plot, idx) => {
      const poly = polyMap.current.get(plot.id);
      if (!poly) return;
      const isSel = plot.id === p.selectedId;
      const isMulti = multiSet.has(plot.id);
      if (isSel) {
        poly.setStyle({ color: "#e11d48", weight: 3, fillColor: "#e11d48", fillOpacity: 0.2 });
        poly.bringToFront();
      } else if (isMulti) {
        poly.setStyle({ color: "#d97706", weight: 2.5, fillColor: "#f59e0b", fillOpacity: 0.26 });
        poly.bringToFront();
      } else {
        poly.setStyle({ color: "#0b5a54", weight: 1.2, fillColor: PALETTE[idx % PALETTE.length], fillOpacity: 0.11 });
      }
    });

    overlayLayer.current.clearLayers();
    const selPlot = p.data.plots.find((x) => x.id === p.selectedId);
    if (selPlot && selPlot.pts.length >= 3) {
      const { edges, vertices, diagonals, areaSqft, center } = analyzePolygon(selPlot.pts, p.ftPerPx);

      // Center area badge
      const centerIcon = L.divIcon({
        className: "edge-label-wrap",
        html: `<span class="dig-center-badge">#${selPlot.id} · ${areaShort(areaSqft)}</span>`,
        iconSize: [0, 0],
      });
      L.marker(toLL(center), { icon: centerIcon, interactive: false, zIndexOffset: 400 }).addTo(overlayLayer.current);

      // Edge length labels
      edges.forEach((e) => {
        const icon = L.divIcon({
          className: "edge-label-wrap",
          html: `<span class="edge-label">${e.sideBn}: ${formatEdgeLen(e.ft, p.sideUnit)}</span>`,
          iconSize: [0, 0],
        });
        L.marker(toLL(e.mid), { icon, interactive: false, zIndexOffset: 500 }).addTo(overlayLayer.current);
      });

      // Vertex badges (A, B, C...)
      vertices.forEach((v) => {
        const icon = L.divIcon({
          className: "vtx-label-wrap",
          html: `<span class="vtx-label">${v.label}</span>`,
          iconSize: [0, 0],
        });
        L.marker(toLL(v.pt), { icon, interactive: false, zIndexOffset: 600 }).addTo(overlayLayer.current);
      });

      // Dashed diagonals for 4-sided plots
      diagonals.forEach((d) => {
        L.polyline([toLL(d.a), toLL(d.b)], {
          color: "#475569",
          weight: 1.4,
          dashArray: "5 5",
          interactive: false,
        }).addTo(overlayLayer.current);
      });
    }
  }, [p.data, p.selectedId, p.multiIds, p.ftPerPx, p.sideUnit]);

  // Smooth focus zoom when a plot is picked from the list
  useEffect(() => {
    const m = mapRef.current;
    if (m && p.focus.pts) {
      m.fitBounds(L.latLngBounds(p.focus.pts.map(toLL)).pad(0.85), {
        maxZoom: p.info.maxZoom + 1,
        paddingBottomRight: window.innerWidth < 800 ? [0, window.innerHeight * 0.45] : [0, 0],
      });
    }
  }, [p.focus.key]);

  return <div ref={el} className="map digital-map-canvas" />;
}
