import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { Circle, MapContainer, Marker, Pane, Polygon, Polyline, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import {
  Check,
  Compass,
  Flame,
  Layers,
  Maximize2,
  Minus,
  Plus,
  Ruler,
  Undo2,
  X,
} from "lucide-react";
import {
  DEFAULT_SOLAR_MAP_CENTER,
  DEFAULT_SOLAR_MAP_ZOOM,
  buildPanelPolygons,
  buildRealisticPanelCellLines,
  deleteVertex,
  distanceMeters,
  getAzimuthWithCardinal,
  getMapCenterFromConfig,
  getPolygonAreaSquareMeters,
  getPolygonCentroid,
  getPolygonEdges,
  getRoofMetricsFromPolygon,
  getRoofPolygonFromConfig,
  insertVertexAtEdge,
  moveVertex,
  normalizeRoofPolygon,
  translateRoofPolygon,
  SOLAR_PANEL_THEME,
  PHOTOVOLTAIC_BASE_COLORS,
  PANEL_VISUAL_STYLES,
} from "@/lib/solarDesignerGeometry";

export { SOLAR_PANEL_THEME, PHOTOVOLTAIC_BASE_COLORS };

const SATELLITE_TILE_URL = "https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}";
const SATELLITE_ATTRIBUTION = "Google Maps Satélite";

// Cores das strings no modo elétrico
export const STRING_COLORS = [
  { stroke: "#38bdf8", fill: "#0284c7", border: "#7dd3fc", name: "String 1" },
  { stroke: "#34d399", fill: "#059669", border: "#6ee7b7", name: "String 2" },
  { stroke: "#fbbf24", fill: "#d97706", border: "#fde68a", name: "String 3" },
  { stroke: "#c084fc", fill: "#9333ea", border: "#e9d5ff", name: "String 4" },
  { stroke: "#f472b6", fill: "#db2777", border: "#fbcfe8", name: "String 5" },
  { stroke: "#60a5fa", fill: "#2563eb", border: "#bfdbfe", name: "String 6" },
];

function toLeafletPositions(points) {
  return normalizeRoofPolygon(points).map((point) => [point.lat, point.lng]);
}

function ViewportController({ center, zoom, viewportRequest = 0, programmaticMoveUntilRef }) {
  const map = useMap();
  const lastRequestRef = useRef(viewportRequest);

  useEffect(() => {
    if (viewportRequest && viewportRequest !== lastRequestRef.current) {
      lastRequestRef.current = viewportRequest;
      const targetLat = Number(center?.lat);
      const targetLng = Number(center?.lng);
      if (Number.isFinite(targetLat) && Number.isFinite(targetLng)) {
        const targetZoom = Number.isFinite(Number(zoom)) ? Number(zoom) : (map.getZoom() || 19);
        map.stop();
        const current = map.getCenter();
        const distDeg = Math.hypot(current.lat - targetLat, current.lng - targetLng);

        // Para saltos maiores (~13 km+, ex.: mudança de cidade/CEP distante), posiciona instantaneamente
        // evitando zoom-out intermediário lento ou interrupção no meio do voo.
        if (distDeg > 0.12) {
          if (programmaticMoveUntilRef) {
            programmaticMoveUntilRef.current = Date.now() + 250;
          }
          map.setView([targetLat, targetLng], targetZoom, { animate: false });
        } else {
          if (programmaticMoveUntilRef) {
            programmaticMoveUntilRef.current = Date.now() + 850;
          }
          map.flyTo([targetLat, targetLng], targetZoom, {
            animate: true,
            duration: 0.75,
            easeLinearity: 0.25,
          });
        }
      }
    }
  }, [center, map, zoom, viewportRequest, programmaticMoveUntilRef]);

  useEffect(() => {
    const id = window.setTimeout(() => map.invalidateSize(), 100);
    return () => window.clearTimeout(id);
  }, [map]);

  return null;
}

function MeasurementLabels({ roofPolygon, isSelected = true, zoom = 20 }) {
  const edges = useMemo(() => getPolygonEdges(roofPolygon), [roofPolygon]);

  // Calcula um fator de escala para que a etiqueta mantenha proporção visual com a aresta e não fique gigante ao afastar o zoom
  const zoomScale = useMemo(() => {
    const z = Number(zoom) || 20;
    return Math.max(0.55, Math.min(1, 0.88 * Math.pow(1.18, z - 20)));
  }, [zoom]);

  return edges.map((item) => (
    <Marker
      key={`${item.id}-${isSelected ? "sel" : "unsel"}`}
      position={[item.midpoint.lat, item.midpoint.lng]}
      interactive={false}
      icon={L.divIcon({
        className: "solar-measure-label",
        html: `<div class="pointer-events-none flex items-center justify-center" style="transform: translate(-50%, -50%) rotate(${item.rotation}deg) translateY(-12px) scale(${zoomScale.toFixed(3)});"><span class="${
          isSelected
            ? "bg-slate-900/90 text-white border border-[#00d8b8]/90"
            : "bg-slate-900/75 text-slate-200 border border-slate-400/60"
        } px-1.5 py-0.5 rounded text-[9px] font-bold shadow-sm whitespace-nowrap">${item.label}</span></div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      })}
    />
  ));
}

function EdgeAlignmentLayer({ roofPolygon, onAlignToEdge }) {
  const edges = useMemo(() => getPolygonEdges(roofPolygon), [roofPolygon]);

  if (edges.length < 2) return null;

  return edges.map((edge) => (
    <Marker
      key={`align-${edge.id}`}
      position={[edge.midpoint.lat, edge.midpoint.lng]}
      eventHandlers={{
        click: (e) => {
          L.DomEvent.stopPropagation(e);
          onAlignToEdge?.(edge.azimuth);
        },
      }}
      icon={L.divIcon({
        className: "solar-edge-align-handle",
        html: `
          <div class="group relative flex items-center justify-center cursor-pointer pointer-events-auto">
            <div class="flex h-4 w-4 items-center justify-center rounded-full bg-[#00d8b8] text-slate-950 shadow-sm border border-white transform hover:scale-125 transition-all">
              <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/>
              </svg>
            </div>
            <div class="absolute bottom-full mb-1.5 opacity-0 group-hover:opacity-100 whitespace-nowrap rounded-md bg-white px-2 py-0.5 text-[10px] font-bold text-[#009b84] border border-[#00d8b8] shadow-md pointer-events-none transition-all scale-95 group-hover:scale-100 flex items-center gap-1 z-50">
              <span>Alinhar módulos (${edge.azimuth}°)</span>
            </div>
          </div>
        `,
        iconSize: [16, 16],
        iconAnchor: [8, 8],
      })}
    />
  ));
}

/**
 * Alça central arrastável (mãozinha de movimento) + Badge de identificação da área solar.
 * Move toda a água (polígono do telhado + todos os módulos + listras) em 60fps via atualização
 * imperativa no Leaflet, aplicando a translação exata no estado do projeto ao soltar.
 */
function AreaBadge({
  area,
  isSelected,
  readOnly = false,
  isDrawing = false,
  isMeasuring = false,
  isPlacingObstacle = false,
  activeStyle = PANEL_VISUAL_STYLES.realistic,
  showCellStripes = true,
  effectiveCellOpacity = 0.35,
  onClick,
  onMapClick,
  onMoveArea,
  onBlockedAction,
  onDragStateChange,
}) {
  const map = useMap();
  const markerRef = useRef(null);
  const previewGroupRef = useRef(null);
  const dragContextRef = useRef(null);
  const isDraggingRef = useRef(false);
  const justDraggedUntilRef = useRef(0);

  const centroid = useMemo(() => {
    if (area.panelPolygons && area.panelPolygons.length > 0) {
      return getPolygonCentroid(area.panelPolygons.flat());
    }
    return getPolygonCentroid(area.polygon);
  }, [area.polygon, area.panelPolygons]);

  const canDrag =
    !readOnly &&
    !isDrawing &&
    !isMeasuring &&
    !isPlacingObstacle &&
    Array.isArray(area.polygon) &&
    area.polygon.length >= 3 &&
    typeof onMoveArea === "function";

  const cleanupPreview = useCallback(() => {
    if (previewGroupRef.current) {
      try {
        map.removeLayer(previewGroupRef.current);
      } catch {}
      previewGroupRef.current = null;
    }
    dragContextRef.current = null;
    if (isDraggingRef.current) {
      isDraggingRef.current = false;
      try {
        map.dragging.enable();
      } catch {}
      onDragStateChange?.(null);
    }
    const el = markerRef.current?.getElement?.();
    if (el) {
      el.classList.remove("solar-area-badge--dragging");
    }
  }, [map, onDragStateChange]);

  useEffect(() => cleanupPreview, [cleanupPreview]);

  useEffect(() => {
    if (!isDraggingRef.current && markerRef.current && centroid) {
      markerRef.current.setLatLng([centroid.lat, centroid.lng]);
    }
  }, [centroid]);

  const safeName = String(area.name || "Área")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const panelCountDisplay = area.panelCount || area.panelPolygons?.length || 0;
  const roofAreaDisplay = Math.round(area.roof_area_m2 || 0);

  const badgeIcon = useMemo(
    () =>
      L.divIcon({
        className: "solar-area-badge",
        html: `
          <div class="group relative flex items-center -translate-x-1/2 -translate-y-1/2 pointer-events-auto">
            <div class="solar-area-move-pill flex items-center gap-1.5 rounded-full p-0.5 pr-2.5 shadow-lg transition-all ${
              isSelected
                ? "bg-slate-900/95 text-white border-2 border-[#00d8b8]"
                : "bg-white/95 text-slate-800 border border-slate-300 hover:border-[#00d8b8]"
            }">
              <span class="solar-area-move-ring flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-transform ${
                isSelected
                  ? "bg-[#00d8b8] text-slate-950 shadow-sm"
                  : "bg-slate-900 text-[#00d8b8]"
              }" title="Arrastar bloco de painéis">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2"/>
                  <path d="M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2"/>
                  <path d="M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8"/>
                  <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>
                </svg>
              </span>
              <span class="text-[11px] whitespace-nowrap leading-none ${
                isSelected ? "font-black text-[#00d8b8]" : "font-bold text-slate-800"
              }">${safeName}</span>
              <span class="opacity-40 text-[10px]">·</span>
              <span class="text-[10px] font-semibold whitespace-nowrap opacity-90">${panelCountDisplay} mods</span>
              <span class="text-[10px] whitespace-nowrap opacity-60">(${roofAreaDisplay}m²)</span>
            </div>
            ${
              canDrag
                ? `<div class="opacity-0 group-hover:opacity-100 absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 whitespace-nowrap rounded-md bg-slate-900/95 text-[#00d8b8] border border-[#00d8b8]/50 px-2 py-0.5 text-[9.5px] font-bold shadow-xl pointer-events-none transition-opacity">
                    Arraste para mover toda a água
                  </div>`
                : ""
            }
          </div>
        `,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      }),
    [isSelected, safeName, panelCountDisplay, roofAreaDisplay, canDrag]
  );

  const eventHandlers = useMemo(
    () => ({
      click: (e) => {
        if (Date.now() < justDraggedUntilRef.current) {
          L.DomEvent.stopPropagation(e);
          return;
        }
        if (isPlacingObstacle) {
          onMapClick?.(e.latlng);
          return;
        }
        if (readOnly && e.originalEvent?.target?.closest?.(".solar-area-move-ring")) {
          L.DomEvent.stopPropagation(e);
          onBlockedAction?.("Mover bloco de painéis solares");
          return;
        }
        L.DomEvent.stopPropagation(e);
        onClick?.();
      },
      dragstart: (e) => {
        if (!canDrag) return;
        const startLatLng = e.target.getLatLng();
        const basePolygon = normalizeRoofPolygon(area.polygon);
        if (basePolygon.length < 3) return;

        isDraggingRef.current = true;
        try {
          map.dragging.disable();
        } catch {}

        const el = markerRef.current?.getElement?.();
        if (el) {
          el.classList.add("solar-area-badge--dragging");
        }

        const basePanels = (area.panelPolygons || [])
          .map((panel) => normalizeRoofPolygon(panel))
          .filter((panel) => panel.length >= 3);

        // Pré-calcula as linhas de células uma única vez no início do arraste para manter 60fps
        const baseCellSegments = [];
        const baseHalfCutSegments = [];
        if (showCellStripes && basePanels.length > 0) {
          const fullCells = basePanels.length <= 120;
          for (let i = 0; i < basePanels.length; i++) {
            const lines = buildRealisticPanelCellLines(basePanels[i], fullCells ? 18 : 15, false);
            if (fullCells && lines.primary?.length) {
              for (let j = 0; j < lines.primary.length; j++) {
                baseCellSegments.push(lines.primary[j]);
              }
            }
            if (lines.halfCut?.length) {
              for (let j = 0; j < lines.halfCut.length; j++) {
                baseHalfCutSegments.push(lines.halfCut[j]);
              }
            }
          }
        }

        const targetPane = map.getPane("solar-panels-pane") ? "solar-panels-pane" : "overlayPane";
        const group = L.layerGroup();

        const roofLayer = L.polygon(
          basePolygon.map((pt) => [pt.lat, pt.lng]),
          {
            pane: targetPane,
            interactive: false,
            noClip: true,
            color: "#00e5bf",
            fillColor: "#e2e8f0",
            fillOpacity: 0.16,
            opacity: 0.95,
            weight: 2,
          }
        ).addTo(group);

        const panelsLayer =
          basePanels.length > 0
            ? L.polygon(
                basePanels.map((panel) => [panel.map((pt) => [pt.lat, pt.lng])]),
                {
                  pane: targetPane,
                  interactive: false,
                  noClip: true,
                  color: activeStyle.frameColor || "#cbd5e1",
                  fillColor: activeStyle.siliconColor || "#0f233d",
                  fillOpacity: 0.95,
                  opacity: 1,
                  weight: activeStyle.frameWidth || 1.2,
                }
              ).addTo(group)
            : null;

        const cellsLayer =
          baseCellSegments.length > 0
            ? L.polyline(
                baseCellSegments.map((seg) => [
                  [seg[0].lat, seg[0].lng],
                  [seg[1].lat, seg[1].lng],
                ]),
                {
                  pane: targetPane,
                  interactive: false,
                  noClip: true,
                  color: activeStyle.cellLineColor || "#6484a4",
                  opacity: effectiveCellOpacity,
                  weight: activeStyle.cellLineWidth || 0.65,
                }
              ).addTo(group)
            : null;

        const halfCutLayer =
          baseHalfCutSegments.length > 0
            ? L.polyline(
                baseHalfCutSegments.map((seg) => [
                  [seg[0].lat, seg[0].lng],
                  [seg[1].lat, seg[1].lng],
                ]),
                {
                  pane: targetPane,
                  interactive: false,
                  noClip: true,
                  color: activeStyle.halfCutColor || "#8baac9",
                  opacity: Math.min(0.9, effectiveCellOpacity * 1.4),
                  weight: activeStyle.halfCutWidth || 1.0,
                }
              ).addTo(group)
            : null;

        group.addTo(map);
        previewGroupRef.current = group;

        dragContextRef.current = {
          startLat: startLatLng.lat,
          startLng: startLatLng.lng,
          basePolygon,
          basePanels,
          baseCellSegments,
          baseHalfCutSegments,
          roofLayer,
          panelsLayer,
          cellsLayer,
          halfCutLayer,
        };

        onDragStateChange?.(area.id);
      },
      drag: (e) => {
        const ctx = dragContextRef.current;
        if (!ctx) return;
        const curr = e.target.getLatLng();
        const dLat = curr.lat - ctx.startLat;
        const dLng = curr.lng - ctx.startLng;

        ctx.roofLayer.setLatLngs(ctx.basePolygon.map((pt) => [pt.lat + dLat, pt.lng + dLng]));

        if (ctx.panelsLayer) {
          ctx.panelsLayer.setLatLngs(
            ctx.basePanels.map((panel) => [panel.map((pt) => [pt.lat + dLat, pt.lng + dLng])])
          );
        }

        if (ctx.cellsLayer) {
          ctx.cellsLayer.setLatLngs(
            ctx.baseCellSegments.map((seg) => [
              [seg[0].lat + dLat, seg[0].lng + dLng],
              [seg[1].lat + dLat, seg[1].lng + dLng],
            ])
          );
        }

        if (ctx.halfCutLayer) {
          ctx.halfCutLayer.setLatLngs(
            ctx.baseHalfCutSegments.map((seg) => [
              [seg[0].lat + dLat, seg[0].lng + dLng],
              [seg[1].lat + dLat, seg[1].lng + dLng],
            ])
          );
        }
      },
      dragend: (e) => {
        const ctx = dragContextRef.current;
        const endLatLng = e.target.getLatLng();

        if (!ctx) {
          cleanupPreview();
          return;
        }

        const startPt = map.latLngToContainerPoint([ctx.startLat, ctx.startLng]);
        const endPt = map.latLngToContainerPoint([endLatLng.lat, endLatLng.lng]);
        const movedPx = startPt.distanceTo(endPt);

        const dLat = endLatLng.lat - ctx.startLat;
        const dLng = endLatLng.lng - ctx.startLng;
        const basePolygon = ctx.basePolygon;

        cleanupPreview();

        if (movedPx >= 3) {
          justDraggedUntilRef.current = Date.now() + 250;
          const translatedPolygon = translateRoofPolygon(basePolygon, dLat, dLng);
          onMoveArea?.(area.id, translatedPolygon);
        } else if (centroid && markerRef.current) {
          markerRef.current.setLatLng([centroid.lat, centroid.lng]);
        }
      },
    }),
    [
      area.id,
      area.polygon,
      area.panelPolygons,
      activeStyle,
      canDrag,
      centroid,
      cleanupPreview,
      effectiveCellOpacity,
      isPlacingObstacle,
      map,
      onClick,
      onDragStateChange,
      onMapClick,
      onMoveArea,
      showCellStripes,
    ]
  );

  if (!centroid) return null;

  return (
    <Marker
      ref={markerRef}
      position={[centroid.lat, centroid.lng]}
      draggable={canDrag}
      zIndexOffset={isSelected ? 650 : 520}
      eventHandlers={eventHandlers}
      icon={badgeIcon}
    />
  );
}

function MapViewportEvents({ onViewportChange, onMapClick, isDrawing, onMeasureClick, isMeasuring, onZoomChange, programmaticMoveUntilRef }) {
  const map = useMapEvents({
    moveend() {
      const center = map.getCenter();
      const zoom = map.getZoom();
      onZoomChange?.(zoom);
      if (programmaticMoveUntilRef && Date.now() < programmaticMoveUntilRef.current) {
        return;
      }
      onViewportChange?.({
        center: { lat: center.lat, lng: center.lng },
        zoom,
      });
    },
    zoomend() {
      const center = map.getCenter();
      const zoom = map.getZoom();
      onZoomChange?.(zoom);
      if (programmaticMoveUntilRef && Date.now() < programmaticMoveUntilRef.current) {
        return;
      }
      onViewportChange?.({
        center: { lat: center.lat, lng: center.lng },
        zoom,
      });
    },
    click(e) {
      if (isMeasuring) {
        onMeasureClick?.(e.latlng);
      } else if (!isDrawing) {
        onMapClick?.(e.latlng);
      }
    },
  });

  return null;
}

function MapFitController({ areas = [], selectedArea, roofPolygon = [], request }) {
  const map = useMap();
  const lastRequestRef = useRef(0);

  useEffect(() => {
    if (!request || request === lastRequestRef.current) return;
    lastRequestRef.current = request;

    // Enquadra a área selecionada ou todas as áreas juntas
    let pointsToFit = [];
    if (selectedArea?.polygon?.length >= 3) {
      pointsToFit = toLeafletPositions(selectedArea.polygon);
    } else if (areas?.length > 0 && areas.some((a) => a.polygon?.length >= 3)) {
      pointsToFit = areas.flatMap((a) => toLeafletPositions(a.polygon || []));
    } else if (roofPolygon?.length >= 3) {
      pointsToFit = toLeafletPositions(roofPolygon);
    }

    if (pointsToFit.length >= 3) {
      map.fitBounds(L.latLngBounds(pointsToFit), {
        animate: true,
        maxZoom: 21,
        padding: [70, 70],
      });
    }
  }, [map, request, selectedArea, areas, roofPolygon]);

  return null;
}

function FloatingMapControls({ onFitRoof, hasRoof, azimuthInfo }) {
  const map = useMap();

  return (
    <div className="absolute bottom-4 right-4 z-[500] flex flex-col items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 shadow-sm text-slate-700">
      {azimuthInfo && (
        <div className="flex flex-col items-center p-1 border-b border-slate-100 mb-0.5" title={`Azimute do telhado: ${azimuthInfo.formatted}`}>
          <div
            className="flex h-5 w-5 items-center justify-center transition-transform duration-300"
            style={{ transform: `rotate(${-azimuthInfo.degrees}deg)` }}
          >
            <Compass className="h-4 w-4 text-[#009b84]" />
          </div>
          <span className="text-[8px] font-bold text-slate-500 mt-0.5">{azimuthInfo.cardinal}</span>
        </div>
      )}
      <button
        type="button"
        title="Aproximar Zoom (+)"
        onClick={() => map.zoomIn()}
        className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-slate-100 active:bg-slate-200 transition text-slate-700"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        title="Afastar Zoom (-)"
        onClick={() => map.zoomOut()}
        className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-slate-100 active:bg-slate-200 transition text-slate-700"
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      {hasRoof && (
        <button
          type="button"
          title="Centralizar no Telhado"
          onClick={onFitRoof}
          className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-slate-100 active:bg-slate-200 transition text-[#009b84]"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/**
 * Camada de Desenho Interativo Nativo (Zero Plugin Dependency)
 */
function InteractiveRoofDrawingLayer({
  isDrawing,
  drawingPoints,
  onAddPoint,
  onFinish,
  onCancel,
  onUndoPoint,
}) {
  const map = useMap();
  const [mousePos, setMousePos] = useState(null);

  // Manipulador de atalhos de teclado (Esc p/ cancelar, Backspace p/ desfazer, Enter p/ concluir)
  useEffect(() => {
    if (!isDrawing) {
      setMousePos(null);
      return undefined;
    }

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel?.();
      } else if (e.key === "Backspace" || e.key === "Delete") {
        e.preventDefault();
        onUndoPoint?.();
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (drawingPoints.length >= 3) {
          onFinish?.();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isDrawing, drawingPoints, onFinish, onCancel, onUndoPoint]);

  useMapEvents({
    click(e) {
      if (!isDrawing) return;

      const clickPt = { lat: e.latlng.lat, lng: e.latlng.lng };

      // Se já temos 3 ou mais pontos e o clique foi muito próximo ao 1º vértice, fecha o polígono!
      if (drawingPoints.length >= 3) {
        const first = drawingPoints[0];
        const distMeters = map.distance([clickPt.lat, clickPt.lng], [first.lat, first.lng]);
        const zoom = map.getZoom();
        const threshold = zoom >= 20 ? 1.8 : zoom >= 18 ? 3.5 : 6.0;
        if (distMeters <= threshold) {
          onFinish?.();
          return;
        }
      }

      onAddPoint?.(clickPt);
    },
    mousemove(e) {
      if (!isDrawing) return;
      setMousePos({ lat: e.latlng.lat, lng: e.latlng.lng });
    },
    dblclick(e) {
      if (!isDrawing) return;
      L.DomEvent.stopPropagation(e);
      if (drawingPoints.length >= 3) {
        onFinish?.();
      }
    },
  });

  if (!isDrawing) return null;

  const polylinePositions = drawingPoints.map((p) => [p.lat, p.lng]);
  const lastPoint = drawingPoints[drawingPoints.length - 1];
  const firstPoint = drawingPoints[0];
  const rubberbandPositions = lastPoint && mousePos ? [[lastPoint.lat, lastPoint.lng], [mousePos.lat, mousePos.lng]] : [];
  const closingGuidePositions = firstPoint && mousePos && drawingPoints.length >= 2 ? [[mousePos.lat, mousePos.lng], [firstPoint.lat, firstPoint.lng]] : [];

  const previewPoints = mousePos ? [...drawingPoints, mousePos] : drawingPoints;
  const previewArea = previewPoints.length >= 3 ? getPolygonAreaSquareMeters(previewPoints) : 0;

  return (
    <Pane name="solar-drawing-pane" style={{ zIndex: 600 }}>
      {/* Polígono de preenchimento translúcido durante o desenho */}
      {previewPoints.length >= 3 && (
        <Polygon
          positions={previewPoints.map((p) => [p.lat, p.lng])}
          interactive={false}
          pathOptions={{
            color: "#00f0ff",
            fillColor: "#00f0ff",
            fillOpacity: 0.22,
            weight: 1.5,
            dashArray: "4 4",
          }}
        />
      )}

      {/* Linhas sólidas entre os vértices já demarcados */}
      {polylinePositions.length > 1 && (
        <Polyline
          positions={polylinePositions}
          interactive={false}
          pathOptions={{
            color: "#00f0ff",
            weight: 3,
            opacity: 0.95,
          }}
        />
      )}

      {/* Linha elástica / borracha até o cursor do mouse */}
      {rubberbandPositions.length === 2 && (
        <Polyline
          positions={rubberbandPositions}
          interactive={false}
          pathOptions={{
            color: "#38bdf8",
            weight: 2.2,
            dashArray: "5 5",
            opacity: 0.9,
          }}
        />
      )}

      {/* Linha guia de fechamento para o 1º ponto */}
      {closingGuidePositions.length === 2 && (
        <Polyline
          positions={closingGuidePositions}
          interactive={false}
          pathOptions={{
            color: "#34d399",
            weight: 1.8,
            dashArray: "3 6",
            opacity: 0.65,
          }}
        />
      )}

      {/* Marcadores de cada vértice */}
      {drawingPoints.map((pt, idx) => {
        const isFirst = idx === 0;
        const canClose = isFirst && drawingPoints.length >= 3;

        return (
          <Marker
            key={`draw-pt-${idx}`}
            position={[pt.lat, pt.lng]}
            eventHandlers={{
              click: (e) => {
                L.DomEvent.stopPropagation(e);
                if (canClose) {
                  onFinish?.();
                }
              },
            }}
            icon={L.divIcon({
              className: "solar-draw-vertex-marker",
              html: `
                <div class="group relative flex items-center justify-center cursor-pointer -translate-x-1/2 -translate-y-1/2">
                  ${
                    isFirst
                      ? `<div class="h-6 w-6 rounded-full border-2 border-white ${
                          canClose
                            ? "bg-emerald-500 ring-4 ring-emerald-400/60 animate-pulse scale-110 text-white"
                            : "bg-[#00d8b8] ring-2 ring-[#00d8b8]/40 text-slate-950"
                        } flex items-center justify-center font-black text-[11px] shadow-2xl">
                          ${canClose ? "✓" : "1"}
                        </div>
                        ${
                          canClose
                            ? `<div class="absolute bottom-full mb-1.5 whitespace-nowrap rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-black text-white border border-emerald-400 shadow-md pointer-events-none">
                                Clique para fechar (${previewArea.toFixed(1)} m²)
                              </div>`
                            : ""
                        }`
                      : `<div class="h-4 w-4 rounded-full border-2 border-white bg-[#00d8b8] ring-2 ring-[#00d8b8]/40 flex items-center justify-center text-slate-950 font-black text-[9px] shadow-lg">
                          ${idx + 1}
                        </div>`
                  }
                </div>
              `,
              iconSize: [0, 0],
            })}
          />
        );
      })}
    </Pane>
  );
}

/**
 * Camada do Telhado Principal com Edição Interativa de Vértices
 */
function EditableRoofPolygonLayer({
  positions,
  isEditing,
  isDraggingArea = false,
  isPlacingObstacle = false,
  onMapClick,
  onSelectRoof,
  onChange,
  onAlignToEdge,
}) {
  const hasPositions = positions && positions.length >= 3;
  const edges = useMemo(() => (hasPositions ? getPolygonEdges(positions) : []), [positions, hasPositions]);

  // Haste e handle de rotação estilo foto de referência
  const topRotationStem = useMemo(() => {
    if (!hasPositions || edges.length === 0) return null;
    let topEdge = edges[0];
    let maxLat = -Infinity;
    for (const ed of edges) {
      const avgLat = (ed.start.lat + ed.end.lat) / 2;
      if (avgLat > maxLat) {
        maxLat = avgLat;
        topEdge = ed;
      }
    }
    const centroid = getPolygonCentroid(positions) || topEdge.midpoint;
    const dLat = topEdge.midpoint.lat - centroid.lat;
    const dLng = topEdge.midpoint.lng - centroid.lng;
    const dist = Math.hypot(dLat, dLng) || 0.0001;
    const stemDist = Math.max(0.00003, dist * 0.32);
    const handleLat = topEdge.midpoint.lat + (dLat / dist) * stemDist;
    const handleLng = topEdge.midpoint.lng + (dLng / dist) * stemDist;

    return {
      stem: [
        [topEdge.midpoint.lat, topEdge.midpoint.lng],
        [handleLat, handleLng],
      ],
      handlePos: [handleLat, handleLng],
      azimuth: topEdge.azimuth,
    };
  }, [positions, hasPositions, edges]);

  if (!hasPositions) return null;

  const handleVertexDragEnd = (index, e) => {
    const latLng = e.target.getLatLng();
    const updated = moveVertex(positions, index, latLng);
    onChange?.(updated);
  };

  const handleAddVertexAtEdge = (edgeIndex) => {
    const updated = insertVertexAtEdge(positions, edgeIndex);
    onChange?.(updated);
  };

  const handleDeleteVertex = (vertexIndex) => {
    if (positions.length <= 3) return;
    const updated = deleteVertex(positions, vertexIndex);
    onChange?.(updated);
  };

  return (
    <Pane name="solar-roof-pane" style={{ zIndex: 430 }}>
      {/* Polígono do telhado / área com borda ciano sólida conforme foto de referência */}
      <Polygon
        positions={toLeafletPositions(positions)}
        interactive={true}
        eventHandlers={{
          click: (e) => {
            if (isPlacingObstacle) {
              onMapClick?.(e.latlng);
              return;
            }
            L.DomEvent.stopPropagation(e);
            onSelectRoof?.();
          },
        }}
        pathOptions={{
          color: "#00e5bf",
          fillColor: "#e2e8f0",
          fillOpacity: isDraggingArea ? 0.06 : 0.18,
          opacity: isDraggingArea ? 0.42 : 0.95,
          weight: isDraggingArea ? 1.4 : 1.6,
          dashArray: isDraggingArea ? "5 5" : undefined,
          className: "cursor-pointer hover:stroke-[#00c4a7] transition-all",
        }}
      />

      {/* Vértices arrastáveis (em modo select ou edit) */}
      {isEditing && (
        <>
          {/* Haste tracejada ciano e botão de rotação no topo estilo foto */}
          {topRotationStem && (
            <>
              <Polyline
                positions={topRotationStem.stem}
                interactive={false}
                pathOptions={{
                  color: "#00e5bf",
                  weight: 1.8,
                  dashArray: "3 3",
                  opacity: 0.9,
                }}
              />
              <Marker
                position={topRotationStem.handlePos}
                eventHandlers={{
                  click: (e) => {
                    L.DomEvent.stopPropagation(e);
                    onAlignToEdge?.((topRotationStem.azimuth + 90) % 360);
                  },
                }}
                icon={L.divIcon({
                  className: "solar-roof-rotation-handle",
                  html: `
                    <div class="group relative flex items-center justify-center cursor-pointer pointer-events-auto -translate-x-1/2 -translate-y-1/2">
                      <div class="h-6 w-6 rounded-full border-2 border-[#00e5bf] bg-white ring-2 ring-[#00e5bf]/30 shadow-xl transform hover:scale-125 transition-all flex items-center justify-center text-slate-800">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/>
                        </svg>
                      </div>
                      <div class="opacity-0 group-hover:opacity-100 absolute bottom-full mb-1.5 whitespace-nowrap rounded bg-slate-900/90 text-white px-2 py-0.5 text-[10px] font-bold shadow-xl pointer-events-none transition">
                        Rotacionar (+90°)
                      </div>
                    </div>
                  `,
                  iconSize: [0, 0],
                })}
              />
            </>
          )}

          {positions.map((pt, idx) => {
            const latVal = Number.isFinite(Number(pt?.lat)) ? Number(pt.lat) : 0;
            const lngVal = Number.isFinite(Number(pt?.lng)) ? Number(pt.lng) : 0;
            return (
              <Marker
                key={`roof-vert-${idx}-${latVal.toFixed(6)}-${lngVal.toFixed(6)}`}
                position={[latVal, lngVal]}
                draggable={!isPlacingObstacle}
                eventHandlers={{
                  click: (e) => {
                    if (isPlacingObstacle) {
                      onMapClick?.(e.latlng);
                      return;
                    }
                  },
                  dragend: (e) => handleVertexDragEnd(idx, e),
                  contextmenu: (e) => {
                    L.DomEvent.stopPropagation(e);
                    handleDeleteVertex(idx);
                  },
                  dblclick: (e) => {
                    L.DomEvent.stopPropagation(e);
                    handleDeleteVertex(idx);
                  },
                }}
                icon={L.divIcon({
                  className: "solar-roof-vertex-handle",
                  html: `
                    <div class="group relative flex items-center justify-center cursor-move -translate-x-1/2 -translate-y-1/2">
                      <div class="h-3.5 w-3.5 rounded-full border-2 border-[#00e5bf] bg-white ring-2 ring-[#00e5bf]/40 shadow-lg transform group-hover:scale-125 transition-all flex items-center justify-center">
                        <div class="h-1.5 w-1.5 rounded-full bg-slate-900"></div>
                      </div>
                      ${
                        positions.length > 3
                          ? `<div class="opacity-0 group-hover:opacity-100 absolute bottom-full mb-1 whitespace-nowrap rounded bg-white/95 px-1.5 py-0.5 text-[9px] font-bold text-slate-800 border border-[#00e5bf]/60 shadow-xl pointer-events-none transition">
                              Arrastar · 2 cliques p/ excluir
                            </div>`
                          : ""
                      }
                    </div>
                  `,
                  iconSize: [0, 0],
                })}
              />
            );
          })}

          {/* Marcadores de inserção no ponto médio de cada aresta estilo foto */}
          {edges.map((edge) => (
            <Marker
              key={`roof-mid-${edge.id}`}
              position={[edge.midpoint.lat, edge.midpoint.lng]}
              eventHandlers={{
                click: (e) => {
                  if (isPlacingObstacle) {
                    onMapClick?.(e.latlng);
                    return;
                  }
                  L.DomEvent.stopPropagation(e);
                  handleAddVertexAtEdge(edge.index);
                },
              }}
              icon={L.divIcon({
                className: "solar-roof-midpoint-handle",
                html: `
                  <div class="group relative flex items-center justify-center cursor-pointer -translate-x-1/2 -translate-y-1/2">
                    <div class="h-3 w-3 rounded-full border-2 border-[#00e5bf] bg-white ring-1 ring-[#00e5bf]/50 shadow-md transform hover:scale-125 transition-all flex items-center justify-center">
                      <div class="h-1 w-1 rounded-full bg-[#00e5bf]"></div>
                    </div>
                    <div class="opacity-0 group-hover:opacity-100 absolute bottom-full mb-1 whitespace-nowrap rounded bg-white/95 px-1.5 py-0.5 text-[9px] font-bold text-[#009b84] border border-[#00e5bf]/60 shadow-xl pointer-events-none transition">
                      + Adicionar vértice
                    </div>
                  </div>
                `,
                iconSize: [0, 0],
              })}
            />
          ))}
        </>
      )}
    </Pane>
  );
}

function getObstacleCadIconSvg(type = "") {
  switch (String(type || "").toLowerCase()) {
    case "caixa_dagua":
      return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="6" rx="7" ry="3"></ellipse><path d="M5 6v10c0 1.7 3.1 3 7 3s7-1.3 7-3V6"></path><path d="M5 11c0 1.7 3.1 3 7 3s7-1.3 7-3"></path></svg>`;
    case "chamine":
      return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="10" width="12" height="10" rx="1.5"></rect><path d="M4 10h16"></path><path d="M9 6c0-1.2 1-2 1-3"></path><path d="M14 7c0-1.2 1-2 1-3"></path></svg>`;
    case "claraboia":
      return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"></rect><line x1="12" y1="4" x2="12" y2="20"></line><line x1="4" y1="12" x2="20" y2="12"></line></svg>`;
    case "respiro":
      return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="7"></circle><circle cx="12" cy="12" r="3"></circle></svg>`;
    case "antena":
      return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20V8"></path><circle cx="12" cy="6" r="2"></circle><path d="M7 11a7 7 0 0 1 10 0"></path><path d="M4 8a11 11 0 0 1 16 0"></path></svg>`;
    case "arvore":
      return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21v-6"></path><circle cx="12" cy="9" r="5"></circle><path d="M7.5 11.5a4 4 0 0 0 9 0"></path></svg>`;
    default:
      return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"></path><path d="m3.3 7 8.7 5 8.7-5"></path><path d="M12 22V12"></path></svg>`;
  }
}

/**
 * Componente de Obstáculo Interativo e Arrastável de Alta Precisão (CAD Style)
 * Movimenta marcador e círculos em tempo real (60fps) tanto pelo ícone central quanto pelo corpo do círculo,
 * com divIcon memoizado e congelado durante o drag para nunca interromper o L.Draggable do Leaflet.
 */
function DraggableObstacleItem({
  obs,
  isSelected,
  isDrawing,
  isPlacingObstacle,
  onSelectObstacle,
  onUpdateObstacle,
  onMapClick,
}) {
  const markerRef = useRef(null);
  const circleRef = useRef(null);
  const innerCircleRef = useRef(null);
  const isDraggingRef = useRef(false);
  const circleDragCleanupRef = useRef(null);
  const map = useMap();
  const radiusM = Number(obs.radiusM) || 1.0;
  const safeRadius = radiusM + 0.3;

  const syncLayerPositions = useCallback((latLng) => {
    if (markerRef.current) markerRef.current.setLatLng(latLng);
    if (circleRef.current) circleRef.current.setLatLng(latLng);
    if (innerCircleRef.current) innerCircleRef.current.setLatLng(latLng);
  }, []);

  useEffect(() => {
    if (isDraggingRef.current) return;
    syncLayerPositions([obs.lat, obs.lng]);
  }, [obs.lat, obs.lng, syncLayerPositions]);

  useEffect(() => {
    return () => {
      if (circleDragCleanupRef.current) {
        circleDragCleanupRef.current();
        circleDragCleanupRef.current = null;
      }
    };
  }, []);

  const safeName = useMemo(
    () =>
      String(obs.name || "Obstáculo")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;"),
    [obs.name]
  );

  // Mantém a mesma instância de divIcon estável enquanto não mudam nome/raio/tipo/seleção,
  // evitando que o react-leaflet chame marker.setIcon() no meio de um drag.
  const obstacleIcon = useMemo(() => {
    const iconSvg = getObstacleCadIconSvg(obs.type);
    return L.divIcon({
      className: "solar-obstacle-marker-wrapper",
      html: `
        <div class="relative flex h-[44px] w-[44px] items-center justify-center select-none group" style="cursor: grab;">
          <div class="relative flex items-center justify-center h-10 w-10 rounded-xl shadow-xl transition-transform group-hover:scale-105 ${
            isSelected
              ? "bg-slate-900 border-2 border-[#00d8b8] text-[#00d8b8] ring-4 ring-[#00d8b8]/30"
              : "bg-slate-900/95 border-2 border-amber-400 text-amber-400 ring-2 ring-amber-400/25"
          }" style="background-image: repeating-linear-gradient(-45deg, transparent, transparent 4px, rgba(255,255,255,0.06) 4px, rgba(255,255,255,0.06) 8px);">
            ${iconSvg}
          </div>
          <div class="pointer-events-none absolute left-1/2 top-[46px] -translate-x-1/2 flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10px] font-bold shadow-lg whitespace-nowrap backdrop-blur-sm ${
            isSelected
              ? "bg-slate-900/95 border-[#00d8b8] text-[#00d8b8]"
              : "bg-slate-900/90 border-amber-400/70 text-slate-100"
          }">
            <span class="h-1.5 w-1.5 rounded-full shrink-0 ${
              isSelected ? "bg-[#00d8b8]" : "bg-amber-400"
            }"></span>
            <span class="truncate max-w-[120px]">${safeName}</span>
            <span class="opacity-40">·</span>
            <span class="font-mono text-[9px] px-1 rounded ${
              isSelected ? "bg-[#00d8b8]/15 text-[#00d8b8]" : "bg-amber-400/15 text-amber-300"
            }">${radiusM.toFixed(1)}m</span>
          </div>
        </div>
      `,
      iconSize: [44, 44],
      iconAnchor: [22, 22],
    });
  }, [obs.type, isSelected, safeName, radiusM]);

  // Se estiver arrastando, congela o ícone retornado para evitar reset do L.Draggable
  const frozenIconRef = useRef(obstacleIcon);
  if (!isDraggingRef.current) {
    frozenIconRef.current = obstacleIcon;
  }

  const eventHandlers = useMemo(
    () => ({
      click: (e) => {
        if (isPlacingObstacle) {
          onMapClick?.(e.latlng);
          return;
        }
        L.DomEvent.stopPropagation(e);
        onSelectObstacle?.(obs.id);
      },
      dragstart: () => {
        if (isPlacingObstacle) return;
        isDraggingRef.current = true;
        map.dragging.disable();
      },
      drag: (e) => {
        const latLng = e.target.getLatLng();
        if (circleRef.current) circleRef.current.setLatLng(latLng);
        if (innerCircleRef.current) innerCircleRef.current.setLatLng(latLng);
      },
      dragend: (e) => {
        isDraggingRef.current = false;
        map.dragging.enable();
        const latLng = e.target.getLatLng();
        onSelectObstacle?.(obs.id);
        onUpdateObstacle?.(obs.id, { lat: latLng.lat, lng: latLng.lng });
      },
    }),
    [obs.id, isPlacingObstacle, onMapClick, onSelectObstacle, onUpdateObstacle, map]
  );

  const circleInteractionHandlers = useMemo(
    () => ({
      click: (e) => {
        if (isPlacingObstacle) {
          onMapClick?.(e.latlng);
          return;
        }
        L.DomEvent.stopPropagation(e);
        onSelectObstacle?.(obs.id);
      },
      mousedown: (e) => {
        if (isDrawing || isPlacingObstacle) return;
        if (e.originalEvent && e.originalEvent.button !== 0) return;
        L.DomEvent.stopPropagation(e);
        L.DomEvent.preventDefault(e);

        const currentCenter = markerRef.current?.getLatLng() || L.latLng(obs.lat, obs.lng);
        const startPointer = e.latlng || currentCenter;
        const offsetLat = currentCenter.lat - startPointer.lat;
        const offsetLng = currentCenter.lng - startPointer.lng;
        let lastLatLng = currentCenter;
        let moved = false;

        isDraggingRef.current = true;
        map.dragging.disable();
        const container = map.getContainer();
        const prevCursor = container.style.cursor;
        container.style.cursor = "grabbing";

        const handleMouseMove = (moveEvent) => {
          moved = true;
          lastLatLng = L.latLng(
            moveEvent.latlng.lat + offsetLat,
            moveEvent.latlng.lng + offsetLng
          );
          syncLayerPositions(lastLatLng);
        };

        const cleanup = () => {
          map.off("mousemove", handleMouseMove);
          window.removeEventListener("mouseup", handleMouseUp);
          container.style.cursor = prevCursor;
          map.dragging.enable();
          isDraggingRef.current = false;
          circleDragCleanupRef.current = null;
        };

        const handleMouseUp = () => {
          cleanup();
          onSelectObstacle?.(obs.id);
          if (moved) {
            onUpdateObstacle?.(obs.id, { lat: lastLatLng.lat, lng: lastLatLng.lng });
          }
        };

        circleDragCleanupRef.current = cleanup;
        map.on("mousemove", handleMouseMove);
        window.addEventListener("mouseup", handleMouseUp);
      },
    }),
    [obs.id, obs.lat, obs.lng, isDrawing, isPlacingObstacle, onMapClick, onSelectObstacle, onUpdateObstacle, map, syncLayerPositions]
  );

  return (
    <>
      {/* Zona externa de exclusão / margem de segurança (+0.3m) */}
      <Circle
        ref={circleRef}
        center={[obs.lat, obs.lng]}
        radius={safeRadius}
        interactive={!isDrawing}
        bubblingMouseEvents={false}
        eventHandlers={circleInteractionHandlers}
        pathOptions={{
          color: isSelected ? "#00d8b8" : "#f59e0b",
          fillColor: isSelected ? "#00d8b8" : "#f59e0b",
          fillOpacity: isSelected ? 0.14 : 0.09,
          weight: isSelected ? 2 : 1.5,
          dashArray: "6 5",
          className: !isDrawing && !isPlacingObstacle ? "cursor-grab" : "",
        }}
      />
      {/* Perímetro físico do obstáculo (núcleo CAD escuro de alto contraste) */}
      <Circle
        ref={innerCircleRef}
        center={[obs.lat, obs.lng]}
        radius={radiusM}
        interactive={!isDrawing}
        bubblingMouseEvents={false}
        eventHandlers={circleInteractionHandlers}
        pathOptions={{
          color: isSelected ? "#00d8b8" : "#f97316",
          fillColor: isSelected ? "#0f172a" : "#1e293b",
          fillOpacity: isSelected ? 0.42 : 0.34,
          weight: isSelected ? 2.5 : 2,
          className: !isDrawing && !isPlacingObstacle ? "cursor-grab" : "",
        }}
      />
      <Marker
        ref={markerRef}
        position={[obs.lat, obs.lng]}
        draggable={!isDrawing && !isPlacingObstacle}
        bubblingMouseEvents={false}
        eventHandlers={eventHandlers}
        icon={frozenIconRef.current}
      />
    </>
  );
}

export default function SolarDesignerMap({
  config = {},
  areas = [],
  selectedAreaId = null,
  sizing = {},
  viewMode = "map", // "map" | "shadows" | "irradiation"
  className = "h-[520px]",
  designerMode = false,
  editorMode = "select",
  isPlacingObstacle = false,
  fitRoofRequest = 0,
  viewportRequest = 0,
  selectedObstacleId = null,
  selectedModuleIndex = null,
  selectedStringIndex = null,
  electricalMode = false,
  strings = [],
  panelPolygons: controlledPanelPolygons,
  onEditorModeChange,
  onSelectArea,
  onCreateArea,
  onRoofChange,
  onMoveArea,
  onAlignToEdge,
  onViewportChange,
  onFitRoof,
  onToggle3D,
  onUpdateObstacle,
  onSelectObstacle,
  onRemoveObstacle,
  onSelectModule,
  onSelectRoof,
  onMapClick,
  showBadges = true,
  showMeasurements = true,
  showMiniMap = false,
  readOnly = false,
  onBlockedAction,
  onViewModeChange,
}) {
  // Encontra a área atualmente selecionada (respeitando quando selectedAreaId === null)
  const selectedArea = useMemo(
    () => (selectedAreaId ? areas.find((a) => a.id === selectedAreaId) || null : null),
    [areas, selectedAreaId]
  );

  const selectedRoofPolygon = useMemo(() => {
    if (selectedArea?.polygon?.length >= 3) {
      return selectedArea.polygon;
    }
    if (Array.isArray(areas)) {
      return [];
    }
    return getRoofPolygonFromConfig(config);
  }, [areas, selectedArea, config]);

  // Reúne todos os painéis de todas as áreas
  const allAreasPanels = useMemo(() => {
    if (Array.isArray(areas)) {
      return areas.map((a) => ({
        areaId: a.id,
        isSelected: Boolean(selectedArea?.id && a.id === selectedArea.id),
        panels: a.panelPolygons || [],
      }));
    }
    if (controlledPanelPolygons && controlledPanelPolygons.length > 0) {
      return [{ areaId: selectedArea?.id || "default", isSelected: true, panels: controlledPanelPolygons }];
    }
    const generated = buildPanelPolygons(config, sizing);
    return [{ areaId: "default", isSelected: true, panels: generated }];
  }, [areas, controlledPanelPolygons, selectedArea, config, sizing]);

  const allPanelsFlat = useMemo(
    () => allAreasPanels.flatMap((group) => group.panels),
    [allAreasPanels]
  );

  const mapCenter = useMemo(() => getMapCenterFromConfig(config), [config]);
  const mapZoom = Math.max(3, Math.min(22, Math.round(Number(config.map_zoom) || DEFAULT_SOLAR_MAP_ZOOM)));
  const [currentZoom, setCurrentZoom] = useState(mapZoom);
  const [draggingAreaId, setDraggingAreaId] = useState(null);
  const programmaticMoveUntilRef = useRef(0);

  const handleMoveAreaCommit = useCallback(
    (areaId, translatedPolygon) => {
      if (typeof onMoveArea === "function") {
        onMoveArea(areaId, translatedPolygon);
      } else {
        onRoofChange?.(translatedPolygon, areaId);
      }
    },
    [onMoveArea, onRoofChange]
  );

  // Estilo visual dos painéis fotovoltaicos (100% customizável)
  const visualStyleKey = config.panel_visual_style || "realistic";
  const activeStyle = PANEL_VISUAL_STYLES[visualStyleKey] || PANEL_VISUAL_STYLES.realistic;
  const effectiveCellOpacity =
    config.cell_lines_opacity !== undefined
      ? Math.max(0, Math.min(1, Number(config.cell_lines_opacity)))
      : activeStyle.cellLineOpacity;

  const effectiveZoom = Math.max(18, Number(currentZoom) || 20);
  const showPanelCellStripes = viewMode !== "irradiation" && !electricalMode && effectiveCellOpacity > 0;
  const isLargeArray = allPanelsFlat.length > 500;
  const highDetailCells = effectiveZoom >= 17 && !isLargeArray;

  const initialCenter = useMemo(
    () => [mapCenter?.lat || DEFAULT_SOLAR_MAP_CENTER.lat, mapCenter?.lng || DEFAULT_SOLAR_MAP_CENTER.lng],
    []
  );

  const activeAzimuth = selectedArea?.roof_rotation_deg ?? config.roof_rotation_deg ?? 24;
  const azimuthInfo = useMemo(() => getAzimuthWithCardinal(activeAzimuth), [activeAzimuth]);
  const obstacles = Array.isArray(config.obstacles) ? config.obstacles : [];
  const hasRoof = (areas.length > 0 && areas.some((a) => a.polygon?.length >= 3)) || selectedRoofPolygon.length >= 3;
  const isDrawing = editorMode === "draw-polygon" || editorMode === "draw-rectangle";
  const isMeasuring = editorMode === "measure";

  // Estado de desenho interativo
  const [drawingPoints, setDrawingPoints] = useState([]);

  // Limpa pontos ao sair do modo de desenho
  useEffect(() => {
    if (!isDrawing) {
      setDrawingPoints([]);
    }
  }, [isDrawing]);

  const handleAddDrawingPoint = useCallback((point) => {
    setDrawingPoints((prev) => [...prev, point]);
  }, []);

  const handleUndoDrawingPoint = useCallback(() => {
    setDrawingPoints((prev) => prev.slice(0, -1));
  }, []);

  const handleFinishDrawing = useCallback(() => {
    if (drawingPoints.length < 3) return;
    if (onCreateArea) {
      onCreateArea(drawingPoints);
    } else {
      onRoofChange?.(drawingPoints);
    }
    onEditorModeChange?.("select");
    onSelectRoof?.();
    setDrawingPoints([]);
  }, [drawingPoints, onCreateArea, onRoofChange, onEditorModeChange, onSelectRoof]);

  const handleCancelDrawing = useCallback(() => {
    setDrawingPoints([]);
    onEditorModeChange?.("select");
  }, [onEditorModeChange]);

  const liveDrawingArea = useMemo(() => {
    if (drawingPoints.length < 3) return 0;
    return getPolygonAreaSquareMeters(drawingPoints);
  }, [drawingPoints]);

  // Estado da ferramenta Régua de medição
  const [measurePoints, setMeasurePoints] = useState([]);
  const measureDistance = useMemo(() => {
    if (measurePoints.length < 2) return null;
    return distanceMeters(measurePoints[0], measurePoints[1]);
  }, [measurePoints]);

  const handleMeasureClick = useCallback((latlng) => {
    setMeasurePoints((prev) => {
      if (prev.length === 0 || prev.length >= 2) {
        return [latlng];
      }
      return [...prev, latlng];
    });
  }, []);

  const totalPanelCount = allPanelsFlat.length;
  const selectedPanelCount = selectedArea?.panelCount || (selectedArea?.panelPolygons?.length || 0);
  const moduleWp = Number(config.module_wp) || 540;
  const totalDcPowerKw = (totalPanelCount * moduleWp) / 1000;
  const selectedDcPowerKw = (selectedPanelCount * moduleWp) / 1000;
  const totalAnnualMwh = totalDcPowerKw * 1.36;

  const totalRoofArea = useMemo(
    () => areas.reduce((sum, a) => sum + (a.roof_area_m2 || 0), 0) || (selectedArea?.roof_area_m2 || 0) || (getRoofMetricsFromPolygon(selectedRoofPolygon, config).areaM2 || 0),
    [areas, selectedArea, selectedRoofPolygon, config]
  );

  // Mapa de índices de string para cada módulo
  const moduleStringMap = useMemo(() => {
    const map = new Map();
    if (!Array.isArray(strings) || strings.length === 0) return map;
    strings.forEach((str, strIdx) => {
      const start = str.startModule || 1;
      const end = str.endModule || start + (str.moduleCount || 1) - 1;
      for (let i = start; i <= end; i++) {
        map.set(i - 1, { stringIndex: strIdx, stringName: str.name || `String ${strIdx + 1}`, stringId: str.id });
      }
    });
    return map;
  }, [strings]);

  return (
    <div className={`relative overflow-hidden bg-slate-100 select-none ${className} ${isDrawing ? "solar-designer-map--drawing" : ""} ${isPlacingObstacle ? "cursor-crosshair" : ""}`}>
      {/* Banner Superior Contextual de Desenho & Medição (Solid CAD Style) */}
      {isDrawing ? (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-[550] w-max max-w-[calc(100%-2rem)] pointer-events-none animate-in slide-in-from-top-2">
          <div className="pointer-events-auto flex items-center gap-3 rounded-xl border border-slate-200/90 bg-white/95 backdrop-blur-md px-3.5 py-1.5 text-xs text-slate-800 shadow-md whitespace-nowrap">
            <span className="flex h-2 w-2 rounded-full bg-[#00d8b8] shrink-0" />
            <span className="font-bold text-[#009b84] whitespace-nowrap">
              {drawingPoints.length === 0
                ? "Demarcando telhado: clique no 1º vértice no mapa"
                : drawingPoints.length < 3
                ? `Vértice #${drawingPoints.length + 1}: clique no próximo ponto`
                : `Demarcado (${drawingPoints.length} vértices · ~${liveDrawingArea.toFixed(1)} m²)`}
            </span>

            <div className="flex items-center gap-1.5 ml-2 border-l border-slate-200 pl-2">
              {drawingPoints.length >= 3 && (
                <button
                  type="button"
                  onClick={handleFinishDrawing}
                  className="flex items-center gap-1 rounded-md bg-[#00d8b8] hover:bg-[#00c4a7] px-2.5 py-1 text-xs font-black text-slate-950 shadow-sm transition"
                >
                  <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                  <span>Concluir</span>
                </button>
              )}

              {drawingPoints.length > 0 && (
                <button
                  type="button"
                  onClick={handleUndoDrawingPoint}
                  className="flex items-center gap-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 px-2 py-1 text-xs font-bold text-slate-700 shadow-sm transition"
                  title="Desfazer último vértice (Backspace)"
                >
                  <Undo2 className="h-3 w-3" />
                  <span className="hidden sm:inline">Desfazer Ponto</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleCancelDrawing}
                className="flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2 py-1 text-xs font-bold text-rose-700 shadow-sm transition"
                title="Cancelar desenho (Esc)"
              >
                <X className="h-3.5 w-3.5" />
                <span>Cancelar</span>
              </button>
            </div>
          </div>
        </div>
      ) : isMeasuring && measureDistance !== null ? (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-[550] w-max max-w-[calc(100%-2rem)] whitespace-nowrap pointer-events-auto flex items-center gap-2 rounded-xl border border-slate-200/90 bg-white/95 backdrop-blur-md px-3.5 py-1.5 text-xs font-bold text-slate-800 shadow-md">
          <Ruler className="h-3.5 w-3.5 text-amber-600 shrink-0" />
          <span>Distância medida: {Number(measureDistance || 0).toFixed(2)} m</span>
          <button
            type="button"
            onClick={() => setMeasurePoints([])}
            className="ml-1 text-slate-400 hover:text-slate-700"
            title="Limpar medição"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      ) : null}

      <MapContainer
        attributionControl={false}
        center={initialCenter}
        zoom={mapZoom}
        minZoom={3}
        maxZoom={23}
        zoomControl={false}
        scrollWheelZoom={true}
        doubleClickZoom={editorMode === "select" && !isPlacingObstacle}
        touchZoom={true}
        className={`solar-designer-map h-full w-full ${isDrawing ? "solar-designer-map--drawing" : ""} ${isPlacingObstacle ? "cursor-crosshair" : ""} ${designerMode ? "solar-designer-map--edge" : ""}`}
      >
        <TileLayer url={SATELLITE_TILE_URL} attribution={SATELLITE_ATTRIBUTION} maxNativeZoom={19} maxZoom={23} />
        
        <ViewportController
          center={mapCenter}
          zoom={mapZoom}
          viewportRequest={viewportRequest}
          programmaticMoveUntilRef={programmaticMoveUntilRef}
        />
        <MapFitController areas={areas} selectedArea={selectedArea} roofPolygon={selectedRoofPolygon} request={fitRoofRequest} />
        <MapViewportEvents
          onViewportChange={onViewportChange}
          onMapClick={onMapClick}
          isDrawing={isDrawing}
          isMeasuring={isMeasuring}
          onMeasureClick={handleMeasureClick}
          onZoomChange={setCurrentZoom}
          programmaticMoveUntilRef={programmaticMoveUntilRef}
        />
        <FloatingMapControls onFitRoof={onFitRoof} hasRoof={hasRoof} onToggle3D={onToggle3D} azimuthInfo={azimuthInfo} />

        {/* 1. Camada das Áreas Concluídas Não Selecionadas */}
        {areas
          .filter((a) => a.id !== selectedArea?.id && a.polygon?.length >= 3)
          .map((area) => (
            <Polygon
              key={`inactive-area-${area.id}`}
              positions={toLeafletPositions(area.polygon)}
              eventHandlers={{
                click: (e) => {
                  if (isDrawing) return;
                  if (isPlacingObstacle) {
                    onMapClick?.(e.latlng);
                    return;
                  }
                  L.DomEvent.stopPropagation(e);
                  onSelectArea?.(area.id);
                },
              }}
              pathOptions={{
                color: "#0284c7",
                fillColor: "#0284c7",
                fillOpacity: draggingAreaId === area.id ? 0.06 : (isDrawing ? 0.08 : 0.16),
                opacity: draggingAreaId === area.id ? 0.35 : (isDrawing ? 0.5 : 0.85),
                weight: draggingAreaId === area.id ? 1.4 : 2,
                dashArray: draggingAreaId === area.id ? "5, 5" : (isDrawing ? "4, 4" : undefined),
              }}
            />
          ))}

        {/* 2. Camada de Desenho Interativo Ativo */}
        <InteractiveRoofDrawingLayer
          isDrawing={isDrawing}
          drawingPoints={drawingPoints}
          onAddPoint={handleAddDrawingPoint}
          onFinish={handleFinishDrawing}
          onCancel={handleCancelDrawing}
          onUndoPoint={handleUndoDrawingPoint}
        />

        {/* 3. Camada do Telhado Selecionado e Edição de Vértices */}
        {!isDrawing && selectedRoofPolygon?.length >= 3 && (
          <EditableRoofPolygonLayer
            positions={selectedRoofPolygon}
            isEditing={!readOnly && (editorMode === "edit" || editorMode === "select") && draggingAreaId !== selectedArea?.id}
            isDraggingArea={Boolean(draggingAreaId && draggingAreaId === selectedArea?.id)}
            isPlacingObstacle={isPlacingObstacle}
            onMapClick={onMapClick}
            onSelectRoof={onSelectRoof}
            onChange={onRoofChange}
            onAlignToEdge={readOnly ? undefined : onAlignToEdge}
          />
        )}
        {isDrawing && selectedRoofPolygon?.length >= 3 && (
          <Polygon
            positions={toLeafletPositions(selectedRoofPolygon)}
            pathOptions={{
              color: "#00d8b8",
              fillColor: "#00d8b8",
              fillOpacity: 0.1,
              opacity: 0.6,
              weight: 2,
              dashArray: "4, 4",
            }}
          />
        )}

        {/* 4. Alça Central de Movimento (Mãozinha) & Badges de todas as Áreas */}
        {showBadges && areas.map((area) => (
          <AreaBadge
            key={`badge-${area.id}`}
            area={area}
            isSelected={area.id === selectedArea?.id}
            readOnly={readOnly}
            isDrawing={isDrawing}
            isMeasuring={isMeasuring}
            isPlacingObstacle={isPlacingObstacle}
            activeStyle={activeStyle}
            showCellStripes={showPanelCellStripes}
            effectiveCellOpacity={effectiveCellOpacity}
            onMapClick={onMapClick}
            onClick={() => onSelectArea?.(area.id)}
            onMoveArea={handleMoveAreaCommit}
            onBlockedAction={onBlockedAction}
            onDragStateChange={setDraggingAreaId}
          />
        ))}

        {/* 5. Medições de arestas na área ativa */}
        {showMeasurements && !isDrawing && draggingAreaId !== selectedArea?.id && selectedRoofPolygon?.length >= 3 && (
          <MeasurementLabels roofPolygon={selectedRoofPolygon} isSelected={true} zoom={currentZoom} />
        )}

        {/* 6. Alinhamento de bordas na área ativa */}
        {!readOnly && hasRoof && !isDrawing && draggingAreaId !== selectedArea?.id && selectedRoofPolygon?.length >= 3 && onAlignToEdge && (
          <EdgeAlignmentLayer roofPolygon={selectedRoofPolygon} onAlignToEdge={onAlignToEdge} />
        )}

        {/* 7. Camada de Módulos Fotovoltaicos Realistas */}
        <Pane name="solar-panels-pane" style={{ zIndex: 440, pointerEvents: isDrawing ? "none" : "auto" }}>
          {allAreasPanels.map((group) => {
            const isGroupDragging = Boolean(draggingAreaId && draggingAreaId === group.areaId);
            return group.panels.map((panel, idx) => {
              const globalIndex = idx;
              const isSelected = group.isSelected && selectedModuleIndex === globalIndex;
              const stringInfo = moduleStringMap.get(globalIndex);
              const strIdx = stringInfo?.stringIndex ?? 0;
              const strColor = STRING_COLORS[strIdx % STRING_COLORS.length];
              const isStringActive = selectedStringIndex === null || selectedStringIndex === strIdx;

              // Paleta fotovoltaica refinada conforme estilo visual ativo
              const siliconColor = activeStyle.siliconColor || "#0f233d";
              const frameColor = activeStyle.frameColor || "#94a3b8";

              // Moldura externa em alumínio/black refinada ou ciano na seleção ativa
              let strokeColor = isSelected ? SOLAR_PANEL_THEME.selectionActive : frameColor;
              let strokeWidth = isSelected ? 2.0 : (activeStyle.frameWidth || 1.2);
              let fillColor = viewMode === "irradiation" ? "#00c853" : siliconColor;
              let opacity = isGroupDragging ? 0.16 : 1.0;
              let fillOpacity = isGroupDragging ? 0.10 : (isSelected ? 0.98 : 0.96);

              if (electricalMode || selectedStringIndex !== null) {
                fillColor = strColor.fill;
                strokeColor = strColor.stroke;
                strokeWidth = 1.6;
                if (!isStringActive) {
                  opacity = 0.35;
                  fillOpacity = 0.3;
                }
              }

              if (isSelected && !isGroupDragging) {
                strokeColor = SOLAR_PANEL_THEME.selectionActive;
                fillColor = SOLAR_PANEL_THEME.selectionActiveDark;
                strokeWidth = 2.2;
                opacity = 1.0;
                fillOpacity = 0.98;
              }

              const panelPositions = toLeafletPositions(panel);
              const panelCoordKey = panel[0]
                ? `${Number(panel[0].lat).toFixed(6)}_${Number(panel[0].lng).toFixed(6)}`
                : idx;
              const panelLines = showPanelCellStripes && !isGroupDragging
                ? buildRealisticPanelCellLines(panel, effectiveZoom, highDetailCells)
                : null;
              const panelCellPositions = panelLines?.primary?.length
                ? panelLines.primary.map(toLeafletPositions)
                : [];
              const panelHalfCutPositions = panelLines?.halfCut?.length
                ? panelLines.halfCut.map(toLeafletPositions)
                : [];
              const panelSecondaryPositions = panelLines?.secondary?.length
                ? panelLines.secondary.map(toLeafletPositions)
                : [];

              return (
                <Fragment key={`panel-unit-${group.areaId}-${idx}-${panelCoordKey}`}>
                  <Polygon
                    positions={panelPositions}
                    noClip={true}
                    interactive={(editorMode === "select" || isPlacingObstacle) && !isDrawing}
                    eventHandlers={{
                      click: (e) => {
                        if (isPlacingObstacle) {
                          onMapClick?.(e.latlng);
                          return;
                        }
                        L.DomEvent.stopPropagation(e);
                        if (group.areaId !== selectedAreaId) {
                          onSelectArea?.(group.areaId);
                        }
                        onSelectModule?.(globalIndex);
                      },
                    }}
                    pathOptions={{
                      color: strokeColor,
                      className: `solar-panel-shape cursor-pointer transition-all duration-150 ${isSelected ? "solar-panel--selected" : ""}`,
                      fillColor,
                      fillOpacity,
                      opacity,
                      weight: strokeWidth,
                    }}
                  >
                    <Tooltip sticky direction="top" className="solar-panel-tooltip">
                      <div className="text-[11px] font-bold">
                        <span className="text-[#00d8b8]">Módulo #{idx + 1}</span>
                        <span className="text-slate-300 ml-1.5">{moduleWp} Wp</span>
                        {stringInfo && (
                          <div className="text-[10px] text-emerald-400 mt-0.5 font-medium">
                            {stringInfo.stringName}
                          </div>
                        )}
                      </div>
                    </Tooltip>
                  </Polygon>

                  {panelCellPositions.length > 0 && (
                    <Polyline
                      positions={panelCellPositions}
                      noClip={true}
                      interactive={false}
                      pathOptions={{
                        color: activeStyle.cellLineColor || "#6484a4",
                        className: "solar-panel-cell-lines pointer-events-none",
                        opacity: effectiveCellOpacity,
                        weight: activeStyle.cellLineWidth || 0.65,
                      }}
                    />
                  )}

                  {panelHalfCutPositions.length > 0 && (
                    <Polyline
                      positions={panelHalfCutPositions}
                      noClip={true}
                      interactive={false}
                      pathOptions={{
                        color: activeStyle.halfCutColor || "#8baac9",
                        className: "solar-panel-half-cut-lines pointer-events-none",
                        opacity: Math.min(0.9, effectiveCellOpacity * 1.4),
                        weight: activeStyle.halfCutWidth || 1.0,
                      }}
                    />
                  )}

                  {panelSecondaryPositions.length > 0 && (
                    <Polyline
                      positions={panelSecondaryPositions}
                      noClip={true}
                      interactive={false}
                      pathOptions={{
                        color: activeStyle.busbarColor || "#93b5d8",
                        className: "solar-panel-busbars pointer-events-none",
                        opacity: activeStyle.busbarOpacity || 0.25,
                        weight: 0.5,
                      }}
                    />
                  )}
                </Fragment>
              );
            });
          })}
        </Pane>

        {/* 8. Camada da Régua / Medição */}
        {isMeasuring && measurePoints.length > 0 && (
          <Pane name="solar-ruler-pane" style={{ zIndex: 460 }}>
            {measurePoints.map((pt, idx) => (
              <Marker
                key={`measure-pt-${idx}`}
                position={[pt.lat, pt.lng]}
                interactive={false}
                icon={L.divIcon({
                  className: "solar-measure-point",
                  html: `<div class="h-3.5 w-3.5 rounded-full bg-emerald-400 border-2 border-white shadow-lg -translate-x-1/2 -translate-y-1/2"></div>`,
                  iconSize: [0, 0],
                })}
              />
            ))}
            {measurePoints.length === 2 && (
              <Polyline
                positions={measurePoints.map((p) => [p.lat, p.lng])}
                interactive={false}
                pathOptions={{
                  color: "#10b981",
                  weight: 2.5,
                  dashArray: "6 6",
                }}
              />
            )}
          </Pane>
        )}

        {/* 9. Camada de Obstáculos Interativos */}
        <Pane name="solar-obstacles-pane" style={{ zIndex: 550, pointerEvents: isDrawing ? "none" : "auto" }}>
          {obstacles.map((obs) => (
            <DraggableObstacleItem
              key={`obs-item-${obs.id}`}
              obs={obs}
              isSelected={selectedObstacleId === obs.id}
              isDrawing={isDrawing}
              isPlacingObstacle={isPlacingObstacle}
              onSelectObstacle={onSelectObstacle}
              onUpdateObstacle={onUpdateObstacle}
              onMapClick={onMapClick}
            />
          ))}
        </Pane>

        {/* 10. Camada de Mapa de Calor de Irradiação */}
        {viewMode === "irradiation" && (
          <Pane name="solar-irradiation-pane" style={{ zIndex: 430, pointerEvents: "none" }}>
            {areas.map((a) => (
              <Polygon
                key={`irrad-${a.id}`}
                positions={toLeafletPositions(a.polygon)}
                interactive={false}
                pathOptions={{
                  color: "#f59e0b",
                  fillColor: "#f59e0b",
                  fillOpacity: 0.35,
                  weight: 2,
                }}
              />
            ))}
          </Pane>
        )}
      </MapContainer>

      {/* Miniaturas / Seletor de Camadas Compacto (Bottom-Left) */}
      <div className="absolute bottom-4 left-4 z-[500] flex h-9 items-center gap-1 bg-white/95 backdrop-blur-md p-1 rounded-xl border border-slate-200/90 shadow-md whitespace-nowrap">
        <button
          type="button"
          onClick={() => onViewModeChange?.("map")}
          className={`flex h-7 shrink-0 items-center gap-1.5 px-2.5 rounded-lg text-xs font-bold whitespace-nowrap transition ${
            viewMode === "map"
              ? "bg-[#00d8b8] text-slate-950 font-black shadow-xs"
              : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
          }`}
        >
          <Layers className="h-3.5 w-3.5 shrink-0" />
          <span>Satélite</span>
        </button>
        <button
          type="button"
          onClick={() => onViewModeChange?.("irradiation")}
          className={`flex h-7 shrink-0 items-center gap-1.5 px-2.5 rounded-lg text-xs font-bold whitespace-nowrap transition ${
            viewMode === "irradiation"
              ? "bg-amber-400 text-slate-950 font-black shadow-xs"
              : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
          }`}
        >
          <Flame className="h-3.5 w-3.5 text-amber-500 shrink-0" />
          <span>Irradiação</span>
        </button>
      </div>
    </div>
  );
}
