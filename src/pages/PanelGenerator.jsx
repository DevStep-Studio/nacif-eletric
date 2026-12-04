import { authorizePlanExport, stampSvgWithPlanWatermark, printPageWithPlanWatermark } from "@/lib/planEnforcement";
/**
 * PanelGenerator.jsx — Editor e Construtor de Quadro Elétrico Tridimensional e Interativo
 * Visual: Alta Fidelidade Realista (baseado na referência fornecida)
 * NBR 5410:2004 · NR10 · IEC 60715 (DIN 35mm)
 */
import { useMemo, useState, useEffect, useRef, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { backend } from "@/api/backendClient";
import { useModuleAccess } from "@/hooks/useModuleAccess";
import { getDemoElectricalProject, isDemoPreviewProjectId } from "@/lib/previewDemoProjects";
import {
  buildPanelBoardsWithLayout,
  calcMainProtection,
  calcProjectMetrics,
  generateDefaultPanelLayout,
  generateAllPanelWires,
  getPrimaryPanelBoard,
  isDedicatedSolarBoard,
  isSolarProject,
  mergeSolarLayoutIntoPrincipal,
  nextBusbarIndex,
  remapBusbarIndices,
} from "@/lib/electricalEngine";
import { syncPanelDeviceToCircuit } from "@/lib/projectUnifiedSync";
import { useToast } from "@/components/ui/use-toast";
import {
  calculateOrthogonalRoute,
  computeParallelBusRoutes,
  normalizeSavedBoard,
  extractPanelObstacles,
  resolvePinPosition,
  getNeutralBusLayout,
  getGroundBusLayout,
  getThreePhaseOutputPin,
  getThreePhaseOutputLayout,
  THREE_PHASE_OUTPUT,
  THREE_PHASE_TERMINALS,
  NEUTRAL_BUS,
  GROUND_BUS,
  inferTerminalDirection,
  simplifyOrthogonalPoints,
  isOrthogonalPath,
  WIRE_SPACING,
  DEFAULT_CORNER_RADIUS,
  clearOrthogonalRouteCache,
} from "@/lib/orthogonalRouter";
import {
  normalizeAABB,
  queryMarqueeSelection,
  executeBatchDelete,
} from "@/lib/marqueeSelection";
import { optimizePanelWiring } from "@/lib/wireRoutingOptimizer";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  ArrowLeft,
  LayoutGrid,
  Download,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Info,
  Plus,
  Trash2,
  Cable,
  RefreshCw,
  X,
  PanelTop,
  ChevronLeft,
  ChevronRight,
  Save,
  Loader2,
  CheckCircle2,
  Zap,
  AlertTriangle,
  Copy,
  RotateCcw,
  Eye,
  EyeOff,
  Activity,
  Crosshair,
  Minus,
  Scissors,
  Wand2,
  BoxSelect,
  MousePointer2,
} from "lucide-react";

// ─── CONSTANTES DE DIMENSIONAMENTO DO PAINEL ───────────────────────────────────
const PANEL_W = 850;
const MOD = 26;          // 1 Módulo DIN = 26px
const BRK_H = 110;        // Altura padrão do disjuntor em px
const ROW_MAX = 18;       // Limite de módulos DIN por trilho
const RAIL_COMPONENT_START_X = 160;
const RAIL_COMPONENT_GAP = 2;
const MIN_PANEL_SCALE = 0.35;
const MAX_PANEL_SCALE = 1.8;
const DEFAULT_PANEL_SCALE = 0.85;
const COMB_BUSBAR_PREFIX = "comb-bus";
const FREE_COMB_BUSBAR_PREFIX = "free-comb-bus";
const COMB_TOOTH_WIDTH = 4;

const clampPanelScale = (value, fallback = DEFAULT_PANEL_SCALE) => {
  const numeric = Number(value);
  const safeValue = Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
  return Math.max(MIN_PANEL_SCALE, Math.min(MAX_PANEL_SCALE, safeValue));
};

const THREE_PHASE_BUSBAR_PREFIX = "three-phase-busbar";
const FREE_DIN_RAIL_PREFIX = "free-din-rail";

const makeThreePhaseBusbarId = () => `${THREE_PHASE_BUSBAR_PREFIX}:${Date.now()}`;
const isThreePhaseBusbarId = (value = "") => String(value || "").startsWith(`${THREE_PHASE_BUSBAR_PREFIX}:`);

const makeFreeDinRailId = () => `${FREE_DIN_RAIL_PREFIX}:${Date.now()}`;
const isFreeDinRailId = (value = "") => String(value || "").startsWith(`${FREE_DIN_RAIL_PREFIX}:`);

const makeCombBusbarId = (railId, groupIndex) => `${COMB_BUSBAR_PREFIX}:${railId}:${groupIndex}`;
const makeFreeCombBusbarId = () => `${FREE_COMB_BUSBAR_PREFIX}:${Date.now()}`;
const isFreeCombBusbarId = (value = "") => String(value || "").startsWith(`${FREE_COMB_BUSBAR_PREFIX}:`);
const isCombBusbarId = (value = "") => {
  const id = String(value || "");
  return id.startsWith(`${COMB_BUSBAR_PREFIX}:`) || id.startsWith(`${FREE_COMB_BUSBAR_PREFIX}:`);
};

const FREE_NEUTRAL_BUS_PREFIX = "free-neutral-bus";
const FREE_GROUND_BUS_PREFIX = "free-ground-bus";

const makeFreeNeutralBusId = () => `${FREE_NEUTRAL_BUS_PREFIX}:${Date.now()}`;
const isFreeNeutralBusId = (value = "") => String(value || "").startsWith(`${FREE_NEUTRAL_BUS_PREFIX}:`);

const makeFreeGroundBusId = () => `${FREE_GROUND_BUS_PREFIX}:${Date.now()}`;
const isFreeGroundBusId = (value = "") => String(value || "").startsWith(`${FREE_GROUND_BUS_PREFIX}:`);

const isInputBusId = (value = "") => {
  const s = String(value || "");
  return s === "three-phase-output" || s === "input-bus";
};
const isNeutralBusId = (value = "") => {
  const s = String(value || "");
  return s === "neutral-bus" || isFreeNeutralBusId(s);
};
const isGroundBusId = (value = "") => {
  const s = String(value || "");
  return s === "ground-bus" || isFreeGroundBusId(s);
};
const clampNumber = (value, min, max, fallback) => {
  const numeric = Number(value);
  const safeValue = Number.isFinite(numeric) ? numeric : fallback;
  return Math.max(min, Math.min(max, safeValue));
};

const getRotationFromPoint = (point, center, snap = 1) => {
  if (!point || !center) return 0;
  const rawAngle = Math.atan2(point.y - center.y, point.x - center.x) * (180 / Math.PI) + 90;
  const normalized = ((rawAngle % 360) + 360) % 360;
  const step = Number.isFinite(Number(snap)) && Number(snap) > 0 ? Number(snap) : 1;
  return Math.round(normalized / step) * step;
};

const isCombToothVisible = (toothX, busX, busWidth) => {
  const width = Number(busWidth);
  if (!Number.isFinite(width) || width < MOD) return false;
  return toothX >= busX && toothX + COMB_TOOTH_WIDTH <= busX + width;
};



// Paleta visual realista do quadro
const COLORS = {
  neutral: "#38bdf8",       // Azul claro (N)
  neutralLight: "#bae6fd",
  phaseA: "#111827",        // Preto (Fase)
  phaseB: "#dc2626",        // Vermelho (Fase)
  phaseC: "#7c2d12",        // Marrom (Fase)
  ground: "#16a34a",        // Verde
  groundYellow: "#eab308",  // Amarelo
  returnWire: "#eab308",    // Retorno simples
  parallel: "#9ca3af",      // Paralelo
  dpsRed: "#b91c1c",        // Vermelho DPS escuro
  dpsGreen: "#22c55e",      // DPS Status OK
  railMetal: ["#94a3b8", "#cbd5e1", "#475569"],
  yellowComb: "#fbbf24",    // Canaleta pente/passa-fios amarela
};

const WIRE_COLOR_OPTIONS = [
  { value: "black", label: "Preto (Fase L1)", hex: COLORS.phaseA },
  { value: "red", label: "Vermelho (Fase L2)", hex: COLORS.phaseB },
  { value: "brown", label: "Marrom (Fase L3)", hex: COLORS.phaseC },
  { value: "orange", label: "Laranja", hex: "#f97316" },
  { value: "blue", label: "Azul claro (Neutro N)", hex: COLORS.neutral },
  { value: "green", label: "Verde/Amarelo (Terra)", hex: COLORS.ground },
  { value: "yellow", label: "Amarelo (Retorno)", hex: COLORS.returnWire },
  { value: "gray", label: "Cinza (Paralelo)", hex: COLORS.parallel },
  { value: "white", label: "Branco", hex: "#f8fafc" },
  { value: "purple", label: "Roxo", hex: "#7c3aed" },
  { value: "pink", label: "Rosa", hex: "#db2777" },
];

const WIRE_COLOR_VALUES = WIRE_COLOR_OPTIONS.map((option) => option.value);
const WIRE_COLOR_HEX = WIRE_COLOR_OPTIONS.reduce((acc, option) => ({ ...acc, [option.value]: option.hex }), {});

export function wireDisplayColor(displayColor) {
  return (
    displayColor === "black" ? COLORS.phaseA :
    displayColor === "red" ? COLORS.phaseB :
    displayColor === "brown" ? COLORS.phaseC :
    displayColor === "orange" ? WIRE_COLOR_HEX.orange :
    displayColor === "blue" ? COLORS.neutral :
    displayColor === "yellow" ? COLORS.returnWire :
    displayColor === "gray" ? COLORS.parallel :
    displayColor === "white" ? WIRE_COLOR_HEX.white :
    displayColor === "purple" ? WIRE_COLOR_HEX.purple :
    displayColor === "pink" ? WIRE_COLOR_HEX.pink :
    COLORS.ground
  );
}

export function cableEdgeColor(baseColor) {
  if (baseColor === COLORS.neutral) return "#075985";
  if (baseColor === COLORS.ground) return "#166534";
  if (baseColor === COLORS.phaseB) return "#7f1d1d";
  if (baseColor === COLORS.phaseC) return "#431407";
  if (baseColor === WIRE_COLOR_HEX.orange) return "#9a3412";
  if (baseColor === COLORS.returnWire) return "#854d0e";
  if (baseColor === COLORS.parallel) return "#475569";
  if (baseColor === WIRE_COLOR_HEX.white) return "#64748b";
  if (baseColor === WIRE_COLOR_HEX.purple) return "#4c1d95";
  if (baseColor === WIRE_COLOR_HEX.pink) return "#831843";
  return "#020617";
}

export function cableHighlightColor(baseColor) {
  return baseColor === COLORS.phaseA || baseColor === COLORS.phaseC ? "#ffffff" : "#f8fafc";
}

export function isValidWirePoint(point) {
  return Boolean(point && Number.isFinite(point.x) && Number.isFinite(point.y) && (point.x !== 0 || point.y !== 0));
}

export function findComponentPlacement(componentId, sourceRails = []) {
  const id = String(componentId || "");
  if (!id || !Array.isArray(sourceRails)) return null;
  for (let railIndex = 0; railIndex < sourceRails.length; railIndex += 1) {
    const rail = sourceRails[railIndex];
    const componentIndex = (rail?.components || []).findIndex((item) => String(item.id) === id);
    if (componentIndex >= 0) {
      return {
        component: rail.components[componentIndex],
        rail,
        railId: rail.id,
        railIndex,
        componentIndex,
      };
    }
  }
  return null;
}
const WIRE_THICKNESS_OPTIONS = [
  { value: "auto", label: "Automática" },
  { value: "1.2", label: "Muito fino" },
  { value: "1.6", label: "Fino" },
  { value: "2", label: "Médio" },
  { value: "2.6", label: "Reforçado" },
  { value: "3.2", label: "Grosso" },
  { value: "4", label: "Muito grosso" },
  { value: "5", label: "Extra grosso" },
];

const WIRE_HANDLE_HIT_RADIUS = 11;
const WIRE_ENDPOINT_HANDLE_RADIUS = { outer: 6, inner: 3.2, dot: 1.05 };
const WIRE_ROUTE_HANDLE_RADIUS = { outer: 5.8, inner: 3, dot: 1 };
const CABLE_MIN_SEGMENT_LENGTH = 4;
const CABLE_AXIS_EPSILON = 2;
const DEFAULT_CABLE_CORNER_RADIUS = 3;
const CABLE_LINE_STYLES = [
  { value: "solid", label: "Continuo" },
  { value: "dashed", label: "Tracejado" },
];
const CABLE_ROUTING_MODES = [
  { value: "automatic", label: "Automatico" },
  { value: "orthogonal", label: "Ortogonal" },
  { value: "manual", label: "Manual" },
];

const ANNOTATION_PRESETS = {
  observacao: {
    label: "Observação",
    text: "Observação: revisar identificação dos circuitos.",
    color: "#0f172a",
    background: "#ffffff",
    borderColor: "#cbd5e1",
    fontSize: 9,
    fontWeight: "800",
    width: 214,
  },
  tecnica: {
    label: "Nota técnica",
    text: "Nota técnica: conferir aperto dos bornes antes da energização.",
    color: "#064e3b",
    background: "#ecfdf5",
    borderColor: "#22c55e",
    fontSize: 8.5,
    fontWeight: "800",
    width: 228,
  },
  alerta: {
    label: "Alerta",
    text: "ATENÇÃO: validar seletividade e curva dos disjuntores.",
    color: "#9a3412",
    background: "#fff7ed",
    borderColor: "#fb923c",
    fontSize: 9,
    fontWeight: "900",
    width: 220,
  },
  revisao: {
    label: "Revisão",
    text: "Revisão: atualizar após conferência em campo.",
    color: "#00d8b8",
    background: "#eff6ff",
    borderColor: "#60a5fa",
    fontSize: 8.5,
    fontWeight: "800",
    width: 210,
  },
};

// Alinha o disjuntor e o IDR gerais de um layout salvo ao dimensionamento atual
// (mesma fonte do editor de circuitos), para o quadro bater com diagrama, orçamento
// e materiais. Não altera disjuntores de circuito nem quadros solares.
const reconcileMainProtection = (parsed, project, options = {}) => {
  if (!project || isSolarProject(project) || options.forceDistribution === false) return parsed;
  if (!Array.isArray(parsed?.rails) || parsed.rails.length === 0) return parsed;
  const main = calcMainProtection(project);
  const isGeneral = (component = {}) => (
    !component.locked
    && (component.type === "breaker" || component.type === "dr")
    && (
      component.isGeneral === true
      || ["gen_brk", "gen_dr"].includes(String(component.id || ""))
      || /geral/i.test(String(component.label || component.name || ""))
    )
  );
  return {
    ...parsed,
    rails: parsed.rails.map((rail) => ({
      ...rail,
      components: (rail.components || []).map((component) => {
        if (!isGeneral(component)) return component;
        const spec = component.type === "dr" ? main.dr : main.breaker;
        return { ...component, current: spec.current, poles: spec.poles, curve: spec.curve || component.curve };
      }),
    })),
  };
};

const parsePanelLayout = (layout, project = null, options = {}) => {
  if (layout && typeof layout === "object") {
    const reconciled = reconcileMainProtection({
      rails: Array.isArray(layout.rails) ? layout.rails : [],
      wires: Array.isArray(layout.wires) ? layout.wires : [],
      infrastructure: Array.isArray(layout.infrastructure) ? layout.infrastructure : [],
      meta: layout.meta || {},
    }, project, options);
    const normalizedBoard = normalizeSavedBoard({ layout: reconciled }, project, options);
    return normalizedBoard?.layout || reconciled;
  }

  if (layout && typeof layout === "string") {
    try {
      return parsePanelLayout(JSON.parse(layout), project, options);
    } catch {
      const def = generateDefaultPanelLayout(project, options);
      const normalizedBoard = normalizeSavedBoard({ layout: def }, project, options);
      return normalizedBoard?.layout || def;
    }
  }

  const def = generateDefaultPanelLayout(project, options);
  const normalizedBoard = normalizeSavedBoard({ layout: def }, project, options);
  return normalizedBoard?.layout || def;
};

// A geração/mesclagem da proteção CA do inversor solar agora vem de uma fonte
// única (buildSolarAcCircuitLayout/mergeSolarLayoutIntoPrincipal, em electricalEngine.js),
// reutilizada aqui e pelo assistente de cadastro solar — evita duas implementações
// divergentes do mesmo trilho.

const cleanDisplayText = (value = "") => String(value ?? "").replace(/\s+/g, " ").trim();

const getDefaultBoardName = (index = 0) => (
  index === 0 ? "QD-01 Principal" : `QD-${String(index + 1).padStart(2, "0")}`
);

const getDefaultBoardLocation = (index = 0) => (
  index === 0 ? "Entrada / Distribuição" : "Distribuição"
);

const getNextUniqueBoardMeta = (existingBoards = []) => {
  const usedIds = new Set((existingBoards || []).map((board) => String(board?.id || "")));
  const usedNames = new Set(
    (existingBoards || []).map((board) => cleanDisplayText(board?.name || "").toLowerCase())
  );
  let number = Math.max(1, (existingBoards || []).length + 1);
  while (
    usedIds.has(`board_${number}`)
    || usedNames.has(getDefaultBoardName(number - 1).toLowerCase())
  ) {
    number += 1;
  }
  const uniqueSuffix = Date.now().toString(36);
  const id = number === 1 && !usedIds.has("board_1") ? "board_1" : `board_${number}_${uniqueSuffix}`;
  return {
    number,
    id,
    name: getDefaultBoardName(number - 1),
    location: getDefaultBoardLocation(number - 1),
  };
};

const createPanelBoard = (project, index = 1, layout = null, existingBoards = []) => {
  const type = index === 1 ? "principal" : "secundario";
  const parsedLayout = parsePanelLayout(layout, project, { forceDistribution: true });
  const supply = project?.supply_type || "Monofásico";
  const hasExisting = Array.isArray(existingBoards) && existingBoards.length > 0;
  const meta = hasExisting
    ? getNextUniqueBoardMeta(existingBoards)
    : {
        id: `board_${index}`,
        name: getDefaultBoardName(Math.max(0, index - 1)),
        location: getDefaultBoardLocation(Math.max(0, index - 1)),
      };

  const rawBoard = {
    id: meta.id,
    name: meta.name,
    location: meta.location,
    type,
    supply_type: supply,
    layout: index === 1 ? mergeSolarLayoutIntoPrincipal(project, parsedLayout) : parsedLayout,
  };

  return normalizeSavedBoard(rawBoard, project) || rawBoard;
};

const normalizePanelBoards = (project) => {
  const rawBoards = project?.panel_boards;
  if (!Array.isArray(rawBoards) || rawBoards.length === 0) {
    return [createPanelBoard(project, 1, project?.panel_layout)];
  }

  // Migração: quadros "QD Solar CA" (type: solar_ac / solar / nome similar) são
  // incorporados ao quadro principal — suas trilhas viram rail_solar_1/rail_solar_2
  // dentro dele, e o quadro separado deixa de existir na lista.
  // Quadros do modelo QGBT são filtrados do gerador de quadros elétricos de distribuição,
  // preservando nomes customizados definidos manualmente pelo usuário.
  const isLegacySolarBoard = (board) => (
    !board?.customName
    && board?.type !== "principal"
    && board?.type !== "secundario"
    && isDedicatedSolarBoard(board)
  );
  const legacySolarBoard = rawBoards.find(isLegacySolarBoard);
  const isQgbtBoard = (board) => (
    board?.type === "qgbt"
    || String(board?.id || "").startsWith("qgbt")
    || (!board?.customName && board?.type !== "principal" && board?.type !== "secundario" && String(board?.name || "").toUpperCase().includes("QGBT"))
  );
  const otherBoards = rawBoards.filter((board) => !isLegacySolarBoard(board) && !isQgbtBoard(board));
  const boardsToNormalize = otherBoards.length > 0 ? otherBoards : [{
    id: legacySolarBoard?.id || "board_distribution_1",
    name: "QD-01 Principal",
    location: "Entrada / Distribuição",
    type: "principal",
    supply_type: project?.supply_type || "Monofásico",
    layout: legacySolarBoard?.layout || project?.panel_layout || null,
  }];

  return boardsToNormalize.map((board, index) => {
    const type = board.type || (index === 0 ? "principal" : "secundario");
    const isPrincipal = index === 0;
    const parsedLayout = parsePanelLayout(board.layout, project, { forceDistribution: true });
    const supply = board.supply_type || project?.supply_type || "Monofásico";

    let layout = parsedLayout;
    if (isPrincipal) {
      const alreadyMerged = parsedLayout.rails.some((rail) => rail.id === "rail_solar_1");
      if (!alreadyMerged && legacySolarBoard) {
        const groundStart = nextBusbarIndex(parsedLayout.wires, "busbar_ground");
        const neutralStart = nextBusbarIndex(parsedLayout.wires, "busbar_neutral");
        const legacyRails = (legacySolarBoard.layout?.rails || [])
          .filter((rail) => (rail.components || []).some((component) => component.type !== "spacer"))
          .map((rail, railIndex) => ({ ...rail, id: railIndex === 0 ? "rail_solar_1" : "rail_solar_2" }));
        const legacyWires = remapBusbarIndices(
          remapBusbarIndices(legacySolarBoard.layout?.wires || [], "busbar_ground", groundStart),
          "busbar_neutral",
          neutralStart
        );
        layout = { ...parsedLayout, rails: [...parsedLayout.rails, ...legacyRails], wires: [...parsedLayout.wires, ...legacyWires] };
      } else {
        layout = mergeSolarLayoutIntoPrincipal(project, parsedLayout);
      }
    }

    const rawBoardName = typeof board.name === "string" ? cleanDisplayText(board.name) : "";
    const resolvedName = (rawBoardName && !isLegacySolarBoard(board) && !isQgbtBoard(board))
      ? rawBoardName
      : getDefaultBoardName(index);
    const hasExplicitLocation = Boolean(board.customLocation) || typeof board.location === "string";
    const resolvedLocation = hasExplicitLocation
      ? cleanDisplayText(board.location || "")
      : getDefaultBoardLocation(index);

    const rawBoard = {
      id: board.id || `board_${index + 1}`,
      name: resolvedName,
      location: resolvedLocation,
      customName: Boolean(board.customName),
      customLocation: Boolean(board.customLocation),
      type: isLegacySolarBoard(board) ? "principal" : type,
      supply_type: supply,
      layout,
    };

    return normalizeSavedBoard(rawBoard, project) || rawBoard;
  });
};

const getPrimaryCircuitBoard = (boards = []) => (
  (boards || []).find((board) => board?.type === "principal")
  || getPrimaryPanelBoard(boards)
  || (boards || [])[0]
  || null
);

const getDistributionBreakers = (layout = {}) => (
  (layout?.rails || [])
    .flatMap((rail) => rail.components || [])
    .filter((component) => (
      component.type === "breaker" &&
      !component.isGeneral &&
      !component.isQgbtFeeder &&
      !String(component.id || "").startsWith("qgbt_feed") &&
      !String(component.id || "").startsWith("solar_")
    ))
);

const PANEL_LAYOUT_META_ID = "__panel_layout_meta__";
const PROTECTED_COMPONENT_IDS = new Set(["gen_brk", "solar_feeder_breaker"]);

const getLayoutInfrastructure = (layoutOrInfrastructure = {}) => (
  Array.isArray(layoutOrInfrastructure)
    ? layoutOrInfrastructure
    : Array.isArray(layoutOrInfrastructure?.infrastructure)
      ? layoutOrInfrastructure.infrastructure
      : []
);

const getPanelLayoutMeta = (layoutOrInfrastructure = {}) => {
  const infraMeta = getLayoutInfrastructure(layoutOrInfrastructure).find((item) => item?.id === PANEL_LAYOUT_META_ID) || {};
  const directMeta = (layoutOrInfrastructure && typeof layoutOrInfrastructure === "object" && layoutOrInfrastructure.meta) ? layoutOrInfrastructure.meta : {};
  return {
    ...directMeta,
    ...infraMeta,
    manualDeviceEdits: Boolean(infraMeta.manualDeviceEdits ?? directMeta.manualDeviceEdits ?? false),
  };
};

const uniqueStrings = (items = []) => Array.from(new Set(items.filter(Boolean).map(String)));

const upsertPanelLayoutMeta = (infrastructure = [], updates = {}) => {
  const currentMeta = getPanelLayoutMeta(infrastructure);
  const nextMeta = {
    ...currentMeta,
    ...updates,
    id: PANEL_LAYOUT_META_ID,
    type: "layout-meta",
    hidden: true,
    manualDeviceEdits: updates.manualDeviceEdits ?? currentMeta.manualDeviceEdits ?? true,
    deletedComponentIds: uniqueStrings([
      ...(currentMeta.deletedComponentIds || []),
      ...(updates.deletedComponentIds || []),
    ]),
    deletedCircuitRefs: uniqueStrings([
      ...(currentMeta.deletedCircuitRefs || []),
      ...(updates.deletedCircuitRefs || []),
    ]),
    deletedWireIds: uniqueStrings([
      ...(currentMeta.deletedWireIds || []),
      ...(updates.deletedWireIds || []),
    ]),
    updatedAt: new Date().toISOString(),
  };

  return [
    ...infrastructure.filter((item) => item?.id !== PANEL_LAYOUT_META_ID),
    nextMeta,
  ];
};

const circuitRefForSync = (circuit = {}, index = null) => String(
  circuit.id || circuit.circuit_id || circuit.source_point_id || (Number.isFinite(Number(index)) ? `circuit_${index}` : "")
);

const componentCircuitRefs = (component = {}) => uniqueStrings([
  component.circuit_id,
  component.circuitId,
  component.circuitRef,
  component.source_point_id,
  component.source,
  component.id,
  component.circuitNumber ? `C${component.circuitNumber}` : null,
  component.circuitNumber ? `c${component.circuitNumber}` : null,
  component.circuitNumber ? String(component.circuitNumber) : null,
  component.circuitLabel,
  component.name,
  component.label,
]);

const pinReferencesComponent = (pinId = "", componentId = "") => {
  const pin = String(pinId || "");
  const id = String(componentId || "");
  if (!pin || !id) return false;
  return pin.startsWith(`comp:${id}:`) || pin.startsWith(`load_out:${id}:`) || pin.startsWith(`feed_in:${id}:`) || pin.includes(`:${id}:`);
};

const wireReferencesComponent = (wire = {}, componentId = "") => (
  pinReferencesComponent(wire.source, componentId)
  || pinReferencesComponent(wire.target, componentId)
  || String(wire.componentId || wire.component_id || "") === String(componentId)
  || String(wire.circuit_id || "") === String(componentId)
);

const infrastructureReferencesComponent = (item = {}, componentId = "") => (
  item?.id !== PANEL_LAYOUT_META_ID &&
  [
    item.componentId,
    item.component_id,
    item.componentRef,
    item.forComponentId,
    item.targetComponentId,
  ].filter(Boolean).some((value) => String(value) === String(componentId))
);

const isProtectedPanelComponent = (component = {}) => (
  !component
  || component.type === "spacer"
);

const isSolarCircuit = (circuit = {}) => (
  /solar|fotovoltaico|inversor|dps ca/i.test(`${circuit.id || ""} ${circuit.name || ""} ${circuit.type || ""}`)
);

const getDistributionCircuits = (circuits = []) => (
  circuits.filter((circuit) => !isSolarCircuit(circuit))
);

const panelLayoutNeedsCircuitSync = (project, boards, calculatedCircuits = null) => {
  const circuits = getDistributionCircuits(
    Array.isArray(calculatedCircuits)
      ? calculatedCircuits
      : calcProjectMetrics(project).circuits
  );
  if (circuits.length === 0) return false;

  const primaryBoard = getPrimaryCircuitBoard(boards) || (Array.isArray(boards) ? boards[0] : null);
  const layout = primaryBoard?.layout || project?.panel_layout || {};
  const layoutMeta = getPanelLayoutMeta(layout);
  if (layoutMeta.manualDeviceEdits || (Array.isArray(layout?.wires) && layout.wires.length > 0)) return false;

  const allBoards = Array.isArray(boards) && boards.length > 0 ? boards : [primaryBoard].filter(Boolean);
  if (allBoards.some((b) => Array.isArray(b?.layout?.wires) && b.layout.wires.length > 0)) return false;

  const hasActiveComponents = allBoards.some((b) =>
    (b?.layout?.rails || []).some((r) => (r.components || []).some((c) => c && c.type !== "spacer"))
  ) || ((layout.rails || []).some((r) => (r.components || []).some((c) => c && c.type !== "spacer")));

  if (hasActiveComponents) return false;

  const deletedCircuitRefs = new Set((layoutMeta.deletedCircuitRefs || []).map(String));
  const activeCircuits = circuits.filter((circuit, index) => !deletedCircuitRefs.has(circuitRefForSync(circuit, index)));
  const breakers = getDistributionBreakers(layout).filter((breaker) => (
    !componentCircuitRefs(breaker).some((ref) => deletedCircuitRefs.has(ref))
  ));
  if (breakers.length !== activeCircuits.length) return true;

  return activeCircuits.some((circuit, index) => {
    const breaker = breakers[index];
    const expectedRef = circuitRefForSync(circuit, index);
    const breakerRef = breaker.circuit_id || breaker.source_point_id;
    if (breakerRef && String(breakerRef) !== expectedRef) return true;

    return (
      Number(breaker.current || breaker.breaker_a || 0) !== Number(circuit.breaker_a || 16) ||
      Number(breaker.poles || 0) !== Number(circuit.breaker_poles || 1) ||
      String(breaker.curve || "B") !== String(circuit.breaker_curve || "B") ||
      String(breaker.phase || "A") !== String(circuit.phase || "A") ||
      String(breaker.supply_type || "Monofásico") !== String(circuit.supply_type || "Monofásico")
    );
  });
};

const getBoardUsedModules = (board) => (
  (board?.layout?.rails || []).reduce((total, rail) => (
    total + (rail.components || []).filter((component) => component.type !== "spacer").reduce((sum, component) => sum + (Number(component.poles) || 0), 0)
  ), 0)
);

const phaseTypeConfig = {
  "Monofásico": { poles: 1, phase: "A", label: "Monofásico - fase preta + neutro azul claro" },
  "Bifásico": { poles: 2, phase: "AB", label: "Bifásico - preto + vermelho" },
  "Trifásico": { poles: 3, phase: "ABC", label: "Trifásico - preto + vermelho + marrom" },
  "Tetrapolar": { poles: 4, phase: "ABCN", label: "Tetrapolar (4 DIN) - 3 fases + neutro azul" },
};

const phaseWireColor = (poleIndex = 0) => ["black", "red", "brown", "blue"][poleIndex] || "black";

const pinPoleIndex = (pinId = "") => {
  const match = String(pinId).match(/^comp:[^:]+:(?:top|bottom):(\d+)$/);
  return match ? Number(match[1]) : null;
};

const normalizedWireColor = (wire = {}) => {
  const id = String(wire.id || "").toLowerCase();
  const source = String(wire.source || "");
  const target = String(wire.target || "");
  const lowerTarget = target.toLowerCase();
  const explicitColor = String(wire.color || "").toLowerCase();

  if (WIRE_COLOR_VALUES.includes(explicitColor)) return explicitColor;

  if (
    id.includes("neutral") ||
    id.includes("_n_") ||
    source.startsWith("busbar_neutral:") ||
    target.startsWith("busbar_neutral:") ||
    lowerTarget.endsWith(":neutral")
  ) {
    return "blue";
  }

  if (
    id.includes("ground") ||
    id.includes("_g_") ||
    source.startsWith("busbar_ground:") ||
    target.startsWith("busbar_ground:") ||
    lowerTarget.endsWith(":ground")
  ) {
    return "green";
  }

  const idPhase = id.match(/(?:solar_dps_phase|solar_phase_feed|solar_phase_feeder_to_service|solar_phase_service_to_inverter|solar_phase_load|phase_feed|phase_to_dps|phase_gen_to_dr|qgbt_phase_to_dps)_(\d+)/);
  if (idPhase) return phaseWireColor(Number(idPhase[1]));

  const pole = pinPoleIndex(target) ?? pinPoleIndex(source);
  if (pole !== null && pole !== undefined) return phaseWireColor(pole);

  return phaseWireColor(0);
};


const supplyTypeFromBreaker = (component = {}) => {
  if (component.supply_type) return component.supply_type;
  if (Number(component.poles) === 4 || component.phase === "ABCN") return "Tetrapolar";
  if (component.phase === "ABC" || Number(component.poles) >= 3) return "Trifásico";
  if (component.phase === "AB" || Number(component.poles) === 2) return "Bifásico";
  return "Monofásico";
};

const isTechnicalDisplayText = (value = "") => {
  const text = cleanDisplayText(value);
  if (!text) return true;
  return /^(retorno|conex[aã]o|fase|sa[ií]da)$/i.test(text)
    || /^(circuit|circuit_group|breaker|busbar|load_out|comp|wire)[_: -]?\w*$/i.test(text);
};

const getCircuitNumber = (circuit = {}, index = null) => {
  const explicit = cleanDisplayText(
    circuit.circuitNumber
    ?? circuit.circuit_number
    ?? circuit.number
    ?? circuit.circuit_no
    ?? circuit.ref
    ?? "",
  );
  if (explicit) return explicit;
  if (Number.isFinite(Number(index))) return `C${Number(index) + 1}`;
  return "";
};

const getCircuitDisplayLabel = (circuit = {}, index = null) => {
  const customLabel = cleanDisplayText(circuit.label ?? circuit.circuit_label ?? "");
  if (customLabel && !isTechnicalDisplayText(customLabel)) return customLabel;

  const number = getCircuitNumber(circuit, index);
  const name = cleanDisplayText(circuit.name ?? circuit.circuit_name ?? circuit.description ?? "");
  if (number && name && !isTechnicalDisplayText(name)) return `${number} - ${name}`;
  if (name && !isTechnicalDisplayText(name)) return name;
  if (number) return number;
  return "Circuito sem identificação";
};

const getCircuitShortLabel = (circuit = {}, index = null) => {
  const number = getCircuitNumber(circuit, index);
  if (number) return number;
  const label = getCircuitDisplayLabel(circuit, index);
  return label === "Circuito sem identificação" ? "" : label;
};

const conductorTypeFromWire = (wire = {}) => {
  const text = `${wire.conductorType || ""} ${wire.source || ""} ${wire.target || ""} ${wire.color || ""}`.toLowerCase();
  if (text.includes("neutral") || text.includes("neutro") || text.includes("busbar_neutral") || text.includes("blue")) return "neutral";
  if (text.includes("ground") || text.includes("terra") || text.includes("busbar_ground") || text.includes("green")) return "ground";
  if (text.includes("return") || text.includes("retorno") || text.includes("yellow")) return "return";
  return "phase";
};

const getConductorDisplayLabel = (wire = {}) => {
  const type = conductorTypeFromWire(wire);
  if (type === "neutral") return "Neutro";
  if (type === "ground") return "Terra";
  if (type === "return") return "Retorno";
  const color = normalizedWireColor(wire);
  if (color === "red") return "Fase L2";
  if (color === "brown" || color === "orange") return "Fase L3";
  return "Fase L1";
};

const isTypingTarget = (target) => {
  if (!target) return false;
  const tagName = String(target.tagName || "").toLowerCase();
  return ["input", "textarea", "select"].includes(tagName)
    || Boolean(target.isContentEditable)
    || Boolean(target.closest?.("[contenteditable='true']"));
};

const cloneLayoutSnapshot = (snapshot = {}) => ({
  rails: JSON.parse(JSON.stringify(snapshot.rails || [])),
  wires: JSON.parse(JSON.stringify(snapshot.wires || [])),
  infrastructure: JSON.parse(JSON.stringify(snapshot.infrastructure || [])),
});

const layoutSnapshotsEqual = (a = {}, b = {}) => (
  JSON.stringify(a.rails || []) === JSON.stringify(b.rails || [])
  && JSON.stringify(a.wires || []) === JSON.stringify(b.wires || [])
  && JSON.stringify(a.infrastructure || []) === JSON.stringify(b.infrastructure || [])
);

const polePhaseLabel = (component = {}, poleIndex = 0) => {
  if (component.isGeneral) {
    if (Number(component.poles) === 4) return ["L1", "L2", "L3", "N"][poleIndex] || "N";
    return `L${poleIndex + 1}`;
  }
  if (Number(component.poles) === 4 || component.supply_type === "Tetrapolar" || component.phase === "ABCN") {
    return ["A", "B", "C", "N"][poleIndex] || "N";
  }
  if (component.phase === "ABC" || component.supply_type === "Trifásico") return ["A", "B", "C"][poleIndex] || "C";
  if (component.phase === "AB" || component.supply_type === "Bifásico") return ["A", "B"][poleIndex] || "B";
  if (component.phase && String(component.phase).length === 1) return component.phase;
  return poleIndex === 0 ? "A" : "N";
};

const drPoleLabel = (component = {}, poleIndex = 0) => {
  const supply = component.supply_type || (component.phase === "AB" ? "Bifásico" : component.phase === "ABCN" ? "Trifásico" : "Monofásico");
  const lastPole = poleIndex === Number(component.poles || 0) - 1;
  if ((supply === "Monofásico" || supply === "Trifásico") && lastPole) return "N";
  return `L${poleIndex + 1}`;
};

const dpsPoleLabel = (component = {}, poleIndex = 0) => {
  const poles = Math.max(1, Number(component.poles) || 1);
  if (poles === 1) {
    if (component.phase && String(component.phase).length === 1) return component.phase;
    return "A";
  }
  if (poles === 2) {
    const isNeutral = component.supply_type === "Monofásico" || String(component.label || "").toLowerCase().includes("neutro");
    return isNeutral ? (["A", "N"][poleIndex] || "N") : (["A", "B"][poleIndex] || "B");
  }
  if (poles === 3) {
    return ["A", "B", "C"][poleIndex] || `L${poleIndex + 1}`;
  }
  if (poles === 4) {
    return ["A", "B", "C", "N"][poleIndex] || (poleIndex === 3 ? "N" : `L${poleIndex + 1}`);
  }
  return `P${poleIndex + 1}`;
};


const getBoardGeneralBreaker = (board) => {
  const components = (board?.layout?.rails || []).flatMap((rail) => rail.components || []);
  const general = components.find((component) => component.type === "breaker" && component.isGeneral)
    || components.find((component) => component.type === "breaker");
  return {
    current: Number(general?.current || general?.breaker_a) || 32,
    poles: Number(general?.poles) || (board?.supply_type === "Trifásico" ? 3 : board?.supply_type === "Bifásico" ? 2 : 2),
    curve: general?.curve || "C",
    phase: general?.phase || (board?.supply_type === "Trifásico" ? "ABC" : board?.supply_type === "Bifásico" ? "AB" : "A"),
  };
};

// ─── FUNÇÃO DE ROTA DE FIOS COM CANTOS ARREDONDADOS (ALGORITMO BEZIER) ───────────
function getRoundedPath(points, radius = 16) {
  if (points.length < 2) return "";
  let d = `M ${points[0].x} ${points[0].y}`;
  
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];
    
    const d1x = prev.x - curr.x;
    const d1y = prev.y - curr.y;
    const len1 = Math.hypot(d1x, d1y);
    
    const d2x = next.x - curr.x;
    const d2y = next.y - curr.y;
    const len2 = Math.hypot(d2x, d2y);
    
    const r = Math.min(radius, len1 / 2, len2 / 2);
    
    if (r <= 0) {
      d += ` L ${curr.x} ${curr.y}`;
      continue;
    }
    
    const pStart = {
      x: curr.x + (d1x / len1) * r,
      y: curr.y + (d1y / len1) * r
    };
    
    const pEnd = {
      x: curr.x + (d2x / len2) * r,
      y: curr.y + (d2y / len2) * r
    };
    
    d += ` L ${pStart.x} ${pStart.y} Q ${curr.x} ${curr.y} ${pEnd.x} ${pEnd.y}`;
  }
  
  d += ` L ${points[points.length - 1].x} ${points[points.length - 1].y}`;
  return d;
}

const WIRE_GRID = 8;
const VIRTUAL_DUCTS = {
  topY: 112,
  leftX: 96,
  rightX: PANEL_W - 118,
  neutralX: PANEL_W - 128,
  groundX: 74,
  railTopOffset: -82,
  railBottomOffset: 88,
};

const PROFESSIONAL_BUS = {
  neutralTopY: 48,
  neutralLeftX: 34,
  neutralColumnX: PANEL_W - 128,
  neutralBranchStub: 36,
  groundLeftX: 74,
  groundRightPadding: 46,
  branchRadius: 3,
};



const SHOW_WIRE_GAUGE_TAGS = false;

const snapWireGrid = (value) => Math.round(Number(value || 0) / WIRE_GRID) * WIRE_GRID;

const clampWireThickness = (value) => Math.max(0.85, Math.min(7, value));

const getExplicitWireThickness = (wire = {}) => {
  const customThickness = Number(wire.visual_thickness ?? wire.thickness ?? wire.stroke_width);
  if (Number.isFinite(customThickness) && customThickness > 0) {
    return customThickness;
  }

  return null;
};

const getWireThickness = (wire = {}) => {
  const explicitThickness = getExplicitWireThickness(wire);
  if (explicitThickness !== null) {
    return clampWireThickness(explicitThickness);
  }

  const gaugeValue = Number(String(wire.gauge || "").replace(",", ".").match(/\d+(?:\.\d+)?/)?.[0]);
  if (Number.isFinite(gaugeValue)) {
    if (gaugeValue >= 16) return 5.4;
    if (gaugeValue >= 10) return 4.6;
    if (gaugeValue >= 6) return 3.7;
    if (gaugeValue >= 4) return 3.0;
    if (gaugeValue >= 2.5) return 2.2;
    if (gaugeValue >= 1.5) return 1.6;
  }

  return 1.4;
};

const getEffectiveWireThickness = (wire = {}, fallback = 1.4) => {
  if (getExplicitWireThickness(wire) !== null || wire.gauge) {
    return getWireThickness(wire);
  }

  return clampWireThickness(Number(fallback) || 1.4);
};

const isNeutralBusPin = (pinId = "") => {
  const s = String(pinId || "");
  return s.startsWith("busbar_neutral:") || s.startsWith("free-neutral-bus");
};
const isGroundBusPin = (pinId = "") => {
  const s = String(pinId || "");
  return s.startsWith("busbar_ground:") || s.startsWith("free-ground-bus");
};
const getCanonicalWireId = (id = "") => String(id || "").replace(/-(ground|neutral)-\d+$/, "");

const getWireKind = (color) => {
  if (color === "blue") return "neutral";
  if (color === "green") return "ground";
  return "power";
};

const getWireCorridor = (color, p1, p2) => {
  if (color === "green") return "left-ground";
  if (color === "blue") return "right-neutral";
  if (p1.x > PANEL_W - 170 || p2.x > PANEL_W - 170) return "right-power";
  return ((p1.x + p2.x) / 2 < PANEL_W / 2) ? "left-power" : "right-power";
};

const getNeutralBackboneX = () => VIRTUAL_DUCTS.neutralX;
const getNeutralBackboneTopY = () => PROFESSIONAL_BUS.neutralTopY;
const getGroundBackboneY = (panelH) => panelH - 92;
const getGroundBackboneLeftX = () => VIRTUAL_DUCTS.groundX;

const getPinClassification = (pinId = "", componentLookup = null) => {
  const pin = String(pinId || "");
  if (!pin) return "unknown";
  if (
    pin === "terminal_left_top:0" ||
    pin.startsWith("busbar_ground:") ||
    pin.startsWith("free-ground-bus") ||
    pin.startsWith("backbone_ground:") ||
    pin.endsWith(":ground") ||
    pin.includes("ground") ||
    pin.includes("terra")
  ) {
    return "ground";
  }
  if (
    pin === "terminal_left_top:4" ||
    pin.startsWith("busbar_neutral:") ||
    pin.startsWith("free-neutral-bus") ||
    pin.startsWith("backbone_neutral:") ||
    pin.endsWith(":neutral")
  ) {
    return "neutral";
  }
  if (["terminal_left_top:1", "terminal_left_top:2", "terminal_left_top:3"].includes(pin)) {
    return "phase";
  }
  if (pin.startsWith("comp:") || pin.startsWith("feed_in:") || pin.startsWith("load_out:")) {
    const parts = pin.split(":");
    const compId = parts[1];
    const termSide = parts[2]; // top | bottom
    const poleIdx = parseInt(parts[3] || "0", 10);
    const comp = typeof componentLookup === "function" ? componentLookup(compId) : null;
    if (comp) {
      if (comp.type === "dps") {
        if (termSide === "bottom") return "ground";
        return comp.phase === "N" ? "neutral" : "phase";
      }
      if (comp.type === "borne") {
        if (comp.function === "PE" || comp.color === "green" || comp.color === "green-yellow" || comp.phase === "PE" || comp.phase === "terra") return "ground";
        if (comp.function === "N" || comp.color === "blue" || comp.phase === "N" || comp.phase === "neutro") return "neutral";
        return "phase";
      }
      const poles = Number(comp.poles) || 1;
      if (poles === 4) {
        return poleIdx === 3 ? "neutral" : "phase";
      }
      if (poles === 2 && (comp.supply_type === "Monofásico" || comp.phase === "FN" || comp.phase === "F+N")) {
        return poleIdx === 1 ? "neutral" : "phase";
      }
      return "phase";
    }
  }
  return "unknown";
};

const componentMatchesLoadTarget = (compId = "", component = {}) => {
  const loadId = String(compId || "").toLowerCase();
  const componentId = String(component?.id || "").toLowerCase();
  const label = String(component?.label || "");

  if (componentId === loadId) return true;

  if (["solar_inverter", "inverter"].includes(loadId)) {
    return componentId === "solar_main_breaker" || /inversor/i.test(label);
  }

  return false;
};

const findLoadComponentPlacement = (compId = "", rails = []) => {
  for (let railIndex = 0; railIndex < rails.length; railIndex += 1) {
    const rail = rails[railIndex];
    const railY = 190 + railIndex * 240;
    let currentX = 160;

    for (const component of rail.components || []) {
      const componentWidth = component.type === "spacer"
        ? (Number(component.poles) || 1) * (MOD + 2) - 2
        : Number(component.poles || 1) * MOD;
      if (componentMatchesLoadTarget(compId, component)) {
        return {
          component,
          railIndex,
          railY,
          x: currentX,
          width: componentWidth,
        };
      }
      currentX += componentWidth + 2;
    }
  }

  return null;
};

const getFallbackLoadPoint = (poleToken = "0", rails = [], panelH = 620) => {
  const railIndex = Math.max(0, (rails?.length || 1) - 1);
  const railY = 190 + railIndex * 240;
  const outputLane = Math.min(panelH - 118, snapWireGrid(railY + 132));

  if (poleToken === "neutral") {
    return {
      x: getNeutralBackboneX() - PROFESSIONAL_BUS.neutralBranchStub,
      y: outputLane,
    };
  }

  if (poleToken === "ground") {
    return {
      x: PANEL_W - 94,
      y: getGroundBackboneY(panelH) - 22,
    };
  }

  return {
    x: PANEL_W - 94,
    y: outputLane,
  };
};

const toCablePoint = (point = {}, type = "control", index = 0) => {
  const x = Number(point?.x);
  const y = Number(point?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return {
    ...point,
    id: point.id || `${type}_${index}_${Math.round(x)}_${Math.round(y)}`,
    type: point.type || type,
    x: Math.round(x),
    y: Math.round(y),
  };
};

const areSameCablePoint = (a, b, tolerance = 0) => (
  Boolean(a && b)
  && Math.abs(Number(a.x) - Number(b.x)) <= tolerance
  && Math.abs(Number(a.y) - Number(b.y)) <= tolerance
);

const isCollinearCablePoint = (prev, point, next, tolerance = CABLE_AXIS_EPSILON) => {
  if (!prev || !point || !next) return false;
  const sameX = Math.abs(prev.x - point.x) <= tolerance && Math.abs(point.x - next.x) <= tolerance;
  const sameY = Math.abs(prev.y - point.y) <= tolerance && Math.abs(point.y - next.y) <= tolerance;
  return sameX || sameY;
};

const normalizeCablePoints = (points = [], options = {}) => {
  const source = Array.isArray(points) ? points : [];
  const minSegmentLength = Number.isFinite(options.minSegmentLength)
    ? options.minSegmentLength
    : CABLE_MIN_SEGMENT_LENGTH;
  const axisEpsilon = Number.isFinite(options.axisEpsilon)
    ? options.axisEpsilon
    : CABLE_AXIS_EPSILON;
  const collapseCollinear = options.collapseCollinear !== false;
  const normalized = [];

  source.forEach((rawPoint, index) => {
    const defaultType = index === 0
      ? "source"
      : index === source.length - 1
        ? "target"
        : "control";
    const point = toCablePoint(rawPoint, defaultType, index);
    if (!point) return;

    const previous = normalized[normalized.length - 1];
    if (previous) {
      if (Math.abs(point.x - previous.x) <= axisEpsilon) point.x = previous.x;
      if (Math.abs(point.y - previous.y) <= axisEpsilon) point.y = previous.y;

      const distance = Math.hypot(point.x - previous.x, point.y - previous.y);
      if (distance <= minSegmentLength || areSameCablePoint(point, previous)) {
        if (index === source.length - 1) {
          normalized[normalized.length - 1] = {
            ...previous,
            ...point,
            type: point.type || previous.type,
          };
        }
        return;
      }
    }

    normalized.push(point);
  });

  if (!collapseCollinear || normalized.length < 3) return normalized;

  return normalized.reduce((acc, point, index, list) => {
    if (index === 0 || index === list.length - 1) {
      acc.push(point);
      return acc;
    }
    const prev = acc[acc.length - 1];
    const next = list[index + 1];
    if (!isCollinearCablePoint(prev, point, next)) acc.push(point);
    return acc;
  }, []);
};

const cleanRoutePoints = (points = []) => (
  normalizeCablePoints(points, { minSegmentLength: 0, collapseCollinear: false })
);

const getCableControlPoints = (wire = {}) => {
  const points = Array.isArray(wire.points) ? wire.points : [];
  if (!points.length) return [];
  const controls = points.filter((point) => point?.type === "control");
  return controls.length ? controls : points.slice(1, -1);
};

const normalizeWireRoutePoints = (points = []) => (
  normalizeCablePoints(points, { collapseCollinear: false })
    .map((point) => ({ x: point.x, y: point.y }))
);

const getCableRoutingMode = (wire = {}, routePoints = []) => {
  const rawMode = String(wire.routingMode || wire.routeMode || "").toLowerCase();
  if (CABLE_ROUTING_MODES.some((option) => option.value === rawMode)) return rawMode;
  return routePoints.length ? "manual" : "automatic";
};

const getCableLineStyle = (wire = {}) => (
  wire.lineStyle === "dashed" ? "dashed" : "solid"
);

const getCableCornerRadius = (wire = {}, fallback = DEFAULT_CABLE_CORNER_RADIUS) => (
  clampNumber(wire.cornerRadius, 0, 24, fallback)
);

const isCableVisible = (wire = {}) => wire.visible !== false;
const isCableLocked = (wire = {}) => Boolean(wire.locked);

const getCableComponentId = (pinId = "") => {
  const parts = String(pinId || "").split(":");
  if (parts[0] === "comp") return parts[1] || "";
  if (parts[0]?.startsWith("backbone")) return parts[0];
  if (parts[0]?.startsWith("terminal")) return parts[0];
  if (parts[0]?.startsWith("load_out")) return parts[1] || parts[0];
  return "";
};

const buildCablePointList = (fullRoutePoints = [], existingPoints = []) => (
  normalizeCablePoints(fullRoutePoints, { minSegmentLength: 0, collapseCollinear: false })
    .map((point, index, list) => {
      const type = index === 0 ? "source" : index === list.length - 1 ? "target" : "control";
      const previousPoint = existingPoints[index] || {};
      return {
        id: previousPoint.id || point.id || `${type}_${index}_${point.x}_${point.y}`,
        x: point.x,
        y: point.y,
        type,
      };
    })
);

const wrapAnnotationText = (value = "", maxChars = 34, maxLines = 5) => {
  const explicitLines = String(value || "").split(/\n/);
  const lines = [];

  explicitLines.forEach((rawLine) => {
    const words = rawLine.trim().split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push("");
      return;
    }

    words.forEach((word) => {
      if (lines.length === 0 || lines[lines.length - 1] === undefined) {
        lines.push(word);
        return;
      }
      const current = lines[lines.length - 1] || "";
      const next = current ? `${current} ${word}` : word;
      if (!current || next.length <= maxChars) {
        lines[lines.length - 1] = next;
      } else {
        lines.push(word);
      }
    });
  });

  if (lines.length <= maxLines) return lines;
  return [
    ...lines.slice(0, maxLines - 1),
    `${lines[maxLines - 1].slice(0, Math.max(0, maxChars - 1))}...`,
  ];
};

const getWireRouteBends = (wire = {}) => {
  const directRoute = Array.isArray(wire.route_points)
    ? wire.route_points
    : wire.routePoints || wire.customRoute;
  const controlPoints = getCableControlPoints(wire);
  return normalizeWireRoutePoints(directRoute?.length ? directRoute : controlPoints);
};

const makePointsOrthogonal = (points = []) => {
  if (!Array.isArray(points) || points.length < 2) return points;
  const result = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const prev = result[result.length - 1];
    const curr = points[i];
    if (Math.abs(curr.x - prev.x) > 1.5 && Math.abs(curr.y - prev.y) > 1.5) {
      result.push({ x: curr.x, y: prev.y });
    }
    result.push(curr);
  }
  return simplifyOrthogonalPoints(result);
};

const getEditableWireRoutePoints = (wire = {}, routePoints = []) => {
  const fallback = normalizeCablePoints(routePoints || []);
  const bends = getWireRouteBends(wire);
  const routingMode = getCableRoutingMode(wire, bends);
  if (!bends.length || fallback.length < 2) return fallback;

  const editablePoints = normalizeCablePoints([
    fallback[0],
    ...bends,
    fallback[fallback.length - 1],
  ]);

  if (routingMode !== "orthogonal") return editablePoints;

  return makePointsOrthogonal(editablePoints);
};

const getRouteMidpoint = (routePoints = []) => {
  const cleanPoints = cleanRoutePoints(routePoints);
  if (cleanPoints.length < 2) return null;

  const segments = [];
  let total = 0;
  for (let index = 1; index < cleanPoints.length; index += 1) {
    const start = cleanPoints[index - 1];
    const end = cleanPoints[index];
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    segments.push({ start, end, length });
    total += length;
  }

  let covered = 0;
  const half = total / 2;
  for (const segment of segments) {
    if (covered + segment.length >= half) {
      const ratio = segment.length === 0 ? 0 : (half - covered) / segment.length;
      return {
        x: snapWireGrid(segment.start.x + (segment.end.x - segment.start.x) * ratio),
        y: snapWireGrid(segment.start.y + (segment.end.y - segment.start.y) * ratio),
      };
    }
    covered += segment.length;
  }

  const last = cleanPoints[cleanPoints.length - 1];
  return { x: snapWireGrid(last.x), y: snapWireGrid(last.y) };
};

const getRailDuctY = (railIndex, side = "top", laneOffset = 0) => {
  const railY = 190 + Math.max(0, Number(railIndex) || 0) * 240;
  const baseOffset = side === "bottom" ? VIRTUAL_DUCTS.railBottomOffset : VIRTUAL_DUCTS.railTopOffset;
  return snapWireGrid(railY + baseOffset + laneOffset);
};

const parsePinMeta = (pinId = "", point = { x: 0, y: 0 }, rails = []) => {
  const pin = String(pinId || "");

  if (pin.startsWith("terminal_left_top:")) {
    return { type: "incoming", term: "top", railIndex: -1, railY: null, point };
  }

  if (isNeutralBusPin(pin)) {
    return { type: "neutral-bus", term: "bus", railIndex: -1, railY: null, point };
  }

  if (isGroundBusPin(pin)) {
    return { type: "ground-bus", term: "bus", railIndex: rails.length, railY: null, point };
  }

  if (pin.startsWith("feed_in:")) {
    const [, compId, poleToken = "0"] = pin.split(":");
    const placement = findLoadComponentPlacement(compId, rails);
    if (placement) {
      return {
        type: "feed_in",
        term: "top",
        railIndex: placement.railIndex,
        railY: placement.railY,
        point,
      };
    }
    return {
      type: "feed_in",
      term: "top",
      railIndex: 0,
      railY: null,
      point,
    };
  }

  if (pin.startsWith("load_out:")) {
    const [, compId, poleToken = "0"] = pin.split(":");
    const placement = findLoadComponentPlacement(compId, rails);
    if (placement) {
      return {
        type: "load",
        term: poleToken === "neutral" ? "neutral" : poleToken === "ground" ? "ground" : "bottom",
        railIndex: placement.railIndex,
        railY: placement.railY,
        point,
      };
    }
    return {
      type: "load",
      term: poleToken === "neutral" ? "neutral" : poleToken === "ground" ? "ground" : "bottom",
      railIndex: Math.max(0, rails.length - 1),
      railY: null,
      point,
    };
  }

  if (pin.startsWith("comp:")) {
    const [, compId, term = "top", poleToken = "0"] = pin.split(":");
    for (let railIndex = 0; railIndex < rails.length; railIndex += 1) {
      const rail = rails[railIndex];
      const found = (rail.components || []).some((component) => component.id === compId);
      if (found) {
        return {
          type: "component",
          term,
          poleIndex: Number(poleToken) || 0,
          railIndex,
          railY: 190 + railIndex * 240,
          point,
        };
      }
    }
  }

  return { type: "unknown", term: "top", railIndex: 0, railY: null, point };
};

const getBusbarBranchEndpoints = (descriptor) => {
  const { kind, wire, p1, p2, sourceMeta, targetMeta } = descriptor;
  const source = String(wire.source || "");
  const target = String(wire.target || "");
  const sourceIsBus = kind === "neutral" ? isNeutralBusPin(source) : isGroundBusPin(source);
  const targetIsBus = kind === "neutral" ? isNeutralBusPin(target) : isGroundBusPin(target);

  if (sourceIsBus && !targetIsBus) return [{ point: p2, pin: target, meta: targetMeta }];
  if (targetIsBus && !sourceIsBus) return [{ point: p1, pin: source, meta: sourceMeta }];
  if (!sourceIsBus && !targetIsBus) {
    return [
      { point: p1, pin: source, meta: sourceMeta },
      { point: p2, pin: target, meta: targetMeta },
    ];
  }
  return [];
};

const getNeutralBusPoint = (descriptor = {}) => {
  const source = String(descriptor.wire?.source || "");
  const target = String(descriptor.wire?.target || "");
  if (isNeutralBusPin(source)) return descriptor.p1;
  if (isNeutralBusPin(target)) return descriptor.p2;
  return null;
};

const getNeutralBackboneRoute = (panelH, bottomY = panelH - 120) => {
  const startX = PROFESSIONAL_BUS.neutralLeftX;
  return cleanRoutePoints([
    { x: startX, y: getNeutralBackboneTopY() },
    { x: getNeutralBackboneX(), y: getNeutralBackboneTopY() },
    { x: getNeutralBackboneX(), y: bottomY },
  ]);
};

const getNeutralBusTieRoute = (infrastructure = []) => {
  const neutralBus = getNeutralBusLayout(infrastructure);
  const tieX = neutralBus.pinStartX;
  return cleanRoutePoints([
    { x: tieX, y: getNeutralBackboneTopY() },
    { x: tieX, y: neutralBus.pinY },
  ]);
};

const getGroundBackboneRoute = (panelH, infrastructure = []) => {
  const groundBus = getGroundBusLayout(infrastructure, panelH);
  return cleanRoutePoints([
    { x: 73, y: 78 },
    { x: getGroundBackboneLeftX(), y: 78 },
    { x: getGroundBackboneLeftX(), y: getGroundBackboneY(panelH) },
    { x: groundBus.x + groundBus.width - 18, y: getGroundBackboneY(panelH) },
  ]);
};

const getGroundBusTieRoute = (panelH, infrastructure = []) => {
  const groundBus = getGroundBusLayout(infrastructure, panelH);
  const tieX = groundBus.x + groundBus.width - 18;
  return cleanRoutePoints([
    { x: tieX, y: getGroundBackboneY(panelH) },
    { x: tieX, y: groundBus.pinY },
  ]);
};

const getDescriptorCircuitIndex = (descriptor = {}) => {
  const raw = `${descriptor.wire?.source || ""}:${descriptor.wire?.target || ""}`;
  const match = raw.match(/circuit_(\d+)/i);
  if (match) return Number(match[1]);
  return Number.MAX_SAFE_INTEGER;
};

const hasLoadEndpoint = (descriptor = {}) => (
  descriptor.sourceMeta?.type === "load" || descriptor.targetMeta?.type === "load"
);

const getLoadEndpoint = (descriptor = {}) => {
  if (descriptor.sourceMeta?.type === "load") return { point: descriptor.p1, pin: descriptor.wire?.source || "" };
  if (descriptor.targetMeta?.type === "load") return { point: descriptor.p2, pin: descriptor.wire?.target || "" };
  return null;
};

const isTerminalFeedWire = (descriptor = {}) => (
  String(descriptor.wire?.source || "").startsWith("terminal_left_top:")
  || String(descriptor.wire?.target || "").startsWith("terminal_left_top:")
);

const isSolarIncomingPhaseWire = (descriptor = {}) => (
  descriptor.kind === "power"
  && isTerminalFeedWire(descriptor)
  && /^solar_(phase_feed|dps_phase)_/i.test(String(descriptor.wire?.id || ""))
  && (descriptor.sourceMeta?.type === "component" || descriptor.targetMeta?.type === "component")
);

const isDistributionInputWire = (descriptor = {}) => (
  descriptor.kind === "power"
  && descriptor.targetMeta?.type === "component"
  && descriptor.targetMeta?.term === "top"
  && descriptor.sourceMeta?.type === "component"
  && descriptor.sourceMeta?.term === "bottom"
  && /comp:circuit_/i.test(String(descriptor.wire?.target || ""))
);

const isSolarProtectionDistributionWire = (descriptor = {}) => (
  descriptor.kind === "power"
  && descriptor.sourceMeta?.type === "component"
  && descriptor.sourceMeta?.term === "bottom"
  && descriptor.targetMeta?.type === "component"
  && descriptor.targetMeta?.term === "top"
  && /^solar_phase_feeder_to_service_/i.test(String(descriptor.wire?.id || ""))
);

const isSolarServiceToInverterWire = (descriptor = {}) => (
  descriptor.kind === "power"
  && descriptor.sourceMeta?.type === "component"
  && descriptor.sourceMeta?.term === "bottom"
  && descriptor.targetMeta?.type === "component"
  && descriptor.targetMeta?.term === "top"
  && /^solar_phase_service_to_inverter_/i.test(String(descriptor.wire?.id || ""))
);

const isPowerLoadOutputWire = (descriptor = {}) => (
  descriptor.kind === "power" && hasLoadEndpoint(descriptor)
);

const PHASE_LANE_SPACING = 22;

const phaseLaneOffset = (color = "") => {
  if (color === "black") return -PHASE_LANE_SPACING;
  if (color === "red") return 0;
  if (color === "brown" || color === "orange") return PHASE_LANE_SPACING;
  return 0;
};

const referenceFeedLaneY = (descriptor = {}) => {
  if (descriptor.kind === "ground") return 50;
  if (descriptor.kind === "neutral") return 66;
  if (descriptor.color === "black") return 86;
  if (descriptor.color === "red") return 98;
  if (descriptor.color === "brown" || descriptor.color === "orange") return 110;
  return 86;
};

const compareCircuitDescriptors = (a, b) => (
  getDescriptorCircuitIndex(a) - getDescriptorCircuitIndex(b)
  || a.p1.x - b.p1.x
  || a.p2.x - b.p2.x
  || String(a.wire?.id || "").localeCompare(String(b.wire?.id || ""))
);

// ─── LOCALIZADOR DE COORDENADAS DE PINO DE CONEXÃO (SSOT) ─────────────────────
const getPinCoords = (pinId, rails, panelH, infrastructure = []) => (
  resolvePinPosition(pinId, rails, panelH, infrastructure) || { x: 0, y: 0 }
);

export default function PanelGenerator() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { isPreviewMode, requireEditAccess, triggerUpgrade } = useModuleAccess("panel");
  const [projects, setProjects] = useState([]);
  const [selectedId, setSelectedId] = useState(() => (
    searchParams.get("project")
    || (typeof window !== "undefined" ? window.localStorage.getItem("voltai_active_project_id") : "")
    || ""
  ));
  const [project, setProject] = useState(null);
  const [metrics, setMetrics] = useState(null);
  const [panelBoards, setPanelBoards] = useState([]);
  const [activeBoardId, setActiveBoardId] = useState("");
  const [projectNameInput, setProjectNameInput] = useState("");
  const [boardNameInput, setBoardNameInput] = useState("");
  const [boardLocationInput, setBoardLocationInput] = useState("");
  const [savingLayout, setSavingLayout] = useState(false);
  const [savedLayout, setSavedLayout] = useState(false);
  const [scale, setScale] = useState(null);
  const [fitScale, setFitScale] = useState(0.85);
  const [showLegend, setShowLegend] = useState(true);
  const [showWiringLegendCard, setShowWiringLegendCard] = useState(false);
  const [legendPosition, setLegendPosition] = useState(() => ({ x: PANEL_W - 228, y: 36 }));
  const [legendDrag, setLegendDrag] = useState(null);
  const layoutSaveFeedbackTimerRef = useRef(null);
  const autoSaveDebounceTimerRef = useRef(null);
  const nameSaveDebounceTimerRef = useRef(null);
  const hasDirtyNameSaveRef = useRef(false);
  const editingNameFieldRef = useRef(null);
  const pendingSavePayloadRef = useRef(null);
  const latestSelectedIdRef = useRef(selectedId);
  const latestProjectRef = useRef(null);
  const latestProjectNameRef = useRef("");
  const latestBoardNameRef = useRef("");
  const latestBoardLocationRef = useRef("");
  const latestPanelBoardsRef = useRef([]);
  const latestActiveBoardIdRef = useRef("");
  const latestPanelLayoutRef = useRef({ rails: [], wires: [], infrastructure: [] });
  
  // ESTADOS DO EDITOR INTERATIVO
  const [rails, setRails] = useState([]);
  const [wires, setWires] = useState([]);
  const [selectedComponentId, setSelectedComponentId] = useState("");
  const [activeTab, setActiveTab] = useState("components"); // components | wiring | settings
  
  // WIRING INTERATIVO
  const [wiringMode, setWiringMode] = useState(false);
  const [wiringStart, setWiringStart] = useState("");
  const [selectedWireId, setSelectedWireId] = useState("");
  const [wireName, setWireName] = useState("");
  const [wireDisplayText, setWireDisplayText] = useState("");
  const [wireColor, setWireColor] = useState("black");
  const [wireGauge, setWireGauge] = useState("2.5mm²");
  const [wireMoveMode, setWireMoveMode] = useState(""); // "" | "source" | "target"
  const [hoveredWireId, setHoveredWireId] = useState("");
  const [wireEndpointDrag, setWireEndpointDrag] = useState(null); // { wireId, endpoint }
  const [endpointDragCoords, setEndpointDragCoords] = useState(null); // { x, y } - live cursor position during endpoint drag
  const [wireRoutePointDrag, setWireRoutePointDrag] = useState(null); // { wireId, index }
  const [wireSegmentDrag, setWireSegmentDrag] = useState(null); // { wireId, segmentIndex, startPoint, startPoints }
  const [infraResizeDrag, setInfraResizeDrag] = useState(null); // { infraId, edge, startPoint, startItem }
  const [selectedTextWireId, setSelectedTextWireId] = useState("");
  const [selectedAnnotationId, setSelectedAnnotationId] = useState("");
  const [selectedRoutePoint, setSelectedRoutePoint] = useState(null);
  const [annotationPreset, setAnnotationPreset] = useState("observacao");
  const [newAnnotationText, setNewAnnotationText] = useState(ANNOTATION_PRESETS.observacao.text);
  const [textDrag, setTextDrag] = useState(null);
  const [rotationDrag, setRotationDrag] = useState(null);
  const [hoveredPinId, setHoveredPinId] = useState("");
  const [componentDrag, setComponentDrag] = useState(null); // { componentId, startX, startY, active, x, y }
  const [hoveredItem, setHoveredItem] = useState(null);
  
  // FERRAMENTA DE SELEÇÃO RETANGULAR (MARQUEE / BOUNDING BOX)
  const [marqueeMode, setMarqueeMode] = useState(false);
  const [marqueeSelection, setMarqueeSelection] = useState(null); // { startX, startY, currentX, currentY }
  const [selectedComponentIds, setSelectedComponentIds] = useState([]);
  const [selectedWireIds, setSelectedWireIds] = useState([]);
  
  // ADD COMPONENT FORM
  const [newCompType, setNewCompType] = useState("breaker");
  const [newCompLabel, setNewCompLabel] = useState("DISJUNTOR C1");
  const [newCompCurrent, setNewCompCurrent] = useState("16");
  const [newCompCurve, setNewCompCurve] = useState("B");
  const [newCompPoles, setNewCompPoles] = useState(1);
  const [newCompPhase, setNewCompPhase] = useState("A");
  const [newCompSupplyType, setNewCompSupplyType] = useState("Monofásico");
  const [newCompRail, setNewCompRail] = useState("rail_2");
  const [autoRepeatInsert, setAutoRepeatInsert] = useState(false);

  // NOVO: CIRCUIT TRACKING & ISOLATION & DIAGNOSTICS & INSPECTOR STATE
  const { toast } = useToast();
  const [tracedCircuitId, setTracedCircuitId] = useState(null);
  const [isIsolatedView, setIsIsolatedView] = useState(false);
  const [deviceInspectorTab, setDeviceInspectorTab] = useState("geral"); // geral | eletrica | montagem | conexoes
  const [wireInteractionMode, setWireInteractionMode] = useState("select"); // select | edit_route
  const [showDiagnosticsModal, setShowDiagnosticsModal] = useState(false);
  const [showDiagnosticsDetail, setShowDiagnosticsDetail] = useState(false);
  const [showClearWiresModal, setShowClearWiresModal] = useState(false);
  const [showAutoConnectModal, setShowAutoConnectModal] = useState(false);
  const [wireFilterType, setWireFilterType] = useState("all"); // all | phase | neutral | ground

  const svgRef = useRef(null);
  const containerRef = useRef(null);
  const panelViewportRef = useRef(null);
  const activeBoard = panelBoards.find((board) => board.id === activeBoardId) || panelBoards[0];
  const activeBoardIndex = Math.max(0, panelBoards.findIndex((board) => board.id === activeBoard?.id));
  const activeProjectDisplayName = cleanDisplayText(projectNameInput) || cleanDisplayText(project?.name || "") || "Projeto Elétrico";
  const activeBoardDisplayName = cleanDisplayText(boardNameInput) || cleanDisplayText(activeBoard?.name || "") || getDefaultBoardName(activeBoardIndex);
  const activeBoardDisplayLocation = cleanDisplayText(boardLocationInput);
  const activeSupplyType = activeBoard?.supply_type || project?.supply_type || "Monofásico";
  const isPrincipalBoard = activeBoard === getPrimaryCircuitBoard(panelBoards);

  // Fiação visível: inicia limpa em novos quadros e preserva cabos reais criados ou salvos
  const visibleWires = useMemo(() => {
    return (wires || []).filter((w) => !w.deleted && isCableVisible(w) && !w.visual_only && w.source && w.target && !w.id.includes("-ground-") && !w.id.includes("-neutral-"));
  }, [wires]);
  const autoConnectPreview = useMemo(() => {
    if (!project) return { phaseCount: 0, neutralCount: 0, groundCount: 0, total: 0, wires: [] };
    const simulatedWires = generateAllPanelWires(project, { forceDistribution: true });
    const phaseCount = simulatedWires.filter((w) => w.conductorType === "phase" || (!w.color?.includes("green") && !w.color?.includes("blue"))).length;
    const neutralCount = simulatedWires.filter((w) => w.conductorType === "neutral" || w.color?.includes("blue")).length;
    const groundCount = simulatedWires.filter((w) => w.conductorType === "ground" || w.color?.includes("green")).length;
    return {
      phaseCount,
      neutralCount,
      groundCount,
      total: simulatedWires.length,
      wires: simulatedWires,
    };
  }, [project]);

  const handleClearWiresConfirm = () => {
    updateWires([], { immediate: true });
    setSelectedWireId("");
    setSelectedRoutePoint(null);
    setWiringMode(false);
    setWiringStart("");
    setWireEndpointDrag(null);
    setShowClearWiresModal(false);
    toast({
      title: "Fiação limpa com sucesso",
      description: "As ligações visuais foram removidas. Componentes, trilhos e parâmetros elétricos foram 100% preservados.",
    });
  };

  const handleAutoConnectConfirm = () => {
    const rawNextWires = autoConnectPreview.wires.length > 0
      ? autoConnectPreview.wires
      : generateAllPanelWires(project, { forceDistribution: true });
    const currentPanelHeight = 180 + rails.length * 240 + 100;
    const { optimizedWires } = optimizePanelWiring({
      wires: rawNextWires,
      rails,
      infrastructure,
      panelHeight: currentPanelHeight,
      options: {
        minWireSpacing: 10,
        obstaclePadding: 8,
        portExitOffset: 24,
      },
    });
    wirePathsRef.current = {};
    wireRouteMetaRef.current = {};
    clearOrthogonalRouteCache();
    updateWires(optimizedWires, { immediate: true });
    setShowAutoConnectModal(false);
    toast({
      title: "Ligações criadas com sucesso",
      description: `${optimizedWires.length} condutores foram conectados e alinhados automaticamente.`,
    });
  };

  const [infrastructure, setInfrastructure] = useState([]);
  const [selectedInfrastructureId, setSelectedInfrastructureId] = useState("");
  const wirePathsRef = useRef({});
  const wireRouteMetaRef = useRef({});
  const layoutHistoryRef = useRef([]);
  const layoutRedoRef = useRef([]);
  const pendingEditHistoryRef = useRef(null);
  const restoringLayoutRef = useRef(false);
  const textAnnotations = useMemo(
    () => infrastructure.filter((item) => item?.type === "annotation" && !item.deleted),
    [infrastructure]
  );
  const circuitLookup = useMemo(() => {
    const map = new Map();
    (project?.circuits || []).forEach((circuit, index) => {
      const enriched = {
        ...circuit,
        circuitNumber: getCircuitNumber(circuit, index),
        label: circuit.label || getCircuitDisplayLabel(circuit, index),
        __index: index,
      };
      [
        circuit.id,
        circuit.circuit_id,
        circuit.source_point_id,
        circuit.source,
        `circuit_${index}`,
        `circuit_${index + 1}`,
      ].filter(Boolean).forEach((key) => map.set(String(key), enriched));
    });
    return map;
  }, [project?.circuits]);

  const findComponentById = useCallback((componentId) => {
    for (const rail of rails) {
      const found = (rail.components || []).find((component) => component.id === componentId);
      if (found) return found;
    }
    return null;
  }, [rails]);

  const getComponentCircuit = useCallback((component = {}) => {
    if (!component) return null;
    const keys = [
      component.circuit_id,
      component.source_point_id,
      component.source,
      component.id,
    ].filter(Boolean).map(String);
    const fromLookup = keys.map((key) => circuitLookup.get(key)).find(Boolean);
    if (fromLookup) return fromLookup;
    if (component.type === "breaker" && !component.isGeneral) {
      return {
        id: component.circuit_id || component.id,
        name: component.name || component.circuitName || component.label,
        circuitNumber: component.circuitNumber,
        label: component.circuitLabel || component.label,
        description: component.description || "",
        phase: component.phase,
        conductorSection: component.conductorSection || component.wire_gauge,
      };
    }
    return null;
  }, [circuitLookup]);

  const getComponentDisplayLabel = useCallback((component = {}) => {
    const circuit = getComponentCircuit(component);
    if (circuit) return getCircuitDisplayLabel(circuit, circuit.__index);
    const label = cleanDisplayText(component.label || component.name || "");
    return label || "Dispositivo sem identificação";
  }, [getComponentCircuit]);

  const getWireCircuit = useCallback((wire = {}) => {
    const directKeys = [
      wire.circuit_id,
      wire.source_point_id,
      wire.circuitId,
    ].filter(Boolean).map(String);
    const direct = directKeys.map((key) => circuitLookup.get(key)).find(Boolean);
    if (direct) return direct;

    const pins = [wire.source, wire.target].map((pin) => String(pin || ""));
    for (const pin of pins) {
      const [, componentId = ""] = pin.match(/(?:comp|load_out):([^:]+)/) || [];
      if (!componentId) continue;
      const component = findComponentById(componentId);
      const circuit = getComponentCircuit(component || { id: componentId });
      if (circuit) return circuit;
    }

    if (wire.circuitLabel || wire.circuitName || wire.circuitNumber) {
      return {
        id: wire.circuit_id || wire.id,
        name: wire.circuitName,
        circuitNumber: wire.circuitNumber,
        label: wire.circuitLabel,
      };
    }
    return null;
  }, [circuitLookup, findComponentById, getComponentCircuit]);

  const describePin = useCallback((pinId = "") => {
    const pin = String(pinId || "");
    if (!pin) return "Sem conexão";
    if (pin.startsWith("terminal_left_top:")) {
      const index = Number(pin.split(":")[1]);
      const terminal = THREE_PHASE_TERMINALS.find((item) => Number(item.index) === index);
      return terminal ? `Entrada ${terminal.label}` : "Entrada";
    }
    if (pin.startsWith("busbar_neutral:")) return "Barramento N";
    if (pin.startsWith("busbar_ground:")) return "Barramento PE";
    if (pin.startsWith("backbone_ground:")) return "Barramento PE";
    if (pin.startsWith("backbone_neutral:")) return "Barramento N";
    if (pin.startsWith("loose:")) return "Ponto livre";
    if (pin.startsWith("comp:")) {
      const [, componentId = "", side = "", pole = ""] = pin.split(":");
      const component = findComponentById(componentId);
      const componentLabel = component ? getComponentDisplayLabel(component) : componentId;
      return `${componentLabel} ${side === "top" ? "entrada" : "saída"} ${pole !== "" ? `P${Number(pole) + 1}` : ""}`.trim();
    }
    if (pin.startsWith("load_out:")) {
      const [, componentId = "", pole = ""] = pin.split(":");
      const component = findComponentById(componentId);
      const componentLabel = component ? getComponentDisplayLabel(component) : componentId;
      if (pole === "neutral") return `Neutro — ${componentLabel}`;
      if (pole === "ground") return `Terra — ${componentLabel}`;
      return `Carga — ${componentLabel}`;
    }
    return pin.replace(/_/g, " ");
  }, [findComponentById, getComponentDisplayLabel]);

  const getWireDisplayInfo = useCallback((wire = {}) => {
    const circuit = getWireCircuit(wire);
    const conductor = getConductorDisplayLabel(wire);
    const circuitLabel = circuit ? getCircuitDisplayLabel(circuit, circuit.__index) : "";
    const explicitName = cleanDisplayText(wire.name || "");
    const explicitLabel = cleanDisplayText(wire.label || "");
    const main = explicitName && !isTechnicalDisplayText(explicitName)
      ? explicitName
      : circuitLabel || (explicitLabel && !/^\d+(\,\d+|\.\d+)?\s*mm/i.test(explicitLabel) ? explicitLabel : "") || `${conductor} — conexão`;
    const gauge = cleanDisplayText(wire.gauge || wire.section || wire.conductorSection || explicitLabel);
    return {
      main,
      subtitle: [conductor, gauge].filter(Boolean).join(" • "),
      origin: describePin(wire.source),
      destination: describePin(wire.target),
      circuit,
      conductor,
    };
  }, [describePin, getWireCircuit]);

  const clearWireSelection = useCallback(({ exitWiringMode = true } = {}) => {
    setSelectedWireId("");
    setSelectedTextWireId("");
    setSelectedComponentId("");
    setSelectedInfrastructureId("");
    setSelectedAnnotationId("");
    setWireMoveMode("");
    setWireEndpointDrag(null);
    setEndpointDragCoords(null);
    setWireRoutePointDrag(null);
    setSelectedRoutePoint(null);
    setComponentDrag(null);
    setTextDrag(null);
    setLegendDrag(null);
    setHoveredPinId("");
    setHoveredWireId("");
    setWiringStart("");
    setWireInteractionMode("select");
    if (exitWiringMode) setWiringMode(false);
  }, []);

  useEffect(() => {
    latestSelectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    latestProjectRef.current = project;
  }, [project]);

  useEffect(() => {
    latestPanelBoardsRef.current = panelBoards;
    latestActiveBoardIdRef.current = activeBoardId;
  }, [activeBoardId, panelBoards]);

  useEffect(() => {
    latestPanelLayoutRef.current = { rails, wires, infrastructure };
  }, [infrastructure, rails, wires]);

  const syncNamingDrafts = useCallback((targetProject, targetBoard, boardIdx = 0) => {
    const nextProjName = typeof targetProject?.name === "string"
      ? targetProject.name
      : "";
    const nextBrdName = typeof targetBoard?.name === "string" && targetBoard.name
      ? targetBoard.name
      : (targetBoard ? getDefaultBoardName(boardIdx) : "");
    const nextBrdLoc = targetBoard
      ? (targetBoard.customLocation || typeof targetBoard.location === "string"
          ? String(targetBoard.location ?? "")
          : getDefaultBoardLocation(boardIdx))
      : "";

    latestProjectNameRef.current = nextProjName;
    latestBoardNameRef.current = nextBrdName;
    latestBoardLocationRef.current = nextBrdLoc;
    setProjectNameInput(nextProjName);
    setBoardNameInput(nextBrdName);
    setBoardLocationInput(nextBrdLoc);
  }, []);

  // Sincronizar selectedId quando os parâmetros de busca na URL mudam
  useEffect(() => {
    const urlProjectId = searchParams.get("project");
    if (urlProjectId && urlProjectId !== selectedId) {
      setSelectedId(urlProjectId);
      try {
        window.localStorage.setItem("voltai_active_project_id", urlProjectId);
      } catch {}
    }
  }, [searchParams]);

  // Carregar lista de projetos com auto-seleção inteligente
  useEffect(() => {
    let cancelled = false;
    backend.entities.Project.list("-updated_date", 100).then((list) => {
      if (cancelled) return;
      let safeList = Array.isArray(list) ? list : [];
      const hasBoardProject = safeList.some(
        (p) => (Array.isArray(p?.circuits) && p.circuits.length > 0) || (Array.isArray(p?.panel_boards) && p.panel_boards.length > 0) || p?.panel_layout
      );
      if (isPreviewMode && !hasBoardProject) {
        const demo = getDemoElectricalProject();
        safeList = [demo, ...safeList.filter((p) => p.id !== demo.id)];
      }
      setProjects(safeList);

      const currentUrlId = searchParams.get("project");
      if (!currentUrlId && (!selectedId || (isPreviewMode && !hasBoardProject)) && safeList.length > 0) {
        const storedId = typeof window !== "undefined" ? window.localStorage.getItem("voltai_active_project_id") : null;
        const target = (isPreviewMode && !hasBoardProject)
          ? safeList[0]
          : (safeList.find((p) => p.id === storedId) || safeList[0]);
        if (target?.id) {
          setSelectedId(target.id);
          if (!isDemoPreviewProjectId(target.id)) {
            try {
              window.localStorage.setItem("voltai_active_project_id", target.id);
            } catch {}
          }
          navigate(`/panel-generator?project=${target.id}`, { replace: true });
        }
      }
    }).catch((err) => {
      console.error("Erro ao listar projetos no quadro:", err);
    });

    return () => {
      cancelled = true;
    };
  }, [isPreviewMode]);

  const handleSelectProject = (newId) => {
    flushPendingPanelSave();
    editingNameFieldRef.current = null;
    setSelectedId(newId || "");
    if (newId) {
      try {
        window.localStorage.setItem("voltai_active_project_id", newId);
      } catch {}
      navigate(`/panel-generator?project=${newId}`, { replace: true });
    } else {
      navigate("/panel-generator", { replace: true });
    }
  };

  // Carregar projeto selecionado e decodificar layout do banco local
  useEffect(() => {
    if (!selectedId) {
      latestProjectRef.current = null;
      latestPanelBoardsRef.current = [];
      latestActiveBoardIdRef.current = "";
      latestPanelLayoutRef.current = null;
      hasDirtyNameSaveRef.current = false;
      editingNameFieldRef.current = null;
      syncNamingDrafts(null, null, 0);
      setProject(null);
      setMetrics(null);
      setPanelBoards([]);
      setActiveBoardId("");
      setRails([]);
      setWires([]);
      setInfrastructure([]);
      return;
    }

    let cancelled = false;
    const isSameProjectReload = latestProjectRef.current?.id === selectedId;
    const projectFetch = isDemoPreviewProjectId(selectedId)
      ? Promise.resolve(getDemoElectricalProject())
      : backend.entities.Project.get(selectedId);
    projectFetch.then(p => {
      if (cancelled || !p) return;
      const calculatedMetrics = calcProjectMetrics(p);
      const distributionCircuits = getDistributionCircuits(calculatedMetrics.circuits);
      let projectForPanel = { ...p, circuits: calculatedMetrics.circuits };
      let boards = normalizePanelBoards(projectForPanel);
      let shouldPersistPanelSync = false;

      // Recuperação resiliente das ligações salvas persistidas no banco
      const rawSavedWires = (() => {
        const bWithWires = (boards || []).find((b) => Array.isArray(b?.layout?.wires) && b.layout.wires.length > 0);
        if (bWithWires) return bWithWires.layout.wires;
        if (Array.isArray(p.panel_layout?.wires) && p.panel_layout.wires.length > 0) {
          return p.panel_layout.wires;
        }
        const rawBWithWires = (p.panel_boards || []).find((b) => Array.isArray(b?.layout?.wires) && b.layout.wires.length > 0);
        if (rawBWithWires) return rawBWithWires.layout.wires;
        return [];
      })();

      if (!rawSavedWires.length && panelLayoutNeedsCircuitSync(projectForPanel, boards, calculatedMetrics.circuits)) {
        const syncedLayout = generateDefaultPanelLayout({ ...projectForPanel, circuits: distributionCircuits }, { forceDistribution: true });
        boards = buildPanelBoardsWithLayout({ ...projectForPanel, circuits: distributionCircuits, panel_boards: boards }, syncedLayout);
        projectForPanel = {
          ...projectForPanel,
          panel_boards: boards,
          panel_layout: getPrimaryCircuitBoard(boards)?.layout || syncedLayout,
        };
        shouldPersistPanelSync = true;
      }

      setMetrics(calculatedMetrics);

      const preferredDistributionBoard = getPrimaryCircuitBoard(boards) || boards[0];
      const hasValidActiveBoard = isSameProjectReload && boards.some((board) => board.id === activeBoardId);
      const nextActiveId = shouldPersistPanelSync && preferredDistributionBoard
        ? preferredDistributionBoard.id
        : hasValidActiveBoard
          ? activeBoardId
          : preferredDistributionBoard?.id || boards[0]?.id;
      const loadedActiveBoard = boards.find((board) => board.id === nextActiveId) || preferredDistributionBoard || boards[0];
      const loadedActiveIdx = Math.max(0, boards.findIndex((board) => board.id === loadedActiveBoard?.id));
      const primaryLayout = getPrimaryCircuitBoard(boards)?.layout || loadedActiveBoard?.layout || { rails: [], wires: [], infrastructure: [] };

      const activeRails = loadedActiveBoard?.layout?.rails || [];
      const activeInfra = loadedActiveBoard?.layout?.infrastructure || [];
      const effectiveWires = (Array.isArray(loadedActiveBoard?.layout?.wires) && loadedActiveBoard.layout.wires.length > 0)
        ? loadedActiveBoard.layout.wires
        : rawSavedWires;
      const hydratedWires = effectiveWires.length > 0
        ? enrichWiresWithComputedRoutes(effectiveWires, activeRails, activeInfra)
        : [];

      if (loadedActiveBoard && loadedActiveBoard.layout) {
        loadedActiveBoard.layout.wires = hydratedWires;
        loadedActiveBoard.layout.meta = {
          ...(loadedActiveBoard.layout.meta || {}),
          manualDeviceEdits: true,
        };
      }
      if (primaryLayout) {
        primaryLayout.wires = hydratedWires;
        primaryLayout.meta = {
          ...(primaryLayout.meta || {}),
          manualDeviceEdits: true,
        };
      }

      const normalizedProject = isSolarProject(projectForPanel)
        ? { ...projectForPanel, panel_boards: boards, panel_layout: loadedActiveBoard?.layout || { rails: activeRails, wires: hydratedWires, infrastructure: activeInfra } }
        : { ...projectForPanel, panel_boards: boards, panel_layout: primaryLayout };
      const activeLayoutObj = loadedActiveBoard?.layout || { rails: activeRails, wires: hydratedWires, infrastructure: activeInfra };
      latestProjectRef.current = normalizedProject;
      latestPanelBoardsRef.current = boards;
      latestActiveBoardIdRef.current = loadedActiveBoard?.id || "";
      latestPanelLayoutRef.current = activeLayoutObj;
      hasDirtyNameSaveRef.current = false;
      editingNameFieldRef.current = null;
      syncNamingDrafts(normalizedProject, loadedActiveBoard, loadedActiveIdx);
      setProject(normalizedProject);
      setPanelBoards(boards);
      setActiveBoardId(loadedActiveBoard?.id || "");
      setRails(activeRails);
      setWires(hydratedWires);
      setInfrastructure(activeInfra);

      // Prevenção de Sobrescrita: Nunca disparar update que apague ligações existentes no banco
      const pHadWires = (p.panel_boards || []).some(b => (b?.layout?.wires || []).length > 0) || ((p.panel_layout?.wires || []).length > 0);
      const isDangerousWipe = pHadWires && hydratedWires.length === 0;

      const shouldPersistSolarLayout = !isDangerousWipe && isSolarProject(projectForPanel) && !pHadWires && (
        JSON.stringify(p.panel_boards || []) !== JSON.stringify(boards)
        || JSON.stringify(p.panel_layout || {}) !== JSON.stringify(loadedActiveBoard?.layout || {})
      );

      if (!isDangerousWipe && !isPreviewMode && !isDemoPreviewProjectId(selectedId) && (shouldPersistPanelSync || shouldPersistSolarLayout)) {
        const payload = shouldPersistPanelSync
          ? {
              circuits: calculatedMetrics.circuits,
              panel_boards: boards,
              panel_layout: primaryLayout,
              diagram_layout: null,
            }
          : {
              panel_boards: boards,
              panel_layout: loadedActiveBoard?.layout || { rails: activeRails, wires: hydratedWires, infrastructure: activeInfra },
            };
        backend.entities.Project.update(selectedId, payload).catch((error) => console.error("Erro ao normalizar quadro:", error));
      }
    }).catch((err) => {
      console.error("Erro ao carregar projeto selecionado:", err);
      if (!cancelled) {
        latestProjectRef.current = null;
        latestPanelBoardsRef.current = [];
        latestActiveBoardIdRef.current = "";
        latestPanelLayoutRef.current = null;
        hasDirtyNameSaveRef.current = false;
        editingNameFieldRef.current = null;
        syncNamingDrafts(null, null, 0);
        setProject(null);
        setMetrics(null);
        setPanelBoards([]);
        setActiveBoardId("");
        setRails([]);
        setWires([]);
        setInfrastructure([]);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [selectedId, syncNamingDrafts]);

  useEffect(() => {
    if (rails.length === 0 || rails.some((rail) => rail.id === newCompRail)) return;
    setNewCompRail(rails[0].id);
  }, [newCompRail, rails]);

  const markPanelLayoutSaved = () => {
    setSavedLayout(true);
    if (layoutSaveFeedbackTimerRef.current) clearTimeout(layoutSaveFeedbackTimerRef.current);
    layoutSaveFeedbackTimerRef.current = setTimeout(() => setSavedLayout(false), 1400);
  };

  const persistPanelBoards = async (
    nextBoards,
    activeId = activeBoardId,
    {
      silent = true,
      circuits = null,
      diagram_layout = undefined,
      projectUpdates = {},
      syncState = true,
      projectId = selectedId,
    } = {}
  ) => {
    const targetProjectId = projectId || latestSelectedIdRef.current;
    if (!targetProjectId || isPreviewMode || isDemoPreviewProjectId(targetProjectId)) return false;
    if (!silent) setSavingLayout(true);
    const targetBoard = nextBoards.find((board) => board.id === activeId) || nextBoards[0];
    const activeLayout = targetBoard?.layout || { rails: [], wires: [], infrastructure: [] };
    const currentProj = latestProjectRef.current || project;
    const nextCircuits = circuits !== null ? circuits : currentProj?.circuits;
    const updates = {
      panel_boards: nextBoards,
      panel_layout: activeLayout,
      ...(circuits !== null ? { circuits: nextCircuits } : {}),
      ...(diagram_layout !== undefined ? { diagram_layout } : {}),
      ...projectUpdates,
    };
    if (latestSelectedIdRef.current === targetProjectId) {
      latestPanelBoardsRef.current = nextBoards;
      if (latestProjectRef.current && latestProjectRef.current.id === targetProjectId) {
        latestProjectRef.current = { ...latestProjectRef.current, ...updates };
      }
    }
    if (syncState && latestSelectedIdRef.current === targetProjectId) {
      setPanelBoards(nextBoards);
      setProject((current) => (current && current.id === targetProjectId ? { ...current, ...updates } : current));
    }
    if (updates.name) {
      const displayListName = cleanDisplayText(updates.name) || "Projeto Elétrico";
      setProjects((currentList) =>
        currentList.map((p) => (p.id === targetProjectId ? { ...p, name: displayListName } : p))
      );
    }
    try {
      await backend.entities.Project.update(targetProjectId, updates);
      if (!silent) markPanelLayoutSaved();
      return true;
    } catch (err) {
      console.error("Erro ao salvar quadros:", err);
      return false;
    } finally {
      if (!silent) setSavingLayout(false);
    }
  };

  const makeLayoutSnapshot = (layout = {}) => cloneLayoutSnapshot({
    rails: layout.rails ?? rails,
    wires: layout.wires ?? wires,
    infrastructure: layout.infrastructure ?? infrastructure,
  });

  const pushLayoutHistory = (snapshot) => {
    if (!snapshot) return;
    const currentStack = layoutHistoryRef.current;
    const last = currentStack[currentStack.length - 1];
    if (last && layoutSnapshotsEqual(last, snapshot)) return;
    layoutHistoryRef.current = [...currentStack.slice(-49), cloneLayoutSnapshot(snapshot)];
  };

  const captureEditHistoryStart = (key) => {
    if (!key) return;
    const pending = pendingEditHistoryRef.current;
    if (pending?.key === key) return;
    pendingEditHistoryRef.current = { key, snapshot: makeLayoutSnapshot() };
  };

  const commitEditHistory = (key) => {
    const pending = pendingEditHistoryRef.current;
    if (!pending || (key && pending.key !== key)) return;
    const current = makeLayoutSnapshot();
    if (!layoutSnapshotsEqual(pending.snapshot, current)) {
      pushLayoutHistory(pending.snapshot);
      layoutRedoRef.current = [];
    }
    pendingEditHistoryRef.current = null;
  };

  const enrichWiresWithComputedRoutes = useCallback((currentWires, currentRails, currentInfra) => {
    const obstacles = extractPanelObstacles(currentRails, currentInfra);
    const pHeight = 180 + currentRails.length * 240 + 100;

    return currentWires.map((wire, wireIndex) => {
      if (wire.deleted) return wire;
      const p1 = resolvePinPosition(wire.source, currentRails, pHeight, currentInfra);
      const p2 = resolvePinPosition(wire.target, currentRails, pHeight, currentInfra);

      const existingPoints = Array.isArray(wire.route?.points) && wire.route.points.length >= 2
        ? wire.route.points
        : Array.isArray(wire.points) && wire.points.length >= 2
          ? wire.points
          : null;

      if (!isValidWirePoint(p1) || !isValidWirePoint(p2)) {
        if (existingPoints) {
          return {
            ...wire,
            route: { mode: wire.route?.mode || "orthogonal", points: existingPoints },
            points: existingPoints,
            route_points: Array.isArray(wire.route_points) && wire.route_points.length > 0
              ? wire.route_points
              : (existingPoints.length > 2 ? existingPoints.slice(1, -1) : []),
          };
        }
        return {
          ...wire,
          route: { mode: "orthogonal", points: [] },
          route_points: [],
        };
      }

      const visualRoute = wirePathsRef.current[wire.id] || wireRouteMetaRef.current[wire.id]?.routePoints;
      const isVisualAligned = Array.isArray(visualRoute) && visualRoute.length >= 2 &&
        Math.hypot(visualRoute[0].x - p1.x, visualRoute[0].y - p1.y) < 25 &&
        Math.hypot(visualRoute[visualRoute.length - 1].x - p2.x, visualRoute[visualRoute.length - 1].y - p2.y) < 25;

      const isWireRouteAligned = existingPoints &&
        Math.hypot(existingPoints[0].x - p1.x, existingPoints[0].y - p1.y) < 25 &&
        Math.hypot(existingPoints[existingPoints.length - 1].x - p2.x, existingPoints[existingPoints.length - 1].y - p2.y) < 25;

      const savedRoute = existingPoints
        ? (isWireRouteAligned ? existingPoints : [p1, ...existingPoints.slice(1, -1), p2])
        : Array.isArray(wire.route_points) && wire.route_points.length > 0
          ? [p1, ...wire.route_points, p2]
          : isVisualAligned
            ? visualRoute
            : null;

      let points = savedRoute && savedRoute.length >= 2 ? savedRoute : null;
      if (!points || points.length < 2) {
        const sourceSide = inferTerminalDirection(wire.source, p1, currentRails, pHeight);
        const targetSide = inferTerminalDirection(wire.target, p2, currentRails, pHeight);
        const laneOffset = wire.color === "black" ? -WIRE_SPACING : wire.color === "brown" || wire.color === "orange" ? WIRE_SPACING : 0;
        points = calculateOrthogonalRoute(p1, p2, obstacles, {
          sourceSide,
          targetSide,
          laneOffset,
          sourcePin: wire.source,
          targetPin: wire.target,
        });
      }

      const cleanPoints = points && points.length >= 2
        ? (isOrthogonalPath(points, 2.0) ? simplifyOrthogonalPoints(points) : points)
        : (existingPoints || []);
      const waypointsOnly = Array.isArray(wire.route_points) && wire.route_points.length > 0
        ? wire.route_points
        : (cleanPoints.length > 2 ? cleanPoints.slice(1, -1) : []);

      return {
        ...wire,
        name: wire.name || wire.label || `Condutor ${wireIndex + 1}`,
        gauge: wire.gauge || "2.5mm²",
        color: wire.color || "black",
        route: {
          mode: wire.route?.mode || "orthogonal",
          points: cleanPoints,
        },
        points: cleanPoints,
        route_points: waypointsOnly,
      };
    });
  }, []);

  // Salvar automaticamente no banco de dados local ao alterar trilhos/fiação
  const saveLayoutToDb = async (updatedRails, updatedWires, updatedInfra = infrastructure, options = {}) => {
    if (!selectedId) return;
    const enrichedWires = enrichWiresWithComputedRoutes(updatedWires, updatedRails, updatedInfra);
    const layoutObj = {
      rails: updatedRails,
      wires: enrichedWires,
      infrastructure: updatedInfra,
      meta: {
        manualDeviceEdits: true,
        savedAt: new Date().toISOString(),
        version: "2.0-orthogonal",
      },
    };
    if (options.history !== false && !restoringLayoutRef.current) {
      const before = makeLayoutSnapshot();
      const after = makeLayoutSnapshot(layoutObj);
      if (!layoutSnapshotsEqual(before, after)) {
        pushLayoutHistory(before);
        layoutRedoRef.current = [];
      }
    }
    const baseBoards = latestPanelBoardsRef.current.length > 0
      ? latestPanelBoardsRef.current
      : (panelBoards.length > 0 ? panelBoards : normalizePanelBoards(project));
    const targetBoardId = latestActiveBoardIdRef.current || activeBoardId || baseBoards[0]?.id || "";
    let matched = false;
    const nextBoards = baseBoards.map((board) => {
      if (board.id === targetBoardId || (!matched && (baseBoards.length === 1 || !targetBoardId))) {
        matched = true;
        return { ...board, layout: layoutObj };
      }
      return board;
    });
    if (!matched && nextBoards.length > 0) {
      nextBoards[0] = { ...nextBoards[0], layout: layoutObj };
    }
    latestPanelBoardsRef.current = nextBoards;
    latestPanelLayoutRef.current = layoutObj;
    latestActiveBoardIdRef.current = targetBoardId;
    if (options.immediate) {
      if (autoSaveDebounceTimerRef.current) clearTimeout(autoSaveDebounceTimerRef.current);
      pendingSavePayloadRef.current = null;
      await persistPanelBoards(nextBoards, targetBoardId);
    } else {
      pendingSavePayloadRef.current = { boards: nextBoards, activeId: targetBoardId };
      if (autoSaveDebounceTimerRef.current) clearTimeout(autoSaveDebounceTimerRef.current);
      autoSaveDebounceTimerRef.current = setTimeout(async () => {
        if (pendingSavePayloadRef.current) {
          const { boards, activeId } = pendingSavePayloadRef.current;
          pendingSavePayloadRef.current = null;
          await persistPanelBoards(boards, activeId, { silent: true });
        }
      }, 350);
    }
  };

  const resolveCurrentNamingState = useCallback(({ applyFallbacks = true } = {}) => {
    const cleanedProjName = cleanDisplayText(latestProjectNameRef.current);
    const fallbackProjName = cleanDisplayText(latestProjectRef.current?.name || "") || "Projeto Elétrico";
    const resolvedProjectName = cleanedProjName || (applyFallbacks ? fallbackProjName : "");

    const sourceBoards = latestPanelBoardsRef.current.length > 0
      ? latestPanelBoardsRef.current
      : normalizePanelBoards(latestProjectRef.current);
    const currentActiveId = latestActiveBoardIdRef.current || sourceBoards[0]?.id || "";
    const activeIdx = Math.max(0, sourceBoards.findIndex((b) => b.id === currentActiveId));

    const cleanedBrdName = cleanDisplayText(latestBoardNameRef.current);
    const resolvedBoardName = cleanedBrdName || (applyFallbacks ? getDefaultBoardName(activeIdx) : "");
    const resolvedBoardLocation = cleanDisplayText(latestBoardLocationRef.current);

    const resolvedBoards = sourceBoards.map((board, idx) => {
      if (board.id === currentActiveId) {
        return {
          ...board,
          name: resolvedBoardName || cleanDisplayText(board.name || "") || getDefaultBoardName(idx),
          location: resolvedBoardLocation,
          customName: Boolean(board.customName || cleanedBrdName),
          customLocation: Boolean(board.customLocation),
        };
      }
      return {
        ...board,
        name: cleanDisplayText(board.name || "") || getDefaultBoardName(idx),
      };
    });

    return {
      resolvedProjectName,
      resolvedBoardName: resolvedBoardName || getDefaultBoardName(activeIdx),
      resolvedBoardLocation,
      resolvedBoards,
      currentActiveId,
    };
  }, []);

  const panelBoardsWithCurrentLayout = () => {
    const { resolvedBoards: currentBoards, currentActiveId } = resolveCurrentNamingState({ applyFallbacks: true });
    const activeId = currentActiveId || activeBoardId || currentBoards[0]?.id || "";
    const enrichedWires = enrichWiresWithComputedRoutes(wires, rails, infrastructure);
    const layoutObj = {
      rails,
      wires: enrichedWires,
      infrastructure,
      meta: {
        manualDeviceEdits: true,
        savedAt: new Date().toISOString(),
        version: "2.0-orthogonal",
      },
    };
    let matched = false;
    const nextBoards = currentBoards.map((board) => {
      if (board.id === activeId || (!matched && (currentBoards.length === 1 || !activeId))) {
        matched = true;
        return { ...board, layout: layoutObj };
      }
      return board;
    });
    if (!matched && nextBoards.length > 0) {
      nextBoards[0] = { ...nextBoards[0], layout: layoutObj };
    }
    return {
      activeId: activeId || nextBoards[0]?.id || "",
      boards: nextBoards,
    };
  };

  const handleSavePanelLayout = async () => {
    if (!requireEditAccess("Salvar quadro elétrico")) return;
    if (autoSaveDebounceTimerRef.current) {
      clearTimeout(autoSaveDebounceTimerRef.current);
      autoSaveDebounceTimerRef.current = null;
    }
    if (nameSaveDebounceTimerRef.current) {
      clearTimeout(nameSaveDebounceTimerRef.current);
      nameSaveDebounceTimerRef.current = null;
    }
    hasDirtyNameSaveRef.current = false;
    pendingSavePayloadRef.current = null;

    const { resolvedProjectName, resolvedBoardName, resolvedBoardLocation } = resolveCurrentNamingState({ applyFallbacks: true });
    latestProjectNameRef.current = resolvedProjectName;
    latestBoardNameRef.current = resolvedBoardName;
    latestBoardLocationRef.current = resolvedBoardLocation;
    setProjectNameInput(resolvedProjectName);
    setBoardNameInput(resolvedBoardName);
    setBoardLocationInput(resolvedBoardLocation);

    const { boards, activeId } = panelBoardsWithCurrentLayout();
    if (!boards.length) return;
    latestPanelBoardsRef.current = boards;
    latestActiveBoardIdRef.current = activeId;
    const projectUpdates = resolvedProjectName ? { name: resolvedProjectName } : {};
    await persistPanelBoards(boards, activeId, { silent: false, projectUpdates });
  };

  const flushPendingPanelSave = useCallback(() => {
    const hadAutoSaveTimer = Boolean(autoSaveDebounceTimerRef.current);
    const hadNameTimer = Boolean(nameSaveDebounceTimerRef.current);
    const hadPendingPayload = Boolean(pendingSavePayloadRef.current);
    const hadDirtyNames = Boolean(hasDirtyNameSaveRef.current);

    if (autoSaveDebounceTimerRef.current) {
      clearTimeout(autoSaveDebounceTimerRef.current);
      autoSaveDebounceTimerRef.current = null;
    }
    if (nameSaveDebounceTimerRef.current) {
      clearTimeout(nameSaveDebounceTimerRef.current);
      nameSaveDebounceTimerRef.current = null;
    }

    if (!hadAutoSaveTimer && !hadNameTimer && !hadPendingPayload && !hadDirtyNames) {
      return;
    }

    const targetProjectId = latestSelectedIdRef.current;
    if (!targetProjectId) return;

    hasDirtyNameSaveRef.current = false;
    const { resolvedProjectName, resolvedBoards, currentActiveId } = resolveCurrentNamingState({ applyFallbacks: true });
    const projectUpdates = resolvedProjectName ? { name: resolvedProjectName } : {};

    if (pendingSavePayloadRef.current) {
      const { boards: payloadBoards, activeId: payloadActiveId } = pendingSavePayloadRef.current;
      pendingSavePayloadRef.current = null;
      const mergedBoards = payloadBoards.map((board, idx) => {
        const matchingResolved = resolvedBoards.find((b) => b.id === board.id);
        return matchingResolved
          ? {
              ...board,
              name: matchingResolved.name || getDefaultBoardName(idx),
              location: matchingResolved.location,
              customName: matchingResolved.customName,
              customLocation: matchingResolved.customLocation,
            }
          : board;
      });
      persistPanelBoards(mergedBoards, payloadActiveId || currentActiveId, {
        silent: true,
        syncState: false,
        projectId: targetProjectId,
        projectUpdates,
      });
      return;
    }

    const layoutObj = latestPanelLayoutRef.current || { rails: [], wires: [], infrastructure: [] };
    let matched = false;
    const nextBoards = resolvedBoards.map((board) => {
      if (board.id === currentActiveId || (!matched && (resolvedBoards.length === 1 || !currentActiveId))) {
        matched = true;
        return { ...board, layout: layoutObj };
      }
      return board;
    });
    if (!matched && nextBoards.length > 0) {
      nextBoards[0] = { ...nextBoards[0], layout: layoutObj };
    }
    if (nextBoards.length > 0) {
      persistPanelBoards(nextBoards, currentActiveId, {
        silent: true,
        syncState: false,
        projectId: targetProjectId,
        projectUpdates,
      });
    }
  }, [resolveCurrentNamingState]);

  useEffect(() => {
    if (!selectedId) return undefined;

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") flushPendingPanelSave();
    };

    window.addEventListener("pagehide", flushPendingPanelSave);
    window.addEventListener("beforeunload", flushPendingPanelSave);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      flushPendingPanelSave();
      window.removeEventListener("pagehide", flushPendingPanelSave);
      window.removeEventListener("beforeunload", flushPendingPanelSave);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [selectedId, flushPendingPanelSave]);

  useEffect(() => () => {
    if (layoutSaveFeedbackTimerRef.current) clearTimeout(layoutSaveFeedbackTimerRef.current);
    if (autoSaveDebounceTimerRef.current) clearTimeout(autoSaveDebounceTimerRef.current);
    if (nameSaveDebounceTimerRef.current) clearTimeout(nameSaveDebounceTimerRef.current);
  }, []);

  const restoreLayoutSnapshot = (snapshot) => {
    if (!snapshot) return;
    const restored = cloneLayoutSnapshot(snapshot);
    restoringLayoutRef.current = true;
    setRails(restored.rails);
    setWires(restored.wires);
    setInfrastructure(restored.infrastructure);
    clearWireSelection();
    Promise.resolve(saveLayoutToDb(restored.rails, restored.wires, restored.infrastructure, { history: false }))
      .finally(() => {
        restoringLayoutRef.current = false;
      });
  };

  const undoLayout = () => {
    const previous = layoutHistoryRef.current.pop();
    if (!previous) return false;
    layoutRedoRef.current = [...layoutRedoRef.current.slice(-49), makeLayoutSnapshot()];
    restoreLayoutSnapshot(previous);
    return true;
  };

  const redoLayout = () => {
    const next = layoutRedoRef.current.pop();
    if (!next) return false;
    pushLayoutHistory(makeLayoutSnapshot());
    restoreLayoutSnapshot(next);
    return true;
  };

  const placeComponentOnRailAtSlot = (existingActive, movedComponent, targetSlot, compPoles, railId) => {
    const poles = Math.max(1, Number(compPoles || movedComponent?.poles) || 1);
    const maxStart = ROW_MAX - poles + 1;
    const clampedTarget = clampNumber(Math.round(targetSlot), 1, maxStart, 1);

    // Obter lista dos outros componentes ativos ordenados por posição atual
    const items = (existingActive || [])
      .filter((c) => c && c.id !== movedComponent?.id && c.type !== "spacer")
      .map((c) => {
        const rawPos = Number(c.dinPosition ?? c.startDin ?? c.slot);
        const cPoles = Math.max(1, Number(c.poles) || 1);
        return {
          ...c,
          start: Number.isFinite(rawPos) ? Math.round(rawPos) : 1,
          size: cPoles,
        };
      })
      .sort((a, b) => a.start - b.start);

    const moved = {
      ...movedComponent,
      railId,
      dinPosition: clampedTarget,
      startDin: clampedTarget,
      slot: clampedTarget,
      poles,
      moduleWidth: poles,
      dinSize: poles,
      start: clampedTarget,
      size: poles,
    };

    // Verificar se o slot alvo tem colisão direta com algum componente existente
    const targetEnd = clampedTarget + poles - 1;
    const hasCollision = items.some((item) => {
      const itemEnd = item.start + item.size - 1;
      return Math.max(clampedTarget, item.start) <= Math.min(targetEnd, itemEnd);
    });

    if (!hasCollision) {
      // Sem colisão: movedComponent fica no targetSlot e todos os outros mantêm suas posições exatas!
      return [...items, moved].map((c) => {
        const pos = c.start;
        return {
          ...c,
          railId,
          dinPosition: pos,
          startDin: pos,
          slot: pos,
        };
      });
    }

    // Com colisão: o usuário soltou sobre componentes existentes.
    // Inserimos movedComponent na posição desejada e empurramos os itens colidentes para a direita.
    const beforeItems = [];
    const afterItems = [];

    for (const item of items) {
      if (item.start + item.size - 1 < clampedTarget) {
        beforeItems.push(item);
      } else {
        afterItems.push(item);
      }
    }

    let currentPos = clampedTarget + poles;
    const adjustedAfter = afterItems.map((item) => {
      const newStart = Math.max(item.start, currentPos);
      currentPos = newStart + item.size;
      return { ...item, start: newStart };
    });

    let allPlaced = [...beforeItems, moved, ...adjustedAfter];

    // Se o último componente ultrapassou ROW_MAX, empurramos de volta para a esquerda para caber
    const lastItem = allPlaced[allPlaced.length - 1];
    if (lastItem) {
      const overflow = (lastItem.start + lastItem.size - 1) - ROW_MAX;
      if (overflow > 0) {
        for (let i = allPlaced.length - 1; i >= 0; i--) {
          const item = allPlaced[i];
          const nextLimit = i === allPlaced.length - 1 ? ROW_MAX - item.size + 1 : allPlaced[i + 1].start - item.size;
          item.start = Math.max(1, Math.min(item.start, nextLimit));
        }
        for (let i = 1; i < allPlaced.length; i++) {
          const prev = allPlaced[i - 1];
          const curr = allPlaced[i];
          if (curr.start < prev.start + prev.size) {
            curr.start = prev.start + prev.size;
          }
        }
      }
    }

    return allPlaced.map((c) => {
      const pos = c.start;
      return {
        ...c,
        railId,
        dinPosition: pos,
        startDin: pos,
        slot: pos,
      };
    });
  };

  const normalizeRailsLayout = (currentRails) => {
    let normalized = currentRails.map(r => ({
      ...r,
      // Remove spacers so we can redistribute active components cleanly
      components: (r.components || [])
        .filter(c => c.type !== "spacer")
        .sort((a, b) => {
          const aPos = Number(a.dinPosition ?? a.startDin ?? a.slot);
          const bPos = Number(b.dinPosition ?? b.startDin ?? b.slot);
          const aHasPosition = Number.isFinite(aPos);
          const bHasPosition = Number.isFinite(bPos);
          if (aHasPosition && bHasPosition && aPos !== bPos) return aPos - bPos;
          if (aHasPosition !== bHasPosition) return aHasPosition ? -1 : 1;
          return 0;
        })
    }));

    for (let i = 0; i < normalized.length; i++) {
      const rail = normalized[i];
      let currentPoles = 0;
      const fitComponents = [];
      const overflowComponents = [];

      for (const comp of rail.components) {
        if (currentPoles + comp.poles <= ROW_MAX) {
          fitComponents.push(comp);
          currentPoles += comp.poles;
        } else {
          overflowComponents.push(comp);
        }
      }

      normalized[i].components = fitComponents;

      if (overflowComponents.length > 0) {
        if (i + 1 < normalized.length) {
          // Push overflow components to the start of the next rail
          normalized[i + 1].components = [...overflowComponents, ...normalized[i + 1].components];
        } else {
          // Create a new rail dynamically at the bottom
          normalized.push({
            id: `rail_${normalized.length + 1}`,
            name: `Trilho DIN T${normalized.length + 1} (Expansão)`,
            components: overflowComponents
          });
        }
      }
    }

    // Add technical reserve spacers to fill each rail up to ROW_MAX.
    // Components may carry dinPosition/startDin, which lets the editor keep
    // intentional empty DIN slots when the user drops an item anywhere on a rail.
    normalized = normalized.map(r => {
      const activeComponents = [...(r.components || [])].sort((a, b) => {
        const aPos = Number(a.dinPosition ?? a.startDin ?? a.slot);
        const bPos = Number(b.dinPosition ?? b.startDin ?? b.slot);
        const aHasPosition = Number.isFinite(aPos);
        const bHasPosition = Number.isFinite(bPos);
        if (aHasPosition && bHasPosition && aPos !== bPos) return aPos - bPos;
        if (aHasPosition !== bHasPosition) return aHasPosition ? -1 : 1;
        return (r.components || []).indexOf(a) - (r.components || []).indexOf(b);
      });

      let nextDinPosition = 1;
      const positionedComponents = [];
      const addSpacer = (start, size) => {
        if (size <= 0) return;
        positionedComponents.push({
          id: `spacer_auto_${r.id}_${start}`,
          type: "spacer",
          poles: size,
          label: "RESERVA TÉCNICA",
          railId: r.id,
          dinPosition: start,
          startDin: start,
          slot: start,
          moduleWidth: size,
          dinSize: size,
        });
      };

      activeComponents.forEach((component, index) => {
        const dinSize = Math.max(1, Number(component.poles) || 1);
        const remainingDinSize = activeComponents
          .slice(index)
          .reduce((sum, item) => sum + Math.max(1, Number(item.poles) || 1), 0);
        const maxStartForRemaining = Math.max(nextDinPosition, ROW_MAX - remainingDinSize + 1);
        const rawPosition = Number(component.dinPosition ?? component.startDin ?? component.slot);
        const wantedPosition = Number.isFinite(rawPosition)
          ? clampNumber(Math.round(rawPosition), 1, maxStartForRemaining, nextDinPosition)
          : nextDinPosition;
        const startPosition = Math.max(nextDinPosition, wantedPosition);

        addSpacer(nextDinPosition, startPosition - nextDinPosition);

        const positioned = {
          ...component,
          railId: r.id,
          dinPosition: startPosition,
          startDin: startPosition,
          slot: startPosition,
          moduleWidth: dinSize,
          dinSize,
          poles: dinSize,
        };
        positionedComponents.push(positioned);
        nextDinPosition = startPosition + dinSize;
      });

      addSpacer(nextDinPosition, ROW_MAX - nextDinPosition + 1);
      return { ...r, components: positionedComponents };
    });

    return normalized;
  };

  const updateRails = (newRails, options = {}) => {
    const normalized = normalizeRailsLayout(newRails);
    setRails(normalized);
    saveLayoutToDb(normalized, wires, infrastructure, options);
  };

  const updateWires = (newWires, options = {}) => {
    setWires(newWires);
    return saveLayoutToDb(rails, newWires, infrastructure, { immediate: true, ...options });
  };

  const persistNamingStateImmediate = async ({ syncDrafts = false } = {}) => {
    const targetProjectId = latestSelectedIdRef.current;
    if (!targetProjectId) return false;
    if (nameSaveDebounceTimerRef.current) {
      clearTimeout(nameSaveDebounceTimerRef.current);
      nameSaveDebounceTimerRef.current = null;
    }
    hasDirtyNameSaveRef.current = false;

    const {
      resolvedProjectName,
      resolvedBoardName,
      resolvedBoardLocation,
      resolvedBoards,
      currentActiveId,
    } = resolveCurrentNamingState({ applyFallbacks: true });

    if (syncDrafts) {
      latestProjectNameRef.current = resolvedProjectName;
      latestBoardNameRef.current = resolvedBoardName;
      latestBoardLocationRef.current = resolvedBoardLocation;
      setProjectNameInput(resolvedProjectName);
      setBoardNameInput(resolvedBoardName);
      setBoardLocationInput(resolvedBoardLocation);
    }

    const activeLayoutObj = latestPanelLayoutRef.current || { rails, wires, infrastructure };
    const nextBoardsWithLayout = resolvedBoards.map((board) => (
      board.id === currentActiveId ? { ...board, layout: activeLayoutObj } : board
    ));

    if (pendingSavePayloadRef.current) {
      pendingSavePayloadRef.current = {
        ...pendingSavePayloadRef.current,
        boards: pendingSavePayloadRef.current.boards.map((board) => {
          const resolved = nextBoardsWithLayout.find((item) => item.id === board.id);
          return resolved
            ? {
                ...board,
                name: resolved.name,
                location: resolved.location,
                customName: resolved.customName,
                customLocation: resolved.customLocation,
              }
            : board;
        }),
      };
    }

    return persistPanelBoards(nextBoardsWithLayout, currentActiveId, {
      silent: true,
      syncState: syncDrafts,
      projectId: targetProjectId,
      projectUpdates: resolvedProjectName ? { name: resolvedProjectName } : {},
    });
  };

  const scheduleNamingPersistence = () => {
    hasDirtyNameSaveRef.current = true;
    if (nameSaveDebounceTimerRef.current) {
      clearTimeout(nameSaveDebounceTimerRef.current);
    }
    nameSaveDebounceTimerRef.current = setTimeout(() => {
      nameSaveDebounceTimerRef.current = null;
      persistNamingStateImmediate({ syncDrafts: false });
    }, 400);
  };

  const handleSelectBoard = (boardId) => {
    if (boardId === activeBoardId) return;
    if (nameSaveDebounceTimerRef.current) {
      clearTimeout(nameSaveDebounceTimerRef.current);
      nameSaveDebounceTimerRef.current = null;
    }
    hasDirtyNameSaveRef.current = false;
    editingNameFieldRef.current = null;

    const { resolvedProjectName, resolvedBoards } = resolveCurrentNamingState({ applyFallbacks: true });
    const enrichedWires = enrichWiresWithComputedRoutes(wires, rails, infrastructure);
    const currentLayout = {
      rails,
      wires: enrichedWires,
      infrastructure,
      meta: {
        manualDeviceEdits: true,
        savedAt: new Date().toISOString(),
        version: "2.0-orthogonal",
      },
    };
    const nextBoards = resolvedBoards.map((board) => (
      board.id === activeBoardId ? { ...board, layout: currentLayout } : board
    ));
    const nextBoardIndex = nextBoards.findIndex((board) => board.id === boardId);
    const nextBoard = nextBoardIndex >= 0 ? nextBoards[nextBoardIndex] : null;
    if (!nextBoard) return;

    latestProjectNameRef.current = resolvedProjectName;
    latestPanelBoardsRef.current = nextBoards;
    latestActiveBoardIdRef.current = boardId;
    latestPanelLayoutRef.current = nextBoard.layout || { rails: [], wires: [], infrastructure: [] };
    syncNamingDrafts(
      latestProjectRef.current ? { ...latestProjectRef.current, name: resolvedProjectName } : project,
      nextBoard,
      nextBoardIndex
    );
    setPanelBoards(nextBoards);
    setActiveBoardId(boardId);
    setRails(nextBoard.layout?.rails || []);
    setWires(nextBoard.layout?.wires || []);
    setInfrastructure(nextBoard.layout?.infrastructure || []);
    setSelectedComponentId("");
    setSelectedWireId("");
    setSelectedInfrastructureId("");
    setSelectedAnnotationId("");
    setSelectedTextWireId("");
    persistPanelBoards(nextBoards, boardId, {
      silent: true,
      projectUpdates: resolvedProjectName ? { name: resolvedProjectName } : {},
    });
  };

  const handleAddBoard = () => {
    if (!project) return;
    if (nameSaveDebounceTimerRef.current) {
      clearTimeout(nameSaveDebounceTimerRef.current);
      nameSaveDebounceTimerRef.current = null;
    }
    hasDirtyNameSaveRef.current = false;
    editingNameFieldRef.current = null;

    const { resolvedProjectName, resolvedBoards } = resolveCurrentNamingState({ applyFallbacks: true });
    const currentLayout = { rails, wires, infrastructure };
    const savedBoards = resolvedBoards.map((board) => (
      board.id === activeBoardId ? { ...board, layout: currentLayout } : board
    ));
    const emptyLayout = { rails: [{ id: "rail_1", name: "Trilho DIN 1", components: [] }], wires: [], infrastructure: [] };
    const nextBoard = createPanelBoard(project, savedBoards.length + 1, emptyLayout, savedBoards);
    const nextBoards = [...savedBoards, nextBoard];
    const nextBoardIndex = nextBoards.length - 1;

    latestProjectNameRef.current = resolvedProjectName;
    latestPanelBoardsRef.current = nextBoards;
    latestActiveBoardIdRef.current = nextBoard.id;
    latestPanelLayoutRef.current = nextBoard.layout || emptyLayout;
    syncNamingDrafts(
      latestProjectRef.current ? { ...latestProjectRef.current, name: resolvedProjectName } : project,
      nextBoard,
      nextBoardIndex
    );
    setPanelBoards(nextBoards);
    setActiveBoardId(nextBoard.id);
    setRails(nextBoard.layout.rails || []);
    setWires(nextBoard.layout.wires || []);
    setInfrastructure(nextBoard.layout.infrastructure || []);
    setSelectedComponentId("");
    setSelectedWireId("");
    setSelectedInfrastructureId("");
    setSelectedAnnotationId("");
    setSelectedTextWireId("");
    persistPanelBoards(nextBoards, nextBoard.id, {
      silent: true,
      projectUpdates: resolvedProjectName ? { name: resolvedProjectName } : {},
    });
  };

  const handleDeleteActiveBoard = () => {
    if (panelBoards.length <= 1) return;
    const targetBoard = panelBoards.find((board) => board.id === activeBoardId);
    const targetDisplayName = cleanDisplayText(boardNameInput) || cleanDisplayText(targetBoard?.name || "") || "selecionado";
    if (!window.confirm(`Excluir o quadro "${targetDisplayName}"?`)) return;

    if (nameSaveDebounceTimerRef.current) {
      clearTimeout(nameSaveDebounceTimerRef.current);
      nameSaveDebounceTimerRef.current = null;
    }
    hasDirtyNameSaveRef.current = false;
    editingNameFieldRef.current = null;

    const sourceBoards = latestPanelBoardsRef.current.length > 0 ? latestPanelBoardsRef.current : panelBoards;
    const nextBoards = sourceBoards.filter((board) => board.id !== activeBoardId);
    const nextBoard = nextBoards[0];
    if (!nextBoard) return;

    const resolvedProjectName = cleanDisplayText(latestProjectNameRef.current) || cleanDisplayText(project?.name || "") || "Projeto Elétrico";
    latestProjectNameRef.current = resolvedProjectName;
    latestPanelBoardsRef.current = nextBoards;
    latestActiveBoardIdRef.current = nextBoard.id;
    latestPanelLayoutRef.current = nextBoard.layout || { rails: [], wires: [], infrastructure: [] };
    syncNamingDrafts(
      latestProjectRef.current ? { ...latestProjectRef.current, name: resolvedProjectName } : project,
      nextBoard,
      0
    );
    setPanelBoards(nextBoards);
    setActiveBoardId(nextBoard.id);
    setRails(nextBoard.layout?.rails || []);
    setWires(nextBoard.layout?.wires || []);
    setInfrastructure(nextBoard.layout?.infrastructure || []);
    setSelectedComponentId("");
    setSelectedWireId("");
    setSelectedInfrastructureId("");
    setSelectedAnnotationId("");
    setSelectedTextWireId("");
    persistPanelBoards(nextBoards, nextBoard.id, {
      silent: true,
      projectUpdates: resolvedProjectName ? { name: resolvedProjectName } : {},
    });
  };

  const handleUpdateProjectName = (rawValue) => {
    const nextName = String(rawValue ?? "");
    latestProjectNameRef.current = nextName;
    setProjectNameInput(nextName);
    setProject((current) => {
      const next = current ? { ...current, name: nextName } : current;
      latestProjectRef.current = next;
      return next;
    });
    const displayListName = cleanDisplayText(nextName) || "Projeto Elétrico";
    setProjects((currentList) =>
      currentList.map((p) => (p.id === selectedId ? { ...p, name: displayListName } : p))
    );
    scheduleNamingPersistence();
  };

  const handleCommitProjectName = async () => {
    editingNameFieldRef.current = null;
    await persistNamingStateImmediate({ syncDrafts: true });
  };

  const handleUpdateBoardName = (rawValue) => {
    const nextName = String(rawValue ?? "");
    latestBoardNameRef.current = nextName;
    setBoardNameInput(nextName);

    const sourceBoards = latestPanelBoardsRef.current.length > 0 ? latestPanelBoardsRef.current : panelBoards;
    const targetBoardId = latestActiveBoardIdRef.current || activeBoardId || sourceBoards[0]?.id || "";
    const nextBoards = sourceBoards.map((board) => (
      board.id === targetBoardId
        ? { ...board, name: nextName, customName: true }
        : board
    ));
    latestPanelBoardsRef.current = nextBoards;
    setPanelBoards(nextBoards);
    setProject((current) => {
      const next = current ? { ...current, panel_boards: nextBoards } : current;
      latestProjectRef.current = next;
      return next;
    });

    if (pendingSavePayloadRef.current) {
      pendingSavePayloadRef.current = {
        ...pendingSavePayloadRef.current,
        boards: pendingSavePayloadRef.current.boards.map((board) => (
          board.id === targetBoardId ? { ...board, name: nextName, customName: true } : board
        )),
      };
    }

    scheduleNamingPersistence();
  };

  const handleCommitBoardName = async () => {
    editingNameFieldRef.current = null;
    await persistNamingStateImmediate({ syncDrafts: true });
  };

  const handleUpdateBoardLocation = (rawValue) => {
    const nextLocation = String(rawValue ?? "");
    latestBoardLocationRef.current = nextLocation;
    setBoardLocationInput(nextLocation);

    const sourceBoards = latestPanelBoardsRef.current.length > 0 ? latestPanelBoardsRef.current : panelBoards;
    const targetBoardId = latestActiveBoardIdRef.current || activeBoardId || sourceBoards[0]?.id || "";
    const nextBoards = sourceBoards.map((board) => (
      board.id === targetBoardId
        ? { ...board, location: nextLocation, customLocation: true }
        : board
    ));
    latestPanelBoardsRef.current = nextBoards;
    setPanelBoards(nextBoards);
    setProject((current) => {
      const next = current ? { ...current, panel_boards: nextBoards } : current;
      latestProjectRef.current = next;
      return next;
    });

    if (pendingSavePayloadRef.current) {
      pendingSavePayloadRef.current = {
        ...pendingSavePayloadRef.current,
        boards: pendingSavePayloadRef.current.boards.map((board) => (
          board.id === targetBoardId ? { ...board, location: nextLocation, customLocation: true } : board
        )),
      };
    }

    scheduleNamingPersistence();
  };

  const handleCommitBoardLocation = async () => {
    editingNameFieldRef.current = null;
    await persistNamingStateImmediate({ syncDrafts: true });
  };

  const handleUpdateBoardSupply = (value) => {
    if (!project || !activeBoard) return;
    const nextSupply = value;
    const nextProject = { ...project, supply_type: nextSupply };
    const rawLayout = generateDefaultPanelLayout(nextProject, { forceDistribution: true });
    const regenerated = isPrincipalBoard
      ? mergeSolarLayoutIntoPrincipal(nextProject, { ...rawLayout, infrastructure }, { forceRegenerate: true })
      : { ...rawLayout, infrastructure };
    const sourceBoards = latestPanelBoardsRef.current.length > 0 ? latestPanelBoardsRef.current : panelBoards;
    const nextBoards = sourceBoards.map((board) => (
      board.id === activeBoardId
        ? { ...board, supply_type: nextSupply, layout: regenerated }
        : board
    ));
    latestPanelBoardsRef.current = nextBoards;
    latestActiveBoardIdRef.current = activeBoardId;
    latestPanelLayoutRef.current = regenerated;
    setPanelBoards(nextBoards);
    setRails(regenerated.rails || []);
    setWires(regenerated.wires || []);
    setInfrastructure(regenerated.infrastructure || []);
    setSelectedComponentId("");
    setSelectedWireId("");
    setProject((current) => {
      const next = current ? { ...current, panel_boards: nextBoards } : current;
      latestProjectRef.current = next;
      return next;
    });
    persistPanelBoards(nextBoards, activeBoardId);
  };

  // Redimensionamento do canvas
  const panelHeight = 180 + rails.length * 240 + 100;
  const routedWires = useMemo(() => {
    const descriptors = visibleWires.map((wire, originalIndex) => {
      const p1 = getPinCoords(wire.source, rails, panelHeight, infrastructure);
      const p2 = getPinCoords(wire.target, rails, panelHeight, infrastructure);
      const color = normalizedWireColor(wire);
      const kind = getWireKind(color);
      const sourceMeta = parsePinMeta(wire.source, p1, rails);
      const targetMeta = parsePinMeta(wire.target, p2, rails);
      return {
        wire,
        originalIndex,
        p1,
        p2,
        color,
        kind,
        sourceMeta,
        targetMeta,
        thickness: getWireThickness(wire),
        corridor: getWireCorridor(color, p1, p2),
        routing: null,
      };
    });
    return descriptors.sort((a, b) => a.originalIndex - b.originalIndex);
  }, [infrastructure, panelHeight, rails, visibleWires]);

  const connectionPins = useMemo(() => {
    const pins = [];
    const addPin = (pin) => {
      if (!pin?.id || !Number.isFinite(pin.x) || !Number.isFinite(pin.y)) return;
      pins.push(pin);
    };

    THREE_PHASE_TERMINALS.forEach((terminal) => {
      const id = `terminal_left_top:${terminal.index}`;
      const point = getPinCoords(id, rails, panelHeight, infrastructure);
      addPin({ id, ...point, label: terminal.label, kind: terminal.kind, group: "Entrada" });
    });

    Array.from({ length: NEUTRAL_BUS.pinCount }).forEach((_, index) => {
      const id = `busbar_neutral:${index}`;
      const point = getPinCoords(id, rails, panelHeight, infrastructure);
      addPin({ id, ...point, label: `N${index + 1}`, kind: "neutral", group: "Barramento N" });
    });

    Array.from({ length: GROUND_BUS.pinCount }).forEach((_, index) => {
      const id = `busbar_ground:${index}`;
      const point = getPinCoords(id, rails, panelHeight, infrastructure);
      addPin({ id, ...point, label: `PE${index + 1}`, kind: "ground", group: "Barramento PE" });
    });

    const loadPinIds = new Set();
    const feedPinIds = new Set();
    visibleWires.forEach((wire) => {
      [wire.source, wire.target].forEach((pinId) => {
        const pStr = String(pinId || "");
        if (pStr.startsWith("load_out:")) loadPinIds.add(pinId);
        if (pStr.startsWith("feed_in:")) feedPinIds.add(pinId);
      });
    });
    loadPinIds.forEach((id) => {
      const point = getPinCoords(id, rails, panelHeight, infrastructure);
      const parts = String(id).split(":");
      const pole = parts[2] || "0";
      const kind = pole === "neutral" ? "neutral" : pole === "ground" ? "ground" : normalizedWireColor({ id, color: "" });
      addPin({
        id,
        ...point,
        label: pole === "neutral" ? "Saida N" : pole === "ground" ? "Saida PE" : `Saida ${Number(pole) + 1 || pole}`,
        kind,
        group: "Saida",
      });
    });
    feedPinIds.forEach((id) => {
      const point = getPinCoords(id, rails, panelHeight, infrastructure);
      const parts = String(id).split(":");
      const pole = parts[2] || "0";
      addPin({
        id,
        ...point,
        label: `Entrada P${Number(pole) + 1 || pole}`,
        kind: phaseWireColor(Number(pole) || 0),
        group: "Entrada",
      });
    });

    rails.forEach((rail) => {
      (rail.components || []).forEach((component) => {
        const poles = Number(component.poles || 1);
        if (component.type !== "spacer") {
          Array.from({ length: poles }).forEach((_, poleIndex) => {
            const topId = `comp:${component.id}:top:${poleIndex}`;
            const bottomId = `comp:${component.id}:bottom:${poleIndex}`;
            const topPoint = getPinCoords(topId, rails, panelHeight, infrastructure);
            const bottomPoint = getPinCoords(bottomId, rails, panelHeight, infrastructure);
            const displayLabel = getComponentDisplayLabel(component);
            const labelBase = `${displayLabel} P${poleIndex + 1}`;
            addPin({ id: topId, ...topPoint, label: `${labelBase} sup.`, kind: normalizedWireColor({ id: topId, color: component.phase === "N" ? "blue" : "" }), group: displayLabel || "Dispositivo" });
            addPin({ id: bottomId, ...bottomPoint, label: `${labelBase} inf.`, kind: normalizedWireColor({ id: bottomId, color: component.phase === "N" ? "blue" : "" }), group: displayLabel || "Dispositivo" });
          });
        }
      });
    });

    return pins;
  }, [getComponentDisplayLabel, infrastructure, panelHeight, rails, visibleWires]);

  const selectedWireDescriptor = useMemo(
    () => routedWires.find((descriptor) => descriptor.wire?.id === selectedWireId) || null,
    [routedWires, selectedWireId]
  );

  const showConnectionEditor = wiringMode || Boolean(wireMoveMode || selectedWireId || wireEndpointDrag);

  const getSvgCursorPoint = (event) => {
    if (!svgRef.current) return null;
    const svgPoint = svgRef.current.createSVGPoint();
    svgPoint.x = event.clientX;
    svgPoint.y = event.clientY;
    const matrix = svgRef.current.getScreenCTM();
    if (!matrix) return null;
    return svgPoint.matrixTransform(matrix.inverse());
  };

  const startMarqueeFromEvent = (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    if (window.getSelection) {
      try {
        window.getSelection().removeAllRanges();
      } catch (_) {}
    }
    const point = getSvgCursorPoint(event);
    if (!point) return;
    try {
      svgRef.current?.setPointerCapture?.(event.pointerId);
    } catch (_) {}
    setMarqueeSelection({
      startX: point.x,
      startY: point.y,
      currentX: point.x,
      currentY: point.y,
    });
  };

  const findNearestConnectionPin = (point, maxDistance = 34) => {
    if (!point) return null;
    return connectionPins.reduce((closest, pin) => {
      const distance = Math.hypot(pin.x - point.x, pin.y - point.y);
      if (distance > maxDistance) return closest;
      if (!closest || distance < closest.distance) return { ...pin, distance };
      return closest;
    }, null);
  };

  const loosePinFromPoint = (point) => (
    point && Number.isFinite(point.x) && Number.isFinite(point.y)
      ? `loose:${Math.round(point.x)}:${Math.round(point.y)}`
      : ""
  );

  const getStoredWire = (wireId) => {
    if (!wireId) return null;
    const canonicalId = getCanonicalWireId(wireId);
    return wires.find((wire) => wire.id === wireId || wire.id === canonicalId) || null;
  };

  const getWireDescriptor = (wireId) => {
    if (!wireId) return null;
    const canonicalId = getCanonicalWireId(wireId);
    return routedWires.find((descriptor) => descriptor.wire?.id === wireId || descriptor.wire?.id === canonicalId) || null;
  };

  const inferRouteEndpointPins = (descriptor, routePoints = []) => {
    const points = cleanRoutePoints(routePoints);
    if (!descriptor || points.length < 2) {
      return {
        source: loosePinFromPoint(points[0]),
        target: loosePinFromPoint(points[points.length - 1]),
      };
    }

    const start = points[0];
    const end = points[points.length - 1];
    const sourceDistanceStart = Math.hypot(start.x - descriptor.p1.x, start.y - descriptor.p1.y);
    const targetDistanceStart = Math.hypot(start.x - descriptor.p2.x, start.y - descriptor.p2.y);
    const sourceDistanceEnd = Math.hypot(end.x - descriptor.p1.x, end.y - descriptor.p1.y);
    const targetDistanceEnd = Math.hypot(end.x - descriptor.p2.x, end.y - descriptor.p2.y);
    const closeEnough = 18;

    return {
      source: sourceDistanceStart <= closeEnough
        ? descriptor.wire.source
        : targetDistanceStart <= closeEnough
          ? descriptor.wire.target
          : loosePinFromPoint(start),
      target: targetDistanceEnd <= closeEnough
        ? descriptor.wire.target
        : sourceDistanceEnd <= closeEnough
          ? descriptor.wire.source
          : loosePinFromPoint(end),
    };
  };

  const registerWireRoute = (wireOrId, routePoints, options = {}) => {
    const wireId = typeof wireOrId === "string" ? wireOrId : wireOrId?.id;
    const points = cleanRoutePoints(routePoints);
    if (!wireId || points.length < 2) return points;

    const descriptor = options.descriptor || getWireDescriptor(wireId);
    const storedWire = getStoredWire(wireId);
    const inputWire = typeof wireOrId === "object" ? wireOrId : {};
    const endpointPins = inferRouteEndpointPins(descriptor, points);
    const baseWire = {
      ...(descriptor?.wire || {}),
      ...inputWire,
      ...(storedWire || {}),
      id: wireId,
    };

    const routeBends = getWireRouteBends(baseWire);
    const routeMode = getCableRoutingMode(baseWire, routeBends);
    const routeWire = {
      ...baseWire,
      source: baseWire.source || options.source || endpointPins.source || loosePinFromPoint(points[0]),
      target: baseWire.target || options.target || endpointPins.target || loosePinFromPoint(points[points.length - 1]),
      sourceComponentId: baseWire.sourceComponentId || getCableComponentId(baseWire.source || options.source || endpointPins.source),
      sourcePortId: baseWire.sourcePortId || baseWire.source || options.source || endpointPins.source || "",
      targetComponentId: baseWire.targetComponentId || getCableComponentId(baseWire.target || options.target || endpointPins.target),
      targetPortId: baseWire.targetPortId || baseWire.target || options.target || endpointPins.target || "",
      points: buildCablePointList(points, baseWire.points),
      route_points: routeBends,
      routingMode: routeMode,
      routeMode,
      lineStyle: getCableLineStyle(baseWire),
      cornerRadius: getCableCornerRadius(baseWire),
      locked: isCableLocked(baseWire),
      visible: isCableVisible(baseWire),
      color: baseWire.color || options.colorName || descriptor?.color || normalizedWireColor(baseWire),
      gauge: baseWire.gauge || options.gauge || descriptor?.wire?.gauge || "2.5mm²",
      name: baseWire.name || options.name || descriptor?.wire?.name || descriptor?.wire?.label || "Cabo editável",
      visual_only: Boolean(baseWire.visual_only || options.visualOnly),
    };

    wirePathsRef.current[wireId] = points;
    wireRouteMetaRef.current[wireId] = {
      wire: routeWire,
      routePoints: points,
      sourcePoint: points[0],
      targetPoint: points[points.length - 1],
      visualOnly: routeWire.visual_only,
      color: options.color || wireDisplayColor(routeWire.color || normalizedWireColor(routeWire)),
      thickness: options.thickness || getWireThickness(routeWire),
    };

    return points;
  };

  const getEditableWire = (wireId) => {
    if (!wireId) return { id: "", source: "", target: "", route_points: [] };
    const canonicalId = getCanonicalWireId(wireId);
    return (
      getStoredWire(wireId)
      || wireRouteMetaRef.current[wireId]?.wire
      || wireRouteMetaRef.current[canonicalId]?.wire
      || getWireDescriptor(wireId)?.wire
      || getWireDescriptor(canonicalId)?.wire
      || { id: wireId, source: "", target: "", route_points: [] }
    );
  };

  const getCurrentVisualWireRoute = (wireId) => {
    if (!wireId) return [];
    const visualRoute = wireRouteMetaRef.current[wireId]?.routePoints || wirePathsRef.current[wireId];
    if (visualRoute?.length >= 2) return cleanRoutePoints(visualRoute);

    const descriptor = getWireDescriptor(wireId);
    if (!descriptor) return [];

    const wire = getEditableWire(wireId);
    return cleanRoutePoints([descriptor.p1, ...getWireRouteBends(wire), descriptor.p2]);
  };

  const buildWireRecordFromVisual = (wireId, updates = {}) => {
    const { __captureVisualRoute, ...wireUpdates } = updates;
    const meta = wireRouteMetaRef.current[wireId] || {};
    const descriptor = getWireDescriptor(wireId);
    const points = meta.routePoints || wirePathsRef.current[wireId] || (
      descriptor ? cleanRoutePoints([descriptor.p1, descriptor.p2]) : []
    );
    const endpointPins = inferRouteEndpointPins(descriptor, points);
    const base = meta.wire || descriptor?.wire || {};
    const currentRouteBends = getWireRouteBends(base);
    const visualRouteBends = points.length > 2 ? points.slice(1, -1) : [];
    const routePoints = normalizeWireRoutePoints(
      wireUpdates.route_points
      ?? (currentRouteBends.length ? currentRouteBends : (__captureVisualRoute ? visualRouteBends : []))
    );
    const sourcePin = wireUpdates.source || base.source || endpointPins.source || loosePinFromPoint(points[0]);
    const targetPin = wireUpdates.target || base.target || endpointPins.target || loosePinFromPoint(points[points.length - 1]);
    const fullRoutePoints = points.length >= 2
      ? normalizeCablePoints([points[0], ...routePoints, points[points.length - 1]])
      : [];
    const routingMode = getCableRoutingMode({ ...base, ...wireUpdates }, routePoints);

    return {
      ...base,
      id: wireId,
      source: sourcePin,
      target: targetPin,
      sourceComponentId: wireUpdates.sourceComponentId || base.sourceComponentId || getCableComponentId(sourcePin),
      sourcePortId: wireUpdates.sourcePortId || base.sourcePortId || sourcePin,
      targetComponentId: wireUpdates.targetComponentId || base.targetComponentId || getCableComponentId(targetPin),
      targetPortId: wireUpdates.targetPortId || base.targetPortId || targetPin,
      points: wireUpdates.points || buildCablePointList(fullRoutePoints, base.points),
      color: wireUpdates.color || base.color || descriptor?.color || normalizedWireColor(base),
      gauge: wireUpdates.gauge || base.gauge || descriptor?.wire?.gauge || "2.5mm²",
      name: wireUpdates.name || base.name || base.label || descriptor?.wire?.label || "Cabo editável",
      circuitLabel: wireUpdates.circuitLabel || base.circuitLabel,
      circuitName: wireUpdates.circuitName || base.circuitName,
      circuit_id: wireUpdates.circuit_id || base.circuit_id,
      circuitNumber: wireUpdates.circuitNumber ?? base.circuitNumber,
      route_points: routePoints,
      routeMode: routingMode,
      routingMode,
      route: wireUpdates.route || base.route || (fullRoutePoints.length >= 2 ? {
        mode: routingMode || "orthogonal",
        points: fullRoutePoints,
      } : undefined),
      lineStyle: getCableLineStyle({ ...base, ...wireUpdates }),
      cornerRadius: getCableCornerRadius({ ...base, ...wireUpdates }),
      locked: Boolean(wireUpdates.locked ?? base.locked ?? false),
      visible: wireUpdates.visible ?? base.visible ?? true,
      visual_only: Boolean(wireUpdates.visual_only ?? base.visual_only ?? meta.visualOnly),
      ...wireUpdates,
    };
  };

  const ensureWireRecord = (wireId, updates = {}, options = {}) => {
    if (!wireId) return null;
    const canonicalId = getCanonicalWireId(wireId);
    let changed = false;
    let ensuredWire = null;
    const nextWires = wires.map((wire) => {
      if (wire.id !== wireId && wire.id !== canonicalId) return wire;
      const targetId = wire.id;
      const enriched = buildWireRecordFromVisual(targetId, { ...updates, ...wire });
      changed = JSON.stringify(wire) !== JSON.stringify(enriched);
      ensuredWire = enriched;
      return enriched;
    });

    if (!ensuredWire) {
      ensuredWire = buildWireRecordFromVisual(canonicalId, updates);
      nextWires.push(ensuredWire);
      changed = true;
    }

    if (changed) {
      setWires(nextWires);
      if (options.persist) saveLayoutToDb(rails, nextWires, infrastructure, options);
    }

    return ensuredWire;
  };

  const selectEditableWire = (wireId) => {
    if (marqueeMode) return;
    if (!wireId) return;
    const canonicalId = getCanonicalWireId(wireId);
    setSelectedWireId(canonicalId);
    setSelectedRoutePoint(null);
    setSelectedComponentId("");
    setSelectedInfrastructureId("");
    setSelectedAnnotationId("");
    setSelectedTextWireId("");
    setActiveTab("wiring");
    setWireInteractionMode("select");
  };

  const handleAutoRouteWire = (wireId) => {
    const targetWireId = wireId || selectedWireId;
    if (!targetWireId) return;
    const wire = getEditableWire(targetWireId);
    if (!wire || isCableLocked(wire)) return;

    const p1 = getPinCoords(wire.source, rails, panelHeight, infrastructure);
    const p2 = getPinCoords(wire.target, rails, panelHeight, infrastructure);
    if (!isValidWirePoint(p1) || !isValidWirePoint(p2)) return;

    const obstacles = extractPanelObstacles(rails, infrastructure);
    const sourceSide = inferTerminalDirection(wire.source, p1, rails, panelHeight);
    const targetSide = inferTerminalDirection(wire.target, p2, rails, panelHeight);
    const laneOffset = wire.color === "black" ? -WIRE_SPACING : wire.color === "brown" || wire.color === "orange" ? WIRE_SPACING : 0;

    const newRoute = calculateOrthogonalRoute(p1, p2, obstacles, {
      sourceSide,
      targetSide,
      laneOffset,
      sourcePin: wire.source,
      targetPin: wire.target,
    });

    const cleanRoute = simplifyOrthogonalPoints(newRoute);
    delete wirePathsRef.current[targetWireId];
    delete wireRouteMetaRef.current[targetWireId];

    let found = false;
    const nextWires = wires.map((w) => {
      if (w.id === targetWireId) {
        found = true;
        return {
          ...w,
          route: { mode: "orthogonal", points: cleanRoute },
          route_points: [],
          routeMode: "automatic",
          routingMode: "automatic",
          points: buildCablePointList(cleanRoute),
        };
      }
      return w;
    });

    if (!found) {
      nextWires.push(buildWireRecordFromVisual(targetWireId, {
        route: { mode: "orthogonal", points: cleanRoute },
        route_points: [],
        routeMode: "automatic",
        routingMode: "automatic",
        points: buildCablePointList(cleanRoute),
      }));
    }

    if (wireRouteMetaRef.current[targetWireId]) {
      wireRouteMetaRef.current[targetWireId].routePoints = cleanRoute;
    }
    updateWires(nextWires);
    setWireInteractionMode("select");
  };

  const handleSimplifyWireRoute = (wireId) => {
    const targetWireId = wireId || selectedWireId;
    if (!targetWireId) return;
    const wire = getEditableWire(targetWireId);
    if (!wire || isCableLocked(wire)) return;

    const currentRoute = getCurrentVisualWireRoute(targetWireId);
    if (currentRoute.length < 3) return;

    const simplified = simplifyOrthogonalPoints(currentRoute);
    const waypointsOnly = simplified.length > 2 ? simplified.slice(1, -1) : [];

    setWireRoutePoints(targetWireId, waypointsOnly, { routeMode: waypointsOnly.length ? "manual" : "automatic" });
  };

  const handleAddWireBendPoint = (wireId) => {
    const targetWireId = wireId || selectedWireId;
    if (!targetWireId) return;
    const currentRoute = getCurrentVisualWireRoute(targetWireId);
    if (currentRoute.length < 2) return;

    const midpoint = getRouteMidpoint(currentRoute);
    if (!midpoint) return;

    const existingBends = getWireRouteBends(getEditableWire(targetWireId));
    const nextBends = [...existingBends, midpoint];
    setWireRoutePoints(targetWireId, nextBends, { routeMode: "manual" });
    setSelectedRoutePoint({ wireId: targetWireId, index: nextBends.length - 1 });
    setWireInteractionMode("edit_route");
  };

  const handleRemoveWireBendPoint = (wireId, index) => {
    const targetWireId = wireId || selectedWireId;
    if (!targetWireId) return;
    const wire = getEditableWire(targetWireId);
    const existingBends = getWireRouteBends(wire);
    const targetIdx = Number.isInteger(index) ? index : selectedRoutePoint?.index;
    if (!Number.isInteger(targetIdx) || targetIdx < 0 || targetIdx >= existingBends.length) return;

    const nextBends = existingBends.filter((_, i) => i !== targetIdx);
    setWireRoutePoints(targetWireId, nextBends, { routeMode: nextBends.length ? "manual" : "automatic" });
    setSelectedRoutePoint(null);
  };

  const handleAutoOrganizeAllWires = () => {
    handleOptimizeWires();
  };

  const handleDuplicateComponent = (componentId = selectedComponentId) => {
    const targetId = componentId || selectedComponentId;
    if (!targetId) return;
    const placement = findComponentPlacement(targetId, rails);
    if (!placement?.component) return;

    const { component, railIndex } = placement;
    const poles = Number(component.poles || 1);
    const newId = `comp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    
    // Auto-suggest next label
    let nextLabel = `${component.label || "Dispositivo"} (Cópia)`;
    const matchNum = String(component.label || "").match(/(\d+)/);
    if (matchNum) {
      const nextNum = parseInt(matchNum[1], 10) + 1;
      nextLabel = String(component.label || "").replace(matchNum[1], String(nextNum));
    }

    const currentList = project?.circuits || [];
    const nextCircuitNum = currentList.length + 1;

    const clonedComp = {
      ...component,
      id: newId,
      circuit_id: newId,
      circuitId: newId,
      name: nextLabel,
      label: nextLabel,
      circuitLabel: nextLabel,
      circuitNumber: nextCircuitNum,
      isGeneral: false,
    };

    // Find rail with capacity
    let targetRailIdx = railIndex;
    const currentRailUsed = (rails[targetRailIdx]?.components || []).filter(c => c.type !== "spacer").reduce((sum, c) => sum + Number(c.poles || 1), 0);
    if (currentRailUsed + poles > 18 && rails.length > 1) {
      targetRailIdx = rails.findIndex((r) => {
        const used = (r.components || []).filter(c => c.type !== "spacer").reduce((sum, c) => sum + Number(c.poles || 1), 0);
        return used + poles <= 18;
      });
      if (targetRailIdx === -1) targetRailIdx = railIndex;
    }

    const nextRails = rails.map((r, idx) => {
      if (idx !== targetRailIdx) return r;
      const active = (r.components || []).filter(c => c.type !== "spacer");
      return {
        ...r,
        components: [...active, clonedComp],
      };
    });

    // Clonar fios associados com remapeamento de IDs e terminais
    const relatedWires = wires.filter((w) => wireReferencesComponent(w, targetId));
    let clonedWires = [];
    if (relatedWires.length > 0) {
      clonedWires = relatedWires.map((origWire, wIdx) => {
        const cloneWireId = `wire_${newId}_${wIdx}_${Date.now()}`;
        const newSource = String(origWire.source || "").replaceAll(targetId, newId);
        const newTarget = String(origWire.target || "").replaceAll(targetId, newId);
        return {
          ...origWire,
          id: cloneWireId,
          source: newSource,
          target: newTarget,
          circuit_id: newId,
          circuitLabel: nextLabel,
          circuitName: nextLabel,
          name: origWire.name ? origWire.name.replace(component.label || "", nextLabel) : `${nextLabel} — Cabo`,
          route: { mode: "orthogonal", points: [] },
          route_points: [],
        };
      });
    }

    const nextWires = [...wires, ...clonedWires];
    const nextInfrastructure = upsertPanelLayoutMeta(infrastructure, {
      manualDeviceEdits: true,
      lastAction: "duplicate-component",
      addedComponentIds: [newId],
    });

    const normalized = normalizeRailsLayout(nextRails);
    setRails(normalized);
    setWires(nextWires);
    setInfrastructure(nextInfrastructure);

    let nextCircuits = currentList;
    if (component.type === "breaker") {
      const newCircuit = {
        id: newId,
        circuit_id: newId,
        source_point_id: newId,
        circuit_number: nextCircuitNum,
        name: nextLabel,
        label: nextLabel,
        type: "Circuito",
        breaker_a: parseInt(component.current || component.breaker_a, 10) || 16,
        breaker_curve: component.curve || "B",
        breaker_poles: poles,
        phase: component.phase || "A",
        supply_type: component.supply_type || (poles === 1 ? "Monofásico" : poles === 2 ? "Bifásico" : poles === 4 ? "Tetrapolar" : "Trifásico"),
        wire_section: component.conductorSection || "2.5mm²",
        status: "Ativo",
      };
      nextCircuits = [...currentList, newCircuit];
      setProject((curr) => curr ? { ...curr, circuits: nextCircuits } : curr);
      backend.entities.Project.update(selectedId, { circuits: nextCircuits }).catch(console.error);
    }

    saveLayoutToDb(normalized, nextWires, nextInfrastructure, { immediate: true });
    setSelectedComponentId(newId);
    setSelectedWireId("");
  };

  const handleTrackCircuit = (circuitRef) => {
    if (!circuitRef) {
      setTracedCircuitId(null);
      return;
    }
    if (tracedCircuitId === circuitRef) {
      setTracedCircuitId(null);
    } else {
      setTracedCircuitId(circuitRef);
    }
  };

  const handleToggleIsolateView = () => {
    setIsIsolatedView((curr) => !curr);
  };

  const isComponentMatchingCircuit = (c, circuitRef) => {
    if (!circuitRef || !c) return false;
    const target = String(circuitRef).trim().toLowerCase();
    const cNum = String(c.circuitNumber || "").trim().toLowerCase();
    const cLabel = String(c.circuitLabel || "").trim().toLowerCase();
    const label = String(c.label || "").trim().toLowerCase();
    const name = String(c.name || "").trim().toLowerCase();
    return cNum === target || cLabel === target || label.includes(target) || name.includes(target) || (c.isGeneral && (target === "geral" || target === "qgbt"));
  };

  const isWireMatchingCircuit = (wire, circuitRef) => {
    if (!circuitRef || !wire) return false;
    const target = String(circuitRef).trim().toLowerCase();
    const wName = String(wire.name || "").trim().toLowerCase();
    const destLabel = String(destinationCircuitLabel(wire) || "").trim().toLowerCase();
    const text = String(wire.labelMeta?.text || "").trim().toLowerCase();
    const source = String(wire.source || "").toLowerCase();
    const targetPin = String(wire.target || "").toLowerCase();
    return wName.includes(target) || destLabel.includes(target) || text.includes(target) || source.includes(target) || targetPin.includes(target);
  };

  const handleFocusElement = (type, id) => {
    if (!id) return;
    if (type === "component") {
      setSelectedComponentId(id);
      setSelectedWireId("");
      setActiveTab("components");
      const placement = findComponentPlacement(id, rails);
      if (placement && panelViewportRef.current) {
        const railY = 190 + placement.railIndex * 240;
        panelViewportRef.current.scrollTo({
          top: Math.max(0, railY - 160),
          behavior: "smooth"
        });
      }
    } else if (type === "wire") {
      selectEditableWire(id);
      const wire = getEditableWire(id);
      const p1 = getPinCoords(wire?.source, rails, panelHeight, infrastructure);
      if (isValidWirePoint(p1) && panelViewportRef.current) {
        panelViewportRef.current.scrollTo({
          top: Math.max(0, p1.y - 160),
          behavior: "smooth"
        });
      }
    }
  };

  const commitWireEndpointMove = (wireId, endpoint, pinId) => {
    if (!wireId || !endpoint || !pinId) return;
    const canonicalWireId = getCanonicalWireId(wireId);
    const currentWire = getEditableWire(canonicalWireId) || getEditableWire(wireId);
    if (isCableLocked(currentWire)) return;

    captureEditHistoryStart(`wire-endpoint:${canonicalWireId}`);

    // Limpa referências cacheadas do cabo para forçar reconstrução imediata
    delete wirePathsRef.current[wireId];
    delete wireRouteMetaRef.current[wireId];
    delete wirePathsRef.current[canonicalWireId];
    delete wireRouteMetaRef.current[canonicalWireId];

    const endpointPoint = getPinCoords(pinId, rails, panelHeight, infrastructure);
    if (!isValidWirePoint(endpointPoint)) {
      setWireMoveMode("");
      setWireEndpointDrag(null);
      setEndpointDragCoords(null);
      setHoveredPinId("");
      return;
    }

    const otherEndpoint = endpoint === "source" ? "target" : "source";
    const otherPinId = currentWire[otherEndpoint] || (endpoint === "source" ? currentWire.target : currentWire.source) || "";
    const otherPoint = otherPinId ? getPinCoords(otherPinId, rails, panelHeight, infrastructure) : null;

    const sourcePoint = endpoint === "source" ? endpointPoint : otherPoint;
    const targetPoint = endpoint === "target" ? endpointPoint : otherPoint;
    const sourcePin = endpoint === "source" ? pinId : otherPinId;
    const targetPin = endpoint === "target" ? pinId : otherPinId;

    const sourceClass = getPinClassification(sourcePin, findComponentById);
    const targetClass = getPinClassification(targetPin, findComponentById);
    if ((sourceClass === "neutral" && targetClass === "phase") || (sourceClass === "phase" && targetClass === "neutral")) {
      toast({
        title: "Curto-circuito proibido (NBR 5410)",
        description: "Não é permitido conectar condutor/barramento de neutro (N) a um terminal de fase (L).",
        variant: "destructive",
      });
      setWireMoveMode("");
      setWireEndpointDrag(null);
      setEndpointDragCoords(null);
      setHoveredPinId("");
      return;
    }
    if ((sourceClass === "ground" && targetClass === "phase") || (sourceClass === "phase" && targetClass === "ground")) {
      toast({
        title: "Curto-circuito proibido (NBR 5410)",
        description: "Não é permitido conectar proteção (PE) a uma fase (L).",
        variant: "destructive",
      });
      setWireMoveMode("");
      setWireEndpointDrag(null);
      setEndpointDragCoords(null);
      setHoveredPinId("");
      return;
    }

    let cleanRoute = [];
    if (isValidWirePoint(sourcePoint) && isValidWirePoint(targetPoint)) {
      const obstacles = extractPanelObstacles(rails, infrastructure);
      const sourceSide = inferTerminalDirection(sourcePin, sourcePoint, rails, panelHeight);
      const targetSide = inferTerminalDirection(targetPin, targetPoint, rails, panelHeight);
      const color = normalizedWireColor(currentWire);
      const laneOffset = color === "black" ? -WIRE_SPACING : color === "brown" || color === "orange" ? WIRE_SPACING : 0;

      const ortho = calculateOrthogonalRoute(sourcePoint, targetPoint, obstacles, {
        sourceSide,
        targetSide,
        laneOffset,
        sourcePin,
        targetPin,
      });
      cleanRoute = simplifyOrthogonalPoints(ortho);
    } else {
      cleanRoute = [sourcePoint, targetPoint].filter(isValidWirePoint);
    }

    const nextBends = cleanRoute.length > 2 ? cleanRoute.slice(1, -1) : [];
    const fullRoute = cleanRoute.length >= 2 ? cleanRoute : [sourcePoint, targetPoint].filter(isValidWirePoint);

    let found = false;
    const nextWires = wires.map((wire) => {
      if (wire.id === wireId || wire.id === canonicalWireId) {
        found = true;
        return {
          ...wire,
          source: sourcePin,
          target: targetPin,
          sourceComponentId: getCableComponentId(sourcePin),
          sourcePortId: sourcePin,
          targetComponentId: getCableComponentId(targetPin),
          targetPortId: targetPin,
          originId: sourcePin,
          destinationId: targetPin,
          route_points: nextBends,
          route: { mode: "orthogonal", points: fullRoute },
          routeMode: "automatic",
          routingMode: "automatic",
          points: buildCablePointList(fullRoute, wire.points),
        };
      }
      return wire;
    });

    if (!found) {
      const baseRecord = buildWireRecordFromVisual(canonicalWireId, {
        ...currentWire,
        id: canonicalWireId,
        source: sourcePin,
        target: targetPin,
        sourceComponentId: getCableComponentId(sourcePin),
        sourcePortId: sourcePin,
        targetComponentId: getCableComponentId(targetPin),
        targetPortId: targetPin,
        originId: sourcePin,
        destinationId: targetPin,
        route_points: nextBends,
        route: { mode: "orthogonal", points: fullRoute },
        routeMode: "automatic",
        routingMode: "automatic",
        points: buildCablePointList(fullRoute),
      });
      nextWires.push(baseRecord);
    }

    commitEditHistory(`wire-endpoint:${canonicalWireId}`);
    updateWires(nextWires);
    setSelectedWireId(canonicalWireId);
    setWireMoveMode("");
    setWireEndpointDrag(null);
    setEndpointDragCoords(null);
    setHoveredPinId("");
  };

  const startWireEndpointDrag = (event, endpoint) => {
    if (!requireEditAccess("Editar ligação de cabos")) return;
    if (marqueeMode) {
      startMarqueeFromEvent(event);
      return;
    }
    if (!selectedWireId) return;
    if (isCableLocked(getEditableWire(selectedWireId))) return;
    event.stopPropagation();
    event.preventDefault();
    svgRef.current?.setPointerCapture?.(event.pointerId);
    ensureWireRecord(selectedWireId);
    setActiveTab("wiring");
    setWireMoveMode(endpoint);
    setWireEndpointDrag({ wireId: selectedWireId, endpoint });
    const point = getSvgCursorPoint(event);
    setHoveredPinId(findNearestConnectionPin(point)?.id || "");
    if (point) setEndpointDragCoords({ x: Math.round(point.x), y: Math.round(point.y) });
  };

  function setWireRoutePoints(wireId, routePoints, options = {}) {
    if (!options.force && isCableLocked(getEditableWire(wireId))) return;
    const cleanedPoints = normalizeWireRoutePoints(routePoints);
    const nextRouteMode = options.routeMode || (cleanedPoints.length ? "manual" : "automatic");
    const currentRoute = getCurrentVisualWireRoute(wireId);
    const nextFullRoute = currentRoute.length >= 2
      ? normalizeCablePoints([currentRoute[0], ...cleanedPoints, currentRoute[currentRoute.length - 1]])
      : cleanedPoints;
    let found = false;
    const nextWires = wires.map((wire) => {
      if (wire.id === wireId) {
        found = true;
        return buildWireRecordFromVisual(wireId, {
          ...wire,
          route_points: cleanedPoints,
          points: buildCablePointList(nextFullRoute, wire.points),
          routeMode: nextRouteMode,
          routingMode: nextRouteMode,
        });
      }
      return wire;
    });

    if (!found) {
      nextWires.push(buildWireRecordFromVisual(wireId, {
        route_points: cleanedPoints,
        points: buildCablePointList(nextFullRoute),
        routeMode: nextRouteMode,
        routingMode: nextRouteMode,
      }));
    }

    if (wireRouteMetaRef.current[wireId]) {
      wireRouteMetaRef.current[wireId] = {
        ...wireRouteMetaRef.current[wireId],
        routePoints: nextFullRoute.length >= 2 ? nextFullRoute : wireRouteMetaRef.current[wireId].routePoints,
      };
    }
    setWires(nextWires);
    if (options.persist !== false) saveLayoutToDb(rails, nextWires, infrastructure, options);
  };

  const materializeWireManualRoute = (wireId, options = {}) => {
    const routePoints = getCurrentVisualWireRoute(wireId);
    if (routePoints.length < 2) return;

    let editableBends = routePoints.slice(1, -1);
    if (!editableBends.length) {
      const midpoint = getRouteMidpoint(routePoints);
      editableBends = midpoint ? [midpoint] : [];
    }

    setWireRoutePoints(wireId, editableBends, options);
    setSelectedWireId(wireId);
    setActiveTab("wiring");
  };

  const updateWireRoutePoint = (wireId, routeIndex, point, options = {}) => {
    if (!wireId || !point) return;
    let wire = wires.find((item) => item.id === wireId);
    if (!wire) {
      if (
        String(wireId).includes("main")
        || String(wireId).includes("tie")
        || String(wireId).includes("-ground-")
        || String(wireId).includes("-neutral-")
        || wirePathsRef.current[wireId]
        || wireRouteMetaRef.current[wireId]
      ) {
        wire = buildWireRecordFromVisual(wireId);
      } else {
          return;
      }
    }
    if (isCableLocked(wire)) return;

    const currentPoints = getWireRouteBends(wire);
    const nextPoints = currentPoints.length ? [...currentPoints] : [point];
    nextPoints[routeIndex] = {
      x: Math.round(point.x),
      y: Math.round(point.y),
    };
    setWireRoutePoints(wireId, nextPoints, options);
  };

  const updateWireLabelMeta = (wireId, metaUpdates, options = {}) => {
    if (!wireId) return;
    let found = false;
    const nextWires = wires.map((w) => {
      if (w.id === wireId) {
        found = true;
        const nextMeta = {
          ...(w.labelMeta || {}),
          ...metaUpdates,
          ...(Object.prototype.hasOwnProperty.call(metaUpdates, "text") ? { hidden: false } : {}),
        };
        const nextWire = { ...w, labelMeta: nextMeta };
        if (Object.prototype.hasOwnProperty.call(metaUpdates, "x") || Object.prototype.hasOwnProperty.call(metaUpdates, "y")) {
          nextWire.labelPosition = {
            x: Number(nextMeta.x ?? w.labelPosition?.x ?? 0),
            y: Number(nextMeta.y ?? w.labelPosition?.y ?? 0),
          };
        }
        return nextWire;
      }
      return w;
    });
    if (!found) {
      const nextMeta = {
        ...metaUpdates,
        ...(Object.prototype.hasOwnProperty.call(metaUpdates, "text") ? { hidden: false } : {}),
      };
      const nextWire = buildWireRecordFromVisual(wireId, {
        labelMeta: nextMeta,
        labelPosition: Object.prototype.hasOwnProperty.call(metaUpdates, "x") || Object.prototype.hasOwnProperty.call(metaUpdates, "y")
          ? { x: Number(nextMeta.x || 0), y: Number(nextMeta.y || 0) }
          : undefined,
      });
      nextWires.push(nextWire);
    }
    setWires(nextWires);
    if (options.persist !== false) saveLayoutToDb(rails, nextWires, infrastructure, options);
  };

  const normalizeInfrastructureItem = (infraId, item = {}) => {
    if (isNeutralBusId(infraId)) {
      const width = clampNumber(item.width, 120, 650, NEUTRAL_BUS.width);
      const height = clampNumber(item.height, 10, 36, NEUTRAL_BUS.height);
      const pinCount = clampNumber(item.pinCount, 4, 32, NEUTRAL_BUS.pinCount);
      const rawX = Number(item.x);
      const rawY = Number(item.y);
      return {
        ...item,
        type: item.type || "neutral-bus",
        width,
        height,
        pinCount,
        material: item.material || "brass",
        holderColor: item.holderColor || "#0284c7",
        metalColor: item.metalColor || null,
        hidden: !!item.hidden,
        label: item.label ?? "N",
        color: item.color || "#0369a1",
        fontSize: Number(item.fontSize) || 9.5,
        x: Math.max(20, Math.min(PANEL_W - width - 20, Number.isFinite(rawX) ? rawX : NEUTRAL_BUS.x)),
        y: Math.max(20, Math.min(panelHeight - 44, Number.isFinite(rawY) ? rawY : NEUTRAL_BUS.y)),
      };
    }

    if (isGroundBusId(infraId)) {
      const width = clampNumber(item.width, 140, 700, GROUND_BUS.width);
      const height = clampNumber(item.height, 10, 36, 15);
      const pinCount = clampNumber(item.pinCount, 4, 32, GROUND_BUS.pinCount);
      const rawX = Number(item.x ?? item.busX);
      const rawY = Number(item.y);
      return {
        ...item,
        type: item.type || "ground-bus",
        width,
        height,
        pinCount,
        material: item.material || "brass",
        holderColor: item.holderColor || "#15803d",
        metalColor: item.metalColor || null,
        hidden: !!item.hidden,
        label: item.label ?? "BARRAMENTO DE PROTEÇÃO TERRA (PE)",
        color: item.color || "#15803d",
        fontSize: Number(item.fontSize) || 8.5,
        x: Math.max(20, Math.min(PANEL_W - width - 20, Number.isFinite(rawX) ? rawX : GROUND_BUS.x)),
        y: Math.max(20, Math.min(panelHeight - 44, Number.isFinite(rawY) ? rawY : (panelHeight - 68))),
      };
    }

    if (isInputBusId(infraId)) {
      const width = clampNumber(item.width, 120, 450, THREE_PHASE_OUTPUT.width);
      const height = clampNumber(item.height, 28, 70, THREE_PHASE_OUTPUT.height);
      const rawX = Number(item.x);
      const rawY = Number(item.y);
      return {
        ...item,
        type: "input-bus",
        width,
        height,
        supplyType: item.supplyType || "trifasico",
        color: item.color || "#f8fafc",
        label: item.label ?? "ENTRADA",
        hidden: !!item.hidden,
        x: Math.max(20, Math.min(PANEL_W - width - 20, Number.isFinite(rawX) ? rawX : THREE_PHASE_OUTPUT.x)),
        y: Math.max(20, Math.min(panelHeight - 44, Number.isFinite(rawY) ? rawY : THREE_PHASE_OUTPUT.y)),
      };
    }

    if (isCombBusbarId(infraId)) {
      const rawX = Number(item.x);
      const rawY = Number(item.y);
      const rawWidth = Number(item.width);
      const rawHeight = Number(item.height);
      const rawToothHeight = Number(item.toothHeight);
      const rawToothGap = Number(item.toothGap);
      const rawRotation = Number(item.rotation);
      const nextItem = {
        ...item,
        type: "comb-busbar",
        color: item.color || COLORS.yellowComb,
        conductorColor: item.conductorColor || "#ca8a04",
        strokeColor: item.strokeColor || "#ca8a04",
        height: clampNumber(rawHeight, 4, 18, 8),
        toothHeight: clampNumber(rawToothHeight, 4, 22, 10),
        toothGap: clampNumber(rawToothGap, 8, 60, MOD),
        rotation: Number.isFinite(rawRotation) ? rawRotation : 0,
      };
      if (Number.isFinite(rawWidth)) {
        nextItem.width = clampNumber(rawWidth, 18, PANEL_W - 40, 120);
      }
      if (Number.isFinite(rawX)) {
        const width = Number(nextItem.width) || 120;
        nextItem.x = clampNumber(rawX, 20, PANEL_W - width - 20, 160);
      }
      if (Number.isFinite(rawY)) {
        nextItem.y = clampNumber(rawY, 20, panelHeight - 44, 140);
      }
      return nextItem;
    }

    return item;
  };

  const updateInfrastructure = (infraId, updates = {}, options = {}) => {
    if (!infraId) return;
    let found = false;
    const nextInfrastructure = infrastructure.map((item) => {
      if (item.id !== infraId) return item;
      found = true;
      return normalizeInfrastructureItem(infraId, { ...item, ...updates });
    });

    if (!found) {
      nextInfrastructure.push(normalizeInfrastructureItem(infraId, { id: infraId, ...updates }));
    }

    setInfrastructure(nextInfrastructure);
    if (options.persist !== false) saveLayoutToDb(rails, wires, nextInfrastructure);
  };

  const selectInfrastructure = (infraId) => {
    if (!infraId) return;
    setSelectedInfrastructureId(infraId);
    setSelectedComponentId("");
    setSelectedWireId("");
    setSelectedTextWireId("");
    setSelectedAnnotationId("");
    setSelectedRoutePoint(null);
    setWireMoveMode("");
    setWiringMode(false);
    setWiringStart("");
    setActiveTab("infra");
  };

  const resetInfrastructureItem = (infraId) => {
    if (!infraId) return;
    const nextInfrastructure = infrastructure.filter((item) => item.id !== infraId);
    setInfrastructure(nextInfrastructure);
    saveLayoutToDb(rails, wires, nextInfrastructure);
    if (isFreeCombBusbarId(infraId) || isThreePhaseBusbarId(infraId) || isFreeDinRailId(infraId) || isFreeNeutralBusId(infraId) || isFreeGroundBusId(infraId)) {
      setSelectedInfrastructureId("");
      return;
    }
    setSelectedInfrastructureId(infraId);
  };

  const addThreePhaseBusbar = () => {
    const busbarId = makeThreePhaseBusbarId();
    const nextItem = normalizeInfrastructureItem(busbarId, {
      id: busbarId,
      type: "three-phase-busbar",
      label: "BARRAMENTO TRIFÁSICO",
      x: Math.round(PANEL_W / 2 - 20),
      y: Math.round(200),
      width: 40,
      height: 300,
      rotation: 0,
      color: "#b87333",
      labelColor: "#0f172a",
      free: true,
    });
    const nextInfrastructure = [...infrastructure, nextItem];
    setInfrastructure(nextInfrastructure);
    saveLayoutToDb(rails, wires, nextInfrastructure);
    selectInfrastructure(busbarId);
  };

  const addFreeDinRail = () => {
    const railId = makeFreeDinRailId();
    const nextItem = normalizeInfrastructureItem(railId, {
      id: railId,
      type: "free-din-rail",
      label: "TRILHO DIN LIVRE",
      x: Math.round(PANEL_W / 2 - 90),
      y: Math.round(200),
      width: 180,
      height: 24,
      rotation: 0,
      free: true,
    });
    const nextInfrastructure = [...infrastructure, nextItem];
    setInfrastructure(nextInfrastructure);
    saveLayoutToDb(rails, wires, nextInfrastructure);
    selectInfrastructure(railId);
  };

  const addFreeCombBusbar = () => {
    const busbarId = makeFreeCombBusbarId();
    const nextItem = normalizeInfrastructureItem(busbarId, {
      id: busbarId,
      type: "comb-busbar",
      label: "",
      x: Math.round(PANEL_W / 2 - 90),
      y: Math.round(190 + Math.max(0, rails.length - 1) * 120),
      width: 180,
      height: 8,
      toothHeight: 10,
      toothGap: MOD,
      toothOffset: Math.max(4, Math.round(MOD / 2 - COMB_TOOTH_WIDTH / 2 - 4)),
      color: COLORS.yellowComb,
      conductorColor: "#ca8a04",
      strokeColor: "#ca8a04",
      labelColor: "#854d0e",
      free: true,
    });
    const nextInfrastructure = [...infrastructure, nextItem];
    setInfrastructure(nextInfrastructure);
    saveLayoutToDb(rails, wires, nextInfrastructure);
    selectInfrastructure(busbarId);
  };

  const getComponentBusbarInfo = (component, rail, railIndex) => {
    if (!component || !rail || !["breaker", "dr", "dps"].includes(component.type)) {
      return { supported: false, hasBusbar: true };
    }
    let curX = 160;
    let compX = 160;
    let compWidth = (Number(component.poles) || 1) * MOD;
    for (const item of rail.components || []) {
      const w = item.type === "spacer"
        ? (Number(item.poles) || 1) * (MOD + 2) - 2
        : (Number(item.poles) || 1) * MOD;
      if (item.id === component.id) {
        compX = curX;
        compWidth = w;
        break;
      }
      curX += w + 2;
    }
    const railY = 190 + railIndex * 240;
    const compY = railY - 45;

    // 1. Verifica barramentos automáticos do grupo
    const groups = getCombBusbarGroups(rail);
    let deletedGroupCombId = null;
    for (let gIdx = 0; gIdx < groups.length; gIdx++) {
      const group = groups[gIdx];
      if (group.some((gItem) => gItem.c.id === component.id)) {
        const combId = makeCombBusbarId(rail.id, gIdx);
        const combSettings = infrastructure.find((item) => item.id === combId) || {};
        if (!combSettings.deleted && !combSettings.hidden) {
          return { supported: true, hasBusbar: true, compX, compWidth, compY };
        }
        deletedGroupCombId = combId;
      }
    }

    // 2. Verifica barramentos pentes livres já posicionados sobre o componente
    const hasFreeComb = infrastructure.some((item) => {
      if (!isFreeCombBusbarId(item?.id) || item.deleted || item.hidden) return false;
      if (item.targetComponentId && item.targetComponentId === component.id) return true;
      const bx = Number(item.x);
      const by = Number(item.y);
      const bw = clampNumber(Number(item.width), 18, PANEL_W - 40, 180);
      if (!Number.isFinite(bx) || !Number.isFinite(by)) return false;
      const overlapsX = bx <= compX + compWidth - 6 && bx + bw >= compX + 6;
      const nearTopOrBottom = Math.abs(by - (compY - 4)) <= 24 || Math.abs(by - (compY + BRK_H - 32)) <= 24;
      return overlapsX && nearTopOrBottom;
    });

    return {
      supported: true,
      hasBusbar: hasFreeComb,
      compX,
      compWidth,
      compY,
      deletedGroupCombId,
    };
  };

  const handleAddBusbarToComponent = (componentId) => {
    if (!requireEditAccess("Adicionar barramento ao dispositivo")) return;
    const sel = getSelectedComponent();
    if (!sel || sel.component?.id !== componentId) return;
    const { component, rail, railIndex } = sel;
    const info = getComponentBusbarInfo(component, rail, railIndex);
    if (!info.supported || info.hasBusbar) return;

    pushLayoutHistory(makeLayoutSnapshot());

    if (info.deletedGroupCombId) {
      updateInfrastructure(info.deletedGroupCombId, { deleted: false, hidden: false }, { persist: true });
      toast({
        title: "Barramento adicionado",
        description: `Barramento pente restaurado em ${getComponentDisplayLabel(component)}.`,
      });
      return;
    }

    const busbarId = makeFreeCombBusbarId();
    const width = Math.max(18, Math.round(info.compWidth - 8));
    const nextItem = normalizeInfrastructureItem(busbarId, {
      id: busbarId,
      type: "comb-busbar",
      label: "",
      x: Math.round(info.compX + 4),
      y: Math.round(info.compY - 4),
      width,
      height: 8,
      toothHeight: 10,
      toothGap: MOD,
      toothOffset: Math.max(4, Math.round(MOD / 2 - COMB_TOOTH_WIDTH / 2 - 4)),
      color: COLORS.yellowComb,
      conductorColor: "#ca8a04",
      strokeColor: "#ca8a04",
      labelColor: "#854d0e",
      free: true,
      targetComponentId: component.id,
    });
    const nextInfrastructure = [...infrastructure, nextItem];
    setInfrastructure(nextInfrastructure);
    saveLayoutToDb(rails, wires, nextInfrastructure);
    toast({
      title: "Barramento adicionado",
      description: `Barramento pente posicionado em ${getComponentDisplayLabel(component)}.`,
    });
  };

  const addFreeNeutralBusbar = () => {
    const busbarId = makeFreeNeutralBusId();
    const nextItem = normalizeInfrastructureItem(busbarId, {
      id: busbarId,
      type: "free-neutral-bus",
      label: "N (IDR)",
      x: Math.round(PANEL_W / 2 - 110),
      y: 110,
      width: 220,
      height: 18,
      pinCount: 8,
      material: "brass",
      holderColor: "#0284c7",
      color: "#0369a1",
      free: true,
    });
    const nextInfrastructure = [...infrastructure, nextItem];
    setInfrastructure(nextInfrastructure);
    saveLayoutToDb(rails, wires, nextInfrastructure);
    selectInfrastructure(busbarId);
    toast({
      title: "Barramento de Neutro Adicionado",
      description: "Novo barramento de neutro livre criado. Posicione e configure no painel.",
    });
  };

  const addFreeGroundBusbar = () => {
    const busbarId = makeFreeGroundBusId();
    const nextItem = normalizeInfrastructureItem(busbarId, {
      id: busbarId,
      type: "free-ground-bus",
      label: "PE (AUX)",
      x: Math.round(PANEL_W / 2 - 110),
      y: Math.max(150, panelHeight - 110),
      width: 220,
      height: 15,
      pinCount: 8,
      material: "brass",
      holderColor: "#15803d",
      color: "#15803d",
      free: true,
    });
    const nextInfrastructure = [...infrastructure, nextItem];
    setInfrastructure(nextInfrastructure);
    saveLayoutToDb(rails, wires, nextInfrastructure);
    selectInfrastructure(busbarId);
    toast({
      title: "Barramento de Terra Adicionado",
      description: "Novo barramento de terra livre criado. Posicione e configure no painel.",
    });
  };

  const handleDeleteInfrastructure = (infraId = selectedInfrastructureId) => {
    const targetId = String(infraId || selectedInfrastructureId || "");
    if (!targetId) return false;

    if (["neutral-bus", "ground-bus", "three-phase-output", "input-bus"].includes(targetId)) {
      updateInfrastructure(targetId, { hidden: true });
      setSelectedInfrastructureId("");
      if (activeTab === "infra") setActiveTab("settings");
      toast({
        title: "Barramento ocultado",
        description: "O barramento foi ocultado. Você pode reativá-lo na aba Estrutura.",
      });
      return true;
    }

    let nextInfrastructure = infrastructure.filter((item) => String(item.id) !== targetId);

    // Se for um barramento pente automático (comb-bus:...), marca explicitamente como deleted
    // para que a função renderCombBusbars saiba que ele foi removido pelo usuário
    if (targetId.startsWith(`${COMB_BUSBAR_PREFIX}:`)) {
      nextInfrastructure.push({
        id: targetId,
        type: "comb-busbar",
        deleted: true,
      });
    }

    setInfrastructure(nextInfrastructure);
    saveLayoutToDb(rails, wires, nextInfrastructure);
    setSelectedInfrastructureId("");
    if (activeTab === "infra") {
      setActiveTab("settings");
    }
    toast({
      title: "Item removido",
      description: "O barramento foi removido com sucesso.",
    });
    return true;
  };

  const deleteSelectedElement = () => {
    if (selectedComponentIds.length > 0 || selectedWireIds.length > 0) {
      handleBatchDelete();
      return true;
    }

    if (selectedTextWireId) {
      updateWireLabelMeta(selectedTextWireId, { hidden: true, text: "" });
      setSelectedTextWireId("");
      return true;
    }

    if (selectedAnnotationId) {
      const nextInfrastructure = infrastructure.filter((item) => item.id !== selectedAnnotationId);
      setInfrastructure(nextInfrastructure);
      saveLayoutToDb(rails, wires, nextInfrastructure);
      setSelectedAnnotationId("");
      return true;
    }

    const routePointToDelete = wireRoutePointDrag || selectedRoutePoint;
    if (routePointToDelete?.wireId && Number.isInteger(routePointToDelete.index)) {
      const routeWire = getEditableWire(routePointToDelete.wireId);
      if (isCableLocked(routeWire)) return true;
      const nextBends = getWireRouteBends(routeWire).filter((_, index) => index !== routePointToDelete.index);
      setWireRoutePoints(routePointToDelete.wireId, nextBends);
      setWireRoutePointDrag(null);
      setSelectedRoutePoint(null);
      return true;
    }

    if (selectedWireId) {
      if (isCableLocked(getEditableWire(selectedWireId))) return true;
      const nextWires = wires.filter((wire) => wire.id !== selectedWireId);
      nextWires.push({ id: selectedWireId, deleted: true });
      updateWires(nextWires);
      clearWireSelection();
      return true;
    }

    if (selectedComponentId) {
      return handleDeleteComponent(selectedComponentId);
    }

    if (selectedInfrastructureId) {
      return handleDeleteInfrastructure(selectedInfrastructureId);
    }

    return false;
  };

  useEffect(() => {
    const handleEditorKeyDown = (event) => {
      if (isTypingTarget(event.target)) return;

      const key = String(event.key || "");
      const lowerKey = key.toLowerCase();

      if ((event.metaKey || event.ctrlKey) && (lowerKey === "z" || lowerKey === "y")) {
        const handled = lowerKey === "y" || event.shiftKey ? redoLayout() : undoLayout();
        if (!handled) return;
        event.preventDefault();
        event.stopPropagation();
        return;
      }

      if (key === "Escape") {
        clearMultiSelection();
        setMarqueeSelection(null);
        setSelectedComponentId("");
        clearWireSelection({ exitWiringMode: true });
        setWiringMode(false);
        setWiringStart("");
        return;
      }

            const isPlainXDelete = lowerKey === "x" && !event.metaKey && !event.ctrlKey && !event.altKey;
      if (key === "Delete" || key === "Backspace" || isPlainXDelete) {
        const handled = deleteSelectedElement();
        if (!handled) return;
        event.preventDefault();
        event.stopPropagation();
        return;
      }

      if (selectedComponentId && !isTypingTarget(event.target)) {
        if (key === "ArrowLeft") {
          event.preventDefault();
          event.stopPropagation();
          handleMoveComponent("left");
          return;
        }
        if (key === "ArrowRight") {
          event.preventDefault();
          event.stopPropagation();
          handleMoveComponent("right");
          return;
        }
        if (key === "ArrowUp") {
          event.preventDefault();
          event.stopPropagation();
          const sel = getSelectedComponent();
          if (sel) {
            const currentIdx = rails.findIndex((r) => r.id === sel.railId);
            if (currentIdx > 0) {
              handleMoveToRail(rails[currentIdx - 1].id, sel.component.id);
            }
          }
          return;
        }
        if (key === "ArrowDown") {
          event.preventDefault();
          event.stopPropagation();
          const sel = getSelectedComponent();
          if (sel) {
            const currentIdx = rails.findIndex((r) => r.id === sel.railId);
            if (currentIdx >= 0 && currentIdx < rails.length - 1) {
              handleMoveToRail(rails[currentIdx + 1].id, sel.component.id);
            }
          }
          return;
        }
      }

      if (key !== "Escape") return;

      const hasActiveEdit = wiringMode
        || wiringStart
        || selectedWireId
        || selectedTextWireId
        || selectedComponentId
        || selectedInfrastructureId
        || selectedAnnotationId
        || wireMoveMode
        || wireEndpointDrag
        || wireRoutePointDrag
        || wireSegmentDrag
        || infraResizeDrag
        || componentDrag
        || textDrag
        || rotationDrag
        || legendDrag;

      if (!hasActiveEdit) return;
      event.preventDefault();
      event.stopPropagation();

      if (textDrag?.annotationId) {
        updateInfrastructure(textDrag.annotationId, {}, { persist: true });
        commitEditHistory(`annotation:${textDrag.annotationId}`);
      } else if (textDrag?.infraId) {
        updateInfrastructure(textDrag.infraId, {}, { persist: true });
        commitEditHistory(`infra:${textDrag.infraId}`);
      } else if (textDrag?.wireId) {
        updateWireLabelMeta(textDrag.wireId, {}, { persist: true });
        commitEditHistory(`wire-label:${textDrag.wireId}`);
      } else if (wireRoutePointDrag) {
        saveLayoutToDb(rails, wires);
        commitEditHistory(`wire-route:${wireRoutePointDrag.wireId}`);
      } else if (wireSegmentDrag) {
        saveLayoutToDb(rails, wires);
        commitEditHistory(`wire-route:${wireSegmentDrag.wireId}`);
      } else if (infraResizeDrag) {
        updateInfrastructure(infraResizeDrag.infraId, {}, { persist: true });
        commitEditHistory(`infra:${infraResizeDrag.infraId}`);
      } else if (rotationDrag) {
        updateInfrastructure(rotationDrag.infraId, {}, { persist: true });
        commitEditHistory(rotationDrag.historyKey || `infra:${rotationDrag.infraId}`);
      }

      setWireSegmentDrag(null);
      setInfraResizeDrag(null);
      setRotationDrag(null);
      clearWireSelection();
      setSelectedComponentId("");
    };

    window.addEventListener("keydown", handleEditorKeyDown, true);
    return () => window.removeEventListener("keydown", handleEditorKeyDown, true);
  }, [
    clearWireSelection,
    componentDrag,
    infraResizeDrag,
    legendDrag,
    rails,
    rotationDrag,
    selectedAnnotationId,
    selectedComponentId,
    selectedInfrastructureId,
    selectedRoutePoint,
    selectedTextWireId,
    selectedWireId,
    textDrag,
    updateInfrastructure,
    updateWireLabelMeta,
    wireEndpointDrag,
    wireMoveMode,
    wireRoutePointDrag,
    wireSegmentDrag,
    wires,
    wiringMode,
    wiringStart,
  ]);

  const handleCreateAnnotation = (presetKey = annotationPreset) => {
    const preset = ANNOTATION_PRESETS[presetKey] || ANNOTATION_PRESETS.observacao;
    const text = String(newAnnotationText || preset.text).trim();
    if (!text) return;

    const annotation = {
      id: `annotation_${Date.now()}`,
      type: "annotation",
      text,
      label: preset.label,
      x: Math.min(PANEL_W - 260, 120 + textAnnotations.length * 18),
      y: Math.min(panelHeight - 160, 112 + textAnnotations.length * 22),
      color: preset.color,
      background: preset.background,
      borderColor: preset.borderColor,
      fontSize: preset.fontSize,
      fontWeight: preset.fontWeight,
      width: preset.width,
      rotation: 0,
      align: "start",
      showBox: true,
    };
    const nextInfrastructure = [...infrastructure, annotation];
    setInfrastructure(nextInfrastructure);
    saveLayoutToDb(rails, wires, nextInfrastructure);
    setSelectedAnnotationId(annotation.id);
    setSelectedTextWireId("");
    setSelectedInfrastructureId("");
    setActiveTab("text");
  };

  const handleDeleteAnnotation = (annotationId) => {
    if (!annotationId) return;
    const nextInfrastructure = infrastructure.filter((item) => item.id !== annotationId);
    setInfrastructure(nextInfrastructure);
    saveLayoutToDb(rails, wires, nextInfrastructure);
    setSelectedAnnotationId("");
  };

  const startWireRoutePointDrag = (event, wireId, routeIndex, initialPoint, isVirtual) => {
    if (!requireEditAccess("Ajustar rota de cabo")) return;
    if (marqueeMode) {
      startMarqueeFromEvent(event);
      return;
    }
    if (!wireId) return;
    const wire = getEditableWire(wireId);
    if (isCableLocked(wire)) return;
    event.stopPropagation();
    event.preventDefault();
    if (event.button === 2 && !isVirtual) {
      const nextBends = getWireRouteBends(wire).filter((_, index) => index !== routeIndex);
      setWireRoutePoints(wireId, nextBends);
      setSelectedRoutePoint(null);
      return;
    }
    svgRef.current?.setPointerCapture?.(event.pointerId);
    captureEditHistoryStart(`wire-route:${wireId}`);
    setSelectedWireId(wireId);
    setSelectedComponentId("");
    setActiveTab("wiring");
    setWiringMode(false);
    setWireMoveMode("");
    setWireEndpointDrag(null);
    setHoveredPinId("");

    if (isVirtual && initialPoint) {
      const basePoints = wirePathsRef.current[wireId] || wireRouteMetaRef.current[wireId]?.routePoints || [];
      const bends = getWireRouteBends(wire).length
        ? getWireRouteBends(wire)
        : basePoints.length > 2
          ? basePoints.slice(1, -1)
          : [];
      const nextBends = [...bends];
      nextBends.splice(routeIndex, 0, initialPoint);
      setWireRoutePoints(wireId, nextBends, { persist: false });
    } else if (!getWireRouteBends(wire).length && initialPoint) {
      setWireRoutePoints(wireId, [initialPoint], { persist: false });
    }
    const startPoint = initialPoint ? { x: Math.round(initialPoint.x), y: Math.round(initialPoint.y) } : null;
    setWireRoutePointDrag({ wireId, index: routeIndex, startPoint });
    setSelectedRoutePoint({ wireId, index: routeIndex });
  };

  const startWireSegmentDrag = (event, wireId, segmentIndex, routePoints = []) => {
    if (!requireEditAccess("Mover segmento de cabo")) return;
    if (marqueeMode) {
      startMarqueeFromEvent(event);
      return;
    }
    if (!wireId || segmentIndex < 0) return;
    const wire = getEditableWire(wireId);
    if (isCableLocked(wire)) return;
    const startPoints = cleanRoutePoints(routePoints);
    if (startPoints.length < 2 || segmentIndex >= startPoints.length - 1) return;
    const startPoint = getSvgCursorPoint(event);
    if (!startPoint) return;

    event.stopPropagation();
    event.preventDefault();
    svgRef.current?.setPointerCapture?.(event.pointerId);
    captureEditHistoryStart(`wire-route:${wireId}`);
    selectEditableWire(wireId);
    setWireRoutePointDrag(null);
    setSelectedRoutePoint(null);
    setWireSegmentDrag({
      wireId,
      segmentIndex,
      startPoint: { x: startPoint.x, y: startPoint.y },
      startPoints,
    });
  };

  const updateWireSegmentDrag = (dragState, point, options = {}) => {
    if (!dragState?.wireId || !point) return;
    const startPoints = cleanRoutePoints(dragState.startPoints || []);
    const segmentIndex = Number(dragState.segmentIndex);
    if (startPoints.length < 2 || segmentIndex < 0 || segmentIndex >= startPoints.length - 1) return;

    const start = startPoints[segmentIndex];
    const end = startPoints[segmentIndex + 1];
    const dx = point.x - dragState.startPoint.x;
    const dy = point.y - dragState.startPoint.y;
    const segmentDx = end.x - start.x;
    const segmentDy = end.y - start.y;
    const moveVertical = Math.abs(segmentDy) >= Math.abs(segmentDx);
    const nextPoints = startPoints.map((item) => ({ ...item }));

    if (moveVertical) {
      const nextX = Math.round(start.x + dx);
      if (segmentIndex > 0) {
        nextPoints[segmentIndex].x = nextX;
      } else {
        nextPoints.splice(1, 0, { x: nextX, y: start.y });
      }

      const adjustedEndIndex = segmentIndex === 0 ? segmentIndex + 2 : segmentIndex + 1;
      if (adjustedEndIndex < nextPoints.length - 1) {
        nextPoints[adjustedEndIndex].x = nextX;
      } else {
        nextPoints.splice(nextPoints.length - 1, 0, { x: nextX, y: end.y });
      }
    } else {
      const nextY = Math.round(start.y + dy);
      if (segmentIndex > 0) {
        nextPoints[segmentIndex].y = nextY;
      } else {
        nextPoints.splice(1, 0, { x: start.x, y: nextY });
      }

      const adjustedEndIndex = segmentIndex === 0 ? segmentIndex + 2 : segmentIndex + 1;
      if (adjustedEndIndex < nextPoints.length - 1) {
        nextPoints[adjustedEndIndex].y = nextY;
      } else {
        nextPoints.splice(nextPoints.length - 1, 0, { x: end.x, y: nextY });
      }
    }

    setWireRoutePoints(dragState.wireId, nextPoints.slice(1, -1), {
      persist: options.persist,
      routeMode: "manual",
    });
  };

  const startInfraTextDrag = (event, infraId, defaultX, defaultY) => {
    if (!requireEditAccess("Mover barramento ou acessório")) return;
    if (!infraId) return;
    if (wiringMode || wireMoveMode) return;
    event.stopPropagation();
    event.preventDefault();
    svgRef.current?.setPointerCapture?.(event.pointerId);
    captureEditHistoryStart(`infra:${infraId}`);
    selectInfrastructure(infraId);
    const pt = getSvgCursorPoint(event);
    if (!pt) return;
    const item = infrastructure.find(i => i.id === infraId) || {};
    const startX = item.x ?? defaultX ?? pt.x;
    const startY = item.y ?? defaultY ?? pt.y;
    setTextDrag({ infraId, offsetX: pt.x - startX, offsetY: pt.y - startY });
  };

  const startInfrastructureResizeDrag = (event, infraId, edge, startItem = {}) => {
    if (!requireEditAccess("Redimensionar componente do quadro")) return;
    if (!infraId || !edge) return;
    if (marqueeMode) {
      startMarqueeFromEvent(event);
      return;
    }
    if (wiringMode || wireMoveMode) return;
    event.stopPropagation();
    event.preventDefault();
    const pt = getSvgCursorPoint(event);
    if (!pt) return;
    svgRef.current?.setPointerCapture?.(event.pointerId);
    captureEditHistoryStart(`infra:${infraId}`);
    selectInfrastructure(infraId);
    setTextDrag(null);
    setInfraResizeDrag({
      infraId,
      edge,
      startPoint: { x: pt.x, y: pt.y },
      startItem,
    });
  };

  const updateInfrastructureResizeDrag = (dragState, point, options = {}) => {
    if (!dragState?.infraId || !point) return;
    const startItem = dragState.startItem || {};
    const startX = Number(startItem.x) || 0;
    const startWidth = Math.max(18, Number(startItem.width) || 120);
    const dx = point.x - dragState.startPoint.x;
    const maxWidth = PANEL_W - 40;
    let nextX = startX;
    let nextWidth = startWidth;

    if (dragState.edge === "left") {
      const rawWidth = startWidth - dx;
      nextWidth = clampNumber(rawWidth, 18, maxWidth, startWidth);
      nextX = startX + (startWidth - nextWidth);
    } else {
      nextWidth = clampNumber(startWidth + dx, 18, maxWidth, startWidth);
    }

    if (isCombBusbarId(dragState.infraId)) {
      const item = infrastructure.find((i) => i.id === dragState.infraId) || startItem;
      const toothGap = clampNumber(Number(item.toothGap), 8, 60, MOD);
      const itemY = Number(item.y);
      const snappedSegment = getMatchedCombSegment(nextX, itemY);
      const poleStep = Math.max(18, Math.round(toothGap));
      const minW = Math.max(18, poleStep - 8);
      const maxAllowedWidth = snappedSegment
        ? Math.max(minW, Math.round(snappedSegment.endX - 4 - nextX))
        : maxWidth;

      const polesCount = Math.max(1, Math.round((nextWidth + 8) / poleStep));
      const poleAlignedWidth = Math.min(maxAllowedWidth, Math.max(minW, polesCount * poleStep - 8));
      if (dragState.edge === "left") {
        const rightEdge = startX + startWidth;
        nextWidth = Math.min(poleAlignedWidth, Math.max(minW, rightEdge - 20));
        nextX = rightEdge - nextWidth;
      } else {
        nextWidth = poleAlignedWidth;
      }
      updateInfrastructure(dragState.infraId, {
        x: Math.round(nextX),
        width: Math.round(nextWidth),
        manuallyResized: true,
      }, options);
      return;
    }

    updateInfrastructure(dragState.infraId, {
      x: Math.round(nextX),
      width: Math.round(nextWidth),
    }, options);
  };

  const startTextDrag = (event, wireId, defaultX, defaultY) => {
    if (!wireId) return;
    event.stopPropagation();
    event.preventDefault();
    svgRef.current?.setPointerCapture?.(event.pointerId);
    captureEditHistoryStart(`wire-label:${wireId}`);
    setSelectedTextWireId(wireId);
    setSelectedAnnotationId("");
    setSelectedWireId("");
    setSelectedComponentId("");
    setSelectedInfrastructureId("");
    setSelectedRoutePoint(null);
    setActiveTab("text");
    const pt = getSvgCursorPoint(event);
    if (!pt) return;
    const wire = wires.find(w => w.id === wireId) || {};
    const meta = wire.labelMeta || {};
    const startX = meta.x ?? wire.labelPosition?.x ?? defaultX ?? pt.x;
    const startY = meta.y ?? wire.labelPosition?.y ?? defaultY ?? pt.y;
    setTextDrag({ wireId, offsetX: pt.x - startX, offsetY: pt.y - startY });
  };

  const startAnnotationDrag = (event, annotationId) => {
    if (!requireEditAccess("Mover texto do quadro")) return;
    if (marqueeMode) {
      startMarqueeFromEvent(event);
      return;
    }
    if (!annotationId) return;
    if (wiringMode || wireMoveMode) return;
    event.stopPropagation();
    event.preventDefault();
    svgRef.current?.setPointerCapture?.(event.pointerId);
    captureEditHistoryStart(`annotation:${annotationId}`);
    setSelectedAnnotationId(annotationId);
    setSelectedTextWireId("");
    setSelectedInfrastructureId("");
    setSelectedWireId("");
    setSelectedComponentId("");
    setSelectedRoutePoint(null);
    setActiveTab("text");
    const pt = getSvgCursorPoint(event);
    if (!pt) return;
    const annotation = infrastructure.find((item) => item.id === annotationId) || {};
    setTextDrag({
      annotationId,
      offsetX: pt.x - (annotation.x ?? pt.x),
      offsetY: pt.y - (annotation.y ?? pt.y),
    });
  };

  const startRotationDrag = (event, options = {}) => {
    if (!requireEditAccess("Rotacionar componente")) return;
    const { infraId, centerX, centerY, historyKey = `infra:${infraId}`, onSelect } = options;
    if (!infraId || !Number.isFinite(centerX) || !Number.isFinite(centerY)) return;
    if (wiringMode || wireMoveMode) return;
    event.stopPropagation();
    event.preventDefault();
    svgRef.current?.setPointerCapture?.(event.pointerId);
    captureEditHistoryStart(historyKey);
    onSelect?.();
    const point = getSvgCursorPoint(event);
    const dragState = { infraId, centerX, centerY, historyKey };
    setTextDrag(null);
    setRotationDrag(dragState);
    if (point) {
      updateInfrastructure(
        infraId,
        { rotation: getRotationFromPoint(point, { x: centerX, y: centerY }, event.shiftKey ? 15 : 1) },
        { persist: false }
      );
    }
  };

  const updateRotationDrag = (dragState, point, options = {}) => {
    if (!dragState?.infraId || !point) return;
    updateInfrastructure(
      dragState.infraId,
      {
        rotation: getRotationFromPoint(
          point,
          { x: dragState.centerX, y: dragState.centerY },
          options.snap || 1
        ),
      },
      { persist: options.persist }
    );
  };

  const addWireRoutePoint = (wireId) => {
    const wire = getEditableWire(wireId);
    if (!wire) return;
    if (isCableLocked(wire)) return;

    let basePoints = [];
    const descriptor = routedWires.find((item) => item.wire?.id === wireId);
    const visualRoute = wirePathsRef.current[wireId] || wireRouteMetaRef.current[wireId]?.routePoints;
    if (visualRoute?.length >= 2) {
      basePoints = visualRoute;
    } else if (descriptor) {
      basePoints = cleanRoutePoints([descriptor.p1, ...getWireRouteBends(wire), descriptor.p2]);
    } else {
      basePoints = wirePathsRef.current[wireId] || [];
    }

    if (basePoints.length < 2) return;

    let bends = getWireRouteBends(wire);
    if (bends.length === 0 && basePoints.length > 2) {
      // O usuário está tentando editar um fio automático.
      // Primeiro, convertemos as curvas matemáticas perfeitas em pontos de controle editáveis!
      bends = basePoints.slice(1, -1);
      setWireRoutePoints(wireId, bends);
      setSelectedWireId(wireId);
      setActiveTab("wiring");
      return; // Retornamos para que ele possa arrastar os cantos existentes antes de criar mais pontos.
    }

    // Achar o maior segmento para inserir o ponto no meio (evita zig-zag)
    let maxDist = -1;
    let insertIndex = 1;
    let midpoint = null;

    for (let i = 0; i < basePoints.length - 1; i++) {
      const p1 = basePoints[i];
      const p2 = basePoints[i + 1];
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      if (dist > maxDist) {
        maxDist = dist;
        insertIndex = i; // The new point will be after p1, so it corresponds to bends index i
        midpoint = { x: Math.round((p1.x + p2.x) / 2), y: Math.round((p1.y + p2.y) / 2) };
      }
    }

    if (!midpoint) return;
    
    const nextBends = [...bends];
    nextBends.splice(insertIndex, 0, midpoint);

    setWireRoutePoints(wireId, nextBends);
    setSelectedWireId(wireId);
    setActiveTab("wiring");
  };

  const clearWireRoutePoints = (wireId) => {
    setWireRoutePoints(wireId, [], { routeMode: "automatic" });
    setWireRoutePointDrag(null);
  };

  const setWireRoutingMode = (wireId, routeMode) => {
    const wire = getEditableWire(wireId);
    if (!wire || isCableLocked(wire)) return;
    if (routeMode === "automatic") {
      clearWireRoutePoints(wireId);
      return;
    }
    const bends = getWireRouteBends(wire);
    if (bends.length) {
      setWireRoutePoints(wireId, bends, { routeMode });
      return;
    }
    materializeWireManualRoute(wireId, { routeMode });
  };

  const removeLastWireRoutePoint = (wireId) => {
    const wire = getEditableWire(wireId);
    if (!wire || isCableLocked(wire)) return;
    const bends = getWireRouteBends(wire);
    setWireRoutePoints(wireId, bends.slice(0, -1));
    setSelectedRoutePoint(null);
  };

  const duplicateWireRoutePoint = (wireId) => {
    const wire = getEditableWire(wireId);
    if (!wire || isCableLocked(wire)) return;
    const bends = getWireRouteBends(wire);
    const baseRoute = getCurrentVisualWireRoute(wireId);
    const fallbackPoint = getRouteMidpoint(baseRoute);
    const index = selectedRoutePoint?.wireId === wireId && Number.isInteger(selectedRoutePoint.index)
      ? Math.max(0, Math.min(bends.length - 1, selectedRoutePoint.index))
      : bends.length - 1;
    const sourcePoint = bends[index] || fallbackPoint;
    if (!sourcePoint) return;
    const nextPoint = {
      x: snapWireGrid(sourcePoint.x + WIRE_GRID * 2),
      y: snapWireGrid(sourcePoint.y + WIRE_GRID * 2),
    };
    const nextBends = [...bends];
    nextBends.splice(Math.max(0, index + 1), 0, nextPoint);
    setWireRoutePoints(wireId, nextBends);
    setSelectedRoutePoint({ wireId, index: Math.max(0, index + 1) });
  };

  const reverseWireDirection = (wireId) => {
    const wire = getEditableWire(wireId);
    if (!wire || isCableLocked(wire)) return;
    const reversedBends = [...getWireRouteBends(wire)].reverse();
    const nextWires = wires.map((item) => (
      item.id === wireId
        ? buildWireRecordFromVisual(wireId, {
            ...item,
            source: item.target,
            target: item.source,
            sourcePortId: item.targetPortId || item.target,
            targetPortId: item.sourcePortId || item.source,
            sourceComponentId: item.targetComponentId || getCableComponentId(item.target),
            targetComponentId: item.sourceComponentId || getCableComponentId(item.source),
            route_points: reversedBends,
            routeMode: "manual",
            routingMode: "manual",
          })
        : item
    ));
    updateWires(nextWires);
  };

  const disconnectWireEndpoint = (wireId, endpoint) => {
    const wire = getEditableWire(wireId);
    if (!wire || isCableLocked(wire)) return;
    const route = getCurrentVisualWireRoute(wireId);
    const point = endpoint === "source" ? route[0] : route[route.length - 1];
    const pinId = loosePinFromPoint(point);
    if (!pinId) return;
    commitWireEndpointMove(wireId, endpoint, pinId);
  };

  const findComponentBoundsOnRails = (railsList, targetId) => {
    for (let railIndex = 0; railIndex < (railsList || []).length; railIndex++) {
      const rail = railsList[railIndex];
      const railY = 190 + railIndex * 240;
      const compY = railY - 45;
      let curX = 160;
      for (const item of rail.components || []) {
        const poles = Math.max(1, Number(item.poles) || 1);
        const itemW = item.type === "spacer" ? poles * (MOD + 2) - 2 : poles * MOD;
        if (item.id === targetId && item.type !== "spacer") {
          return { railIndex, compX: curX, compY, compWidth: itemW };
        }
        curX += itemW + 2;
      }
    }
    return null;
  };

  const relocateAttachedCombBusbars = (prevRails, nextRails, componentId, prevInfrastructure) => {
    const prevBounds = findComponentBoundsOnRails(prevRails, componentId);
    const nextBounds = findComponentBoundsOnRails(nextRails, componentId);
    if (!prevBounds || !nextBounds) {
      return { nextInfrastructure: prevInfrastructure, didMoveBusbar: false };
    }

    const dx = nextBounds.compX - prevBounds.compX;
    const dy = nextBounds.compY - prevBounds.compY;
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) {
      return { nextInfrastructure: prevInfrastructure, didMoveBusbar: false };
    }

    let didMoveBusbar = false;
    const nextInfrastructure = (prevInfrastructure || []).map((item) => {
      if (!isFreeCombBusbarId(item.id) || item.deleted || item.hidden) return item;
      const bx = Number(item.x) || 0;
      const by = Number(item.y) || 0;
      const bw = Math.max(24, Number(item.width) || 96);

      const isTarget = item.targetComponentId === componentId;
      const nearTop = Math.abs(by - (prevBounds.compY - 4)) <= 24;
      const nearBottom =
        Math.abs(by - (prevBounds.compY + BRK_H - 32)) <= 24 ||
        Math.abs(by - (prevBounds.compY + BRK_H - 4)) <= 24;
      const overlapsX =
        bx <= prevBounds.compX + prevBounds.compWidth - 6 &&
        bx + bw >= prevBounds.compX + 6;

      if (!isTarget && !((nearTop || nearBottom) && overlapsX)) {
        return item;
      }

      didMoveBusbar = true;
      return {
        ...item,
        x: Math.round(bx + dx),
        y: Math.round(by + dy),
      };
    });

    return { nextInfrastructure, didMoveBusbar };
  };

  const moveComponentToPoint = (componentId, point) => {
    if (!componentId || !point) return;
    let movedComponent = null;
    for (const rail of rails) {
      const found = (rail.components || []).find((c) => c.id === componentId && c.type !== "spacer");
      if (found) {
        movedComponent = found;
        break;
      }
    }

    if (!movedComponent || movedComponent.type === "spacer") return;

    const targetRailIndex = Math.max(0, Math.min(rails.length - 1, Math.round((point.y - 190) / 240)));
    const targetRail = rails[targetRailIndex];
    if (!targetRail) return;

    const movedWidth = Math.max(1, Number(movedComponent.poles) || 1);
    const rawSlot = Math.round((point.x - 160) / (MOD + 2)) + 1;
    const targetSlot = Math.max(1, Math.min(ROW_MAX - movedWidth + 1, rawSlot));

    const nextRails = rails.map((rail, index) => {
      const activeComponents = (rail.components || []).filter((c) => c.id !== componentId && c.type !== "spacer");
      if (index === targetRailIndex) {
        const updatedTargetComponents = placeComponentOnRailAtSlot(
          activeComponents,
          movedComponent,
          targetSlot,
          movedWidth,
          targetRail.id
        );
        return { ...rail, components: updatedTargetComponents };
      }
      return { ...rail, components: activeComponents };
    });

    const normalizedRails = normalizeRailsLayout(nextRails);
    const { nextInfrastructure, didMoveBusbar } = relocateAttachedCombBusbars(
      rails,
      normalizedRails,
      componentId,
      infrastructure
    );
    const obstacles = extractPanelObstacles(normalizedRails, nextInfrastructure);
    const pHeight = 180 + normalizedRails.length * 240 + 100;

    const nextWires = wires.map((wire) => {
      const p1 = resolvePinPosition(wire.source, normalizedRails, pHeight, nextInfrastructure);
      const p2 = resolvePinPosition(wire.target, normalizedRails, pHeight, nextInfrastructure);
      if (!isValidWirePoint(p1) || !isValidWirePoint(p2)) return wire;

      const currentPoints = wire.route?.points;
      const currentFirst = currentPoints?.[0];
      const currentLast = currentPoints?.[currentPoints.length - 1];
      const endpointsMoved = !currentFirst || !currentLast ||
        Math.hypot(currentFirst.x - p1.x, currentFirst.y - p1.y) > 0.5 ||
        Math.hypot(currentLast.x - p2.x, currentLast.y - p2.y) > 0.5;

      const isSourceAffected = String(wire.source || "").includes(componentId) || String(wire.sourceComponentId || "") === componentId;
      const isTargetAffected = String(wire.target || "").includes(componentId) || String(wire.targetComponentId || "") === componentId;
      if (!endpointsMoved && !isSourceAffected && !isTargetAffected) {
        return wire;
      }

      delete wirePathsRef.current[wire.id];
      delete wireRouteMetaRef.current[wire.id];

      const sourceSide = inferTerminalDirection(wire.source, p1, normalizedRails, pHeight);
      const targetSide = inferTerminalDirection(wire.target, p2, normalizedRails, pHeight);
      const laneOffset = wire.color === "black" ? -WIRE_SPACING : wire.color === "brown" || wire.color === "orange" ? WIRE_SPACING : 0;
      const newRoute = calculateOrthogonalRoute(p1, p2, obstacles, {
        sourceSide,
        targetSide,
        laneOffset,
        sourcePin: wire.source,
        targetPin: wire.target,
      });
      return {
        ...wire,
        route: { mode: "orthogonal", points: newRoute },
        route_points: newRoute.length > 2 ? newRoute.slice(1, -1) : [],
      };
    });

    if (didMoveBusbar) {
      setInfrastructure(nextInfrastructure);
    }
    setRails(normalizedRails);
    setWires(nextWires);
    saveLayoutToDb(normalizedRails, nextWires, nextInfrastructure);
    setSelectedComponentId(componentId);
    setSelectedWireId("");
    setActiveTab("components");
  };

  const startComponentDrag = (event, componentId) => {
    if (!requireEditAccess("Mover disjuntor ou componente DIN")) return;
    if (marqueeMode) {
      startMarqueeFromEvent(event);
      return;
    }
    if (event.button !== 0 || wiringMode || wireMoveMode || wireEndpointDrag || wireRoutePointDrag || wireSegmentDrag || infraResizeDrag) return;
    event.preventDefault();
    const point = getSvgCursorPoint(event);
    if (!point) return;
    svgRef.current?.setPointerCapture?.(event.pointerId);
    captureEditHistoryStart(`component:${componentId}:move`);
    setComponentDrag({
      componentId,
      startX: point.x,
      startY: point.y,
      active: false,
      x: point.x,
      y: point.y,
    });
  };

  const startLegendDrag = (event) => {
    if (!requireEditAccess("Mover legenda do quadro")) return;
    if (marqueeMode) {
      startMarqueeFromEvent(event);
      return;
    }
    event.stopPropagation();
    event.preventDefault();
    const point = getSvgCursorPoint(event);
    if (!point) return;
    svgRef.current?.setPointerCapture?.(event.pointerId);
    setLegendDrag({
      offsetX: point.x - legendPosition.x,
      offsetY: point.y - legendPosition.y,
    });
  };

  const handleSvgPointerMove = (event) => {
    const point = getSvgCursorPoint(event);

    if (marqueeSelection && point) {
      event.preventDefault();
      setMarqueeSelection((current) => (current ? { ...current, currentX: point.x, currentY: point.y } : null));
      return;
    }

    if (legendDrag && point) {
      setLegendPosition({
        x: Math.max(30, Math.min(PANEL_W - 214, snapWireGrid(point.x - legendDrag.offsetX))),
        y: Math.max(30, Math.min(panelHeight - 148, snapWireGrid(point.y - legendDrag.offsetY))),
      });
      return;
    }

    if (rotationDrag && point) {
      updateRotationDrag(rotationDrag, point, { persist: false, snap: event.shiftKey ? 15 : 1 });
      return;
    }

    if (infraResizeDrag && point) {
      updateInfrastructureResizeDrag(infraResizeDrag, point, { persist: false });
      return;
    }

    if (wireSegmentDrag && point) {
      updateWireSegmentDrag(wireSegmentDrag, point, { persist: false });
      return;
    }

    if (wireRoutePointDrag && point) {
      let nextPoint = { x: Math.round(point.x), y: Math.round(point.y) };
      if (event.shiftKey && wireRoutePointDrag.startPoint) {
        const dx = Math.abs(nextPoint.x - wireRoutePointDrag.startPoint.x);
        const dy = Math.abs(nextPoint.y - wireRoutePointDrag.startPoint.y);
        nextPoint = dx >= dy
          ? { ...nextPoint, y: wireRoutePointDrag.startPoint.y }
          : { ...nextPoint, x: wireRoutePointDrag.startPoint.x };
      }
      updateWireRoutePoint(wireRoutePointDrag.wireId, wireRoutePointDrag.index, nextPoint, { persist: false });
      return;
    }

    if (textDrag && point) {
      if (textDrag.annotationId) {
        updateInfrastructure(textDrag.annotationId, { x: snapWireGrid(point.x - textDrag.offsetX), y: snapWireGrid(point.y - textDrag.offsetY) }, { persist: false });
      } else if (textDrag.infraId) {
        if (isCombBusbarId(textDrag.infraId)) {
          const rawX = Math.round(point.x - textDrag.offsetX);
          const rawY = Math.round(point.y - textDrag.offsetY);
          const snapped = getCombBusbarSnapPosition(textDrag.infraId, rawX, rawY);
          updateInfrastructure(textDrag.infraId, {
            x: snapped.x,
            y: snapped.y,
            ...(Number.isFinite(snapped.width) ? { width: snapped.width } : {}),
          }, { persist: false });
        } else {
          updateInfrastructure(textDrag.infraId, { x: Math.round(point.x - textDrag.offsetX), y: Math.round(point.y - textDrag.offsetY) }, { persist: false });
        }
      } else {
        updateWireLabelMeta(textDrag.wireId, { x: snapWireGrid(point.x - textDrag.offsetX), y: snapWireGrid(point.y - textDrag.offsetY) }, { persist: false });
      }
      return;
    }

    if (wireEndpointDrag) {
      setHoveredPinId(findNearestConnectionPin(point)?.id || "");
      if (point) setEndpointDragCoords({ x: Math.round(point.x), y: Math.round(point.y) });
      return;
    }

    if (componentDrag && point) {
      setComponentDrag((current) => {
        if (!current) return current;
        const active = current.active || Math.hypot(point.x - current.startX, point.y - current.startY) > 8;
        return { ...current, active, x: snapWireGrid(point.x), y: snapWireGrid(point.y) };
      });
    }
  };

  const handleSvgPointerUp = (event) => {
    try {
      if (event.pointerId && svgRef.current?.hasPointerCapture?.(event.pointerId)) {
        svgRef.current?.releasePointerCapture?.(event.pointerId);
      }
    } catch (_) {}

    const point = getSvgCursorPoint(event);

    if (marqueeSelection && point) {
      const aabb = normalizeAABB(
        { x: marqueeSelection.startX, y: marqueeSelection.startY },
        { x: point.x, y: point.y }
      );
      if (aabb.width >= 4 && aabb.height >= 4) {
        executeMarqueeSelection(aabb);
      } else {
        clearMultiSelection();
        setSelectedComponentId("");
        setSelectedWireId("");
      }
      setMarqueeSelection(null);
      return;
    }

    if (legendDrag) {
      setLegendDrag(null);
      return;
    }

    if (rotationDrag) {
      if (point) updateRotationDrag(rotationDrag, point, { persist: true, snap: event.shiftKey ? 15 : 1 });
      commitEditHistory(rotationDrag.historyKey || `infra:${rotationDrag.infraId}`);
      setRotationDrag(null);
      return;
    }

    if (infraResizeDrag) {
      if (point) updateInfrastructureResizeDrag(infraResizeDrag, point, { persist: true });
      commitEditHistory(`infra:${infraResizeDrag.infraId}`);
      setInfraResizeDrag(null);
      return;
    }

    if (wiringMode && !hoveredPinId && !wireRoutePointDrag && !wireEndpointDrag && !componentDrag && !textDrag) {
      if (point) {
        const pinId = `loose:${Math.round(point.x)}:${Math.round(point.y)}`;
        handlePinClick(pinId);
      }
      return;
    }

    if (wireMoveMode && selectedWireId && point && !wireRoutePointDrag && !wireEndpointDrag && !componentDrag && !textDrag) {
      const nearestPin = findNearestConnectionPin(point);
      commitWireEndpointMove(
        selectedWireId,
        wireMoveMode,
        nearestPin?.id || `loose:${Math.round(point.x)}:${Math.round(point.y)}`
      );
      return;
    }

    if (wireSegmentDrag) {
      const dragKey = `wire-route:${wireSegmentDrag.wireId}`;
      if (point) updateWireSegmentDrag(wireSegmentDrag, point, { persist: true });
      commitEditHistory(dragKey);
      setWireSegmentDrag(null);
      return;
    }

    if (wireRoutePointDrag) {
      const dragKey = `wire-route:${wireRoutePointDrag.wireId}`;
      if (point) {
        let nextPoint = { x: Math.round(point.x), y: Math.round(point.y) };
        if (event.shiftKey && wireRoutePointDrag.startPoint) {
          const dx = Math.abs(nextPoint.x - wireRoutePointDrag.startPoint.x);
          const dy = Math.abs(nextPoint.y - wireRoutePointDrag.startPoint.y);
          nextPoint = dx >= dy
            ? { ...nextPoint, y: wireRoutePointDrag.startPoint.y }
            : { ...nextPoint, x: wireRoutePointDrag.startPoint.x };
        }
        updateWireRoutePoint(wireRoutePointDrag.wireId, wireRoutePointDrag.index, nextPoint);
      }
      commitEditHistory(dragKey);
      setWireRoutePointDrag(null);
      return;
    }

    if (textDrag) {
      if (textDrag.annotationId) {
        updateInfrastructure(textDrag.annotationId, {}, { persist: true });
        commitEditHistory(`annotation:${textDrag.annotationId}`);
      } else if (textDrag.infraId) {
        if (isCombBusbarId(textDrag.infraId) && point) {
          const rawX = Math.round(point.x - textDrag.offsetX);
          const rawY = Math.round(point.y - textDrag.offsetY);
          const snapped = getCombBusbarSnapPosition(textDrag.infraId, rawX, rawY);
          updateInfrastructure(textDrag.infraId, {
            x: snapped.x,
            y: snapped.y,
            ...(Number.isFinite(snapped.width) ? { width: snapped.width } : {}),
          }, { persist: true });
        } else {
          updateInfrastructure(textDrag.infraId, {}, { persist: true });
        }
        commitEditHistory(`infra:${textDrag.infraId}`);
      } else {
        updateWireLabelMeta(textDrag.wireId, {}, { persist: true });
        commitEditHistory(`wire-label:${textDrag.wireId}`);
      }
      setTextDrag(null);
      return;
    }

    if (wireEndpointDrag) {
      setEndpointDragCoords(null);
      const nearestPin = findNearestConnectionPin(point);
      if (nearestPin) {
        commitWireEndpointMove(wireEndpointDrag.wireId, wireEndpointDrag.endpoint, nearestPin.id);
        return;
      }
      if (point) {
        commitWireEndpointMove(wireEndpointDrag.wireId, wireEndpointDrag.endpoint, `loose:${Math.round(point.x)}:${Math.round(point.y)}`);
      }
      return;
    }

    if (componentDrag) {
      const dragKey = `component:${componentDrag.componentId}:move`;
      if (componentDrag.active && point) {
        moveComponentToPoint(componentDrag.componentId, point);
      } else {
        selectComponent(componentDrag.componentId);
      }
      commitEditHistory(dragKey);
      setComponentDrag(null);
    }
  };

  const handleConnectionPinClick = (event, pinId) => {
    event.stopPropagation();
    if (wireEndpointDrag) {
      commitWireEndpointMove(wireEndpointDrag.wireId, wireEndpointDrag.endpoint, pinId);
      return;
    }
    if (wireMoveMode && selectedWireId) {
      commitWireEndpointMove(selectedWireId, wireMoveMode, pinId);
      return;
    }
    handlePinClick(pinId);
  };

  const ductedWiringPlan = useMemo(() => {
    const solarIncomingGroups = new Map();
    const distributionGroups = new Map();
    const solarProtectionGroups = new Map();
    const solarServiceToInverterGroups = new Map();
    const plan = {
      solarIncomingPhaseGroups: [],
      servicePower: [],
      phaseOutputs: [],
      neutralBranches: [],
      groundBranches: [],
      solarProtectionPhaseGroups: [],
      solarServiceToInverterGroups: [],
      phaseDistributionGroups: [],
    };

    routedWires.forEach((descriptor) => {
      if (isSolarIncomingPhaseWire(descriptor)) {
        const terminalPin = descriptor.sourceMeta?.type === "incoming"
          ? descriptor.wire?.source
          : descriptor.wire?.target;
        const key = [descriptor.color, terminalPin].join(":");
        const group = solarIncomingGroups.get(key) || [];
        group.push(descriptor);
        solarIncomingGroups.set(key, group);
        return;
      }

      if (isSolarServiceToInverterWire(descriptor)) {
        const key = [
          descriptor.sourceMeta?.railIndex,
          descriptor.targetMeta?.railIndex,
          String(descriptor.wire?.source || "").replace(/:bottom:\d+$/, ""),
          String(descriptor.wire?.target || "").replace(/:top:\d+$/, ""),
        ].join(":");
        const group = solarServiceToInverterGroups.get(key) || [];
        group.push(descriptor);
        solarServiceToInverterGroups.set(key, group);
        return;
      }

      if (isSolarProtectionDistributionWire(descriptor)) {
        const key = [
          descriptor.color,
          descriptor.sourceMeta?.railIndex,
          descriptor.sourceMeta?.poleIndex,
        ].join(":");
        const group = solarProtectionGroups.get(key) || [];
        group.push(descriptor);
        solarProtectionGroups.set(key, group);
        return;
      }

      if (isDistributionInputWire(descriptor)) {
        const key = [
          descriptor.color,
          descriptor.sourceMeta?.railIndex,
          descriptor.sourceMeta?.poleIndex,
          descriptor.targetMeta?.railIndex,
        ].join(":");
        const group = distributionGroups.get(key) || [];
        group.push(descriptor);
        distributionGroups.set(key, group);
        return;
      }

      if (isPowerLoadOutputWire(descriptor)) {
        plan.phaseOutputs.push(descriptor);
        return;
      }

      if (isTerminalFeedWire(descriptor)) {
        plan.servicePower.push(descriptor);
        return;
      }

      if (descriptor.kind === "neutral") {
        plan.neutralBranches.push(descriptor);
        return;
      }

      if (descriptor.kind === "ground") {
        plan.groundBranches.push(descriptor);
        return;
      }

      plan.servicePower.push(descriptor);
    });

    plan.solarIncomingPhaseGroups = Array.from(solarIncomingGroups.entries()).map(([key, descriptors]) => ({
      key,
      color: descriptors[0]?.color || "black",
      descriptors: [...descriptors].sort((a, b) => {
        const aDevice = a.sourceMeta?.type === "component" ? a.p1 : a.p2;
        const bDevice = b.sourceMeta?.type === "component" ? b.p1 : b.p2;
        return aDevice.x - bDevice.x || String(a.wire?.id || "").localeCompare(String(b.wire?.id || ""));
      }),
    })).sort((a, b) => (
      phaseLaneOffset(a.color) - phaseLaneOffset(b.color)
      || String(a.key).localeCompare(String(b.key))
    ));

    plan.solarProtectionPhaseGroups = Array.from(solarProtectionGroups.entries()).map(([key, descriptors]) => ({
      key,
      color: descriptors[0]?.color || "black",
      descriptors: [...descriptors].sort((a, b) => (
        a.p2.x - b.p2.x
        || String(a.wire?.id || "").localeCompare(String(b.wire?.id || ""))
      )),
    })).sort((a, b) => (
      phaseLaneOffset(a.color) - phaseLaneOffset(b.color)
      || String(a.key).localeCompare(String(b.key))
    ));

    plan.solarServiceToInverterGroups = Array.from(solarServiceToInverterGroups.entries()).map(([key, descriptors]) => ({
      key,
      descriptors: [...descriptors].sort((a, b) => (
        (a.sourceMeta?.poleIndex ?? 0) - (b.sourceMeta?.poleIndex ?? 0)
        || a.p1.x - b.p1.x
        || String(a.wire?.id || "").localeCompare(String(b.wire?.id || ""))
      )),
    })).sort((a, b) => String(a.key).localeCompare(String(b.key)));

    plan.phaseDistributionGroups = Array.from(distributionGroups.entries()).map(([key, descriptors]) => ({
      key,
      color: descriptors[0]?.color || "black",
      descriptors: [...descriptors].sort(compareCircuitDescriptors),
    })).sort((a, b) => (
      (a.descriptors[0]?.targetMeta?.railIndex ?? 0) - (b.descriptors[0]?.targetMeta?.railIndex ?? 0)
      || phaseLaneOffset(a.color) - phaseLaneOffset(b.color)
      || String(a.key).localeCompare(String(b.key))
    ));

    plan.phaseOutputs.sort(compareCircuitDescriptors);
    plan.neutralBranches.sort(compareCircuitDescriptors);
    plan.groundBranches.sort(compareCircuitDescriptors);
    plan.servicePower.sort((a, b) => a.originalIndex - b.originalIndex);

    return plan;
  }, [routedWires]);

  const neutralBackboneEndY = useMemo(() => {
    const endpoints = ductedWiringPlan.neutralBranches.flatMap((descriptor) => (
      getBusbarBranchEndpoints(descriptor).map(({ point }) => point.y)
    ));
    if (!endpoints.length) return getNeutralBackboneTopY();
    return Math.max(
      getNeutralBackboneTopY() + 22,
      Math.min(panelHeight - 120, snapWireGrid(Math.max(...endpoints)))
    );
  }, [ductedWiringPlan.neutralBranches, panelHeight]);
  const showNeutralBackbone = false;

  // NOVO: AUDITOR E DIAGNÓSTICO TÉCNICO DE CONEXÕES DO QUADRO
  const panelDiagnostics = useMemo(() => {
    const issues = [];
    let totalConnections = 0;
    let correctConnections = 0;

    // 1. Auditar componentes em cada trilho DIN
    rails.forEach((rail, railIndex) => {
      (rail.components || []).forEach((comp) => {
        if (comp.type === "spacer") return;
        const poles = Number(comp.poles || 1);
        const isBreaker = comp.type === "breaker";
        const isDps = comp.type === "dps";
        const isDr = comp.type === "dr";

        const topPins = Array.from({ length: poles }).map((_, pIdx) => `comp:${comp.id}:top:${pIdx}`);
        const bottomPins = Array.from({ length: poles }).map((_, pIdx) => `comp:${comp.id}:bottom:${pIdx}`);

        const topConnected = topPins.every(pin => 
          wires.some(w => !w.deleted && (w.source === pin || w.target === pin))
          || (ductedWiringPlan.servicePower || []).some(d => d.wire?.source === pin || d.wire?.target === pin)
          || (ductedWiringPlan.phaseDistributionGroups || []).some(g => g.descriptors.some(d => d.wire?.source === pin || d.wire?.target === pin))
          || (ductedWiringPlan.solarIncomingPhaseGroups || []).some(g => g.descriptors.some(d => d.wire?.source === pin || d.wire?.target === pin))
        );

        const bottomConnected = bottomPins.every(pin => 
          wires.some(w => !w.deleted && (w.source === pin || w.target === pin))
          || (ductedWiringPlan.phaseOutputs || []).some(d => d.wire?.source === pin || d.wire?.target === pin)
          || (ductedWiringPlan.groundBranches || []).some(d => d.wire?.source === pin || d.wire?.target === pin)
          || (ductedWiringPlan.neutralBranches || []).some(d => d.wire?.source === pin || d.wire?.target === pin)
        );

        totalConnections += poles * 2;
        if (topConnected && bottomConnected) {
          correctConnections += poles * 2;
        } else {
          if (!topConnected && !bottomConnected) {
            issues.push({
              id: `comp_disc_${comp.id}`,
              type: "warning",
              title: `${comp.label || comp.id} sem condutores`,
              description: `Dispositivo em T${railIndex + 1} aguarda ligação de alimentação e saída.`,
              componentId: comp.id,
            });
          } else if (!topConnected) {
            issues.push({
              id: `comp_notop_${comp.id}`,
              type: "info",
              title: `${comp.label || comp.id} (entrada livre)`,
              description: `Terminal superior disponível para fase ou barramento.`,
              componentId: comp.id,
            });
            correctConnections += poles;
          } else if (!bottomConnected) {
            issues.push({
              id: `comp_nobot_${comp.id}`,
              type: "info",
              title: `${comp.label || comp.id} (saída para carga livre)`,
              description: `Terminal inferior disponível para saída do circuito.`,
              componentId: comp.id,
            });
            correctConnections += poles;
          }
        }
      });
    });

    // 2. Auditar fios para terminais flutuantes ou inválidos
    wires.forEach((wire) => {
      if (wire.deleted) return;
      totalConnections += 1;
      const p1 = getPinCoords(wire.source, rails, panelHeight, infrastructure);
      const p2 = getPinCoords(wire.target, rails, panelHeight, infrastructure);
      if (!isValidWirePoint(p1) || !isValidWirePoint(p2)) {
        issues.push({
          id: `wire_float_${wire.id}`,
          type: "error",
          title: `Cabo ${wire.name || wire.id} desconectado`,
          description: `Terminal de origem ou destino não localizado no painel.`,
          wireId: wire.id,
        });
      } else {
        const srcClass = getPinClassification(wire.source, findComponentById);
        const tgtClass = getPinClassification(wire.target, findComponentById);
        if ((srcClass === "phase" && tgtClass === "neutral") || (srcClass === "neutral" && tgtClass === "phase")) {
          issues.push({
            id: `wire_short_fn_${wire.id}`,
            type: "error",
            title: `Curto-circuito Fase-Neutro: ${wire.name || wire.id}`,
            description: `Condutor de fase conectado indevidamente ao barramento de neutro. Use "Otimizar Fiação" para corrigir automaticamente.`,
            wireId: wire.id,
          });
        } else {
          correctConnections += 1;
        }
      }
    });

    return {
      total: Math.max(1, totalConnections),
      correct: correctConnections,
      incomplete: issues.filter(i => i.type === "error" || i.type === "warning").length,
      attention: issues.filter(i => i.type === "info").length,
      issues,
    };
  }, [rails, wires, ductedWiringPlan, infrastructure, panelHeight]);

  const activeScale = clampPanelScale(scale ?? fitScale);
  useEffect(() => {
    const node = containerRef.current;
    if (!node || !project) return;

    const updateFitScale = () => {
      const availableWidth = Math.max(300, node.clientWidth - 32);
      setFitScale(clampPanelScale(availableWidth / PANEL_W));
    };

    updateFitScale();
    const observer = new ResizeObserver(updateFitScale);
    observer.observe(node);
    return () => observer.disconnect();
  }, [project, rails.length]);

  const handleFitViewport = () => {
    setScale(null);
    requestAnimationFrame(() => {
      const node = panelViewportRef.current;
      if (!node) return;
      const left = Math.max(0, (node.scrollWidth - node.clientWidth) / 2);
      const top = Math.max(0, (node.scrollHeight - node.clientHeight) / 2);
      node.scrollTo({ left, top, behavior: "smooth" });
    });
  };

  // AÇÕES DO COMPONENTE SELECIONADO
  const getSelectedComponent = () => findComponentPlacement(selectedComponentId, rails);

  const handleUpdateComponent = (field, value, options = {}) => {
    handleUpdateComponentFields({ [field]: value }, options);
  };

  const handleUpdateComponentFields = (updates, options = {}) => {
    const selected = getSelectedComponent()?.component;
    const updated = rails.map(r => ({
      ...r,
      components: r.components.map(c => {
        if (c.id === selectedComponentId) {
          return { ...c, ...updates };
        }
        return c;
      })
    }));
    updateRails(updated, options);

    if (selectedId && project && selected) {
      const syncResult = syncPanelDeviceToCircuit(project, selected.id, updates);
      if (syncResult.modified) {
        setProject(syncResult.project);
        setMetrics(calcProjectMetrics(syncResult.project));
        backend.entities.Project.update(selectedId, {
          circuits: syncResult.project.circuits,
          plant_design: syncResult.project.plant_design,
        }).catch((error) => {
          console.error("Erro ao sincronizar circuito do disjuntor:", error);
        });
      }
    }
  };

  const handleDeleteComponent = async (componentId = selectedComponentId) => {
    const targetId = String(componentId || selectedComponentId || "");
    if (!targetId) return false;
    const placement = findComponentPlacement(targetId, rails);
    if (!placement?.component) {
      setSelectedComponentId("");
      return false;
    }

    const { component } = placement;
    if (isProtectedPanelComponent(component)) {
      setSelectedComponentId("");
      return true;
    }

    // Identificar fios vinculados
    const linkedWires = wires.filter((wire) => wireReferencesComponent(wire, targetId));
    const linkedRouteWireIds = Object.entries(wireRouteMetaRef.current || {})
      .filter(([, meta]) => wireReferencesComponent(meta?.wire, targetId))
      .map(([wireId]) => wireId);
    const linkedWireIds = uniqueStrings([
      ...linkedWires.map((wire) => wire.id),
      ...linkedRouteWireIds,
    ].filter(Boolean));

    // Remover componente dos trilhos
    const updatedRails = rails.map((rail) => ({
      ...rail,
      components: (rail.components || []).filter((item) => String(item.id) !== targetId),
    }));

    // Verificar dispositivos restantes no quadro
    const allRemainingComps = updatedRails.flatMap((r) => r.components || []).filter((c) => c && c.type !== "spacer");
    const hasRemainingDps = allRemainingComps.some((c) => c.type === "dps");
    const hasRemainingDr = allRemainingComps.some((c) => (
      c.type === "dr" || c.type === "idr" || c.id === "gen_dr" || /^(idr|dr)(\s|$)/i.test(String(c.label || c.name || ""))
    ));
    const hasRemainingMainBreaker = allRemainingComps.some((c) => (
      c.type === "breaker" && (c.isGeneral || c.id === "gen_brk")
    ));

    let nextWires = wires.filter((wire) => (
      !wireReferencesComponent(wire, targetId) &&
      !linkedWireIds.includes(String(wire.id || ""))
    ));

    // Limpeza de fios especiais de dispositivos gerais
    if (component.type === "dr" || component.type === "idr" || targetId === "gen_dr") {
      nextWires = nextWires.filter((w) => !pinReferencesComponent(w.source, "gen_dr") && !pinReferencesComponent(w.target, "gen_dr"));
    }
    if (component.type === "dps" || targetId.startsWith("dps")) {
      nextWires = nextWires.filter((w) => !pinReferencesComponent(w.source, targetId) && !pinReferencesComponent(w.target, targetId));
    }
    if (component.type === "breaker" && (component.isGeneral || targetId === "gen_brk")) {
      nextWires = nextWires.filter((w) => !pinReferencesComponent(w.source, targetId) && !pinReferencesComponent(w.target, targetId));
    }

    linkedWireIds.forEach((wireId) => {
      delete wirePathsRef.current[wireId];
      delete wireRouteMetaRef.current[wireId];
    });

    // Mapear e remover circuito correspondente de project.circuits
    const currentCircuits = Array.isArray(project?.circuits) ? project.circuits : [];
    const targetCircuitRefs = componentCircuitRefs(component);

    const matchedCircuitIndex = currentCircuits.findIndex((circuit, idx) => {
      const cId = String(circuit.id || circuit.circuit_id || circuit.source_point_id || "");
      const cNum = circuit.circuit_number != null ? circuit.circuit_number : (circuit.number != null ? circuit.number : idx + 1);
      const cLabel = String(circuit.name || circuit.label || "").trim().toLowerCase();
      const compLabel = String(component.label || component.name || "").trim().toLowerCase();
      
      if (cId && (cId === targetId || targetCircuitRefs.includes(cId))) return true;
      if (component.circuit_id && cId === String(component.circuit_id)) return true;
      if (component.source_point_id && cId === String(component.source_point_id)) return true;
      if (component.circuitId && cId === String(component.circuitId)) return true;
      if (component.circuitRef && cId === String(component.circuitRef)) return true;
      if (targetId === `circuit_${idx}` || targetId === `circuit-${idx}` || targetId === `c${idx + 1}` || targetId === `C${idx + 1}`) return true;
      if (component.circuitNumber != null && Number(component.circuitNumber) === Number(cNum)) return true;
      if (compLabel && (compLabel === cLabel || compLabel.startsWith(`c${cNum} `) || compLabel.startsWith(`c${cNum} -`) || compLabel.startsWith(`c0${cNum} `))) return true;
      return false;
    });

    let nextCircuits = currentCircuits;
    let deletedCircuitObj = null;
    if (matchedCircuitIndex >= 0) {
      deletedCircuitObj = currentCircuits[matchedCircuitIndex];
      nextCircuits = currentCircuits.filter((_, idx) => idx !== matchedCircuitIndex);
    }

    // Infraestrutura e metadados de layout
    const nextInfrastructureBase = infrastructure.filter((item) => !infrastructureReferencesComponent(item, targetId));
    const nextInfrastructure = upsertPanelLayoutMeta(nextInfrastructureBase, {
      manualDeviceEdits: true,
      lastAction: "delete-component",
      deletedComponentIds: [targetId],
      deletedCircuitRefs: uniqueStrings([
        ...targetCircuitRefs,
        deletedCircuitObj ? String(deletedCircuitObj.id || deletedCircuitObj.circuit_id || "") : null,
      ].filter(Boolean)),
      deletedWireIds: linkedWireIds,
    });
    const normalizedRails = normalizeRailsLayout(updatedRails);

    // Atualizar Diagrama Unifilar Interativo (diagram_layout)
    let nextDiagramLayout = project?.diagram_layout;
    if (nextDiagramLayout) {
      try {
        const dl = typeof nextDiagramLayout === "string" ? JSON.parse(nextDiagramLayout) : nextDiagramLayout;
        if (dl && Array.isArray(dl.nodes)) {
          let nodesToRemove = new Set();
          
          if (component.type === "dps" || targetId.startsWith("dps")) {
            if (!hasRemainingDps) {
              nodesToRemove.add("node-dps");
            }
            nodesToRemove.add(`node-${targetId}`);
            nodesToRemove.add(`node-dps-${targetId}`);
          } else if (component.type === "dr" || component.type === "idr" || targetId === "gen_dr") {
            if (!hasRemainingDr) {
              nodesToRemove.add("node-dr");
            }
            nodesToRemove.add(`node-${targetId}`);
          } else if (component.isGeneral || targetId === "gen_brk") {
            if (!hasRemainingMainBreaker) {
              nodesToRemove.add("node-general-breaker");
            }
            nodesToRemove.add(`node-${targetId}`);
          } else if (matchedCircuitIndex >= 0 || deletedCircuitObj) {
            nodesToRemove.add(`node-circuit-${matchedCircuitIndex}`);
            if (deletedCircuitObj?.id) nodesToRemove.add(`node-circuit-${deletedCircuitObj.id}`);
            nodesToRemove.add(`node-${targetId}`);
            dl.nodes.forEach((n) => {
              if (
                n.circuit_id === targetId ||
                n.circuit_id === deletedCircuitObj?.id ||
                n.id === `node-${targetId}` ||
                (deletedCircuitObj?.name && n.title === deletedCircuitObj.name)
              ) {
                nodesToRemove.add(n.id);
              }
            });
          } else {
            nodesToRemove.add(`node-${targetId}`);
          }

          const filteredNodes = dl.nodes.filter((n) => !nodesToRemove.has(n.id));
          let filteredConnections = (dl.connections || []).filter((c) => (
            !nodesToRemove.has(c.from) && !nodesToRemove.has(c.to)
          ));

          // Se node-dr foi removido, reconectar node-general-breaker ao node-busbar
          if (nodesToRemove.has("node-dr")) {
            const hasBusbarConn = filteredConnections.some((c) => c.to === "node-busbar");
            if (!hasBusbarConn && filteredNodes.some((n) => n.id === "node-general-breaker") && filteredNodes.some((n) => n.id === "node-busbar")) {
              filteredConnections.push({
                id: "c-breaker-to-busbar",
                from: "node-general-breaker",
                to: "node-busbar",
                type: "fase",
              });
            }
          }

          nextDiagramLayout = {
            nodes: filteredNodes,
            connections: filteredConnections,
          };
        }
      } catch (err) {
        console.error("Erro ao sincronizar diagram_layout no delete:", err);
      }
    }

    const layoutObj = { rails: normalizedRails, wires: nextWires, infrastructure: nextInfrastructure };
    const currentBoards = latestPanelBoardsRef.current.length > 0
      ? latestPanelBoardsRef.current
      : (panelBoards.length > 0 ? panelBoards : normalizePanelBoards(project));
    const nextBoards = currentBoards.map((board) => (
      board.id === activeBoardId ? { ...board, layout: layoutObj } : board
    ));

    const projectUpdates = {
      circuits: nextCircuits,
      panel_boards: nextBoards,
      panel_layout: layoutObj,
    };
    if (nextDiagramLayout) {
      projectUpdates.diagram_layout = nextDiagramLayout;
    }
    if (!hasRemainingDr) {
      projectUpdates.has_dr = false;
      projectUpdates.no_general_dr = true;
    }
    if (!hasRemainingDps) {
      projectUpdates.has_dps = false;
      projectUpdates.dps_omitted = true;
    }
    if (!hasRemainingMainBreaker) {
      projectUpdates.has_general_breaker = false;
      projectUpdates.manual_general_breaker = null;
    }

    const nextProject = { ...project, ...projectUpdates };
    const nextMetrics = calcProjectMetrics(nextProject);

    setRails(normalizedRails);
    setWires(nextWires);
    setInfrastructure(nextInfrastructure);
    setPanelBoards(nextBoards);
    setProject(nextProject);
    setMetrics(nextMetrics);

    setSelectedComponentId("");
    setSelectedWireId("");
    setSelectedTextWireId("");
    setSelectedAnnotationId("");
    setSelectedInfrastructureId("");
    setSelectedRoutePoint(null);
    setWireMoveMode("");
    setWireEndpointDrag(null);
    setWireRoutePointDrag(null);
    setWiringStart("");

    // Persistir no banco de dados
    await persistPanelBoards(nextBoards, activeBoardId, {
      silent: true,
      circuits: nextCircuits,
      diagram_layout: nextDiagramLayout,
      projectUpdates,
    });

    toast({
      title: "Dispositivo removido",
      description: `${component.label || "Dispositivo"} foi removido com sucesso.`,
    });

    return true;
  };

  const handleMoveComponent = (direction) => {
    const sel = getSelectedComponent();
    if (!sel) return;
    const { component, railId } = sel;
    const targetRail = rails.find((r) => r.id === railId);
    if (!targetRail) return;

    const compPoles = Math.max(1, Number(component.poles) || 1);
    const currentSlot = Number(component.dinPosition ?? component.startDin ?? component.slot ?? 1);
    
    let targetSlot = currentSlot;
    if (direction === "left") {
      targetSlot = Math.max(1, currentSlot - 1);
    } else if (direction === "right") {
      targetSlot = Math.min(ROW_MAX - compPoles + 1, currentSlot + 1);
    }

    if (targetSlot === currentSlot) return;

    const activeComponents = (targetRail.components || []).filter((c) => c.id !== component.id && c.type !== "spacer");
    const updatedTargetComponents = placeComponentOnRailAtSlot(activeComponents, component, targetSlot, compPoles, railId);

    const nextRails = rails.map((r) => {
      if (r.id !== railId) return r;
      return { ...r, components: updatedTargetComponents };
    });

    const normalizedRails = normalizeRailsLayout(nextRails);
    const { nextInfrastructure, didMoveBusbar } = relocateAttachedCombBusbars(
      rails,
      normalizedRails,
      component.id,
      infrastructure
    );
    const obstacles = extractPanelObstacles(normalizedRails, nextInfrastructure);
    const pHeight = 180 + normalizedRails.length * 240 + 100;

    const nextWires = wires.map((wire) => {
      const p1 = resolvePinPosition(wire.source, normalizedRails, pHeight, nextInfrastructure);
      const p2 = resolvePinPosition(wire.target, normalizedRails, pHeight, nextInfrastructure);
      if (!isValidWirePoint(p1) || !isValidWirePoint(p2)) return wire;

      const currentPoints = wire.route?.points;
      const currentFirst = currentPoints?.[0];
      const currentLast = currentPoints?.[currentPoints.length - 1];
      const endpointsMoved = !currentFirst || !currentLast ||
        Math.hypot(currentFirst.x - p1.x, currentFirst.y - p1.y) > 0.5 ||
        Math.hypot(currentLast.x - p2.x, currentLast.y - p2.y) > 0.5;

      const isSourceAffected = String(wire.source || "").includes(component.id) || String(wire.sourceComponentId || "") === component.id;
      const isTargetAffected = String(wire.target || "").includes(component.id) || String(wire.targetComponentId || "") === component.id;
      if (!endpointsMoved && !isSourceAffected && !isTargetAffected) return wire;

      delete wirePathsRef.current[wire.id];
      delete wireRouteMetaRef.current[wire.id];

      const sourceSide = inferTerminalDirection(wire.source, p1, normalizedRails, pHeight);
      const targetSide = inferTerminalDirection(wire.target, p2, normalizedRails, pHeight);
      const laneOffset = wire.color === "black" ? -WIRE_SPACING : wire.color === "brown" || wire.color === "orange" ? WIRE_SPACING : 0;
      const newRoute = calculateOrthogonalRoute(p1, p2, obstacles, {
        sourceSide,
        targetSide,
        laneOffset,
        sourcePin: wire.source,
        targetPin: wire.target,
      });
      return {
        ...wire,
        route: { mode: "orthogonal", points: newRoute },
        route_points: newRoute.length > 2 ? newRoute.slice(1, -1) : [],
      };
    });

    if (didMoveBusbar) {
      setInfrastructure(nextInfrastructure);
    }
    setRails(normalizedRails);
    setWires(nextWires);
    saveLayoutToDb(normalizedRails, nextWires, nextInfrastructure);
    setSelectedComponentId(component.id);
  };

  const handleSetComponentSlot = (newSlot) => {
    const sel = getSelectedComponent();
    if (!sel) return;
    const { component, railId } = sel;
    const targetRail = rails.find((r) => r.id === railId);
    if (!targetRail) return;

    const compPoles = Math.max(1, Number(component.poles) || 1);
    const targetSlot = clampNumber(Math.round(Number(newSlot)), 1, ROW_MAX - compPoles + 1, 1);

    const activeComponents = (targetRail.components || []).filter((c) => c.id !== component.id && c.type !== "spacer");
    const updatedTargetComponents = placeComponentOnRailAtSlot(activeComponents, component, targetSlot, compPoles, railId);

    const nextRails = rails.map((r) => {
      if (r.id !== railId) return r;
      return { ...r, components: updatedTargetComponents };
    });

    const normalizedRails = normalizeRailsLayout(nextRails);
    const { nextInfrastructure, didMoveBusbar } = relocateAttachedCombBusbars(
      rails,
      normalizedRails,
      component.id,
      infrastructure
    );
    const obstacles = extractPanelObstacles(normalizedRails, nextInfrastructure);
    const pHeight = 180 + normalizedRails.length * 240 + 100;

    const nextWires = wires.map((wire) => {
      const p1 = resolvePinPosition(wire.source, normalizedRails, pHeight, nextInfrastructure);
      const p2 = resolvePinPosition(wire.target, normalizedRails, pHeight, nextInfrastructure);
      if (!isValidWirePoint(p1) || !isValidWirePoint(p2)) return wire;

      const currentPoints = wire.route?.points;
      const currentFirst = currentPoints?.[0];
      const currentLast = currentPoints?.[currentPoints.length - 1];
      const endpointsMoved = !currentFirst || !currentLast ||
        Math.hypot(currentFirst.x - p1.x, currentFirst.y - p1.y) > 0.5 ||
        Math.hypot(currentLast.x - p2.x, currentLast.y - p2.y) > 0.5;

      const isSourceAffected = String(wire.source || "").includes(component.id) || String(wire.sourceComponentId || "") === component.id;
      const isTargetAffected = String(wire.target || "").includes(component.id) || String(wire.targetComponentId || "") === component.id;
      if (!endpointsMoved && !isSourceAffected && !isTargetAffected) return wire;

      delete wirePathsRef.current[wire.id];
      delete wireRouteMetaRef.current[wire.id];

      const sourceSide = inferTerminalDirection(wire.source, p1, normalizedRails, pHeight);
      const targetSide = inferTerminalDirection(wire.target, p2, normalizedRails, pHeight);
      const laneOffset = wire.color === "black" ? -WIRE_SPACING : wire.color === "brown" || wire.color === "orange" ? WIRE_SPACING : 0;
      const newRoute = calculateOrthogonalRoute(p1, p2, obstacles, {
        sourceSide,
        targetSide,
        laneOffset,
        sourcePin: wire.source,
        targetPin: wire.target,
      });
      return {
        ...wire,
        route: { mode: "orthogonal", points: newRoute },
        route_points: newRoute.length > 2 ? newRoute.slice(1, -1) : [],
      };
    });

    if (didMoveBusbar) {
      setInfrastructure(nextInfrastructure);
    }
    setRails(normalizedRails);
    setWires(nextWires);
    saveLayoutToDb(normalizedRails, nextWires, nextInfrastructure);
    setSelectedComponentId(component.id);
  };

  const handleMoveToRail = (targetRailId, targetComponentId = selectedComponentId) => {
    const componentId = targetComponentId || selectedComponentId;
    if (!componentId) return;
    let foundComp = null;
    let sourceRailId = "";
    rails.forEach((r) => {
      const c = (r.components || []).find((item) => item.id === componentId && item.type !== "spacer");
      if (c) {
        foundComp = c;
        sourceRailId = r.id;
      }
    });
    if (!foundComp || sourceRailId === targetRailId) return;

    const compPoles = Math.max(1, Number(foundComp.poles) || 1);
    const currentSlot = Number(foundComp.dinPosition ?? foundComp.startDin ?? foundComp.slot ?? 1);
    const targetRail = rails.find((r) => r.id === targetRailId);
    if (!targetRail) return;

    const targetActive = (targetRail.components || []).filter((c) => c.type !== "spacer");
    const updatedTargetComponents = placeComponentOnRailAtSlot(targetActive, foundComp, currentSlot, compPoles, targetRailId);

    const nextRails = rails.map((r) => {
      if (r.id === sourceRailId) {
        return { ...r, components: (r.components || []).filter((c) => c.id !== foundComp.id && c.type !== "spacer") };
      }
      if (r.id === targetRailId) {
        return { ...r, components: updatedTargetComponents };
      }
      return { ...r, components: (r.components || []).filter((c) => c.type !== "spacer") };
    });

    const normalizedRails = normalizeRailsLayout(nextRails);
    const { nextInfrastructure, didMoveBusbar } = relocateAttachedCombBusbars(
      rails,
      normalizedRails,
      componentId,
      infrastructure
    );
    const obstacles = extractPanelObstacles(normalizedRails, nextInfrastructure);
    const pHeight = 180 + normalizedRails.length * 240 + 100;

    const nextWires = wires.map((wire) => {
      const p1 = resolvePinPosition(wire.source, normalizedRails, pHeight, nextInfrastructure);
      const p2 = resolvePinPosition(wire.target, normalizedRails, pHeight, nextInfrastructure);
      if (!isValidWirePoint(p1) || !isValidWirePoint(p2)) return wire;

      const currentPoints = wire.route?.points;
      const currentFirst = currentPoints?.[0];
      const currentLast = currentPoints?.[currentPoints.length - 1];
      const endpointsMoved = !currentFirst || !currentLast ||
        Math.hypot(currentFirst.x - p1.x, currentFirst.y - p1.y) > 0.5 ||
        Math.hypot(currentLast.x - p2.x, currentLast.y - p2.y) > 0.5;

      const isSourceAffected = String(wire.source || "").includes(componentId) || String(wire.sourceComponentId || "") === componentId;
      const isTargetAffected = String(wire.target || "").includes(componentId) || String(wire.targetComponentId || "") === componentId;
      if (!endpointsMoved && !isSourceAffected && !isTargetAffected) return wire;

      delete wirePathsRef.current[wire.id];
      delete wireRouteMetaRef.current[wire.id];

      const sourceSide = inferTerminalDirection(wire.source, p1, normalizedRails, pHeight);
      const targetSide = inferTerminalDirection(wire.target, p2, normalizedRails, pHeight);
      const laneOffset = wire.color === "black" ? -WIRE_SPACING : wire.color === "brown" || wire.color === "orange" ? WIRE_SPACING : 0;
      const newRoute = calculateOrthogonalRoute(p1, p2, obstacles, {
        sourceSide,
        targetSide,
        laneOffset,
        sourcePin: wire.source,
        targetPin: wire.target,
      });
      return {
        ...wire,
        route: { mode: "orthogonal", points: newRoute },
        route_points: newRoute.length > 2 ? newRoute.slice(1, -1) : [],
      };
    });

    if (didMoveBusbar) {
      setInfrastructure(nextInfrastructure);
    }
    setRails(normalizedRails);
    setWires(nextWires);
    saveLayoutToDb(normalizedRails, nextWires, nextInfrastructure);
    setSelectedComponentId(componentId);
  };

  const handleToggleRail = (cId) => {
    let currentRailIdx = -1;
    for (let i = 0; i < rails.length; i++) {
      if ((rails[i].components || []).some((item) => item.id === cId)) {
        currentRailIdx = i;
        break;
      }
    }
    if (currentRailIdx === -1 || rails.length <= 1) return;
    const nextRailIdx = (currentRailIdx + 1) % rails.length;
    const targetRailId = rails[nextRailIdx].id;
    handleMoveToRail(targetRailId, cId);
  };

  // ADICIONAR COMPONENTE
  const handleAddComponent = async (e) => {
    e.preventDefault();
    const newId = `comp_${Date.now()}`;
    const polesCount = parseInt(newCompPoles, 10) || 1;
    const supplyType = newCompType === "breaker"
      ? (polesCount === 4 ? "Tetrapolar" : polesCount === 3 ? "Trifásico" : polesCount === 2 ? "Bifásico" : "Monofásico")
      : newCompSupplyType;
    const phaseConfig = phaseTypeConfig[supplyType] || phaseTypeConfig.Monofásico;
    const normalizedLabel = cleanDisplayText(newCompLabel) || "Circuito sem identificação";
    const currentList = project?.circuits || [];
    const nextCircuitNum = currentList.length + 1;
    const comp = {
      id: newId,
      type: newCompType,
      label: normalizedLabel,
      name: normalizedLabel,
      circuitLabel: normalizedLabel,
      circuitNumber: nextCircuitNum,
      description: "",
      current: parseInt(newCompCurrent, 10) || 16,
      curve: newCompCurve,
      poles: polesCount,
      phase: newCompType === "breaker" ? phaseConfig.phase : newCompPhase,
      supply_type: supplyType,
      conductorSection: parseInt(newCompCurrent, 10) >= 40 ? "10mm²" : "6mm²",
      status: "ON"
    };

    if (newCompType === "dps") {
      comp.dpsStatus = "OK";
    }

    const updated = rails.map(r => {
      if (r.id !== newCompRail) return r;
      // Adiciona limpando o spacer padrão se necessário
      const cleanList = r.components.filter(c => c.type !== "spacer");
      return { ...r, components: [...cleanList, comp] };
    });
    const normalizedRails = normalizeRailsLayout(updated);
    let nextWires = wires;
    if (newCompType === "breaker") {
      const gauge = parseInt(newCompCurrent, 10) >= 40 ? "10mm²" : "6mm²";
      const label = parseInt(newCompCurrent, 10) >= 40 ? "10 mm²" : "6 mm²";
      const phaseWires = Array.from({ length: polesCount }).flatMap((_, poleIndex) => {
        const isNeutralPole = polesCount === 4 && poleIndex === 3;
        const color = isNeutralPole ? "blue" : phaseWireColor(poleIndex);
        const conductorType = isNeutralPole ? "neutral" : "phase";
        const phaseName = isNeutralPole ? "N" : `L${poleIndex + 1}`;

        return [
          {
            id: `wire_${newId}_phase_in_${poleIndex}`,
            color,
            gauge,
            name: `${getConductorDisplayLabel({ color })} — ${normalizedLabel}`,
            circuit_id: newId,
            circuitName: normalizedLabel,
            circuitLabel: normalizedLabel,
            conductorType,
            phase: phaseName,
            source: `feed_in:${newId}:${poleIndex}`,
            target: `comp:${newId}:top:${poleIndex}`,
            label,
          },
          {
            id: `wire_${newId}_phase_out_${poleIndex}`,
            color,
            gauge,
            name: `${getConductorDisplayLabel({ color })} — ${normalizedLabel}`,
            circuit_id: newId,
            circuitName: normalizedLabel,
            circuitLabel: normalizedLabel,
            conductorType,
            phase: phaseName,
            source: `comp:${newId}:bottom:${poleIndex}`,
            target: `load_out:${newId}:${poleIndex}`,
            label,
          },
        ];
      });
      nextWires = [...wires, ...phaseWires];
    }
    const nextInfrastructure = upsertPanelLayoutMeta(infrastructure, {
      manualDeviceEdits: true,
      lastAction: "add-component",
      addedComponentIds: [newId],
    });

    let nextCircuits = currentList;
    let projectUpdates = {};
    if (newCompType === "breaker") {
      const newCircuit = {
        id: newId,
        circuit_id: newId,
        source_point_id: newId,
        circuit_number: nextCircuitNum,
        name: normalizedLabel,
        label: normalizedLabel,
        type: "Circuito",
        breaker_a: parseInt(newCompCurrent, 10) || 16,
        breaker_curve: newCompCurve || "B",
        breaker_poles: polesCount,
        phase: comp.phase,
        supply_type: supplyType,
        power_w: (parseInt(newCompCurrent, 10) || 16) * (supplyType === "Monofásico" ? 127 : 220),
        wire_gauge: parseInt(newCompCurrent, 10) >= 40 ? "10mm²" : "6mm²",
      };
      nextCircuits = [...currentList, newCircuit];
      projectUpdates.circuits = nextCircuits;
    } else if (newCompType === "dps") {
      projectUpdates.has_dps = true;
      projectUpdates.dps_omitted = false;
    } else if (newCompType === "dr") {
      projectUpdates.has_dr = true;
      projectUpdates.no_general_dr = false;
    }

    const layoutObj = { rails: normalizedRails, wires: nextWires, infrastructure: nextInfrastructure };
    const currentBoards = latestPanelBoardsRef.current.length > 0
      ? latestPanelBoardsRef.current
      : (panelBoards.length > 0 ? panelBoards : normalizePanelBoards(project));
    const nextBoards = currentBoards.map((board) => (
      board.id === activeBoardId ? { ...board, layout: layoutObj } : board
    ));

    projectUpdates.panel_boards = nextBoards;
    projectUpdates.panel_layout = layoutObj;

    const nextProject = { ...project, ...projectUpdates };
    const nextMetrics = calcProjectMetrics(nextProject);

    setRails(normalizedRails);
    setWires(nextWires);
    setInfrastructure(nextInfrastructure);
    setPanelBoards(nextBoards);
    setProject(nextProject);
    setMetrics(nextMetrics);
    setSelectedComponentId(newId);

    await persistPanelBoards(nextBoards, activeBoardId, {
      silent: true,
      circuits: nextCircuits,
      projectUpdates,
    });
  };

  // EXPORTAR SVG
  const handleExportSvg = async () => {
    if (!requireEditAccess("Exportar imagem SVG do quadro")) return;
    if (!svgRef.current) return;
    const auth = await authorizePlanExport({ projectId: project?.id, moduleKey: "panel", format: "SVG", label: "Quadro Elétrico" });
    if (!auth.allowed) return;
    const svgStr = new XMLSerializer().serializeToString(svgRef.current);
    const blob = new Blob([stampSvgWithPlanWatermark(svgStr, auth)], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `quadro_${activeBoardDisplayName || activeProjectDisplayName || "eletrico"}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // IMPRIMIR QUADRO
  const handlePrintBoard = async () => {
    if (!requireEditAccess("Imprimir quadro elétrico")) return;
    const auth = await authorizePlanExport({ projectId: project?.id, moduleKey: "panel", format: "PRINT", label: "Quadro Elétrico" });
    if (!auth.allowed) return;
    setSelectedComponentId("");
    setSelectedWireId("");
    setSelectedTextWireId("");
    setSelectedAnnotationId("");
    setSelectedInfrastructureId("");
    setWiringStart("");
    setWiringMode(false);
    setTimeout(() => {
      printPageWithPlanWatermark(auth);
    }, 200);
  };

  // WIRING INTERATIVO
  function handlePinClick(pinId) {
    if (wireMoveMode === "source" && selectedWireId) {
      if (isCableLocked(getEditableWire(selectedWireId))) return;
      commitWireEndpointMove(selectedWireId, "source", pinId);
      return;
    }
    if (wireMoveMode === "target" && selectedWireId) {
      if (isCableLocked(getEditableWire(selectedWireId))) return;
      commitWireEndpointMove(selectedWireId, "target", pinId);
      return;
    }

    if (!wiringMode) return;
    if (!wiringStart) {
      setWiringStart(pinId);
    } else {
      if (wiringStart === pinId) {
        setWiringStart("");
        return;
      }

      // PREVENÇÃO DE CABOS DUPLICADOS (Seção 15)
      const isDuplicate = wires.some((w) => {
        const s = String(w.source || w.originId || "");
        const t = String(w.target || w.destinationId || "");
        return (s === wiringStart && t === pinId) || (s === pinId && t === wiringStart);
      });
      if (isDuplicate) {
        toast({
          title: "Condutor duplicado",
          description: "Já existe uma conexão ativa entre estes dois terminais. A criação de cabos duplicados foi impedida.",
          variant: "destructive",
        });
        setWiringStart("");
        return;
      }

      // PREVENÇÃO DE CONEXÕES INVÁLIDAS E CURTO-CIRCUITOS (Seção 16 / NBR 5410)
      if (wiringStart.startsWith("comp:") && pinId.startsWith("comp:")) {
        const partsA = wiringStart.split(":");
        const partsB = pinId.split(":");
        if (partsA[1] === partsB[1] && partsA[3] === partsB[3] && partsA[2] !== partsB[2]) {
          toast({
            title: "Conexão tecnicamente inválida",
            description: "Não é permitido curto-circuitar a entrada e a saída do mesmo polo de um dispositivo.",
            variant: "destructive",
          });
          setWiringStart("");
          return;
        }
      }

      const startClass = getPinClassification(wiringStart, findComponentById);
      const targetClass = getPinClassification(pinId, findComponentById);

      if ((startClass === "ground" && targetClass === "phase") || (startClass === "phase" && targetClass === "ground")) {
        toast({
          title: "Curto-circuito proibido (NBR 5410)",
          description: "Conexão direta proibida entre condutor de proteção (PE) e condutor/terminal de fase (L).",
          variant: "destructive",
        });
        setWiringStart("");
        return;
      }

      if ((startClass === "neutral" && targetClass === "phase") || (startClass === "phase" && targetClass === "neutral")) {
        toast({
          title: "Curto-circuito proibido (NBR 5410)",
          description: "Conexão direta proibida entre neutro (N) e condutor/terminal de fase (L). Fases devem ser alimentadas pelos terminais de fase da rede (L1, L2, L3) ou pente de barramento.",
          variant: "destructive",
        });
        setWiringStart("");
        return;
      }

      if (startClass === "phase" && targetClass === "phase" && wiringStart.startsWith("terminal_left_top:") && pinId.startsWith("terminal_left_top:") && wiringStart !== pinId) {
        toast({
          title: "Curto-circuito entre fases (NBR 5410)",
          description: "Conexão direta proibida entre fases distintas de alimentação (L1/L2/L3).",
          variant: "destructive",
        });
        setWiringStart("");
        return;
      }

      if ((startClass === "ground" && targetClass === "neutral") || (startClass === "neutral" && targetClass === "ground")) {
        toast({
          title: "Violação de Esquema TN-S (NBR 5410, item 6.4.3.1)",
          description: "Neutro (N) e Proteção (PE) não devem ser interligados a jusante do ponto de separação no quadro de distribuição.",
          variant: "destructive",
        });
        setWiringStart("");
        return;
      }

      // Conectar
      let resolvedColor = wireColor;
      if (startClass === "neutral" || targetClass === "neutral") {
        resolvedColor = "blue";
      } else if (startClass === "ground" || targetClass === "ground") {
        resolvedColor = "green";
      }

      const p1 = resolvePinPosition(wiringStart, rails, panelHeight, infrastructure);
      const p2 = resolvePinPosition(pinId, rails, panelHeight, infrastructure);
      let initialPoints = [];
      if (isValidWirePoint(p1) && isValidWirePoint(p2)) {
        const obstacles = extractPanelObstacles(rails, infrastructure);
        const sourceSide = inferTerminalDirection(wiringStart, p1, rails, panelHeight);
        const targetSide = inferTerminalDirection(pinId, p2, rails, panelHeight);
        initialPoints = calculateOrthogonalRoute(p1, p2, obstacles, {
          sourceSide,
          targetSide,
          laneOffset: phaseLaneOffset(resolvedColor),
          sourcePin: wiringStart,
          targetPin: pinId,
        });
      }

      const manualName = cleanDisplayText(wireName);
      const manualDisplayText = cleanDisplayText(wireDisplayText);
      const newWire = {
        id: `wire_${Date.now()}`,
        name: manualName || `${getConductorDisplayLabel({ color: resolvedColor })} manual`,
        color: resolvedColor,
        gauge: wireGauge,
        section: wireGauge,
        conductorType: conductorTypeFromWire({ color: resolvedColor }),
        routeMode: "orthogonal",
        routingMode: "orthogonal",
        lineStyle: "solid",
        cornerRadius: DEFAULT_CABLE_CORNER_RADIUS,
        locked: false,
        visible: true,
        source: wiringStart,
        target: pinId,
        sourceComponentId: getCableComponentId(wiringStart),
        sourcePortId: wiringStart,
        targetComponentId: getCableComponentId(pinId),
        targetPortId: pinId,
        points: initialPoints,
        route: { mode: "orthogonal", points: initialPoints },
        route_points: initialPoints.length > 2 ? initialPoints.slice(1, -1) : [],
        originId: wiringStart,
        destinationId: pinId,
        label: wireGauge,
        labelMeta: manualDisplayText
          ? {
              text: manualDisplayText,
              hidden: false,
              fontSize: 7,
              rotation: wireColor === "green" || wireColor === "blue" ? 0 : -90,
            }
          : undefined,
      };
      const nextWires = [...wires, newWire];
      updateWires(nextWires);
      setSelectedWireId(newWire.id);
      setSelectedComponentId("");
      setActiveTab("wiring");
      setWiringStart("");
      // MODO CONTÍNUO (Sticky Tool): Mantém o Modo Conexão ativo para ligações consecutivas sem interrupção
      setHoveredPinId("");
      setWireName("");
      setWireDisplayText("");
      toast({
        title: "Condutor conectado com sucesso",
        description: `Ligação criada (${newWire.name || newWire.gauge}). Modo Conexão permanece ativo para novas ligações.`,
      });
    }
  };

  const handleResetLayout = () => {
    if (!window.confirm("Deseja realmente redefinir o quadro elétrico? Isso apagará todas as customizações.")) return;
    const rawLayout = generateDefaultPanelLayout(project, { forceDistribution: true });
    const def = isPrincipalBoard ? mergeSolarLayoutIntoPrincipal(project, rawLayout, { forceRegenerate: true }) : rawLayout;
    setRails(def.rails || []);
    setWires(def.wires || []);
    setInfrastructure(def.infrastructure || []);
    saveLayoutToDb(def.rails || [], def.wires || [], def.infrastructure || []);
    setSelectedComponentId("");
    setSelectedWireId("");
  };

  const handleClearWires = () => {
    setShowClearWiresModal(true);
  };

  const [optimizingWires, setOptimizingWires] = useState(false);

  // Otimização Inteligente dos Cabos do Quadro (CAD Orthogonal Routing)
  const handleOptimizeWires = async () => {
    if (!wires || wires.length === 0 || optimizingWires) {
      toast({
        title: "Nenhum cabo para otimizar",
        description: "Adicione conexões ou gere a fiação do quadro antes de otimizar.",
      });
      return;
    }

    setOptimizingWires(true);

    try {
      // 1. Salva snapshot no histórico para permitir desfazer (Ctrl+Z)
      pushLayoutHistory(makeLayoutSnapshot());
      layoutRedoRef.current = [];

      // 2. Executa otimização multicritério dos percursos
      const { optimizedWires, stats } = optimizePanelWiring({
        wires,
        rails,
        infrastructure,
        panelHeight,
        options: {
          minWireSpacing: 10,
          obstaclePadding: 8,
          portExitOffset: 24,
        },
      });

      // 3. Invalida cache de caminhos visuais para forçar redesenho na nova geometria
      wirePathsRef.current = {};
      wireRouteMetaRef.current = {};
      clearOrthogonalRouteCache();

      // 4. Aplica novo layout preservando conexões elétricas e persiste no banco
      updateWires(optimizedWires);

      const count = stats?.optimizedCount || optimizedWires.length;
      const bends = stats?.bendsReduced || 0;
      toast({
        title: "Fiação otimizada com sucesso!",
        description: `${count} condutor${count !== 1 ? "es" : ""} reorganizado${count !== 1 ? "s" : ""} em feixes compactos alinhados${bends > 0 ? ` (${bends} curva${bends !== 1 ? "s" : ""} eliminada${bends !== 1 ? "s" : ""})` : ""}.`,
      });
    } catch (err) {
      console.error("Erro ao otimizar fiação do quadro:", err);
      toast({
        variant: "destructive",
        title: "Erro ao otimizar fiação",
        description: "Não foi possível otimizar os cabos com segurança. O layout anterior foi mantido.",
      });
    } finally {
      setOptimizingWires(false);
    }
  };

  // Helper para atualizar propriedades do fio selecionado
  const handleUpdateWire = (wireId, field, value, options = {}) => {
    const shouldRemoveField = value === undefined || value === null || value === "";
    const buildFieldUpdates = (base = {}) => {
      if (shouldRemoveField) return {};
      const updates = { [field]: value };
      if (field === "color") {
        updates.conductorType = conductorTypeFromWire({ color: value });
      }
      if (field === "routeMode" || field === "routingMode") {
        updates.routeMode = value;
        updates.routingMode = value;
      }
      if (field === "source" || field === "target") {
        updates[`${field}PortId`] = value;
        updates[`${field}ComponentId`] = getCableComponentId(value);
      }
      if (field === "cornerRadius") {
        updates.cornerRadius = clampNumber(value, 0, 24, DEFAULT_CABLE_CORNER_RADIUS);
      }
      if (field === "locked") {
        updates.locked = Boolean(value);
      }
      if (field === "visible") {
        updates.visible = value !== false;
      }
      return buildWireRecordFromVisual(wireId, { ...base, ...updates });
    };
    let found = false;
    let updatedWire = null;
    const nextWires = wires.map((wire) => {
      if (wire.id !== wireId) return wire;
      found = true;
      if (!shouldRemoveField) {
        updatedWire = buildFieldUpdates(wire);
        return updatedWire;
      }
      const { [field]: removed, ...rest } = wire;
      void removed;
      updatedWire = rest;
      return rest;
    });
    
    if (!found && !shouldRemoveField) {
      // Allow editing of dynamically generated branch wires
      updatedWire = buildFieldUpdates();
      nextWires.push(updatedWire);
    }

    const cachedRoute = wireRouteMetaRef.current[wireId];
    if (cachedRoute) {
      let cachedWire = { ...(cachedRoute.wire || {}) };
      if (shouldRemoveField) {
        const { [field]: removed, ...rest } = cachedWire;
        void removed;
        cachedWire = rest;
      } else {
        cachedWire = { ...cachedWire, [field]: value };
        if (field === "color") {
          cachedWire.conductorType = conductorTypeFromWire({ color: value });
        }
      }

      const nextCachedWire = updatedWire || cachedWire;
      wireRouteMetaRef.current[wireId] = {
        ...cachedRoute,
        wire: nextCachedWire,
        color: nextCachedWire.color
          ? wireDisplayColor(normalizedWireColor(nextCachedWire))
          : cachedRoute.color,
        thickness: getEffectiveWireThickness(nextCachedWire, cachedRoute.thickness),
      };
    }
    
    updateWires(nextWires, options);
  };

  const clearMultiSelection = useCallback(() => {
    setSelectedComponentIds([]);
    setSelectedWireIds([]);
    setRails((prevRails) =>
      prevRails.map((r) => ({
        ...r,
        components: (r.components || []).map((c) => (c.selected ? { ...c, selected: false } : c)),
      }))
    );
    setWires((prevWires) =>
      prevWires.map((w) => (w.selected ? { ...w, selected: false } : w))
    );
  }, []);

  const executeMarqueeSelection = useCallback((marqueeBox) => {
    const result = queryMarqueeSelection({
      marqueeBox,
      rails,
      wires,
      resolvePinPositionFn: (pinId) => getPinCoords(pinId, rails, panelHeight, infrastructure),
      panelHeight,
      infrastructure,
      wireRouteMeta: wireRouteMetaRef.current,
      wirePaths: wirePathsRef.current,
    });

    const compIdSet = new Set(result.selectedComponentIds);
    const wireIdSet = new Set(result.selectedWireIds);

    setSelectedComponentIds(result.selectedComponentIds);
    setSelectedWireIds(result.selectedWireIds);

    if (result.selectedComponentIds.length === 1) {
      setSelectedComponentId(result.selectedComponentIds[0]);
    } else {
      setSelectedComponentId(result.selectedComponentIds[0] || "");
    }

    if (result.selectedWireIds.length === 1) {
      setSelectedWireId(result.selectedWireIds[0]);
    } else {
      setSelectedWireId(result.selectedWireIds[0] || "");
    }

    // Atribui selected: true aos objetos de componentes e fios
    setRails((prevRails) =>
      prevRails.map((r) => ({
        ...r,
        components: (r.components || []).map((c) => ({
          ...c,
          selected: compIdSet.has(String(c.id)),
        })),
      }))
    );

    setWires((prevWires) =>
      prevWires.map((w) => ({
        ...w,
        selected: wireIdSet.has(String(w.id)),
      }))
    );

    const totalFound = result.selectedComponentIds.length + result.selectedWireIds.length;
    if (totalFound > 0) {
      toast({
        title: "Seleção retangular realizada",
        description: `${result.selectedComponentIds.length} componente(s) e ${result.selectedWireIds.length} condutor(es) selecionado(s).`,
      });
    }
  }, [infrastructure, panelHeight, rails, toast, wires]);

  const handleBatchDelete = useCallback(async () => {
    const compsToDelete = new Set(selectedComponentIds);
    if (selectedComponentId) compsToDelete.add(String(selectedComponentId));
    rails.forEach((r) => {
      (r.components || []).forEach((c) => {
        if (c.selected) compsToDelete.add(String(c.id));
      });
    });

    const wiresToDelete = new Set(selectedWireIds);
    if (selectedWireId) wiresToDelete.add(String(selectedWireId));
    wires.forEach((w) => {
      if (w.selected) wiresToDelete.add(String(w.id));
    });

    if (compsToDelete.size === 0 && wiresToDelete.size === 0) {
      return false;
    }

    const deleteOutcome = executeBatchDelete({
      rails,
      wires,
      compsToDelete: Array.from(compsToDelete),
      wiresToDelete: Array.from(wiresToDelete),
      circuits: project?.circuits || [],
      isProtectedFn: isProtectedPanelComponent,
    });

    deleteOutcome.deletedWireIds.forEach((wireId) => {
      delete wirePathsRef.current[wireId];
      delete wireRouteMetaRef.current[wireId];
    });

    const normalizedRails = normalizeRailsLayout(deleteOutcome.nextRails);
    setRails(normalizedRails);
    updateWires(deleteOutcome.nextWires, { immediate: true });

    const nextInfrastructureBase = infrastructure.filter(
      (item) => !deleteOutcome.deletedComponentIds.some((compId) => infrastructureReferencesComponent(item, compId))
    );
    const nextInfrastructure = upsertPanelLayoutMeta(nextInfrastructureBase, {
      manualDeviceEdits: true,
      lastAction: "batch-delete",
      deletedComponentIds: deleteOutcome.deletedComponentIds,
      deletedCircuitRefs: deleteOutcome.deletedCircuitIds,
      deletedWireIds: deleteOutcome.deletedWireIds,
    });
    setInfrastructure(nextInfrastructure);

    saveLayoutToDb(normalizedRails, deleteOutcome.nextWires, nextInfrastructure);

    if (project?.id && deleteOutcome.deletedCircuitIds.length > 0) {
      const updatedProject = {
        ...project,
        circuits: deleteOutcome.nextCircuits,
      };
      setProject(updatedProject);
      backend.entities.Project.update(project.id, { circuits: deleteOutcome.nextCircuits }).catch((error) => {
        console.error("Erro ao sincronizar circuitos após exclusão em massa:", error);
      });
    }

    clearMultiSelection();
    setSelectedComponentId("");
    setSelectedWireId("");
    setSelectedRoutePoint(null);

    toast({
      title: "Exclusão em massa concluída",
      description: `${deleteOutcome.deletedComponentIds.length} componente(s) e ${deleteOutcome.deletedWireIds.length} condutor(es) foram removidos do quadro.`,
    });

    return true;
  }, [clearMultiSelection, infrastructure, project, rails, selectedComponentId, selectedComponentIds, selectedWireId, selectedWireIds, toast, updateWires, wires]);

  const selectComponent = (componentId) => {
    if (marqueeMode) return;
    setSelectedComponentId(componentId);
    setSelectedWireId("");
    setSelectedTextWireId("");
    setSelectedAnnotationId("");
    setSelectedInfrastructureId("");
    setSelectedRoutePoint(null);
    setActiveTab("components");
  };

  // Overlay de alta prioridade para o componente selecionado (sempre acima de barramentos e fios)
  const renderSelectedComponentOverlay = () => {
    if (!selectedComponentId || componentDrag?.active) return null;
    let found = null;
    rails.forEach((r, rIdx) => {
      const railY = 190 + rIdx * 240;
      let currentX = 160;
      (r.components || []).forEach((c) => {
        const compW = c.type === "spacer"
          ? (Number(c.poles) || 1) * (MOD + 2) - 2
          : (Number(c.poles) || 1) * MOD;
        const x = currentX;
        currentX += compW + 2;
        const y = railY - 45;
        if (c.id === selectedComponentId) {
          found = { component: c, rail: r, railIndex: rIdx, x, y, width: compW, height: BRK_H };
        }
      });
    });

    if (!found) return null;
    const { component: c, rail, railIndex, x, y, width: W, height: H } = found;

    const toolbarW = 176;
    const toolbarH = 28;
    const cx = x + W / 2;
    const bx = Math.max(16, Math.min(PANEL_W - toolbarW - 16, cx - toolbarW / 2));
    const by = y >= 64 ? y - toolbarH - 12 : y + H + 12;

    const currentSlot = Number(c.dinPosition ?? c.startDin ?? c.slot ?? 1);
    const poles = Math.max(1, Number(c.poles) || 1);
    const canMoveLeft = currentSlot > 1;
    const canMoveRight = currentSlot < (ROW_MAX - poles + 1);

    return (
      <g
        id="selected-component-overlay"
        className="no-select select-none"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Glow externo de seleção */}
        <rect
          x={x - 4}
          y={y - 4}
          width={W + 8}
          height={H + 8}
          rx="8"
          fill="#00d8b8"
          fillOpacity="0.12"
          stroke="#00d8b8"
          strokeWidth="1.2"
          pointerEvents="none"
        />

        {/* Borda técnica pontilhada */}
        <rect
          x={x - 2}
          y={y - 2}
          width={W + 4}
          height={H + 4}
          rx="6"
          fill="none"
          stroke="#00d8b8"
          strokeWidth="2.4"
          strokeDasharray="5,3"
          pointerEvents="none"
        />

        {/* 4 Grips nos cantos */}
        <rect x={x - 4} y={y - 4} width="5" height="5" fill="#00d8b8" rx="1" pointerEvents="none" />
        <rect x={x + W - 1} y={y - 4} width="5" height="5" fill="#00d8b8" rx="1" pointerEvents="none" />
        <rect x={x - 4} y={y + H - 1} width="5" height="5" fill="#00d8b8" rx="1" pointerEvents="none" />
        <rect x={x + W - 1} y={y + H - 1} width="5" height="5" fill="#00d8b8" rx="1" pointerEvents="none" />

        {/* Barra flutuante de ações rápidas */}
        <rect
          x={bx}
          y={by}
          width={toolbarW}
          height={toolbarH}
          rx="7"
          fill="#0f172a"
          stroke="#334155"
          strokeWidth="1.2"
          filter="url(#deviceShadow)"
        />

        {/* Botão Mover Esquerda */}
        <g
          className={canMoveLeft ? "cursor-pointer hover:opacity-85" : "opacity-30 cursor-not-allowed"}
          onClick={(e) => {
            e.stopPropagation();
            if (canMoveLeft) handleMoveComponent("left");
          }}
        >
          <title>Mover para esquerda (←)</title>
          <rect x={bx + 4} y={by + 4} width="24" height="20" rx="4" fill="#1e293b" />
          <text x={bx + 16} y={by + 17.5} fill="#ffffff" fontSize="12" fontWeight="bold" textAnchor="middle">←</text>
        </g>

        {/* Botão Mover Direita */}
        <g
          className={canMoveRight ? "cursor-pointer hover:opacity-85" : "opacity-30 cursor-not-allowed"}
          onClick={(e) => {
            e.stopPropagation();
            if (canMoveRight) handleMoveComponent("right");
          }}
        >
          <title>Mover para direita (→)</title>
          <rect x={bx + 32} y={by + 4} width="24" height="20" rx="4" fill="#1e293b" />
          <text x={bx + 44} y={by + 17.5} fill="#ffffff" fontSize="12" fontWeight="bold" textAnchor="middle">→</text>
        </g>

        {/* Botão Mudar Trilho */}
        <g
          className="cursor-pointer hover:opacity-85"
          onClick={(e) => {
            e.stopPropagation();
            handleToggleRail(c.id);
          }}
        >
          <title>Mover para outro trilho DIN</title>
          <rect x={bx + 60} y={by + 4} width="44" height="20" rx="4" fill="#0f4f49" stroke="#00d8b8" strokeWidth="0.8" />
          <text x={bx + 82} y={by + 17} fill="#00d8b8" fontSize="8" fontWeight="900" textAnchor="middle">TRILHO</text>
        </g>

        {/* Botão Duplicar */}
        <g
          className="cursor-pointer hover:opacity-85"
          onClick={(e) => {
            e.stopPropagation();
            handleDuplicateComponent(c.id);
          }}
        >
          <title>Duplicar componente</title>
          <rect x={bx + 108} y={by + 4} width="32" height="20" rx="4" fill="#1e293b" />
          <text x={bx + 124} y={by + 17} fill="#94a3b8" fontSize="7.5" fontWeight="bold" textAnchor="middle">COPIAR</text>
        </g>

        {/* Botão Apagar / Excluir */}
        <g
          className="cursor-pointer hover:opacity-85"
          onClick={(e) => {
            e.stopPropagation();
            handleDeleteComponent(c.id);
          }}
        >
          <title>Apagar disjuntor / componente (Del)</title>
          <rect x={bx + 144} y={by + 4} width="28" height="20" rx="4" fill="#dc2626" />
          <text x={bx + 158} y={by + 18} fill="#ffffff" fontSize="13" fontWeight="bold" textAnchor="middle">×</text>
        </g>
      </g>
    );
  };

  function getCombBusbarGroups(rail = {}) {
    const groups = [];
    let currentGroup = [];
    let currentX = 160;

    for (const c of rail.components || []) {
      const compW = c.type === "spacer"
        ? (Number(c.poles) || 1) * (MOD + 2) - 2
        : c.poles * MOD;
      const x = currentX;
      currentX += compW + 2;

      if (c.type === "breaker" || c.type === "dps" || c.type === "dr") {
        currentGroup.push({ c, x, width: compW });
      } else {
        if (currentGroup.length >= 2) {
          groups.push([...currentGroup]);
        }
        currentGroup = [];
      }
    }
    if (currentGroup.length >= 2) groups.push(currentGroup);
    return groups;
  }

  function getRailCombSegments(rail = {}) {
    const segments = [];
    let currentItems = [];
    let currentX = 160;

    for (const c of rail.components || []) {
      const compW = c.type === "spacer"
        ? (Number(c.poles) || 1) * (MOD + 2) - 2
        : (Number(c.poles) || 1) * MOD;
      const x = currentX;
      currentX += compW + 2;

      if (c.type === "breaker" || c.type === "dps" || c.type === "dr") {
        currentItems.push({ c, x, width: compW });
      } else {
        if (currentItems.length > 0) {
          segments.push(currentItems);
          currentItems = [];
        }
      }
    }
    if (currentItems.length > 0) segments.push(currentItems);

    return segments.map((items) => {
      const first = items[0];
      const last = items[items.length - 1];
      const poleSnapXs = [];
      for (const item of items) {
        const poles = Math.max(1, Number(item.c?.poles) || 1);
        for (let pi = 0; pi < poles; pi++) {
          poleSnapXs.push(Math.round(item.x + pi * MOD + 4));
        }
      }
      return {
        items,
        startX: Math.round(first.x),
        endX: Math.round(last.x + last.width),
        totalPoles: poleSnapXs.length,
        poleSnapXs,
      };
    });
  }

  function getMatchedCombSegment(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    for (let rIdx = 0; rIdx < rails.length; rIdx++) {
      const rail = rails[rIdx];
      const railY = 190 + rIdx * 240;
      const compY = railY - 45;
      const nearTopOrBottom =
        Math.abs(y - (compY - 4)) <= 34 ||
        Math.abs(y - (compY + BRK_H - 32)) <= 34 ||
        Math.abs(y - (compY + BRK_H - 4)) <= 34;
      if (!nearTopOrBottom) continue;

      const segments = getRailCombSegments(rail);
      const match = segments.find((seg) => x >= seg.startX - 18 && x <= seg.endX - 8);
      if (match) return match;
    }
    return null;
  }

  function getCombBusbarSnapPosition(infraId, rawX, rawY) {
    let bestX = rawX;
    let bestY = rawY;
    let minDiffY = Infinity;
    let minDiffX = Infinity;
    let snappedSegment = null;

    const SNAP_THRESHOLD_Y = 34;
    const SNAP_THRESHOLD_X = 30;

    const item = infrastructure.find((i) => i.id === infraId) || {};
    const isFlipped = Math.abs((Number(item.rotation) || 0) - 180) < 45;

    let matchedRailIndex = -1;
    rails.forEach((rail, rIdx) => {
      const railY = 190 + rIdx * 240;
      const compY = railY - 45;

      const breakerComps = (rail.components || []).filter(
        (c) => c.type === "breaker" || c.type === "dps" || c.type === "dr"
      );
      if (!breakerComps.length) return;

      const topY = compY - 4;
      const bottomYNormal = compY + BRK_H - 32;
      const bottomYFlipped = compY + BRK_H - 4;
      const candidateYs = isFlipped
        ? [bottomYFlipped, topY, bottomYNormal]
        : [topY, bottomYNormal, bottomYFlipped];

      candidateYs.forEach((snapY) => {
        const diffY = Math.abs(rawY - snapY);
        if (diffY <= SNAP_THRESHOLD_Y && diffY < minDiffY) {
          minDiffY = diffY;
          bestY = snapY;
          matchedRailIndex = rIdx;
        }
      });
    });

    if (matchedRailIndex >= 0) {
      const targetRail = rails[matchedRailIndex];
      const segments = getRailCombSegments(targetRail);
      segments.forEach((seg) => {
        seg.poleSnapXs.forEach((snapX) => {
          const diffX = Math.abs(rawX - snapX);
          if (diffX <= SNAP_THRESHOLD_X && diffX < minDiffX) {
            minDiffX = diffX;
            bestX = snapX;
            snappedSegment = seg;
          }
        });
      });
    }

    let nextWidth;
    if (snappedSegment) {
      const minW = Math.max(18, MOD - 8);
      const remainingPoles = snappedSegment.poleSnapXs.filter((px) => px >= bestX - 2).length;
      const maxFitWidth = Math.max(minW, remainingPoles * MOD - 8);
      const currentWidth = Number(item.width);

      if (!item.manuallyResized || !Number.isFinite(currentWidth) || currentWidth > maxFitWidth) {
        // Adapta automaticamente ao número de polos/disjuntores conectados sem sobrar barramento para fora
        nextWidth = maxFitWidth;
      } else {
        // Preserva redução manual feita pelo usuário em múltiplos de polos DIN
        const desiredPoles = Math.max(1, Math.min(remainingPoles, Math.round((currentWidth + 8) / MOD)));
        nextWidth = Math.max(minW, desiredPoles * MOD - 8);
      }
    }

    return {
      x: bestX,
      y: bestY,
      ...(Number.isFinite(nextWidth) ? { width: Math.round(nextWidth) } : {}),
    };
  }

  const renderRotationHandle = ({ key, centerX, centerY, handleX, handleY, onPointerDown, label = "Girar" }) => (
    <g key={key} className="cursor-grab active:cursor-grabbing" onPointerDown={onPointerDown}>
      <title>{label}</title>
      <line
        x1={centerX}
        y1={centerY}
        x2={handleX}
        y2={handleY}
        stroke="#00d8b8"
        strokeWidth="1.1"
        strokeDasharray="3,2"
        pointerEvents="none"
      />
      <circle cx={handleX} cy={handleY} r="8" fill="#ffffff" stroke="#00d8b8" strokeWidth="1.8" filter="url(#shadow)" />
      <path
        d={`M ${handleX - 3.5} ${handleY - 0.5}a3.8 3.8 0 1 1 2.3 3.5`}
        fill="none"
        stroke="#0f766e"
        strokeWidth="1.2"
        strokeLinecap="round"
        pointerEvents="none"
      />
      <path d={`M ${handleX + 0.3} ${handleY + 3.6}l3.2 0.3l-1.3 -2.8z`} fill="#0f766e" pointerEvents="none" />
    </g>
  );

  // Helper para renderizar barramentos pentes (comb busbars) sobre os componentes adjacentes
  const renderCombBusbars = () => {
    const freeCombBusbars = infrastructure.filter((item) => isFreeCombBusbarId(item?.id) && !item.deleted);
    return (
      <g id="comb-busbars">
        {rails.map((r, rIdx) => {
          const railY = 190 + rIdx * 240;
          const y = railY - 45;
          const groups = getCombBusbarGroups(r);

          return (
            <g key={`comb-rail-${r.id}`}>
              {groups.map((group, gIdx) => {
                const first = group[0];
                const last = group[group.length - 1];
                const defaultX = first.x + 4;
                const defaultWidth = (last.x + last.width) - first.x - 8;
                const defaultY = y - 4; // Logo acima do parafuso
                const combId = makeCombBusbarId(r.id, gIdx);
                const combSettings = infrastructure.find((item) => item.id === combId) || {};

                if (combSettings.deleted || combSettings.hidden) return null;

            const rawX = Number(combSettings.x);
            const rawY = Number(combSettings.y);
            const rawWidth = Number(combSettings.width);
            const bx = Number.isFinite(rawX) ? rawX : defaultX;
            const by = Number.isFinite(rawY) ? rawY : defaultY;
            const bw = clampNumber(rawWidth, 18, PANEL_W - 40, defaultWidth);
            const barHeight = clampNumber(combSettings.height, 4, 18, 8);
            const toothHeight = clampNumber(combSettings.toothHeight, 4, 22, 10);
            const conductorColor = combSettings.conductorColor || "#ca8a04";
            const strokeColor = combSettings.strokeColor || "#ca8a04";
            const fillColor = combSettings.color || "url(#combBusbar)";
            const xOffset = bx - defaultX;
            const isSelected = selectedInfrastructureId === combId;
            const label = String(combSettings.label || "").trim();
            const combRotation = Number(combSettings.rotation) || 0;
            const combCenterX = bx + bw / 2;
            const combCenterY = by + (barHeight + toothHeight) / 2;
            const combTransform = combRotation ? `rotate(${combRotation} ${combCenterX} ${combCenterY})` : undefined;

            return (
              <g
                key={combId}
                id={combId}
                transform={combTransform}
                opacity="0.95"
                className="cursor-move"
                onPointerDown={(event) => startInfraTextDrag(event, combId, bx, by)}
                onClick={(event) => {
                  event.stopPropagation();
                  if (!wiringMode && !wireMoveMode) selectInfrastructure(combId);
                }}
              >
                <title>Editar barramento pente</title>
                {isSelected && (
                  <rect
                    x={bx - 8}
                    y={by - 8}
                    width={bw + 16}
                    height={barHeight + toothHeight + 18}
                    rx="6"
                    fill="none"
                    stroke="#00d8b8"
                    strokeWidth="1.5"
                    strokeDasharray="4,3"
                    pointerEvents="none"
                  />
                )}
                {/* Barra de isolamento amarela (plástico do pente) */}
                <rect x={bx} y={by} width={bw} height={barHeight} rx="2" fill={fillColor} stroke={isSelected ? "#00d8b8" : strokeColor} strokeWidth={isSelected ? 1.3 : 0.8} filter="url(#shadow)" />
                <rect x={bx + 2} y={by + 2} width={Math.max(0, bw - 4)} height="2" fill="#ffffff" fillOpacity="0.4" pointerEvents="none" />
                
                {/* Dentes de cobre exatamente em cada polo de cada componente do grupo */}
                {group.map((item) => {
                  return Array.from({ length: item.c.poles }).map((_, pi) => {
                    const px = item.x + xOffset + pi * MOD + MOD / 2 - 2;
                    if (!isCombToothVisible(px, bx, bw)) return null;
                    return (
                      <rect
                        key={`${item.c.id}-${pi}`}
                        x={px}
                        y={by + barHeight}
                        width={COMB_TOOTH_WIDTH}
                        height={toothHeight}
                        fill={conductorColor}
                        stroke="#854d0e"
                        strokeWidth="0.5"
                        pointerEvents="none"
                      />
                    );
                  });
                })}
                {isSelected && (
                  <g>
                    <rect x={bx + Math.max(0, bw - 98)} y={by - 22} width="98" height="18" rx="4" fill="#0f172a" opacity="0.95" />
                    <text x={bx + Math.max(0, bw - 58)} y={by - 10} fill="#ffffff" fontSize="7" fontWeight="900" textAnchor="middle">
                      Barramento pente
                    </text>
                    {/* Botão Excluir */}
                    <g
                      className="cursor-pointer hover:opacity-80"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteInfrastructure(combId);
                      }}
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      <rect x={bx + Math.max(0, bw - 18)} y={by - 20} width="15" height="14" rx="3" fill="#ef4444" />
                      <text x={bx + Math.max(0, bw - 10.5)} y={by - 10} fill="#ffffff" fontSize="8" fontWeight="bold" textAnchor="middle">×</text>
                    </g>
                    <rect
                      x={bx - 7}
                      y={by + barHeight / 2 - 7}
                      width="10"
                      height={barHeight + toothHeight + 10}
                      rx="4"
                      fill="#ffffff"
                      stroke="#00d8b8"
                      strokeWidth="1.4"
                      className="cursor-ew-resize"
                      onPointerDown={(event) => startInfrastructureResizeDrag(event, combId, "left", { x: bx, y: by, width: bw })}
                    />
                    <rect
                      x={bx + bw - 3}
                      y={by + barHeight / 2 - 7}
                      width="10"
                      height={barHeight + toothHeight + 10}
                      rx="4"
                      fill="#ffffff"
                      stroke="#00d8b8"
                      strokeWidth="1.4"
                      className="cursor-ew-resize"
                      onPointerDown={(event) => startInfrastructureResizeDrag(event, combId, "right", { x: bx, y: by, width: bw })}
                    />
                    {renderRotationHandle({
                      key: `${combId}-rotate`,
                      centerX: combCenterX,
                      centerY: combCenterY,
                      handleX: combCenterX,
                      handleY: by - 31,
                      label: "Girar barramento",
                      onPointerDown: (event) => startRotationDrag(event, {
                        infraId: combId,
                        centerX: combCenterX,
                        centerY: combCenterY,
                        historyKey: `infra:${combId}`,
                        onSelect: () => selectInfrastructure(combId),
                      }),
                    })}
                  </g>
                )}
                {label && (
                  <text
                    x={combSettings.labelX ?? (bx + bw / 2)}
                    y={combSettings.labelY ?? (by - 7)}
                    fill={combSettings.labelColor || "#854d0e"}
                    fontSize={combSettings.fontSize || 8}
                    fontWeight="900"
                    textAnchor="middle"
                    pointerEvents="none"
                  >
                    {label}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      );
        })}
        {freeCombBusbars.map((combSettings) => {
          const combId = combSettings.id;
          const rawX = Number(combSettings.x);
          const rawY = Number(combSettings.y);
          const rawWidth = Number(combSettings.width);
          const bx = Number.isFinite(rawX) ? rawX : 220;
          const by = Number.isFinite(rawY) ? rawY : 360;
          const bw = clampNumber(rawWidth, 18, PANEL_W - 40, 180);
          const barHeight = clampNumber(combSettings.height, 4, 18, 8);
          const toothHeight = clampNumber(combSettings.toothHeight, 4, 22, 10);
          const toothGap = clampNumber(combSettings.toothGap, 8, 60, MOD);
          const conductorColor = combSettings.conductorColor || "#ca8a04";
          const strokeColor = combSettings.strokeColor || "#ca8a04";
          const fillColor = combSettings.color || "url(#combBusbar)";
          const isSelected = selectedInfrastructureId === combId;
          const label = String(combSettings.label || "").trim();
          const combRotation = Number(combSettings.rotation) || 0;
          const combCenterX = bx + bw / 2;
          const combCenterY = by + (barHeight + toothHeight) / 2;
          const combTransform = combRotation ? `rotate(${combRotation} ${combCenterX} ${combCenterY})` : undefined;
          const toothXs = [];
          const firstToothOffset = Number.isFinite(Number(combSettings.toothOffset))
            ? Number(combSettings.toothOffset)
            : Math.max(6, toothGap / 2 - COMB_TOOTH_WIDTH / 2);
          for (let px = bx + firstToothOffset; px <= bx + bw; px += toothGap) {
            if (isCombToothVisible(px, bx, bw)) toothXs.push(px);
          }

          return (
            <g
              key={combId}
              id={combId}
              transform={combTransform}
              opacity="0.95"
              className="cursor-move"
              onPointerDown={(event) => startInfraTextDrag(event, combId, bx, by)}
              onClick={(event) => {
                event.stopPropagation();
                if (!wiringMode && !wireMoveMode) selectInfrastructure(combId);
              }}
            >
              <title>Barramento pente livre</title>
              {isSelected && (
                <rect
                  x={bx - 8}
                  y={by - 8}
                  width={bw + 16}
                  height={barHeight + toothHeight + 18}
                  rx="6"
                  fill="none"
                  stroke="#00d8b8"
                  strokeWidth="1.5"
                  strokeDasharray="4,3"
                  pointerEvents="none"
                />
              )}
              <rect x={bx} y={by} width={bw} height={barHeight} rx="2" fill={fillColor} stroke={isSelected ? "#00d8b8" : strokeColor} strokeWidth={isSelected ? 1.3 : 0.8} filter="url(#shadow)" />
              <rect x={bx + 2} y={by + 2} width={Math.max(0, bw - 4)} height="2" fill="#ffffff" fillOpacity="0.4" pointerEvents="none" />
              {toothXs.map((px, index) => (
                <rect
                  key={`${combId}-tooth-${index}`}
                  x={px}
                  y={by + barHeight}
                  width={COMB_TOOTH_WIDTH}
                  height={toothHeight}
                  fill={conductorColor}
                  stroke="#854d0e"
                  strokeWidth="0.5"
                  pointerEvents="none"
                />
              ))}
              {isSelected && (
                <g>
                  <rect x={bx + Math.max(0, bw - 98)} y={by - 22} width="98" height="18" rx="4" fill="#0f172a" opacity="0.95" />
                  <text x={bx + Math.max(0, bw - 58)} y={by - 10} fill="#ffffff" fontSize="7" fontWeight="900" textAnchor="middle">
                    Pente livre
                  </text>
                  {/* Botão Excluir */}
                  <g
                    className="cursor-pointer hover:opacity-80"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteInfrastructure(combId);
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    <rect x={bx + Math.max(0, bw - 18)} y={by - 20} width="15" height="14" rx="3" fill="#ef4444" />
                    <text x={bx + Math.max(0, bw - 10.5)} y={by - 10} fill="#ffffff" fontSize="8" fontWeight="bold" textAnchor="middle">×</text>
                  </g>
                  <rect
                    x={bx - 7}
                    y={by + barHeight / 2 - 7}
                    width="10"
                    height={barHeight + toothHeight + 10}
                    rx="4"
                    fill="#ffffff"
                    stroke="#00d8b8"
                    strokeWidth="1.4"
                    className="cursor-ew-resize"
                    onPointerDown={(event) => startInfrastructureResizeDrag(event, combId, "left", { x: bx, y: by, width: bw })}
                  />
                  <rect
                    x={bx + bw - 3}
                    y={by + barHeight / 2 - 7}
                    width="10"
                    height={barHeight + toothHeight + 10}
                    rx="4"
                    fill="#ffffff"
                    stroke="#00d8b8"
                    strokeWidth="1.4"
                    className="cursor-ew-resize"
                    onPointerDown={(event) => startInfrastructureResizeDrag(event, combId, "right", { x: bx, y: by, width: bw })}
                  />
                  {renderRotationHandle({
                    key: `${combId}-rotate`,
                    centerX: combCenterX,
                    centerY: combCenterY,
                    handleX: combCenterX,
                    handleY: by - 31,
                    label: "Girar barramento",
                    onPointerDown: (event) => startRotationDrag(event, {
                      infraId: combId,
                      centerX: combCenterX,
                      centerY: combCenterY,
                      historyKey: `infra:${combId}`,
                      onSelect: () => selectInfrastructure(combId),
                    }),
                  })}
                </g>
              )}
              {label && (
                <text
                  x={combSettings.labelX ?? (bx + bw / 2)}
                  y={combSettings.labelY ?? (by - 7)}
                  fill={combSettings.labelColor || "#854d0e"}
                  fontSize={combSettings.fontSize || 8}
                  fontWeight="900"
                  textAnchor="middle"
                  pointerEvents="none"
                >
                  {label}
                </text>
              )}
            </g>
          );
        })}
      </g>
    );
  };

  const renderThreePhaseBusbars = () => {
    const bars = infrastructure.filter((item) => isThreePhaseBusbarId(item?.id) && !item.deleted);
    return (
      <g id="three-phase-busbars">
        {bars.map((item) => {
          const id = item.id;
          const bx = Number.isFinite(Number(item.x)) ? Number(item.x) : 220;
          const by = Number.isFinite(Number(item.y)) ? Number(item.y) : 360;
          const bw = clampNumber(item.width, 18, PANEL_W - 40, 48);
          const bh = clampNumber(item.height, 18, panelHeight - 100, 300);
          const rotation = Number(item.rotation) || 0;
          const cx = bx + bw / 2;
          const cy = by + bh / 2;
          const isSelected = selectedInfrastructureId === id;
          const transform = rotation ? `rotate(${rotation} ${cx} ${cy})` : undefined;
          const barW = Math.max(6, (bw - 16) / 3);
          const phaseColors = [COLORS.phaseA, COLORS.phaseB, COLORS.phaseC];
          const phaseLabels = ["L1", "L2", "L3"];
          
          return (
            <g
              key={id}
              id={id}
              transform={transform}
              className="cursor-move"
              onPointerDown={(event) => startInfraTextDrag(event, id, bx, by)}
              onClick={(event) => {
                event.stopPropagation();
                if (!wiringMode && !wireMoveMode) selectInfrastructure(id);
              }}
            >
              <title>Barramento Trifásico Industrial</title>
              {isSelected && (
                <rect x={bx - 6} y={by - 6} width={bw + 12} height={bh + 12} rx="4" fill="none" stroke="#00d8b8" strokeWidth="1.5" strokeDasharray="4,3" pointerEvents="none" />
              )}
              {/* Placa isoladora base em Poliéster reforçado com fibra de vidro (DMC vermelho/cinza escuro) */}
              <rect x={bx} y={by} width={bw} height={bh} rx="3" fill="#1e293b" stroke="#0f172a" strokeWidth="0.8" filter="url(#shadow)" />
              <rect x={bx + 2} y={by + 2} width={bw - 4} height={bh - 4} rx="2" fill="#334155" />
              
              {/* 3 Barras de Cobre Eletrolítico Maciço com Terminais Parafusados */}
              {[0, 1, 2].map((pIdx) => {
                const px = bx + 4 + pIdx * (barW + 3);
                return (
                  <g key={`copper-bar-${pIdx}`}>
                    {/* Barra de Cobre */}
                    <rect x={px} y={by + 6} width={barW} height={bh - 12} rx="1.5" fill="url(#brassGrad)" stroke="#92400e" strokeWidth="0.5" />
                    {/* Tarja de identificação de fase no topo */}
                    <rect x={px} y={by + 8} width={barW} height="5" rx="1" fill={phaseColors[pIdx]} />
                    <text x={px + barW / 2} y={by + 12} fill="#ffffff" fontSize="4.5" fontWeight="950" textAnchor="middle" pointerEvents="none">
                      {phaseLabels[pIdx]}
                    </text>
                    {/* Parafusos de fixação M6 ao longo da barra */}
                    {Array.from({ length: Math.max(2, Math.floor((bh - 30) / 45)) }).map((_, si) => {
                      const sy = by + 26 + si * 45;
                      return (
                        <g key={`screw-${pIdx}-${si}`}>
                          <circle cx={px + barW / 2} cy={sy} r="3" fill="#1e293b" />
                          <circle cx={px + barW / 2} cy={sy} r="2.2" fill="url(#metallicScrew)" stroke="#0f172a" strokeWidth="0.25" />
                          <line x1={px + barW / 2 - 1.5} y1={sy} x2={px + barW / 2 + 1.5} y2={sy} stroke="#f1f5f9" strokeWidth="0.5" />
                        </g>
                      );
                    })}
                  </g>
                );
              })}
              
              {isSelected && (
                <g>
                  <g
                    className="cursor-pointer hover:opacity-80"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteInfrastructure(id);
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    <rect x={cx + 12} y={by - 26} width="16" height="14" rx="3" fill="#ef4444" />
                    <text x={cx + 20} y={by - 16} fill="#ffffff" fontSize="8" fontWeight="bold" textAnchor="middle">×</text>
                  </g>
                  {renderRotationHandle({
                    key: `${id}-rotate`,
                    centerX: cx,
                    centerY: cy,
                    handleX: cx - 12,
                    handleY: by - 20,
                    label: "Girar",
                    onPointerDown: (event) => startRotationDrag(event, { infraId: id, centerX: cx, centerY: cy, historyKey: `infra:${id}`, onSelect: () => selectInfrastructure(id) })
                  })}
                </g>
              )}
              {item.label && (
                <text x={cx} y={by - 6} fill={item.labelColor || "#0f172a"} fontSize="8.5" fontWeight="900" textAnchor="middle" pointerEvents="none">
                  {item.label}
                </text>
              )}
            </g>
          );
        })}
      </g>
    );
  };

  const renderFreeDinRails = () => {
    const freeRails = infrastructure.filter((item) => isFreeDinRailId(item?.id) && !item.deleted);
    return (
      <g id="free-din-rails">
        {freeRails.map((item) => {
          const id = item.id;
          const bx = Number.isFinite(Number(item.x)) ? Number(item.x) : 220;
          const by = Number.isFinite(Number(item.y)) ? Number(item.y) : 360;
          const bw = clampNumber(item.width, 18, PANEL_W - 40, 180);
          const bh = clampNumber(item.height, 10, 40, 28);
          const rotation = Number(item.rotation) || 0;
          const cx = bx + bw / 2;
          const cy = by + bh / 2;
          const isSelected = selectedInfrastructureId === id;
          const transform = rotation ? `rotate(${rotation} ${cx} ${cy})` : undefined;
          const slotCount = Math.floor((bw - 30) / 24);
          
          return (
            <g
              key={id}
              id={id}
              transform={transform}
              className="cursor-move"
              onPointerDown={(event) => startInfraTextDrag(event, id, bx, by)}
              onClick={(event) => {
                event.stopPropagation();
                if (!wiringMode && !wireMoveMode) selectInfrastructure(id);
              }}
            >
              <title>Trilho DIN Livre EN 50022</title>
              {isSelected && (
                <rect x={bx - 4} y={by - 4} width={bw + 8} height={bh + 8} rx="3" fill="none" stroke="#00d8b8" strokeWidth="1.5" strokeDasharray="4,3" pointerEvents="none" />
              )}
              {/* Sombra de profundidade */}
              <rect x={bx} y={by} width={bw} height={bh} rx="2" fill="#0f172a" fillOpacity="0.12" filter="url(#railShadow)" />
              {/* Perfil metálico zincado */}
              <rect x={bx} y={by} width={bw} height={bh} rx="2" fill="url(#dinRailTopHat)" stroke="#475569" strokeWidth="0.85" />
              <line x1={bx + 2} y1={by + 2} x2={bx + bw - 2} y2={by + 2} stroke="#ffffff" strokeOpacity="0.8" strokeWidth="0.8" />
              <line x1={bx + 2} y1={by + bh - 2} x2={bx + bw - 2} y2={by + bh - 2} stroke="#334155" strokeOpacity="0.8" strokeWidth="0.8" />
              
              {/* Canal central com rasgos oblongos */}
              <rect x={bx + 2} y={by + bh / 2 - 4.5} width={bw - 4} height="9" fill="#64748b" fillOpacity="0.25" />
              {Array.from({ length: Math.max(1, slotCount) }).map((_, si) => {
                const sx = bx + 16 + si * 24;
                return (
                  <rect key={`free-slot-${si}`} x={sx - 5} y={by + bh / 2 - 2.5} width="10" height="5" rx="2.5" fill="url(#dinSlotHole)" stroke="#334155" strokeWidth="0.4" />
                );
              })}

              {/* Parafusos de extremidade */}
              <circle cx={bx + 8} cy={by + bh / 2} r="3.2" fill="url(#metallicScrew)" stroke="#1e293b" strokeWidth="0.4" pointerEvents="none" />
              <circle cx={bx + bw - 8} cy={by + bh / 2} r="3.2" fill="url(#metallicScrew)" stroke="#1e293b" strokeWidth="0.4" pointerEvents="none" />
              
              {isSelected && (
                <g>
                  <g
                    className="cursor-pointer hover:opacity-80"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteInfrastructure(id);
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    <rect x={cx + 12} y={by - 26} width="16" height="14" rx="3" fill="#ef4444" />
                    <text x={cx + 20} y={by - 16} fill="#ffffff" fontSize="8" fontWeight="bold" textAnchor="middle">×</text>
                  </g>
                  <rect x={bx - 6} y={cy - 6} width="8" height="12" rx="2" fill="#fff" stroke="#00d8b8" className="cursor-ew-resize" onPointerDown={(e) => startInfrastructureResizeDrag(e, id, "left", { x: bx, y: by, width: bw })} />
                  <rect x={bx + bw - 2} y={cy - 6} width="8" height="12" rx="2" fill="#fff" stroke="#00d8b8" className="cursor-ew-resize" onPointerDown={(e) => startInfrastructureResizeDrag(e, id, "right", { x: bx, y: by, width: bw })} />
                  {renderRotationHandle({
                    key: `${id}-rotate`,
                    centerX: cx,
                    centerY: cy,
                    handleX: cx - 12,
                    handleY: by - 20,
                    label: "Girar",
                    onPointerDown: (event) => startRotationDrag(event, { infraId: id, centerX: cx, centerY: cy, historyKey: `infra:${id}`, onSelect: () => selectInfrastructure(id) })
                  })}
                </g>
              )}
              {item.label && (
                <text x={cx} y={by - 6} fill={item.labelColor || "#334155"} fontSize="8.5" fontWeight="900" textAnchor="middle" pointerEvents="none">
                  {item.label}
                </text>
              )}
            </g>
          );
        })}
      </g>
    );
  };

  // Renders de componentes no SVG com Alto Realismo Técnico Industrial
  const renderBreaker = (c, x, y, isSelected) => {
    const W = c.poles * MOD;
    const isGen = c.isGeneral;
    const col = isGen ? "#ef4444" : (c.phase === "A" ? COLORS.phaseA : c.phase === "B" ? COLORS.phaseB : COLORS.phaseC);
    const displayLabel = getComponentDisplayLabel(c);
    const shortLabel = getCircuitShortLabel(getComponentCircuit(c) || c);
    const isTraced = tracedCircuitId && isComponentMatchingCircuit(c, tracedCircuitId);
    const isDimmed = tracedCircuitId && !isTraced;
    const compOpacity = isDimmed ? (isIsolatedView ? 0.08 : 0.38) : 1;
    
    // Clique para alternar alavanca
    const toggleBreaker = (e) => {
      e.stopPropagation();
      handleUpdateComponent("status", c.status === "ON" ? "OFF" : "ON");
    };

    return (
      <g
        key={c.id}
        opacity={compOpacity}
        className="cursor-pointer"
        onPointerDown={(event) => startComponentDrag(event, c.id)}
        onClick={(e) => {
          e.stopPropagation();
          selectComponent(c.id);
        }}
        onPointerUp={(e) => {
          if (!componentDrag?.active) {
            selectComponent(c.id);
          }
        }}
        onMouseEnter={() => setHoveredItem({
          type: "component",
          label: displayLabel,
          current: c.current,
          curve: c.curve,
          poles: c.poles,
          deviceType: c.type,
          phase: c.phase,
          status: c.status,
          dpsStatus: c.dpsStatus
        })}
        onMouseLeave={() => setHoveredItem(null)}
      >
        {/* Sombra de projeção técnica sobre o trilho */}
        <rect x={x + 1} y={y + 2} width={W - 2} height={BRK_H} rx="5" fill="#0f172a" fillOpacity="0.14" filter="url(#deviceShadow)" />

        {/* Corpo externo em Poliamida RAL 7035 com gradiente industrial */}
        <rect
          x={x}
          y={y}
          width={W}
          height={BRK_H}
          rx="5"
          fill="url(#breakerBody)"
          stroke={isSelected ? "#00d8b8" : "#475569"}
          strokeWidth={isSelected ? "2.5" : "1.1"}
        />
        
        {/* Bevel interno de estamparia plástica */}
        <rect x={x + 1} y={y + 1} width={W - 2} height={BRK_H - 2} rx="4" fill="none" stroke="#ffffff" strokeOpacity="0.75" strokeWidth="0.8" />
        
        {/* Ranhuras de ventilação e guias mecânicas laterais DIN */}
        <line x1={x} y1={y + 14} x2={x + 3.5} y2={y + 14} stroke="#64748b" strokeWidth="1.8" />
        <line x1={x + W - 3.5} y1={y + 14} x2={x + W} y2={y + 14} stroke="#64748b" strokeWidth="1.8" />
        <line x1={x} y1={y + BRK_H - 14} x2={x + 3.5} y2={y + BRK_H - 14} stroke="#64748b" strokeWidth="1.8" />
        <line x1={x + W - 3.5} y1={y + BRK_H - 14} x2={x + W} y2={y + BRK_H - 14} stroke="#64748b" strokeWidth="1.8" />

        {/* Divisórias modulares para disjuntores multipolares */}
        {c.poles > 1 && Array.from({ length: c.poles - 1 }).map((_, divIdx) => (
          <line
            key={`div-${divIdx}`}
            x1={x + (divIdx + 1) * MOD}
            y1={y + 2}
            x2={x + (divIdx + 1) * MOD}
            y2={y + BRK_H - 2}
            stroke="#94a3b8"
            strokeWidth="0.9"
            strokeDasharray="4,2"
          />
        ))}

        {/* Polos, gaiolas de fixação e parafusos de terminais */}
        {Array.from({ length: c.poles }).map((_, pi) => {
          const px = x + pi * MOD;
          const pinTopId = `comp:${c.id}:top:${pi}`;
          const pinBottomId = `comp:${c.id}:bottom:${pi}`;
          
          return (
            <g key={pi}>
              {/* Funil guia de entrada do cabo - Topo */}
              <path d={`M ${px + 5} ${y} L ${px + MOD - 5} ${y} L ${px + MOD - 6} ${y + 3} L ${px + 6} ${y + 3} Z`} fill="#334155" />
              {/* Gaiola metálica do parafuso Topo */}
              <rect x={px + 2.5} y={y + 4} width={MOD - 5} height="20" rx="3" fill="url(#screwCageGrad)" stroke="#334155" strokeWidth="0.8" />
              <circle cx={px + MOD / 2} cy={y + 14} r="5.5" fill="#0f172a" />
              <circle cx={px + MOD / 2} cy={y + 14} r="4.2" fill="url(#metallicScrew)" stroke="#0f172a" strokeWidth="0.3" />
              {/* Fenda combinada Pozidriv */}
              <line x1={px + MOD / 2 - 2.8} y1={y + 14} x2={px + MOD / 2 + 2.8} y2={y + 14} stroke="#cbd5e1" strokeWidth="1.1" />
              <line x1={px + MOD / 2} y1={y + 14 - 2.8} x2={px + MOD / 2} y2={y + 14 + 2.8} stroke="#cbd5e1" strokeWidth="1.1" />

              {/* Funil guia de saída do cabo - Base */}
              <path d={`M ${px + 5} ${y + BRK_H} L ${px + MOD - 5} ${y + BRK_H} L ${px + MOD - 6} ${y + BRK_H - 3} L ${px + 6} ${y + BRK_H - 3} Z`} fill="#334155" />
              {/* Gaiola metálica do parafuso Base */}
              <rect x={px + 2.5} y={y + BRK_H - 24} width={MOD - 5} height="20" rx="3" fill="url(#screwCageGrad)" stroke="#334155" strokeWidth="0.8" />
              <circle cx={px + MOD / 2} cy={y + BRK_H - 14} r="5.5" fill="#0f172a" />
              <circle cx={px + MOD / 2} cy={y + BRK_H - 14} r="4.2" fill="url(#metallicScrew)" stroke="#0f172a" strokeWidth="0.3" />
              <line x1={px + MOD / 2 - 2.8} y1={y + BRK_H - 14} x2={px + MOD / 2 + 2.8} y2={y + BRK_H - 14} stroke="#cbd5e1" strokeWidth="1.1" />
              <line x1={px + MOD / 2} y1={y + BRK_H - 14 - 2.8} x2={px + MOD / 2} y2={y + BRK_H - 14 + 2.8} stroke="#cbd5e1" strokeWidth="1.1" />

              {/* Indicador de fase gravado no polo */}
              <text x={px + MOD / 2} y={y + 32.5} fill="#1e293b" fontSize="7.5" textAnchor="middle" fontWeight="900">
                {polePhaseLabel(c, pi)}
              </text>

              {/* Pinos interativos de fiação */}
              {(wiringMode || !!wireMoveMode) && (
                <>
                  <circle cx={px + MOD / 2} cy={y + 14} r="9" fill={wiringStart === pinTopId ? "#00d8b8" : "#22c55e"} fillOpacity="0.85" className="animate-pulse" onClick={(e) => { e.stopPropagation(); handlePinClick(pinTopId); }} />
                  <circle cx={px + MOD / 2} cy={y + BRK_H - 14} r="9" fill={wiringStart === pinBottomId ? "#00d8b8" : "#22c55e"} fillOpacity="0.85" className="animate-pulse" onClick={(e) => { e.stopPropagation(); handlePinClick(pinBottomId); }} />
                </>
              )}
            </g>
          );
        })}

        {/* Linha técnica de recuo frontal da carcaça */}
        <line x1={x + 3} y1={y + 37} x2={x + W - 3} y2={y + 37} stroke="#cbd5e1" strokeWidth="1" />

        {/* Cavidades individuais de cada manopla com marcações IEC 60898-1 */}
        {Array.from({ length: c.poles }).map((_, pi) => {
          const px = x + pi * MOD;
          return (
            <g key={`cavity-${pi}`}>
              <rect
                x={px + MOD / 2 - 5.5}
                y={y + 39}
                width="11"
                height="28"
                rx="2"
                fill="#0f172a"
                stroke="#475569"
                strokeWidth="0.5"
              />
              {/* Marcações IEC I / O gravadas no fundo da cavidade mecânica */}
              <text x={px + MOD / 2} y={y + 44.5} fill="#64748b" fontSize="5.2" textAnchor="middle" fontWeight="900" pointerEvents="none">I</text>
              <text x={px + MOD / 2} y={y + 64} fill="#64748b" fontSize="5.2" textAnchor="middle" fontWeight="900" pointerEvents="none">O</text>
            </g>
          );
        })}

        {/* Manopla(s) e Barra de Intertravamento Mecânico para disjuntores multipolares */}
        {c.poles === 1 ? (
          <g onClick={toggleBreaker} className="cursor-pointer">
            {/* Alavanca monopolar */}
            <rect
              x={x + W / 2 - 4.5}
              y={c.status === "ON" ? y + 41 : y + 51}
              width="9"
              height="14"
              rx="1.5"
              fill={col}
              stroke="#1e293b"
              strokeWidth="0.6"
              className="transition-all duration-150"
            />
            {/* Ranhuras ergonômicas da alavanca */}
            <line x1={x + W / 2 - 3} y1={c.status === "ON" ? y + 45 : y + 55} x2={x + W / 2 + 3} y2={c.status === "ON" ? y + 45 : y + 55} stroke="#ffffff" strokeOpacity="0.6" strokeWidth="0.8" />
            <line x1={x + W / 2 - 3} y1={c.status === "ON" ? y + 48 : y + 58} x2={x + W / 2 + 3} y2={c.status === "ON" ? y + 48 : y + 58} stroke="#ffffff" strokeOpacity="0.6" strokeWidth="0.8" />
            <line x1={x + W / 2 - 3} y1={c.status === "ON" ? y + 51 : y + 61} x2={x + W / 2 + 3} y2={c.status === "ON" ? y + 51 : y + 61} stroke="#ffffff" strokeOpacity="0.6" strokeWidth="0.8" />
            <rect
              x={x + W / 2 - 4.5}
              y={c.status === "ON" ? y + 41 : y + 51}
              width="9"
              height="14"
              rx="1.5"
              fill="url(#toggleGlow)"
              className="transition-all duration-150 pointer-events-none"
            />
          </g>
        ) : (
          <g onClick={toggleBreaker} className="cursor-pointer">
            {/* Alavancas de cada polo */}
            {Array.from({ length: c.poles }).map((_, pi) => {
              const px = x + pi * MOD;
              return (
                <rect
                  key={`lever-p-${pi}`}
                  x={px + MOD / 2 - 4.5}
                  y={c.status === "ON" ? y + 41 : y + 51}
                  width="9"
                  height="14"
                  rx="1.5"
                  fill={col}
                  stroke="#1e293b"
                  strokeWidth="0.6"
                  className="transition-all duration-150"
                />
              );
            })}
            {/* Barra de acoplamento mecânico multipolar (Gang Bar) */}
            <rect
              x={x + MOD / 2 - 4.5}
              y={c.status === "ON" ? y + 44 : y + 54}
              width={(c.poles - 1) * MOD + 9}
              height="8"
              rx="2"
              fill="#1e293b"
              stroke="#0f172a"
              strokeWidth="0.7"
              className="transition-all duration-150"
            />
            {/* Friso de reforço na barra de união */}
            <line
              x1={x + MOD / 2 - 2}
              y1={c.status === "ON" ? y + 48 : y + 58}
              x2={x + (c.poles - 1) * MOD + MOD / 2 + 2}
              y2={c.status === "ON" ? y + 48 : y + 58}
              stroke="#475569"
              strokeWidth="1"
              className="transition-all duration-150 pointer-events-none"
            />
          </g>
        )}
        
        {/* Janela de inspeção de estado mecânico (Vermelho = Ligado / Verde = Desligado) */}
        <rect
          x={c.poles === 1 ? x + 2 : x + 3.5}
          y={y + 49}
          width={c.poles === 1 ? "3" : "4"}
          height="5.5"
          rx="0.8"
          fill={c.status === "ON" ? "#ef4444" : "#22c55e"}
          stroke="#1e293b"
          strokeWidth="0.4"
        />

        {/* Cartão de etiqueta de identificação técnica perfeitamente centralizado e enquadrado */}
        <rect
          x={c.poles === 1 ? x + 2 : x + 2.5}
          y={y + 68}
          width={c.poles === 1 ? W - 4 : W - 5}
          height="17"
          fill="#ffffff"
          rx="2.5"
          stroke="#94a3b8"
          strokeWidth="0.85"
        />
        {c.poles === 1 ? (
          <g>
            <text x={x + W / 2} y={y + 75.2} fill="#0f172a" fontSize="6.2" fontWeight="900" textAnchor="middle">
              {shortLabel ? (shortLabel.length <= 4 ? shortLabel : shortLabel.slice(0, 4)) : "DJ"}
            </text>
            <text x={x + W / 2} y={y + 82.2} fill="#dc2626" fontSize="5.6" fontWeight="900" textAnchor="middle">
              {`${c.curve || "C"}${c.current}`}
            </text>
          </g>
        ) : (
          <g>
            <text x={x + W / 2} y={y + 75.2} fill="#0f172a" fontSize={c.poles === 2 ? "5.6" : "6.5"} fontWeight="900" textAnchor="middle">
              {isGen ? "DJ GERAL" : (displayLabel ? displayLabel.slice(0, c.poles === 2 ? 10 : 18) : "DISJUNTOR")}
            </text>
            <text x={x + W / 2} y={y + 82.2} fill="#dc2626" fontSize={c.poles === 2 ? "5.2" : "5.6"} fontWeight="950" textAnchor="middle">
              {`${c.current}A/${c.curve || "C"} · ${c.poles}P`}
            </text>
          </g>
        )}

      </g>
    );
  };

  const renderDPS = (c, x, y, isSelected) => {
    const poles = Math.max(1, Number(c.poles) || 1);
    const W = poles * MOD;
    const isTraced = tracedCircuitId && isComponentMatchingCircuit(c, tracedCircuitId);
    const isDimmed = tracedCircuitId && !isTraced;
    const compOpacity = isDimmed ? (isIsolatedView ? 0.08 : 0.38) : 1;
    
    const toggleStatus = (e, poleIndex = 0) => {
      e.stopPropagation();
      const currentStatuses = Array.isArray(c.dpsStatuses)
        ? [...c.dpsStatuses]
        : Array.from({ length: poles }).map(() => c.dpsStatus || "OK");
      const nextStatus = currentStatuses[poleIndex] === "OK" ? "REPLACE" : "OK";
      currentStatuses[poleIndex] = nextStatus;
      handleUpdateComponentFields({
        dpsStatus: currentStatuses.every((s) => s === "OK") ? "OK" : "REPLACE",
        dpsStatuses: currentStatuses,
      });
    };

    return (
      <g
        key={c.id}
        opacity={compOpacity}
        className="cursor-pointer"
        onPointerDown={(event) => startComponentDrag(event, c.id)}
        onClick={(e) => {
          e.stopPropagation();
          selectComponent(c.id);
        }}
        onPointerUp={(e) => {
          if (!componentDrag?.active) {
            selectComponent(c.id);
          }
        }}
        onMouseEnter={() => setHoveredItem({
          type: "component",
          label: c.circuitLabel || c.name || c.label || "DPS",
          poles,
          deviceType: "dps",
          phase: c.phase,
          status: "ON",
          dpsStatus: c.dpsStatus || "OK",
        })}
        onMouseLeave={() => setHoveredItem(null)}
      >
        {/* Sombra */}
        <rect x={x + 1} y={y + 2} width={W - 2} height={BRK_H} rx="5" fill="#0f172a" fillOpacity="0.14" filter="url(#deviceShadow)" />

        {/* Corpo vermelho característico de DPS Classe II com gradiente */}
        <rect
          x={x}
          y={y}
          width={W}
          height={BRK_H}
          rx="5"
          fill="url(#dpsBody)"
          stroke={isSelected ? "#00d8b8" : "#7f1d1d"}
          strokeWidth={isSelected ? "2.5" : "1.2"}
        />
        <rect x={x + 1} y={y + 1} width={W - 2} height={BRK_H - 2} rx="4" fill="none" stroke="#ffffff" strokeOpacity="0.35" strokeWidth="0.8" />

        {/* Divisórias modulares entre cartuchos de DPS para modelos multipolares */}
        {poles > 1 && Array.from({ length: poles - 1 }).map((_, divIdx) => {
          const divX = x + (divIdx + 1) * MOD;
          return (
            <g key={`dps-div-${divIdx}`}>
              <line
                x1={divX}
                y1={y + 2}
                x2={divX}
                y2={y + BRK_H - 2}
                stroke="#520707"
                strokeWidth="1.2"
              />
              <line
                x1={divX + 0.6}
                y1={y + 3}
                x2={divX + 0.6}
                y2={y + BRK_H - 3}
                stroke="#f87171"
                strokeWidth="0.6"
                strokeOpacity="0.4"
              />
            </g>
          );
        })}

        {/* Cartuchos individuais de cada polo do DPS */}
        {Array.from({ length: poles }).map((_, pi) => {
          const px = x + pi * MOD;
          const pinTopId = `comp:${c.id}:top:${pi}`;
          const pinBottomId = `comp:${c.id}:bottom:${pi}`;
          const poleLabel = dpsPoleLabel(c, pi);
          const poleStatus = (Array.isArray(c.dpsStatuses) && c.dpsStatuses[pi]) || c.dpsStatus || "OK";

          return (
            <g key={`dps-pole-${pi}`}>
              {/* Guias do cartucho plugável */}
              <line x1={px + 3} y1={y + 24} x2={px + MOD - 3} y2={y + 24} stroke="#7f1d1d" strokeWidth="1" />
              <line x1={px + 3} y1={y + 64} x2={px + MOD - 3} y2={y + 64} stroke="#7f1d1d" strokeWidth="1" />

              {/* Parafuso Topo (Entrada de Linha / Fase / Neutro) */}
              <path d={`M ${px + 5} ${y} L ${px + MOD - 5} ${y} L ${px + MOD - 6} ${y + 3} L ${px + 6} ${y + 3} Z`} fill="#334155" />
              <rect x={px + 2.5} y={y + 4} width={MOD - 5} height="20" rx="3" fill="#7f1d1d" stroke="#520707" strokeWidth="0.8" />
              <circle cx={px + MOD / 2} cy={y + 14} r="5.5" fill="#1e293b" />
              <circle cx={px + MOD / 2} cy={y + 14} r="4.2" fill="url(#metallicScrew)" stroke="#0f172a" strokeWidth="0.3" />
              <line x1={px + MOD / 2 - 2.8} y1={y + 14} x2={px + MOD / 2 + 2.8} y2={y + 14} stroke="#fecaca" strokeWidth="1.1" />
              <line x1={px + MOD / 2} y1={y + 14 - 2.8} x2={px + MOD / 2} y2={y + 14 + 2.8} stroke="#fecaca" strokeWidth="1.1" />

              {/* Parafuso Base (Saída de Terra PE) */}
              <path d={`M ${px + 5} ${y + BRK_H} L ${px + MOD - 5} ${y + BRK_H} L ${px + MOD - 6} ${y + BRK_H - 3} L ${px + 6} ${y + BRK_H - 3} Z`} fill="#334155" />
              <rect x={px + 2.5} y={y + BRK_H - 24} width={MOD - 5} height="20" rx="3" fill="#7f1d1d" stroke="#520707" strokeWidth="0.8" />
              <circle cx={px + MOD / 2} cy={y + BRK_H - 14} r="5.5" fill="#1e293b" />
              <circle cx={px + MOD / 2} cy={y + BRK_H - 14} r="4.2" fill="url(#metallicScrew)" stroke="#0f172a" strokeWidth="0.3" />
              <line x1={px + MOD / 2 - 2.8} y1={y + BRK_H - 14} x2={px + MOD / 2 + 2.8} y2={y + BRK_H - 14} stroke="#fecaca" strokeWidth="1.1" />
              <line x1={px + MOD / 2} y1={y + BRK_H - 14 - 2.8} x2={px + MOD / 2} y2={y + BRK_H - 14 + 2.8} stroke="#fecaca" strokeWidth="1.1" />

              {/* Janela de Status Óptica do Varistor (Verde = OK / Vermelho = DEFEITO) */}
              <rect x={px + 3.5} y={y + 26} width={MOD - 7} height="13" rx="2" fill="#0f172a" stroke="#450a0a" strokeWidth="0.6" />
              <rect
                x={px + 4.5}
                y={y + 27}
                width={MOD - 9}
                height="11"
                rx="1.5"
                fill={poleStatus === "OK" ? COLORS.dpsGreen : "#ef4444"}
                onClick={(e) => toggleStatus(e, pi)}
                className="transition-colors duration-150"
              />
              {/* Brilho da lente da janela óptica */}
              <rect x={px + 5.5} y={y + 28} width={MOD - 11} height="4" rx="1" fill="#ffffff" fillOpacity="0.4" pointerEvents="none" />
              <text x={px + MOD / 2} y={y + 35} fill="#ffffff" fontSize="6.2" fontWeight="950" textAnchor="middle" pointerEvents="none">
                {poleStatus}
              </text>

              {/* Símbolo de Raio de Alta Tensão */}
              <polygon
                points={`${px + MOD / 2},${y + 42} ${px + MOD / 2 + 4.5},${y + 49} ${px + MOD / 2 + 1.5},${y + 49} ${px + MOD / 2 + 3.5},${y + 59} ${px + MOD / 2 - 4.5},${y + 50} ${px + MOD / 2 - 1.5},${y + 50}`}
                fill="#fbbf24"
                stroke="#b45309"
                strokeWidth="0.6"
              />

              {/* Cartão de etiqueta técnica com normas IEC 61643-11 */}
              <rect x={px + 1.5} y={y + 66} width={MOD - 3} height="18.5" fill="#ffffff" rx="2" stroke="#7f1d1d" strokeWidth="0.85" />
              <text x={px + MOD / 2} y={y + 72} fill="#0f172a" fontSize="4.8" fontWeight="950" textAnchor="middle">
                DPS-{poleLabel}
              </text>
              <text x={px + MOD / 2} y={y + 77.5} fill="#b91c1c" fontSize="5.2" fontWeight="950" textAnchor="middle">20 kA</text>
              <text x={px + MOD / 2} y={y + 82.5} fill="#64748b" fontSize="4.2" fontWeight="800" textAnchor="middle">275V</text>

              {/* Pinos interativos de fiação */}
              {(wiringMode || !!wireMoveMode) && (
                <>
                  <circle
                    cx={px + MOD / 2}
                    cy={y + 14}
                    r="9"
                    fill={wiringStart === pinTopId ? "#00d8b8" : "#22c55e"}
                    fillOpacity="0.85"
                    className="animate-pulse"
                    onClick={(e) => { e.stopPropagation(); handlePinClick(pinTopId); }}
                  />
                  <circle
                    cx={px + MOD / 2}
                    cy={y + BRK_H - 14}
                    r="9"
                    fill={wiringStart === pinBottomId ? "#00d8b8" : "#22c55e"}
                    fillOpacity="0.85"
                    className="animate-pulse"
                    onClick={(e) => { e.stopPropagation(); handlePinClick(pinBottomId); }}
                  />
                </>
              )}
            </g>
          );
        })}

        {isTraced && (
          <rect
            x={x - 3}
            y={y - 3}
            width={W + 6}
            height={BRK_H + 6}
            rx="7"
            fill="none"
            stroke="#00d8b8"
            strokeWidth="2.5"
            strokeDasharray="6,3"
            pointerEvents="none"
          />
        )}

      </g>
    );
  };

  const renderDR = (c, x, y, isSelected) => {
    const W = c.poles * MOD;
    const isTraced = tracedCircuitId && isComponentMatchingCircuit(c, tracedCircuitId);
    const isDimmed = tracedCircuitId && !isTraced;
    const compOpacity = isDimmed ? (isIsolatedView ? 0.08 : 0.38) : 1;
    
    const toggleDR = (e) => {
      e.stopPropagation();
      handleUpdateComponent("status", c.status === "ON" ? "OFF" : "ON");
    };

    return (
      <g
        key={c.id}
        opacity={compOpacity}
        className="cursor-pointer"
        onPointerDown={(event) => startComponentDrag(event, c.id)}
        onClick={(e) => {
          e.stopPropagation();
          selectComponent(c.id);
        }}
        onPointerUp={(e) => {
          if (!componentDrag?.active) {
            selectComponent(c.id);
          }
        }}
      >
        {/* Sombra */}
        <rect x={x + 1} y={y + 2} width={W - 2} height={BRK_H} rx="5" fill="#0f172a" fillOpacity="0.14" filter="url(#deviceShadow)" />

        {/* Corpo robusto em Poliamida cinza com gradiente */}
        <rect
          x={x}
          y={y}
          width={W}
          height={BRK_H}
          rx="5"
          fill="url(#drBody)"
          stroke={isSelected ? "#00d8b8" : "#475569"}
          strokeWidth={isSelected ? "2.5" : "1.2"}
        />
        <rect x={x + 1} y={y + 1} width={W - 2} height={BRK_H - 2} rx="4" fill="none" stroke="#ffffff" strokeOpacity="0.75" strokeWidth="0.8" />

        {/* Divisórias entre polos */}
        {c.poles > 1 && Array.from({ length: c.poles - 1 }).map((_, divIdx) => (
          <line
            key={`dr-div-${divIdx}`}
            x1={x + (divIdx + 1) * MOD}
            y1={y + 2}
            x2={x + (divIdx + 1) * MOD}
            y2={y + BRK_H - 2}
            stroke="#cbd5e1"
            strokeWidth="0.8"
            strokeDasharray="4,2"
          />
        ))}

        {/* Parafusos de terminais */}
        {Array.from({ length: c.poles }).map((_, pi) => {
          const px = x + pi * MOD;
          const pinTopId = `comp:${c.id}:top:${pi}`;
          const pinBottomId = `comp:${c.id}:bottom:${pi}`;
          
          return (
            <g key={pi}>
              <path d={`M ${px + 5} ${y} L ${px + MOD - 5} ${y} L ${px + MOD - 6} ${y + 3} L ${px + 6} ${y + 3} Z`} fill="#334155" />
              <rect x={px + 2.5} y={y + 4} width={MOD - 5} height="20" rx="3" fill="url(#screwCageGrad)" stroke="#334155" strokeWidth="0.8" />
              <circle cx={px + MOD / 2} cy={y + 14} r="5.5" fill="#0f172a" />
              <circle cx={px + MOD / 2} cy={y + 14} r="4.2" fill="url(#metallicScrew)" stroke="#0f172a" strokeWidth="0.3" />
              <line x1={px + MOD / 2 - 2.8} y1={y + 14} x2={px + MOD / 2 + 2.8} y2={y + 14} stroke="#cbd5e1" strokeWidth="1.1" />
              <line x1={px + MOD / 2} y1={y + 14 - 2.8} x2={px + MOD / 2} y2={y + 14 + 2.8} stroke="#cbd5e1" strokeWidth="1.1" />

              <path d={`M ${px + 5} ${y + BRK_H} L ${px + MOD - 5} ${y + BRK_H} L ${px + MOD - 6} ${y + BRK_H - 3} L ${px + 6} ${y + BRK_H - 3} Z`} fill="#334155" />
              <rect x={px + 2.5} y={y + BRK_H - 24} width={MOD - 5} height="20" rx="3" fill="url(#screwCageGrad)" stroke="#334155" strokeWidth="0.8" />
              <circle cx={px + MOD / 2} cy={y + BRK_H - 14} r="5.5" fill="#0f172a" />
              <circle cx={px + MOD / 2} cy={y + BRK_H - 14} r="4.2" fill="url(#metallicScrew)" stroke="#0f172a" strokeWidth="0.3" />
              <line x1={px + MOD / 2 - 2.8} y1={y + BRK_H - 14} x2={px + MOD / 2 + 2.8} y2={y + BRK_H - 14} stroke="#cbd5e1" strokeWidth="1.1" />
              <line x1={px + MOD / 2} y1={y + BRK_H - 14 - 2.8} x2={px + MOD / 2} y2={y + BRK_H - 14 + 2.8} stroke="#cbd5e1" strokeWidth="1.1" />

              <text x={px + MOD / 2} y={y + 31} fill="#1e293b" fontSize="7.5" textAnchor="middle" fontWeight="900">
                {drPoleLabel(c, pi)}
              </text>

              {/* Pinos interativos de fiação */}
              {(wiringMode || !!wireMoveMode) && (
                <>
                  <circle cx={px + MOD / 2} cy={y + 14} r="9" fill={wiringStart === pinTopId ? "#00d8b8" : "#22c55e"} fillOpacity="0.85" className="animate-pulse" onClick={(e) => { e.stopPropagation(); handlePinClick(pinTopId); }} />
                  <circle cx={px + MOD / 2} cy={y + BRK_H - 14} r="9" fill={wiringStart === pinBottomId ? "#00d8b8" : "#22c55e"} fillOpacity="0.85" className="animate-pulse" onClick={(e) => { e.stopPropagation(); handlePinClick(pinBottomId); }} />
                </>
              )}
            </g>
          );
        })}

        {/* Botão de Teste mecânico "T" com textura ergonômica */}
        <g id={`dr-test-btn-${c.id}`}>
          <rect x={x + 5.5} y={y + 36} width="15" height="12" rx="2.5" fill="#00d8b8" stroke="#0f766e" strokeWidth="0.8" />
          <rect x={x + 7} y={y + 37.5} width="12" height="3" fill="#ffffff" fillOpacity="0.4" rx="1" />
          <text x={x + 13} y={y + 44.5} fill="#ffffff" fontSize="7.5" fontWeight="950" textAnchor="middle" pointerEvents="none">T</text>
          <text x={x + 13} y={y + 53} fill="#64748b" fontSize="4.2" fontWeight="800" textAnchor="middle" pointerEvents="none">Test Mensal</text>
        </g>

        {/* Cavidade e Alavanca do DR */}
        <g>
          <rect x={x + W / 2 + 1} y={y + 39} width="12" height="28" rx="2" fill="#0f172a" stroke="#475569" strokeWidth="0.5" />
          {/* Marcações IEC I / O gravadas no fundo da cavidade mecânica */}
          <text x={x + W / 2 + 7} y={y + 44.5} fill="#64748b" fontSize="5.2" textAnchor="middle" fontWeight="900" pointerEvents="none">I</text>
          <text x={x + W / 2 + 7} y={y + 64} fill="#64748b" fontSize="5.2" textAnchor="middle" fontWeight="900" pointerEvents="none">O</text>
        </g>
        <rect
          x={x + W / 2 + 2.5}
          y={c.status === "ON" ? y + 41 : y + 51}
          width="9"
          height="14"
          rx="1.5"
          fill="#00d8b8"
          stroke="#00d8b8"
          strokeWidth="0.5"
          className="transition-all duration-150 cursor-pointer"
          onClick={toggleDR}
        />
        <rect
          x={x + W / 2 + 2.5}
          y={c.status === "ON" ? y + 41 : y + 51}
          width="9"
          height="14"
          rx="1.5"
          fill="url(#toggleGlow)"
          className="transition-all duration-150 pointer-events-none"
        />

        {/* Cartão de etiqueta de identificação embutido */}
        <rect x={x + 2.5} y={y + 68} width={W - 5} height="17" fill="#ffffff" rx="2.5" stroke="#94a3b8" strokeWidth="0.85" />
        <text x={x + W / 2} y={y + 75.2} fill="#0f172a" fontSize={c.poles === 2 ? "5.6" : "6.6"} fontWeight="900" textAnchor="middle">
          {(c.label || "IDR").slice(0, c.poles === 2 ? 10 : 16)}
        </text>
        <text x={x + W / 2} y={y + 82.2} fill="#0284c7" fontSize={c.poles === 2 ? "5.0" : "5.6"} fontWeight="950" textAnchor="middle">
          {c.poles === 2 ? `${c.current}A · 30mA` : `${c.current}A / IΔn 30mA`}
        </text>

        {isTraced && (
          <rect
            x={x - 3}
            y={y - 3}
            width={W + 6}
            height={BRK_H + 6}
            rx="7"
            fill="none"
            stroke="#00d8b8"
            strokeWidth="2.5"
            strokeDasharray="6,3"
            pointerEvents="none"
          />
        )}

      </g>
    );
  };

  const renderSpacer = (c, x, y) => {
    const W = (Number(c.poles) || 1) * (MOD + 2) - 2;
    const badgeW = Math.min(W - 8, Math.max(96, (c.label || "").length * 8.8 + 20));
    const isTraced = tracedCircuitId && isComponentMatchingCircuit(c, tracedCircuitId);
    const isDimmed = tracedCircuitId && !isTraced;
    const compOpacity = isDimmed ? (isIsolatedView ? 0.08 : 0.38) : 1;
    return (
      <g key={c.id} opacity={compOpacity}>
        {/* Área tracejada discreta de reserva deixando transparecer o trilho DIN */}
        <rect
          x={x + 1}
          y={y}
          width={W - 2}
          height={BRK_H}
          rx="4"
          fill="#f8fafc"
          fillOpacity="0.05"
          stroke="#94a3b8"
          strokeWidth="1.1"
          strokeDasharray="5,4"
          pointerEvents="none"
        />
        {/* Badge de contraste central para manter 100% legível sobre o trilho */}
        {showLegend && W >= 32 && (
          <>
            <rect
              x={x + W / 2 - badgeW / 2}
              y={y + BRK_H / 2 - (W < 56 ? 12 : 17)}
              width={badgeW}
              height={W < 56 ? 24 : 34}
              rx="5"
              fill="#ffffff"
              fillOpacity="0.95"
              stroke="#cbd5e1"
              strokeWidth="0.9"
              pointerEvents="none"
            />
            <text x={x + W / 2} y={y + BRK_H / 2 + (W < 56 ? 4 : -3)} fill="#1e293b" fontSize={W < 56 ? "6.8" : "9"} fontWeight="900" textAnchor="middle" pointerEvents="none">
              {W < 56 ? "RESERVA" : (c.label || "RESERVA")}
            </text>
            {W >= 56 && (
              <text x={x + W / 2} y={y + BRK_H / 2 + 10} fill="#475569" fontSize="7.8" fontWeight="800" textAnchor="middle" pointerEvents="none">
                {c.poles} Módulos DIN ({W}mm)
              </text>
            )}
          </>
        )}
      </g>
    );
  };

  const renderBorne = (c, x, y, isSelected) => {
    const W = 14;
    const pinTopId = `comp:${c.id}:top:0`;
    const pinBottomId = `comp:${c.id}:bottom:0`;
    const isTraced = tracedCircuitId && isComponentMatchingCircuit(c, tracedCircuitId);
    const isDimmed = tracedCircuitId && !isTraced;
    const compOpacity = isDimmed ? (isIsolatedView ? 0.08 : 0.38) : 1;
    
    // Cor-código técnica para Bornes baseados em função (Neutro = Azul, Terra = Verde/Amarelo, Fase = Cinza/Marrom)
    let bodyColor = "#475569";
    let centerColor = "#64748b";
    let textColor = "#ffffff";
    let isGroundTwoTone = false;
    
    const labelUpper = (c.label || "").toUpperCase();
    if (labelUpper.includes("N")) {
      bodyColor = "#1e3a8a"; // Azul Neutro
      centerColor = "#00d8b8";
    } else if (labelUpper.includes("PE") || labelUpper.includes("TERRA") || labelUpper.includes("G")) {
      bodyColor = "#14532d"; // Verde Terra
      centerColor = "#16a34a";
      isGroundTwoTone = true;
    } else {
      bodyColor = "#475569"; // Cinza Fase
      centerColor = "#64748b";
    }

    return (
      <g
        key={c.id}
        opacity={compOpacity}
        className="cursor-pointer"
        onPointerDown={(event) => startComponentDrag(event, c.id)}
        onClick={(e) => {
          e.stopPropagation();
          selectComponent(c.id);
        }}
        onPointerUp={(e) => {
          if (!componentDrag?.active) {
            selectComponent(c.id);
          }
        }}
      >
        {/* Sombra */}
        <rect x={x + 0.5} y={y + 2} width={W - 1} height={BRK_H} rx="2" fill="#0f172a" fillOpacity="0.14" filter="url(#deviceShadow)" />

        {/* Corpo modular do borne SAK */}
        <rect
          x={x}
          y={y}
          width={W}
          height={BRK_H}
          rx="2"
          fill={bodyColor}
          stroke={isSelected ? "#00d8b8" : "#1e293b"}
          strokeWidth={isSelected ? "2.5" : "0.8"}
        />
        {/* Faixa central de contraste */}
        <rect x={x + 2} y={y + 4} width={W - 4} height={BRK_H - 8} fill={centerColor} rx="1" />
        
        {/* Se for terra, listras verde-amarelas técnicas */}
        {isGroundTwoTone && (
          <g pointerEvents="none">
            <line x1={x + 2} y1={y + 32} x2={x + W - 2} y2={y + 32} stroke="#facc15" strokeWidth="4" />
            <line x1={x + 2} y1={y + BRK_H - 32} x2={x + W - 2} y2={y + BRK_H - 32} stroke="#facc15" strokeWidth="4" />
          </g>
        )}
        
        {/* Ponto de teste e parafuso de fixação do borne Topo */}
        <rect x={x + 2.5} y={y + 11} width={W - 5} height="14" fill="url(#metallicScrew)" stroke="#0f172a" strokeWidth="0.35" rx="1.5" />
        <circle cx={x + W / 2} cy={y + 18} r="2.8" fill="#1e293b" />
        <line x1={x + W / 2 - 1.8} y1={y + 18} x2={x + W / 2 + 1.8} y2={y + 18} stroke="#94a3b8" strokeWidth="0.7" />

        {/* Ponto de teste e parafuso de fixação do borne Base */}
        <rect x={x + 2.5} y={y + BRK_H - 25} width={W - 5} height="14" fill="url(#metallicScrew)" stroke="#0f172a" strokeWidth="0.35" rx="1.5" />
        <circle cx={x + W / 2} cy={y + BRK_H - 18} r="2.8" fill="#1e293b" />
        <line x1={x + W / 2 - 1.8} y1={y + BRK_H - 18} x2={x + W / 2 + 1.8} y2={y + BRK_H - 18} stroke="#94a3b8" strokeWidth="0.7" />

        {/* Tag de identificação vertical */}
        <rect x={x + 1.5} y={y + BRK_H / 2 - 14} width={W - 3} height="28" rx="1.5" fill="#ffffff" stroke="#cbd5e1" strokeWidth="0.5" />
        <text x={x + W / 2} y={y + BRK_H / 2 + 3} fill="#0f172a" fontSize="7" fontWeight="950" textAnchor="middle" transform={`rotate(-90 ${x + W / 2} ${y + BRK_H / 2})`}>
          {c.label}
        </text>

        {/* Pinos interativos de fiação */}
        {(wiringMode || !!wireMoveMode) && (
          <>
            <circle cx={x + W / 2} cy={y + 18} r="8" fill={wiringStart === pinTopId ? "#00d8b8" : "#22c55e"} fillOpacity="0.85" className="animate-pulse" onClick={(e) => { e.stopPropagation(); handlePinClick(pinTopId); }} />
            <circle cx={x + W / 2} cy={y + BRK_H - 18} r="8" fill={wiringStart === pinBottomId ? "#00d8b8" : "#22c55e"} fillOpacity="0.85" className="animate-pulse" onClick={(e) => { e.stopPropagation(); handlePinClick(pinBottomId); }} />
          </>
        )}

        {isTraced && (
          <rect
            x={x - 3}
            y={y - 3}
            width={W + 6}
            height={BRK_H + 6}
            rx="5"
            fill="none"
            stroke="#00d8b8"
            strokeWidth="2.5"
            strokeDasharray="6,3"
            pointerEvents="none"
          />
        )}

      </g>
    );
  };

  const getCableLabelAnchor = (routePoints = []) => {
    if (!routePoints || routePoints.length < 2) return null;

    let best = null;
    for (let index = 1; index < routePoints.length; index += 1) {
      const prev = routePoints[index - 1];
      const curr = routePoints[index];
      const length = Math.hypot(curr.x - prev.x, curr.y - prev.y);
      const horizontal = Math.abs(curr.y - prev.y) < 0.1;
      const score = length + (horizontal ? 1000 : 0);
      if (!best || score > best.score) {
        best = {
          score,
          length,
          horizontal,
          x: (prev.x + curr.x) / 2,
          y: (prev.y + curr.y) / 2,
        };
      }
    }

    return best;
  };

  const renderCableGaugeTag = (routePoints, label, baseColor, key) => {
    if (!SHOW_WIRE_GAUGE_TAGS) return null;

    const cleanLabel = String(label || "").replace("mm²", " mm²").replace(/\s+/g, " ").trim();
    if (!cleanLabel || !routePoints || routePoints.length < 2) return null;

    const anchor = getCableLabelAnchor(routePoints);
    if (!anchor) return null;
    if (anchor.length < 58) return null;

    const width = Math.max(38, cleanLabel.length * 5.2 + 12);
    const height = 15;
    const x = anchor.x - width / 2;
    const y = anchor.y - height / 2;
    const rotation = anchor.horizontal ? undefined : `rotate(-90 ${anchor.x} ${anchor.y})`;

    return (
      <g key={key} transform={rotation} pointerEvents="none">
        <rect x={x} y={y} width={width} height={height} rx="5" fill="#ffffff" stroke={cableEdgeColor(baseColor)} strokeWidth="0.8" />
        <text x={anchor.x} y={anchor.y + 3.6} fill="#0f172a" fontSize="7.2" fontWeight="950" textAnchor="middle">
          {cleanLabel}
        </text>
      </g>
    );
  };

  const renderCableTextTag = (point, label, baseColor, key, options = {}) => {
    if (!point || !label) return null;
    const text = String(label).trim();
    const width = Math.max(22, text.length * 5.2 + 12);
    const height = 14;
    const x = point.x - width / 2;
    const y = point.y - height / 2;
    const rotation = options.rotate ? `rotate(${options.rotate} ${point.x} ${point.y})` : undefined;

    return (
      <g key={key} transform={rotation} pointerEvents="none">
        <rect x={x} y={y} width={width} height={height} rx="4" fill="#ffffff" stroke={cableEdgeColor(baseColor)} strokeWidth="0.8" />
        <text x={point.x} y={point.y + 3.5} fill="#0f172a" fontSize="7" fontWeight="950" textAnchor="middle">
          {text}
        </text>
      </g>
    );
  };

  const renderCablePath = (pathStr, baseColor, thickness, key, isHighlighted = false, options = {}) => {
    const visibleThickness = Math.max(0.85, Math.min(7, Number(thickness) || 1.4));
    const strokeDasharray = options.lineStyle === "dashed" ? "8 5" : undefined;
    // Proporções padronizadas: sombra e borda escalam com a espessura
    const shadowOffset = Math.max(1.8, visibleThickness * 0.65);
    const edgeWidth = Math.max(1, visibleThickness * 0.32);
    const highlightWidth = Math.max(0.4, visibleThickness * 0.18);

    return (
      <g key={key}>
        <path d={pathStr} fill="none" stroke="rgba(0,0,0,0)" strokeWidth={Math.max(18, visibleThickness + 15)} pointerEvents="stroke" />
        <path d={pathStr} fill="none" stroke="rgba(2,6,23,0.16)" strokeWidth={visibleThickness + shadowOffset} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={strokeDasharray} transform="translate(0.8, 1.0)" />
        <path d={pathStr} fill="none" stroke={cableEdgeColor(baseColor)} strokeWidth={visibleThickness + edgeWidth} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={strokeDasharray} />
        <path data-wire-conductor="true" d={pathStr} fill="none" stroke={baseColor} strokeWidth={visibleThickness} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={strokeDasharray} />
        <path d={pathStr} fill="none" stroke={cableHighlightColor(baseColor)} strokeWidth={highlightWidth} strokeOpacity="0.48" strokeLinecap="round" strokeLinejoin="round" strokeDasharray={strokeDasharray} transform="translate(-0.4, -0.4)" />
        {isHighlighted && (
          <path d={pathStr} fill="none" stroke="#00d8b8" strokeWidth={visibleThickness + 5.8} strokeOpacity="0.38" strokeLinecap="round" strokeLinejoin="round" />
        )}
      </g>
    );
  };

  const renderCableTerminal = (point, adjacentPoint, baseColor, thickness, key, pinId, requestedType) => {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;

    if (requestedType === "nenhum") return null;

    const pin = String(pinId || "");

    // Determina a direção ortogonal pura (0°, 90°, 180°, -90°)
    let angle = 90;
    if (adjacentPoint && (adjacentPoint.x !== point.x || adjacentPoint.y !== point.y)) {
      const dx = point.x - adjacentPoint.x;
      const dy = point.y - adjacentPoint.y;
      if (Math.abs(dx) > Math.abs(dy)) {
        angle = dx > 0 ? 0 : 180;
      } else {
        angle = dy > 0 ? 90 : -90;
      }
    }

    let isDouble = false;
    if (pin && pin.includes("comp:")) {
      let count = 0;
      for (const w of visibleWires) {
        if (w.source === pin || w.target === pin) count++;
      }
      isDouble = count > 1;
    }

    const type = requestedType || (isDouble ? "duplo" : "agulha");

    // Dimensões proporcionais de precisão industrial (DIN 46228)
    const effectiveTh = Math.max(1.0, Math.min(8.0, Number(thickness) || 1.8));
    const pinLength = Math.max(7.5, Math.min(13, effectiveTh * 2.0));
    const collarLength = Math.max(8.5, Math.min(14, effectiveTh * 2.4));
    const pinHeight = Math.max(2.8, Math.min(6.5, effectiveTh * 0.95));
    const collarHeight = Math.max(effectiveTh + 3.2, (type === "duplo" ? 8.5 : 5.8));
    const totalLength = pinLength + collarLength;

    // Código de cores padrão industrial DIN 46228-4 para ilhós
    const getFerruleColor = (th) => {
      if (th <= 1.8) return "#dc2626"; // 1.0mm² / 1.5mm² - Vermelho
      if (th <= 2.8) return "#0284c7"; // 2.5mm² - Azul
      if (th <= 4.2) return "#64748b"; // 4.0mm² - Cinza
      if (th <= 6.2) return "#eab308"; // 6.0mm² - Amarelo
      if (th <= 10.0) return "#dc2626"; // 10.0mm² - Vermelho / Laranja
      return "#2563eb"; // 16.0mm² - Azul escuro
    };
    const ferruleColor = getFerruleColor(effectiveTh);

    let graphic = null;

    if (type === "agulha" || type === "duplo" || type === "tubular") {
      graphic = (
        <g>
          {/* 1. MÁSCARA OPACA: bloqueia completamente o traço do cabo por baixo para não vazar pela ponta */}
          <rect
            x={-totalLength - 1.5}
            y={-Math.max(collarHeight, effectiveTh * 2.2) / 2}
            width={totalLength + 2.5}
            height={Math.max(collarHeight, effectiveTh * 2.2)}
            fill="#0f172a"
            fillOpacity="0.001"
          />

          {/* 2. TUBO METÁLICO ESTANHADO (Pino de Cobre Estanhado / Ponteira) */}
          {/* Corpo metálico sólido opaco */}
          <path
            d={`M ${-pinLength} ${-pinHeight / 2} 
                L -0.8 ${-pinHeight / 2} 
                L 0 ${-pinHeight / 2 + 0.6} 
                L 0 ${pinHeight / 2 - 0.6} 
                L -0.8 ${pinHeight / 2} 
                L ${-pinLength} ${pinHeight / 2} 
                Z`}
            fill="#f1f5f9"
            stroke="#475569"
            strokeWidth="0.75"
            strokeLinejoin="round"
          />
          {/* Brilho reflexivo metálico cilíndrico */}
          <line
            x1={-pinLength + 0.8}
            y1={-pinHeight * 0.16}
            x2={-1.2}
            y2={-pinHeight * 0.16}
            stroke="#ffffff"
            strokeWidth={Math.max(0.6, pinHeight * 0.28)}
            strokeLinecap="round"
          />
          {/* Marca de prensagem / crimpagem mecânica */}
          <line
            x1={-pinLength * 0.52}
            y1={-pinHeight / 2 + 0.5}
            x2={-pinLength * 0.52}
            y2={pinHeight / 2 - 0.5}
            stroke="#94a3b8"
            strokeWidth="0.8"
            strokeLinecap="round"
          />
          {type === "duplo" && (
            <line
              x1={-pinLength * 0.25}
              y1={-pinHeight / 2 + 0.5}
              x2={-pinLength * 0.25}
              y2={pinHeight / 2 - 0.5}
              stroke="#94a3b8"
              strokeWidth="0.8"
              strokeLinecap="round"
            />
          )}

          {/* 3. LUVA ISOLANTE DE POLIPROPILENO (Colar Plástico com Funil de Entrada) */}
          <path
            d={`M ${-totalLength} ${-collarHeight * 0.56} 
                L ${-pinLength - collarLength * 0.72} ${-collarHeight * 0.5} 
                L ${-pinLength} ${-collarHeight * 0.5} 
                L ${-pinLength} ${collarHeight * 0.5} 
                L ${-pinLength - collarLength * 0.72} ${collarHeight * 0.5} 
                L ${-totalLength} ${collarHeight * 0.56} 
                Z`}
            fill={ferruleColor}
            stroke="#0f172a"
            strokeWidth="0.8"
            strokeLinejoin="round"
          />
          {/* Brilho sutil no topo do plástico */}
          <path
            d={`M ${-totalLength + 1.2} ${-collarHeight * 0.38} 
                L ${-pinLength - 0.8} ${-collarHeight * 0.34}`}
            stroke="#ffffff"
            strokeWidth={Math.max(0.6, collarHeight * 0.2)}
            strokeOpacity="0.55"
            strokeLinecap="round"
          />
          {/* Borda interna do funil de entrada do condutor */}
          <line
            x1={-totalLength}
            y1={-collarHeight * 0.42}
            x2={-totalLength}
            y2={collarHeight * 0.42}
            stroke="rgba(0,0,0,0.35)"
            strokeWidth="0.8"
          />
        </g>
      );
    } else if (type === "ilhais" || type === "olhal") {
      const ringRadius = Math.max(4.2, effectiveTh * 1.35);
      const neckLength = Math.max(5, effectiveTh * 1.5);
      graphic = (
        <g>
          {/* Terminal Olhal concêntrico com o centro do parafuso (0, 0) */}
          <path
            d={`M ${-ringRadius - neckLength} ${-pinHeight * 0.8} 
                L ${-ringRadius * 0.8} ${-pinHeight * 0.8} 
                L ${-ringRadius * 0.8} ${pinHeight * 0.8} 
                L ${-ringRadius - neckLength} ${pinHeight * 0.8} 
                Z`}
            fill="#f1f5f9"
            stroke="#475569"
            strokeWidth="0.75"
          />
          <circle cx={0} cy={0} r={ringRadius} fill="#f1f5f9" stroke="#475569" strokeWidth="0.85" />
          <circle cx={0} cy={0} r={ringRadius * 0.48} fill="#ffffff" stroke="#94a3b8" strokeWidth="0.5" />
          {/* Luva isolante */}
          <rect
            x={-ringRadius - neckLength - collarLength}
            y={-collarHeight / 2}
            width={collarLength}
            height={collarHeight}
            rx="1.5"
            fill={ferruleColor}
            stroke="#0f172a"
            strokeWidth="0.8"
          />
          <rect
            x={-ringRadius - neckLength - collarLength + 1}
            y={-collarHeight / 2 + 0.6}
            width={collarLength - 2}
            height={collarHeight / 3}
            fill="#ffffff"
            fillOpacity="0.45"
            rx="1"
          />
        </g>
      );
    } else if (type === "compressao" || type === "garfo") {
      const barrelLength = Math.max(9, effectiveTh * 2.2);
      const forkRadius = Math.max(4.5, effectiveTh * 1.4);
      graphic = (
        <g>
          {/* Terminal de Compressão/Garfo concêntrico com o centro do parafuso (0, 0) */}
          <path
            d={`M ${-forkRadius} ${-pinHeight * 0.8} 
                L ${-forkRadius - barrelLength} ${-pinHeight * 1.1} 
                L ${-forkRadius - barrelLength} ${pinHeight * 1.1} 
                L ${-forkRadius} ${pinHeight * 0.8} 
                Z`}
            fill="#cbd5e1"
            stroke="#475569"
            strokeWidth="0.75"
          />
          <circle cx={0} cy={0} r={forkRadius} fill="#cbd5e1" stroke="#475569" strokeWidth="0.85" />
          <circle cx={0} cy={0} r={forkRadius * 0.45} fill="#ffffff" stroke="#94a3b8" strokeWidth="0.5" />
          {/* Marcas de compressão sextavada */}
          <line
            x1={-forkRadius - barrelLength * 0.4}
            y1={-pinHeight}
            x2={-forkRadius - barrelLength * 0.4}
            y2={pinHeight}
            stroke="#64748b"
            strokeWidth="0.9"
          />
          <line
            x1={-forkRadius - barrelLength * 0.75}
            y1={-pinHeight}
            x2={-forkRadius - barrelLength * 0.75}
            y2={pinHeight}
            stroke="#64748b"
            strokeWidth="0.9"
          />
        </g>
      );
    }

    return (
      <g key={key} pointerEvents="none" transform={`translate(${point.x}, ${point.y}) rotate(${angle})`}>
        {graphic}
      </g>
    );
  };

  function destinationCircuitLabel(wire = {}) {
    const raw = `${wire.source || ""}:${wire.target || ""}`;
    const circuit = getWireCircuit(wire);
    if (circuit) {
      const circuitLabel = getCircuitDisplayLabel(circuit, circuit.__index);
      const conductor = getConductorDisplayLabel(wire);
      if (conductor === "Terra") return `PE - ${circuitLabel}`;
      if (conductor === "Neutro") return `N - ${circuitLabel}`;
      return `${conductor} - ${circuitLabel}`;
    }
    if (!raw.includes("load_out:")) return "";
    const match = raw.match(/(?:load_out:|comp:)?circuit_(\d+)/i);
    if (match) return `Circuito ${Number(match[1]) + 1}`;
    const inverterPhase = raw.match(/load_out:solar_inverter:(\d+)/i);
    if (inverterPhase) return `Inversor L${Number(inverterPhase[1]) + 1}`;
    if (/load_out:solar_inverter:neutral/i.test(raw)) return "N INVERSOR";
    if (/solar_inverter/i.test(raw)) return "Inversor";
    if (/qgbt_feed/i.test(raw)) return "Quadro";
    return "";
  };

  const renderDestinationLabel = (descriptor, routePoints, key, options = {}) => {
    const wireId = descriptor?.wire?.id;
    const wire = (wireId ? getEditableWire(wireId) : null) || descriptor?.wire || {};
    const meta = wire.labelMeta || {};
    if (meta.hidden) return null;
    const explicitLabel = cleanDisplayText(meta.text || "");
    const fallbackLabel = options.includeDefault === false ? "" : destinationCircuitLabel(wire);
    const label = cleanDisplayText(explicitLabel || fallbackLabel);
    if (!label || !routePoints || routePoints.length < 2) return null;

    // Não renderizar rótulo genérico de componente ("DISJUNTOR", "DISPOSITIVO") como tag solta sobre o trilho
    if (!explicitLabel) {
      const upper = label.toUpperCase();
      if (upper === "DISJUNTOR" || upper === "DISPOSITIVO" || upper.includes("SEM IDENTIFICAÇÃO")) return null;
      if (!hasLoadEndpoint(descriptor)) return null;
    }

    const wireKind = descriptor?.kind || getWireKind(normalizedWireColor(wire));
    const isNeutral = wireKind === "neutral";
    const isGround = wireKind === "ground";
    const isPower = wireKind === "power";

    const isSourceLoad = Boolean(wire.source?.startsWith?.("load_out:") || descriptor.sourceMeta?.type === "load");
    const rawEndpoint = isSourceLoad ? routePoints[0] : routePoints[routePoints.length - 1];
    const isDraggingEndpoint = wireEndpointDrag?.wireId === wire.id && (
      isSourceLoad ? wireEndpointDrag?.endpoint === "source" : wireEndpointDrag?.endpoint === "target"
    );
    const endpoint = (isDraggingEndpoint && endpointDragCoords) ? endpointDragCoords : rawEndpoint;
    if (!endpoint || !Number.isFinite(endpoint.x) || !Number.isFinite(endpoint.y)) return null;

    const defaultLabelX = isNeutral
      ? Math.min(PANEL_W - 74, endpoint.x + 12)
      : isGround
        ? (endpoint.x < PANEL_W / 2 ? endpoint.x - 65 : endpoint.x + 4)
        : endpoint.x + 4;
    const defaultLabelY = isGround
      ? endpoint.y - 12
      : isNeutral
        ? endpoint.y - 3
        : endpoint.y + 56;
    
    const labelX = defaultLabelX;
    const labelY = defaultLabelY;
    const rotationVal = meta.rotation ?? (isPower ? -90 : 0);
    const rotation = rotationVal ? `rotate(${rotationVal} ${labelX} ${labelY})` : undefined;
    const isMiddleAnchor = isPower && !meta.rotation;

    return (
      <g
        key={key}
        transform={rotation}
        pointerEvents="none"
        className="pointer-events-none select-none"
      >
        <text
          x={labelX}
          y={labelY}
          fill={meta.color || "#0f172a"}
          fontSize={meta.fontSize || 7}
          fontFamily={meta.fontFamily || "'Inter', 'Arial', sans-serif"}
          fontWeight="900"
          textAnchor={isMiddleAnchor ? "middle" : "start"}
          pointerEvents="none"
          className="select-none"
          style={{ userSelect: "none" }}
        >
          {label}
        </text>
      </g>
    );
  };

  const renderTextAnnotations = () => {
    if (!textAnnotations.length) return null;

    return (
      <g id="panel-text-annotations">
        {textAnnotations.map((annotation) => {
          const fontSize = Number(annotation.fontSize) || 8.5;
          const width = Math.max(88, Math.min(280, Number(annotation.width) || 210));
          const paddingX = 8;
          const paddingY = 7;
          const lineHeight = Math.max(9, fontSize * 1.32);
          const lines = wrapAnnotationText(annotation.text || annotation.label || "Observação", Math.max(12, Math.floor(width / (fontSize * 0.58))), 6);
          const height = Math.max(24, paddingY * 2 + lines.length * lineHeight);
          const x = Number(annotation.x ?? 110);
          const y = Number(annotation.y ?? 110);
          const rotation = Number(annotation.rotation) || 0;
          const transform = rotation ? `rotate(${rotation} ${x + width / 2} ${y + height / 2})` : undefined;
          const align = annotation.align || "start";
          const textAnchor = align === "center" ? "middle" : align === "end" ? "end" : "start";
          const textX = align === "center" ? x + width / 2 : align === "end" ? x + width - paddingX : x + paddingX;
          const selected = selectedAnnotationId === annotation.id;
          const showBox = annotation.showBox !== false;
          const centerX = x + width / 2;
          const centerY = y + height / 2;

          return (
            <g
              key={annotation.id}
              transform={transform}
              className="cursor-move"
              onPointerDown={(event) => startAnnotationDrag(event, annotation.id)}
              onClick={(event) => {
                event.stopPropagation();
                setSelectedAnnotationId(annotation.id);
                setSelectedTextWireId("");
                setActiveTab("text");
              }}
            >
              <rect
                x={x - 6}
                y={y - 6}
                width={width + 12}
                height={height + 12}
                rx="7"
                fill="transparent"
                pointerEvents="all"
              />
              {showBox && (
                <>
                  <rect x={x + 1.8} y={y + 2.4} width={width} height={height} rx="5" fill="#0f172a" fillOpacity="0.12" pointerEvents="none" />
                  <rect
                    x={x}
                    y={y}
                    width={width}
                    height={height}
                    rx="5"
                    fill={annotation.background || "#ffffff"}
                    fillOpacity={Number(annotation.backgroundOpacity ?? 0.94)}
                    stroke={selected ? "#00d8b8" : annotation.borderColor || "#cbd5e1"}
                    strokeWidth={selected ? 1.6 : 0.85}
                    pointerEvents="none"
                  />
                </>
              )}
              {!showBox && selected && (
                <rect x={x - 4} y={y - 4} width={width + 8} height={height + 8} rx="5" fill="none" stroke="#00d8b8" strokeWidth="1.3" strokeDasharray="4,3" pointerEvents="none" />
              )}
              {lines.map((lineText, index) => (
                <text
                  key={`${annotation.id}-${index}`}
                  x={textX}
                  y={y + paddingY + fontSize + index * lineHeight}
                  fill={annotation.color || "#0f172a"}
                  fontSize={fontSize}
                  fontWeight={annotation.fontWeight || "800"}
                  fontFamily={annotation.fontFamily || "'Inter', 'Arial', sans-serif"}
                  textAnchor={textAnchor}
                  pointerEvents="none"
                >
                  {lineText}
                </text>
              ))}
              {selected && renderRotationHandle({
                key: `${annotation.id}-rotate`,
                centerX,
                centerY,
                handleX: centerX,
                handleY: y - 22,
                label: "Girar texto",
                onPointerDown: (event) => startRotationDrag(event, {
                  infraId: annotation.id,
                  centerX,
                  centerY,
                  historyKey: `annotation:${annotation.id}`,
                  onSelect: () => {
                    setSelectedAnnotationId(annotation.id);
                    setSelectedTextWireId("");
                    setActiveTab("text");
                  },
                }),
              })}
            </g>
          );
        })}
      </g>
    );
  };

  const renderBackbonePath = (id, routePoints, baseColor, defaultThickness, label = "") => {
    const wire = wires.find((w) => w.id === id);
    if (wire?.deleted || !isCableVisible(wire)) return null;

    const activeWire = wire || { id, route_points: [] };
    const isSelected = selectedWireId === id;
    
    // Ler personalizações
    const activeColor = activeWire.color ? wireDisplayColor(normalizedWireColor(activeWire)) : baseColor;
    const activeThickness = wire ? getEffectiveWireThickness(activeWire, defaultThickness) : defaultThickness;
    
    // Atualizar origem e destino se alterados pelo usuário
    const p1 = activeWire.source ? getPinCoords(activeWire.source, rails, panelHeight, infrastructure) : routePoints[0];
    const p2 = activeWire.target ? getPinCoords(activeWire.target, rails, panelHeight, infrastructure) : routePoints[routePoints.length - 1];

    let activeRoute = [...routePoints];
    if (activeWire.route_points?.length) {
      activeRoute = [p1, ...activeWire.route_points, p2];
    } else {
      activeRoute[0] = p1;
      activeRoute[activeRoute.length - 1] = p2;
    }

    registerWireRoute(activeWire, activeRoute, {
      color: activeColor,
      colorName: activeWire.color || (baseColor === COLORS.ground ? "green" : "blue"),
      gauge: activeWire.gauge || label || "16mm²",
      name: label || activeWire.name || "Barramento editável",
    });

    const pathStr = getRoundedPath(activeRoute, getCableCornerRadius(activeWire, DEFAULT_CABLE_CORNER_RADIUS));
    const showCaps = Boolean(label);
    const firstPoint = activeRoute?.[0];
    const lastPoint = activeRoute?.[activeRoute.length - 1];
    const isTraced = tracedCircuitId && (
      String(tracedCircuitId).toLowerCase().includes("terra") ||
      String(tracedCircuitId).toLowerCase().includes("pe") ||
      String(tracedCircuitId).toLowerCase().includes("neutro") ||
      String(tracedCircuitId).toLowerCase() === "geral"
    );
    const isDimmed = tracedCircuitId && !isTraced;
    const backboneOpacity = isDimmed ? (isIsolatedView ? 0.06 : 0.32) : 1;

    return (
      <g
        key={id}
        opacity={backboneOpacity}
        data-wire-backbone={id}
        pointerEvents="auto"
        className="cursor-pointer group"
        onClick={(e) => {
          e.stopPropagation();
          selectEditableWire(id);
        }}
      >
        {renderCablePath(pathStr, activeColor, activeThickness, `${id}-path`, isSelected || isTraced, { lineStyle: getCableLineStyle(activeWire) })}
        {showCaps && firstPoint && (
          <circle cx={firstPoint.x} cy={firstPoint.y} r={Math.max(3, activeThickness * 0.56)} fill="#ffffff" stroke={cableEdgeColor(activeColor)} strokeWidth="1.5" />
        )}
        {showCaps && lastPoint && (
          <circle cx={lastPoint.x} cy={lastPoint.y} r={Math.max(3, activeThickness * 0.56)} fill="#ffffff" stroke={cableEdgeColor(activeColor)} strokeWidth="1.5" />
        )}
        {label && renderCableGaugeTag(activeRoute, label, activeColor, `${id}-tag`)}
      </g>
    );
  };

  const renderDescriptorPath = (descriptor, routePoints, key, options = {}) => {
    if (!routePoints || routePoints.length < 2) return null;
    const storedWire = getStoredWire(descriptor.wire.id);
    const activeWire = getEditableWire(descriptor.wire.id);
    if (!isCableVisible(activeWire) || activeWire.deleted) return null;
    const fallbackThickness = options.thickness ?? descriptor.thickness;
    const baseColor = activeWire.color
      ? wireDisplayColor(normalizedWireColor(activeWire))
      : options.color || wireDisplayColor(descriptor.color);
    const hasEditableThickness = Boolean(storedWire) || getExplicitWireThickness(activeWire) !== null;
    const thickness = hasEditableThickness
      ? getEffectiveWireThickness(activeWire, fallbackThickness)
      : fallbackThickness;

    const pStart = routePoints[0];
    const pEnd = routePoints[routePoints.length - 1];

    const isStoredAligned = Array.isArray(storedWire?.route?.points) && storedWire.route.points.length >= 2 &&
      isOrthogonalPath(storedWire.route.points) &&
      Math.hypot(storedWire.route.points[0].x - pStart.x, storedWire.route.points[0].y - pStart.y) < 25 &&
      Math.hypot(storedWire.route.points[storedWire.route.points.length - 1].x - pEnd.x, storedWire.route.points[storedWire.route.points.length - 1].y - pEnd.y) < 25;

    const isActiveAligned = Array.isArray(activeWire?.route?.points) && activeWire.route.points.length >= 2 &&
      isOrthogonalPath(activeWire.route.points) &&
      Math.hypot(activeWire.route.points[0].x - pStart.x, activeWire.route.points[0].y - pStart.y) < 25 &&
      Math.hypot(activeWire.route.points[activeWire.route.points.length - 1].x - pEnd.x, activeWire.route.points[activeWire.route.points.length - 1].y - pEnd.y) < 25;

    const candidateSavedPoints = isStoredAligned
      ? storedWire.route.points
      : Array.isArray(storedWire?.route_points) && storedWire.route_points.length > 0 && isOrthogonalPath([pStart, ...storedWire.route_points, pEnd])
        ? [pStart, ...storedWire.route_points, pEnd]
        : isActiveAligned
          ? activeWire.route.points
          : Array.isArray(activeWire?.route_points) && activeWire.route_points.length > 0 && isOrthogonalPath([pStart, ...activeWire.route_points, pEnd])
            ? [pStart, ...activeWire.route_points, pEnd]
            : null;

    let baseRoutePoints = (candidateSavedPoints && candidateSavedPoints.length >= 2 && isOrthogonalPath(candidateSavedPoints))
      ? candidateSavedPoints
      : routePoints;

    if ((!baseRoutePoints || !isOrthogonalPath(baseRoutePoints)) && isValidWirePoint(pStart) && isValidWirePoint(pEnd)) {
      const obstacles = extractPanelObstacles(rails, infrastructure);
      const sourceSide = inferTerminalDirection(descriptor.wire?.source, pStart, rails, panelHeight);
      const targetSide = inferTerminalDirection(descriptor.wire?.target, pEnd, rails, panelHeight);
      baseRoutePoints = calculateOrthogonalRoute(pStart, pEnd, obstacles, {
        sourceSide,
        targetSide,
        laneOffset: phaseLaneOffset(descriptor.color),
        sourcePin: descriptor.wire?.source,
        targetPin: descriptor.wire?.target,
      });
    }

    const registeredRoutePoints = registerWireRoute(activeWire, baseRoutePoints, {
      descriptor,
      color: baseColor,
      colorName: activeWire.color || descriptor.color,
      thickness,
    });
    const rawEditablePoints = getEditableWireRoutePoints(activeWire, registeredRoutePoints);
    if (!rawEditablePoints || rawEditablePoints.length < 2) return null;

    // Garante ancoragem estritamente centralizada nos bornes de entrada e saída
    const editableRoutePoints = [...rawEditablePoints];
    editableRoutePoints[0] = { x: pStart.x, y: pStart.y };
    if (editableRoutePoints.length > 2 && Math.abs(editableRoutePoints[1].x - editableRoutePoints[0].x) <= 2) {
      editableRoutePoints[1] = { ...editableRoutePoints[1], x: pStart.x };
    }
    const lastIdx = editableRoutePoints.length - 1;
    editableRoutePoints[lastIdx] = { x: pEnd.x, y: pEnd.y };
    if (editableRoutePoints.length > 2 && Math.abs(editableRoutePoints[lastIdx - 1].x - editableRoutePoints[lastIdx].x) <= 2) {
      editableRoutePoints[lastIdx - 1] = { ...editableRoutePoints[lastIdx - 1], x: pEnd.x };
    }
    const pathStr = getRoundedPath(editableRoutePoints, getCableCornerRadius(activeWire, options.radius ?? DEFAULT_CABLE_CORNER_RADIUS));
    const isTraced = tracedCircuitId && isWireMatchingCircuit(activeWire || descriptor.wire, tracedCircuitId);
    const isDimmed = tracedCircuitId && !isTraced;
    const wireOpacity = isDimmed ? (isIsolatedView ? 0.06 : 0.32) : 1;
    const isWireSelected = selectedWireId === descriptor.wire.id || selectedWireIds.includes(String(descriptor.wire.id)) || Boolean(activeWire?.selected);
    const isHighlighted = isWireSelected || hoveredWireId === descriptor.wire.id || isTraced;
    const tapPoint = options.showTap ? editableRoutePoints[0] : null;
    const explicitTextLabel = cleanDisplayText(activeWire?.labelMeta?.text || "");
    const shouldShowTextLabel = Boolean(options.showLabel || explicitTextLabel);

    return (
      <g
        key={key}
        opacity={wireOpacity}
        className="cursor-pointer group"
        data-wire-id={descriptor.wire.id}
        data-wire-kind={descriptor.kind}
        data-wire-corridor={descriptor.corridor}
        onPointerEnter={() => setHoveredWireId(descriptor.wire.id)}
        onPointerLeave={() => setHoveredWireId("")}
        onClick={(event) => {
          if (marqueeMode) return;
          event.stopPropagation();
          selectEditableWire(descriptor.wire.id);
        }}
        onPointerDown={(event) => {
          if (marqueeMode) {
            startMarqueeFromEvent(event);
            return;
          }
        }}
        onDoubleClick={(event) => {
          if (marqueeMode) return;
          event.stopPropagation();
          selectEditableWire(descriptor.wire.id);
          setWireMoveMode("target");
        }}
      >
        {renderCablePath(pathStr, baseColor, thickness, `${key}-path`, isHighlighted, { lineStyle: getCableLineStyle(activeWire) })}
        {options.showGauge !== false && renderCableGaugeTag(
          editableRoutePoints,
          descriptor.wire.label || descriptor.wire.gauge,
          baseColor,
          `${key}-gauge`,
        )}
        {tapPoint && (
          <g pointerEvents="none">
            <circle cx={tapPoint.x} cy={tapPoint.y} r={Math.max(2.6, thickness * 0.62)} fill="#ffffff" stroke={baseColor} strokeWidth="1.4" />
            <circle cx={tapPoint.x} cy={tapPoint.y} r={Math.max(1.1, thickness * 0.26)} fill={baseColor} />
          </g>
	        )}
	        {options.startTerminal !== false && !tapPoint && renderCableTerminal(editableRoutePoints[0], editableRoutePoints[1], baseColor, thickness, `${key}-terminal-start`, activeWire?.source || descriptor.wire?.source, activeWire?.terminal_source || descriptor.wire?.terminal_source)}
	        {options.endTerminal !== false && renderCableTerminal(editableRoutePoints[editableRoutePoints.length - 1], editableRoutePoints[editableRoutePoints.length - 2], baseColor, thickness, `${key}-terminal-end`, activeWire?.target || descriptor.wire?.target, activeWire?.terminal_target || descriptor.wire?.terminal_target)}
	        {shouldShowTextLabel && renderDestinationLabel(
	          { ...descriptor, wire: activeWire },
	          editableRoutePoints,
	          `${key}-label`,
	          { includeDefault: Boolean(options.showLabel) },
	        )}
	      </g>
	    );
	  };

  const routeLocalDeviceJumper = (descriptor) => {
    const { p1, p2, sourceMeta, targetMeta } = descriptor;
    const sameRail = sourceMeta?.railIndex === targetMeta?.railIndex;
    const railIndex = Math.max(0, sourceMeta?.railIndex ?? targetMeta?.railIndex ?? 0);

    if (sameRail && sourceMeta?.term === "bottom" && targetMeta?.term === "top") {
      const topDuctY = getRailDuctY(railIndex, "top", phaseLaneOffset(descriptor.color));
      const bottomDuctY = getRailDuctY(railIndex, "bottom", phaseLaneOffset(descriptor.color));
      const sideX = snapWireGrid(Math.max(52, Math.min(p1.x, p2.x) - MOD));

      return cleanRoutePoints([
        p1,
        { x: p1.x, y: bottomDuctY },
        { x: sideX, y: bottomDuctY },
        { x: sideX, y: topDuctY },
        { x: p2.x, y: topDuctY },
        p2,
      ]);
    }

    const jumperY = sameRail
      ? snapWireGrid(Math.max(p1.y, p2.y) + 28 + phaseLaneOffset(descriptor.color))
      : getRailDuctY(railIndex, "bottom", phaseLaneOffset(descriptor.color));

    return cleanRoutePoints([
      p1,
      { x: p1.x, y: jumperY },
      { x: p2.x, y: jumperY },
      p2,
    ]);
  };

  const routeServicePowerDescriptor = (descriptor) => {
    const { p1, p2, sourceMeta, targetMeta } = descriptor;
    if (!isValidWirePoint(p1) || !isValidWirePoint(p2)) return [];

    const isCollinear = Math.abs(p1.x - p2.x) <= 2 || Math.abs(p1.y - p2.y) <= 2;
    const isFeedInStub = (String(descriptor.wire?.source || "").startsWith("feed_in:") || String(descriptor.wire?.target || "").startsWith("feed_in:")) && isCollinear;
    if (isFeedInStub) {
      return cleanRoutePoints([p1, p2]);
    }
    const obstacles = extractPanelObstacles(rails, infrastructure);

    const storedWire = getStoredWire(descriptor.wire?.id);
    const hasSaved = Array.isArray(storedWire?.route?.points) && storedWire.route.points.length >= 2 && isOrthogonalPath(storedWire.route.points);
    const savedAligned = hasSaved &&
      Math.hypot(storedWire.route.points[0].x - p1.x, storedWire.route.points[0].y - p1.y) < 25 &&
      Math.hypot(storedWire.route.points[storedWire.route.points.length - 1].x - p2.x, storedWire.route.points[storedWire.route.points.length - 1].y - p2.y) < 25;
    if (savedAligned) {
      return storedWire.route.points;
    }

    const sourceSide = isTerminalFeedWire(descriptor) || String(descriptor.wire?.source || "").startsWith("terminal_") ? "DOWN" : sourceMeta?.term === "bottom" ? "DOWN" : "UP";
    const targetSide = targetMeta?.term === "bottom" ? "DOWN" : "UP";

    return calculateOrthogonalRoute(p1, p2, obstacles, {
      sourceSide,
      targetSide,
      laneOffset: phaseLaneOffset(descriptor.color),
      sourcePin: descriptor.wire?.source,
      targetPin: descriptor.wire?.target,
    });
  };

  const renderPowerServiceWire = (descriptor) => (
    renderDescriptorPath(descriptor, routeServicePowerDescriptor(descriptor), `${descriptor.wire.id}-service`, {
      radius: DEFAULT_CORNER_RADIUS,
      startTerminal: true,
      endTerminal: true,
    })
  );

  const renderSolarIncomingPhaseGroup = (group, groupIndex) => {
    const descriptors = group.descriptors;
    if (!descriptors.length) return null;

    const endpoints = descriptors.map((descriptor) => {
      const terminal = descriptor.sourceMeta?.type === "incoming" ? descriptor.p1 : descriptor.p2;
      const device = descriptor.sourceMeta?.type === "component" ? descriptor.p1 : descriptor.p2;
      return { descriptor, terminal, device };
    });
    const terminal = endpoints[0].terminal;
    const devices = endpoints.map((item) => item.device);
    const laneY = referenceFeedLaneY(descriptors[0]);
    const endX = Math.max(...devices.map((point) => point.x));
    const color = wireDisplayColor(group.color);
    const thickness = Math.max(...descriptors.map((descriptor) => descriptor.thickness));
    const trunkWireId = `solar-incoming-trunk-${groupIndex}-${String(group.key).replace(/[^a-z0-9_-]/gi, "_")}`;
    const phaseLabel = group.color === "red" ? "L2" : group.color === "brown" || group.color === "orange" ? "L3" : "L1";
    const trunk = cleanRoutePoints([
      terminal,
      { x: terminal.x, y: laneY },
      { x: endX, y: laneY },
    ]);

    return (
      <g
        key={`solar-incoming-phase-${group.key}-${groupIndex}`}
        className="cursor-pointer"
        data-wire-bundle="solar-incoming-phase"
        onClick={() => selectEditableWire(trunkWireId)}
      >
        {renderReferenceRoute(`solar-incoming-phase-${group.key}-${groupIndex}-trunk`, trunk, color, thickness, {
          radius: 2,
          wireId: trunkWireId,
          visualOnly: true,
          colorName: group.color,
          name: `Tronco ${phaseLabel} entrada`,
        })}
        {renderCableTextTag({ x: terminal.x, y: terminal.y + 12 }, phaseLabel, color, `solar-incoming-phase-${group.key}-${groupIndex}-phase`)}
        {groupIndex === 0 && renderCableTextTag({ x: 260, y: 56 }, "ENTRADA DA REDE", COLORS.phaseA, `solar-incoming-phase-${group.key}-${groupIndex}-origin`)}
        {endpoints.map(({ descriptor, device }) => {
          const branch = cleanRoutePoints([
            { x: device.x, y: laneY },
            device,
          ]);
          return renderDescriptorPath(descriptor, branch, `${descriptor.wire.id}-solar-incoming-branch`, {
            color,
            thickness,
            radius: 2,
            showGauge: false,
            showTap: true,
            startTerminal: true,
            endTerminal: true,
          });
        })}
      </g>
    );
  };

  const renderSolarProtectionPhaseGroup = (group, groupIndex) => {
    const descriptors = group.descriptors;
    if (!descriptors.length) return null;

    const source = descriptors[0].p1;
    const targets = descriptors.map((descriptor) => descriptor.p2);
    const railY = descriptors[0].sourceMeta?.railY ?? 190;
    const busY = snapWireGrid(railY + 88 + phaseLaneOffset(group.color));
    const endX = Math.max(source.x, ...targets.map((point) => point.x));
    const color = wireDisplayColor(group.color);
    const thickness = Math.max(...descriptors.map((descriptor) => descriptor.thickness));
    const trunkWireId = `solar-protection-trunk-${groupIndex}-${String(group.key).replace(/[^a-z0-9_-]/gi, "_")}`;
    const phaseLabel = group.color === "red" ? "L2" : group.color === "brown" || group.color === "orange" ? "L3" : "L1";
    const trunk = cleanRoutePoints([
      source,
      { x: source.x, y: busY },
      { x: endX, y: busY },
    ]);

    return (
      <g
        key={`solar-protection-phase-${group.key}-${groupIndex}`}
        className="cursor-pointer"
        data-wire-bundle="solar-protection-phase"
        onClick={() => selectEditableWire(trunkWireId)}
      >
        {renderReferenceRoute(`solar-protection-phase-${group.key}-${groupIndex}-trunk`, trunk, color, thickness, {
          radius: 2,
          wireId: trunkWireId,
          visualOnly: true,
          colorName: group.color,
          name: `Tronco ${phaseLabel} proteção`,
        })}
        {renderCableTextTag({ x: source.x, y: source.y + 14 }, phaseLabel, color, `solar-protection-phase-${group.key}-${groupIndex}-phase`)}
        {groupIndex === 0 && renderCableTextTag({ x: (source.x + endX) / 2, y: railY + 120 }, "DJ ENTRADA -> DJ SAÍDA", COLORS.phaseA, `solar-protection-phase-${group.key}-${groupIndex}-label`)}
        {descriptors.map((descriptor) => {
          const branch = cleanRoutePoints([
            { x: descriptor.p2.x, y: busY },
            descriptor.p2,
          ]);
          return renderDescriptorPath(descriptor, branch, `${descriptor.wire.id}-solar-protection-branch`, {
            color,
            thickness,
            radius: 2,
            showGauge: false,
            showTap: true,
            startTerminal: true,
            endTerminal: true,
          });
        })}
      </g>
    );
  };

  const renderSolarServiceToInverterGroup = (group, groupIndex) => {
    const descriptors = group.descriptors;
    if (!descriptors.length) return null;

    const sameRail = descriptors.every((descriptor) => (
      descriptor.sourceMeta?.railIndex === descriptor.targetMeta?.railIndex
    ));
    const railIndex = Math.max(0, descriptors[0].targetMeta?.railIndex ?? descriptors[0].sourceMeta?.railIndex ?? 0);
    const midY = (descriptors[0].p1.y + descriptors[0].p2.y) / 2;
    const labelAnchor = {
      x: (Math.min(...descriptors.map((descriptor) => descriptor.p1.x), ...descriptors.map((descriptor) => descriptor.p2.x))
        + Math.max(...descriptors.map((descriptor) => descriptor.p1.x), ...descriptors.map((descriptor) => descriptor.p2.x))) / 2,
      y: Number.isFinite(midY) ? midY : (sameRail
        ? getRailDuctY(railIndex, "top", -52)
        : getRailDuctY(railIndex, "top", -44)),
    };

    return (
      <g
        key={`solar-service-inverter-${group.key}-${groupIndex}`}
        className="cursor-pointer"
        data-wire-bundle="solar-service-to-inverter"
        onClick={() => selectEditableWire(descriptors[0].wire.id)}
      >
        {descriptors.map((descriptor, descriptorIndex) => {
          const color = wireDisplayColor(descriptor.color);
          const thickness = descriptor.thickness;
          const indexedOffset = (descriptorIndex - (descriptors.length - 1) / 2) * PHASE_LANE_SPACING;
          const laneY = sameRail
            ? getRailDuctY(railIndex, "top", indexedOffset)
            : getRailDuctY(railIndex, "top", indexedOffset);
          const routePoints = cleanRoutePoints([
            descriptor.p1,
            { x: descriptor.p1.x, y: laneY },
            { x: descriptor.p2.x, y: laneY },
            descriptor.p2,
          ]);

          return renderDescriptorPath(descriptor, routePoints, `${descriptor.wire.id}-service-inverter`, {
            color,
            thickness,
            radius: 2,
            showGauge: false,
            startTerminal: true,
            endTerminal: true,
          });
        })}
        {renderCableTextTag(labelAnchor, "DJ SAÍDA -> DJ INVERSOR", COLORS.phaseA, `solar-service-inverter-${group.key}-${groupIndex}-label`)}
      </g>
    );
  };

  const renderPhaseDistributionGroup = (group, groupIndex) => {
    const descriptors = group.descriptors;
    if (!descriptors.length) return null;

    const color = wireDisplayColor(group.color);
    const obstacles = extractPanelObstacles(rails, infrastructure);

    // Pré-calcula rotas paralelas em cascata (Bus Routing) para descritores sem rota salva
    const unroutedDescriptors = descriptors.filter((desc) => {
      const stored = getStoredWire(desc.wire.id);
      const hasSaved = Array.isArray(stored?.route?.points) && stored.route.points.length >= 2 && isOrthogonalPath(stored.route.points);
      const savedAligned = hasSaved &&
        Math.hypot(stored.route.points[0].x - desc.p1.x, stored.route.points[0].y - desc.p1.y) < 25 &&
        Math.hypot(stored.route.points[stored.route.points.length - 1].x - desc.p2.x, stored.route.points[stored.route.points.length - 1].y - desc.p2.y) < 25;
      return !savedAligned;
    });

    const fallbackBusMap = new Map();
    if (unroutedDescriptors.length > 0) {
      const busRoutes = computeParallelBusRoutes(
        unroutedDescriptors.map((d) => ({
          id: d.wire.id,
          p1: d.p1,
          p2: d.p2,
          color: d.color,
          sourceSide: d.sourceMeta?.term === "bottom" ? "DOWN" : "UP",
          targetSide: d.targetMeta?.term === "bottom" ? "DOWN" : "UP",
        })),
        {
          minWireSpacing: 8,
          baseStubOffset: 24,
          obstacles,
        }
      );
      busRoutes.forEach((r) => fallbackBusMap.set(r.id, r.points));
    }

    return (
      <g
        key={`phase-distribution-${group.key}-${groupIndex}`}
        className="cursor-pointer"
        data-wire-bundle="phase-distribution"
      >
        {descriptors.map((descriptor, descriptorIndex) => {
          const storedWire = getStoredWire(descriptor.wire.id);
          const hasSaved = Array.isArray(storedWire?.route?.points) && storedWire.route.points.length >= 2 && isOrthogonalPath(storedWire.route.points);
          const savedAligned = hasSaved &&
            Math.hypot(storedWire.route.points[0].x - descriptor.p1.x, storedWire.route.points[0].y - descriptor.p1.y) < 25 &&
            Math.hypot(storedWire.route.points[storedWire.route.points.length - 1].x - descriptor.p2.x, storedWire.route.points[storedWire.route.points.length - 1].y - descriptor.p2.y) < 25;

          const savedRoute = savedAligned
            ? storedWire.route.points
            : null;

          const laneOffset = (descriptorIndex - (descriptors.length - 1) / 2) * WIRE_SPACING;
          const fallbackRoute = fallbackBusMap.get(descriptor.wire.id) || calculateOrthogonalRoute(descriptor.p1, descriptor.p2, obstacles, {
            sourceSide: descriptor.sourceMeta?.term === "bottom" ? "DOWN" : "UP",
            targetSide: descriptor.targetMeta?.term === "bottom" ? "DOWN" : "UP",
            laneOffset,
            sourcePin: descriptor.wire?.source,
            targetPin: descriptor.wire?.target,
          });

          const routePoints = (savedRoute && savedRoute.length >= 2 && isOrthogonalPath(savedRoute))
            ? savedRoute
            : fallbackRoute;

          return renderDescriptorPath(descriptor, routePoints, `${descriptor.wire.id}-distribution-independent`, {
            color,
            thickness: descriptor.thickness,
            radius: DEFAULT_CORNER_RADIUS,
            startTerminal: true,
            endTerminal: true,
          });
        })}
      </g>
    );
  };

  const renderPhaseOutputWire = (descriptor) => {
    const loadEndpoint = getLoadEndpoint(descriptor);
    if (!loadEndpoint) return null;
    const devicePoint = descriptor.sourceMeta?.type === "load" ? descriptor.p2 : descriptor.p1;
    if (!isValidWirePoint(devicePoint) || !isValidWirePoint(loadEndpoint.point)) return null;

    const obstacles = extractPanelObstacles(rails, infrastructure);
    const storedWire = getStoredWire(descriptor.wire.id);
    const hasSaved = Array.isArray(storedWire?.route?.points) && storedWire.route.points.length >= 2 && isOrthogonalPath(storedWire.route.points);
    const savedAligned = hasSaved &&
      Math.hypot(storedWire.route.points[0].x - devicePoint.x, storedWire.route.points[0].y - devicePoint.y) < 25 &&
      Math.hypot(storedWire.route.points[storedWire.route.points.length - 1].x - loadEndpoint.point.x, storedWire.route.points[storedWire.route.points.length - 1].y - loadEndpoint.point.y) < 25;

    const savedRoute = savedAligned
      ? storedWire.route.points
      : null;

    const routePoints = (savedRoute && savedRoute.length >= 2 && isOrthogonalPath(savedRoute)) ? savedRoute : calculateOrthogonalRoute(devicePoint, loadEndpoint.point, obstacles, {
      sourceSide: "DOWN",
      targetSide: "DOWN",
      sourcePin: descriptor.wire?.source,
      targetPin: descriptor.wire?.target,
      laneOffset: phaseLaneOffset(descriptor.color),
    });

    return renderDescriptorPath(descriptor, routePoints, `${descriptor.wire.id}-output`, {
      radius: 2,
      showLabel: true,
      startTerminal: true,
      endTerminal: true,
    });
  };

  const getNeutralBranchLaneY = (point, meta, descriptor, branchIndex = 0) => {
    if (meta?.type === "load") return snapWireGrid(point.y);

    const railIndex = Math.max(0, meta?.railIndex ?? descriptor.targetMeta?.railIndex ?? descriptor.sourceMeta?.railIndex ?? 0);
    const side = meta?.term === "bottom" ? "bottom" : "top";
    const laneOffset = side === "top" ? -20 : 16;
    const laneY = getRailDuctY(railIndex, side, laneOffset + (branchIndex % 2) * 6);
    return Math.max(getNeutralBackboneTopY() + 22, snapWireGrid(laneY));
  };

  const routeNeutralDescriptorBranches = (descriptor) => {
    const endpoints = getBusbarBranchEndpoints(descriptor);
    const busPoint = getNeutralBusPoint(descriptor);
    const obstacles = extractPanelObstacles(rails, infrastructure);

    if (endpoints.length === 2 || !endpoints.length) {
      const p1 = descriptor.p1;
      const p2 = descriptor.p2;
      if (!isValidWirePoint(p1) || !isValidWirePoint(p2)) return [];
      return [calculateOrthogonalRoute(p1, p2, obstacles, {
        sourceSide: descriptor.sourceMeta?.term === "bottom" ? "DOWN" : "UP",
        targetSide: descriptor.targetMeta?.term === "bottom" ? "DOWN" : "UP",
        sourcePin: descriptor.wire?.source,
        targetPin: descriptor.wire?.target,
      })];
    }

    return endpoints.map(({ point, pin, meta }, branchIndex) => {
      const start = busPoint || { x: getNeutralBackboneX(), y: getNeutralBackboneTopY() };
      if (!isValidWirePoint(start) || !isValidWirePoint(point)) return [];

      const targetSide = String(pin).startsWith("load_out:") ? "DOWN" : meta?.term === "bottom" ? "DOWN" : "UP";
      return calculateOrthogonalRoute(start, point, obstacles, {
        sourceSide: "DOWN",
        targetSide,
        laneOffset: (branchIndex % 3) * 6,
        sourcePin: descriptor.wire?.source,
        targetPin: pin || descriptor.wire?.target,
      });
    }).filter(r => r && r.length >= 2);
  };

  const renderNeutralBranchWire = (descriptor) => {
    if (descriptor.wire?.id?.includes("main") || descriptor.wire?.id?.includes("backbone") || descriptor.wire?.id?.includes("tie")) return null;
    const branches = routeNeutralDescriptorBranches(descriptor);
    return branches.map((routePoints, index) => {
      const branchId = branches.length > 1 ? `${descriptor.wire.id}-neutral-${index}` : descriptor.wire.id;
      const customWire = wires.find(w => w.id === branchId || w.id === descriptor.wire.id);
      if (customWire?.deleted) return null;

      const savedRoute = Array.isArray(customWire?.route?.points) && customWire.route.points.length >= 2 && isOrthogonalPath(customWire.route.points)
        ? customWire.route.points
        : Array.isArray(customWire?.points) && customWire.points.length >= 2 && isOrthogonalPath(customWire.points)
          ? customWire.points
          : Array.isArray(customWire?.route_points) && customWire.route_points.length > 0 && isOrthogonalPath([routePoints[0], ...customWire.route_points, routePoints[routePoints.length - 1]])
            ? [routePoints[0], ...customWire.route_points, routePoints[routePoints.length - 1]]
            : null;

      const activeRoutePoints = (savedRoute && savedRoute.length >= 2) ? savedRoute : routePoints;
      const branchDesc = { ...descriptor, wire: { ...descriptor.wire, id: branchId } };

      return renderDescriptorPath(branchDesc, activeRoutePoints, branchId, {
        color: customWire?.color ? wireDisplayColor(customWire.color) : COLORS.neutral,
        radius: PROFESSIONAL_BUS.branchRadius,
        showTap: true,
        showLabel: hasLoadEndpoint(descriptor),
        startTerminal: true,
        endTerminal: true,
      });
    });
  };

const getGroundBusPoint = (descriptor = {}, infrastructure = [], panelHeight = 820) => {
  const source = String(descriptor.wire?.source || "");
  const target = String(descriptor.wire?.target || "");
  let pinId = isGroundBusPin(source) ? source : (isGroundBusPin(target) ? target : null);
  if (!pinId) return null;
  const pinIdx = parseInt(pinId.split(":")[1]);
  if (isNaN(pinIdx)) return null;
  
  const groundBus = getGroundBusLayout(infrastructure, panelHeight);
  const x = groundBus.pinStartX + (Math.abs(Number(pinIdx) || 0) % GROUND_BUS.pinCount) * groundBus.pinGap;
  const y = groundBus.pinY;
  return { x, y };
};

  const routeGroundDescriptorBranches = (descriptor) => {
    if (isTerminalFeedWire(descriptor)) return [];

    const endpoints = getBusbarBranchEndpoints(descriptor);
    const groundLayout = getGroundBusLayout(infrastructure, panelHeight);
    const bottomY = groundLayout.pinY;
    const busPoint = getGroundBusPoint(descriptor, infrastructure, panelHeight) || { x: PROFESSIONAL_BUS.groundLeftX, y: bottomY };
    const obstacles = extractPanelObstacles(rails, infrastructure);

    if (endpoints.length === 2 || !endpoints.length) {
      const p1 = descriptor.p1;
      const p2 = descriptor.p2;
      if (!isValidWirePoint(p1) || !isValidWirePoint(p2)) return [];
      return [calculateOrthogonalRoute(p1, p2, obstacles, {
        sourceSide: descriptor.sourceMeta?.term === "bottom" ? "DOWN" : "UP",
        targetSide: descriptor.targetMeta?.term === "bottom" ? "DOWN" : "UP",
        sourcePin: descriptor.wire?.source,
        targetPin: descriptor.wire?.target,
      })];
    }

    return endpoints.map(({ point, pin, meta }, branchIndex) => {
      if (!isValidWirePoint(busPoint) || !isValidWirePoint(point)) return [];

      const isLoadGround = String(pin).startsWith("load_out:") && String(pin).endsWith(":ground");
      const targetSide = isLoadGround ? "LEFT" : (String(pin).startsWith("load_out:") ? "DOWN" : meta?.term === "bottom" ? "DOWN" : "UP");
      return calculateOrthogonalRoute(busPoint, point, obstacles, {
        sourceSide: "UP",
        targetSide,
        laneOffset: (branchIndex % 3) * 6,
        sourcePin: descriptor.wire?.source,
        targetPin: pin || descriptor.wire?.target,
      });
    }).filter(r => r && r.length >= 2);
  };

  const renderGroundBranchWire = (descriptor) => {
    if (descriptor.wire?.id?.includes("main") || descriptor.wire?.id?.includes("backbone") || descriptor.wire?.id?.includes("tie")) return null;
    const branches = routeGroundDescriptorBranches(descriptor);
    return branches.map((routePoints, index) => {
      const branchId = branches.length > 1 ? `${descriptor.wire.id}-ground-${index}` : descriptor.wire.id;
      const customWire = wires.find(w => w.id === branchId || w.id === descriptor.wire.id);
      if (customWire?.deleted) return null;

      const savedRoute = Array.isArray(customWire?.route?.points) && customWire.route.points.length >= 2 && isOrthogonalPath(customWire.route.points)
        ? customWire.route.points
        : Array.isArray(customWire?.points) && customWire.points.length >= 2 && isOrthogonalPath(customWire.points)
          ? customWire.points
          : Array.isArray(customWire?.route_points) && customWire.route_points.length > 0 && isOrthogonalPath([routePoints[0], ...customWire.route_points, routePoints[routePoints.length - 1]])
            ? [routePoints[0], ...customWire.route_points, routePoints[routePoints.length - 1]]
            : null;

      const activeRoutePoints = (savedRoute && savedRoute.length >= 2) ? savedRoute : routePoints;
      const branchDesc = { ...descriptor, wire: { ...descriptor.wire, id: branchId } };

      return renderDescriptorPath(branchDesc, activeRoutePoints, branchId, {
        color: customWire?.color ? wireDisplayColor(customWire.color) : COLORS.ground,
        radius: PROFESSIONAL_BUS.branchRadius,
        showTap: true,
        showLabel: hasLoadEndpoint(descriptor),
        startTerminal: true,
        endTerminal: true,
      });
    });
  };

  const getSolarComponents = () => (
    rails.flatMap((rail) => rail.components || []).filter((component) => component.type !== "spacer")
  );

  const getSolarReferenceComponent = (predicate) => getSolarComponents().find(predicate);

  
  const getSolarPinPoint = (componentId, term, poleIndex = 0) => (
    getPinCoords(`comp:${componentId}:${term}:${poleIndex}`, rails, panelHeight, infrastructure)
  );

  const getWireDescriptorById = (wireId) => (
    routedWires.find((descriptor) => descriptor.wire?.id === wireId) || null
  );

  const getReferenceWirePoints = (wireId, fallbackSource, fallbackTarget) => {
    const descriptor = getWireDescriptorById(wireId);
    if (!descriptor) return null;
    return { source: descriptor.p1, target: descriptor.p2, descriptor };
  };

  const getIncomingEndpoint = (descriptor) => {
    if (!descriptor) return null;
    if (descriptor.sourceMeta?.type === "incoming") return descriptor.p1;
    if (descriptor.targetMeta?.type === "incoming") return descriptor.p2;
    return null;
  };

  const getComponentEndpoint = (descriptor) => {
    if (!descriptor) return null;
    if (descriptor.sourceMeta?.type === "component") return descriptor.p1;
    if (descriptor.targetMeta?.type === "component") return descriptor.p2;
    return null;
  };

  const renderWireTap = (point, baseColor, key) => {
    if (!isValidWirePoint(point)) return null;
    return (
      <g key={key} pointerEvents="none">
        <circle cx={point.x} cy={point.y} r="3.1" fill="#ffffff" stroke={cableEdgeColor(baseColor)} strokeWidth="1.1" />
        <circle cx={point.x} cy={point.y} r="1.55" fill={baseColor} />
      </g>
    );
  };

  function renderReferenceRoute(id, routePoints, baseColor, thickness = 4.7, options = {}) {
    let fallbackPoints = cleanRoutePoints(routePoints);
    if (fallbackPoints.length < 2) return null;
    const radius = options.radius ?? 6;
    const wireId = options.wireId || "";
    const storedWire = wireId ? getStoredWire(wireId) : null;
    if (storedWire?.deleted) return null;
    const descriptor = wireId ? getWireDescriptorById(wireId) : null;
    const activeWire = wireId ? getEditableWire(wireId) : {};
    if (wireId && !isCableVisible(activeWire)) return null;
    if (wireId && fallbackPoints.length >= 2) {
      const anchoredPoints = [...fallbackPoints];
      const sourcePoint = activeWire.source ? getPinCoords(activeWire.source, rails, panelHeight, infrastructure) : null;
      const targetPoint = activeWire.target ? getPinCoords(activeWire.target, rails, panelHeight, infrastructure) : null;
      if (isValidWirePoint(sourcePoint)) anchoredPoints[0] = sourcePoint;
      if (isValidWirePoint(targetPoint)) anchoredPoints[anchoredPoints.length - 1] = targetPoint;
      fallbackPoints = cleanRoutePoints(anchoredPoints);
    }
    const pStart = fallbackPoints[0];
    const pEnd = fallbackPoints[fallbackPoints.length - 1];
    const isStoredAligned = Array.isArray(storedWire?.route?.points) && storedWire.route.points.length >= 2 &&
      Math.hypot(storedWire.route.points[0].x - pStart.x, storedWire.route.points[0].y - pStart.y) < 25 &&
      Math.hypot(storedWire.route.points[storedWire.route.points.length - 1].x - pEnd.x, storedWire.route.points[storedWire.route.points.length - 1].y - pEnd.y) < 25;
    const isActiveAligned = Array.isArray(activeWire?.route?.points) && activeWire.route.points.length >= 2 &&
      Math.hypot(activeWire.route.points[0].x - pStart.x, activeWire.route.points[0].y - pStart.y) < 25 &&
      Math.hypot(activeWire.route.points[activeWire.route.points.length - 1].x - pEnd.x, activeWire.route.points[activeWire.route.points.length - 1].y - pEnd.y) < 25;

    const candidateSaved = isStoredAligned
      ? storedWire.route.points
      : Array.isArray(storedWire?.route_points) && storedWire.route_points.length > 0
        ? [pStart, ...storedWire.route_points, pEnd]
        : isActiveAligned
          ? activeWire.route.points
          : Array.isArray(activeWire?.route_points) && activeWire.route_points.length > 0
            ? [pStart, ...activeWire.route_points, pEnd]
            : (Array.isArray(storedWire?.route?.points) && storedWire.route.points.length >= 2)
              ? [pStart, ...storedWire.route.points.slice(1, -1), pEnd]
              : null;
    const effectiveRoutePoints = (candidateSaved && candidateSaved.length >= 2) ? candidateSaved : fallbackPoints;
    fallbackPoints = cleanRoutePoints(effectiveRoutePoints);
    const baseDisplayColor = storedWire?.color
      ? wireDisplayColor(normalizedWireColor(storedWire))
      : baseColor;
    const hasEditableThickness = Boolean(storedWire) || getExplicitWireThickness(activeWire) !== null;
    const effectiveThickness = hasEditableThickness
      ? getEffectiveWireThickness(activeWire, thickness)
      : thickness;
    const registeredPoints = wireId
      ? registerWireRoute(activeWire, fallbackPoints, {
          descriptor,
          color: baseDisplayColor,
          colorName: activeWire.color || options.colorName,
          gauge: options.gauge,
          name: options.name,
          thickness: effectiveThickness,
          visualOnly: options.visualOnly ?? !descriptor,
        })
      : fallbackPoints;
    const points = getEditableWireRoutePoints(activeWire, registeredPoints);
	    const isHighlighted = wireId && (selectedWireId === wireId || hoveredWireId === wireId);
	    const explicitTextLabel = cleanDisplayText(activeWire?.labelMeta?.text || "");
	    const handleSelectWire = (event) => {
	      if (!wireId) return;
	      event.stopPropagation();
      selectEditableWire(wireId);
    };
    return (
      <g
        key={id}
        data-wire-reference={id}
        data-wire-id={wireId || undefined}
        className={wireId ? "cursor-pointer" : undefined}
        pointerEvents={wireId ? "auto" : "none"}
        onPointerEnter={() => wireId && setHoveredWireId(wireId)}
        onPointerLeave={() => wireId && setHoveredWireId("")}
        onClick={handleSelectWire}
      >
        {renderCablePath(
          getRoundedPath(points, getCableCornerRadius(activeWire, radius)),
          baseDisplayColor,
          effectiveThickness,
          `${id}-path`,
          Boolean(isHighlighted),
          { lineStyle: getCableLineStyle(activeWire) },
        )}
	        {options.startTerminal && renderCableTerminal(points[0], points[1], baseDisplayColor, effectiveThickness, `${id}-start`, null)}
	        {options.endTerminal && renderCableTerminal(points[points.length - 1], points[points.length - 2], baseDisplayColor, effectiveThickness, `${id}-end`, null)}
	        {options.label && renderCableTextTag(options.labelPoint || getCableLabelAnchor(points), options.label, baseDisplayColor, `${id}-label`, options.labelOptions)}
	        {wireId && explicitTextLabel && renderDestinationLabel(
	          { wire: activeWire, kind: getWireKind(normalizedWireColor(activeWire)) },
	          points,
	          `${id}-wire-label`,
	          { includeDefault: false },
	        )}
	      </g>
	    );
	  };

  const renderSolarReferencePhaseInput = (phase, feeder, dps) => {
    const feedWireId = `solar_phase_feed_${phase.index}`;
    const dpsWireId = `solar_dps_phase_${phase.index}`;
    const feedDescriptor = getWireDescriptorById(feedWireId);
    const dpsDescriptor = getWireDescriptorById(dpsWireId);
    const terminal = getIncomingEndpoint(feedDescriptor)
      || getIncomingEndpoint(dpsDescriptor)
      || getPinCoords(`terminal_left_top:${phase.index + 1}`, rails, panelHeight, infrastructure);
    const feederTop = getComponentEndpoint(feedDescriptor) || (feeder ? getSolarPinPoint(feeder.id, "top", phase.index) : null);
    const dpsTop = getComponentEndpoint(dpsDescriptor) || (dps ? getSolarPinPoint(dps.id, "top", 0) : null);
    const devices = [
      { point: feederTop, wireId: feedWireId },
      { point: dpsTop, wireId: dpsWireId },
    ].filter((item) => isValidWirePoint(item.point)).sort((a, b) => a.point.x - b.point.x);
    if (!isValidWirePoint(terminal) || devices.length === 0) return null;

    const laneY = 88 + phase.index * PHASE_LANE_SPACING;
    const endX = Math.max(...devices.map(({ point }) => point.x));
    const trunk = [
      terminal,
      { x: terminal.x, y: laneY },
      { x: endX, y: laneY },
    ];
    const feedWire = getEditableWire(feedWireId);
    const feedBends = getWireRouteBends(feedWire);

    return (
      <g key={`solar-reference-input-${phase.label}`}>
        {renderReferenceRoute(`solar-reference-input-${phase.label}-trunk`, feedBends.length ? [terminal, ...feedBends, { x: endX, y: laneY }] : trunk, phase.color, 4.8, { radius: 7, wireId: feedWireId })}
        {renderCableTextTag({ x: terminal.x + 24, y: laneY }, phase.label, phase.color, `solar-reference-input-${phase.label}-tag`)}
        {devices.map(({ point, wireId }, index) => {
          const tap = { x: point.x, y: laneY };
          const deviceBends = getWireRouteBends(getEditableWire(wireId));
          return (
            <g key={`solar-reference-input-${phase.label}-branch-${index}`}>
              {renderReferenceRoute(`solar-reference-input-${phase.label}-branch-${index}`, deviceBends.length ? [tap, ...deviceBends, point] : [tap, point], phase.color, 4.8, { radius: 5, wireId })}
              {renderWireTap(tap, phase.color, `solar-reference-input-${phase.label}-tap-${index}`)}
            </g>
          );
        })}
      </g>
    );
  };

  const renderSolarReferencePhaseRoute = (id, phase, sourcePoint, targetPoint, laneY, options = {}) => {
    if (!isValidWirePoint(sourcePoint) || !isValidWirePoint(targetPoint)) return null;
    const wire = options.wireId ? getEditableWire(options.wireId) : {};
    const bends = getWireRouteBends(wire);
    const route = bends.length ? [sourcePoint, ...bends, targetPoint] : [
      sourcePoint,
      { x: sourcePoint.x, y: laneY },
      { x: targetPoint.x, y: laneY },
      targetPoint,
    ];
    return renderReferenceRoute(id, route, phase.color, options.thickness || 4.8, options);
  };

  const renderSolarReferenceWiring = () => {
    const feeder = getSolarReferenceComponent((component) => (
      component.isSolarFeeder || component.id === "solar_feeder_breaker" || /entrada|alimentador/i.test(String(component.label || ""))
    ));
    const service = getSolarReferenceComponent((component) => (
      component.isSolarServiceDisconnect || component.id === "solar_service_breaker" || /sa[ií]da/i.test(String(component.label || ""))
    ));
    const inverter = getSolarReferenceComponent((component) => (
      component.id === "solar_main_breaker" || /inversor/i.test(String(component.label || ""))
    ));
    const dpsList = getSolarComponents()
      .filter((component) => component.type === "dps")
      .sort((a, b) => String(a.phase || a.id).localeCompare(String(b.phase || b.id)));

    if (!feeder || !inverter) return renderDuctedWiringPlan();

    const phases = [
      { index: 0, label: "L1", color: COLORS.phaseA },
      { index: 1, label: "L2", color: COLORS.phaseB },
      { index: 2, label: "L3", color: COLORS.phaseC },
    ];
    const groundLaneX = getGroundBackboneLeftX();

    return (
      <g id="solar-reference-complete-wiring">
        {phases.map((phase) => renderSolarReferencePhaseInput(phase, feeder, dpsList[phase.index]))}

        {service && phases.map((phase) => {
          const wireId = `solar_phase_feeder_to_service_${phase.index}`;
          const points = getReferenceWirePoints(
            wireId,
            getSolarPinPoint(feeder.id, "bottom", phase.index),
            getSolarPinPoint(service.id, "top", phase.index)
          );
          if (!points) return null;
          const { source, target } = points;
          const laneY = 282 + phase.index * PHASE_LANE_SPACING;
          return renderSolarReferencePhaseRoute(
            `solar-reference-feeder-service-${phase.label}`,
            phase,
            source,
            target,
            laneY,
            phase.index === 1
              ? { label: "DJ ENTRADA -> DJ SAIDA", labelPoint: { x: (source.x + target.x) / 2, y: laneY - 14 }, radius: 7, wireId }
              : { wireId, radius: 7 }
          );
        })}

        {service && phases.map((phase) => {
          const wireId = `solar_phase_service_to_inverter_${phase.index}`;
          const points = getReferenceWirePoints(
            wireId,
            getSolarPinPoint(service.id, "bottom", phase.index),
            getSolarPinPoint(inverter.id, "top", phase.index)
          );
          if (!points) return null;
          const { source, target } = points;
          const laneY = 350 + phase.index * PHASE_LANE_SPACING;
          return renderSolarReferencePhaseRoute(
            `solar-reference-service-inverter-${phase.label}`,
            phase,
            source,
            target,
            laneY,
            phase.index === 1
              ? { label: "DJ SAIDA -> DJ INVERSOR", labelPoint: { x: (source.x + target.x) / 2, y: laneY - 14 }, radius: 7, wireId }
              : { wireId, radius: 7 }
          );
        })}

        {phases.map((phase) => {
          const wireId = `solar_phase_load_${phase.index}`;
          const points = getReferenceWirePoints(
            wireId,
            getSolarPinPoint(inverter.id, "bottom", phase.index),
            getPinCoords(`load_out:solar_inverter:${phase.index}`, rails, panelHeight, infrastructure)
          );
          if (!points) return null;
          const { source, target } = points;
          return renderSolarReferencePhaseRoute(
            `solar-reference-inverter-output-${phase.label}`,
            phase,
            source,
            target,
            Math.max(source.y + 74 + phase.index * 10, target.y - 28),
            {
              endTerminal: true,
              label: `VAI P/ INVERSOR ${phase.label}`,
              labelPoint: { x: target.x + 10, y: target.y + 46 },
              labelOptions: { rotate: -90 },
              wireId,
              radius: 7,
            }
          );
        })}

        {dpsList.map((dps, index) => {
          const wireId = `solar_dps_ground_${index}`;
          const points = getReferenceWirePoints(
            wireId,
            getSolarPinPoint(dps.id, "bottom", 0),
            { x: groundLaneX, y: 318 + index * 14 }
          );
          if (!points) return null;
          const point = points.source;
          const laneY = 318 + index * 14;
          const sideTap = { x: groundLaneX, y: laneY };
          return (
            <g key={`solar-reference-dps-pe-${dps.id}`}>
              {renderReferenceRoute(
                `solar-reference-dps-pe-${dps.id}`,
                [
                  point,
                  { x: point.x, y: laneY },
                  sideTap,
                ],
                COLORS.ground,
                4.6,
                { radius: 7, wireId }
              )}
              {renderWireTap(sideTap, COLORS.ground, `solar-reference-dps-pe-${dps.id}-tap`)}
            </g>
          );
        })}

      </g>
    );
  };

  const renderWiringLegend = () => {
    const width = 196;
    const height = 126;
    const rowH = 13.5;
    const x = Math.max(30, Math.min(PANEL_W - width - 30, legendPosition.x));
    const y = Math.max(30, Math.min(panelHeight - height - 30, legendPosition.y));
    const items = [
      { code: "L1", label: "Fase preta", color: COLORS.phaseA },
      { code: "L2", label: "Fase vermelha", color: COLORS.phaseB },
      { code: "L3", label: "Fase marrom", color: COLORS.phaseC },
      { code: "N", label: "Neutro azul", color: COLORS.neutral },
      { code: "PE", label: "Proteção terra", color: COLORS.ground },
      { code: "PENTE", label: "Barramento pente", color: COLORS.yellowComb },
    ];

    return (
      <g id="wiring-legend">
        <rect x={x + 2} y={y + 3} width={width} height={height} rx="8" fill="#0f172a" fillOpacity="0.13" />
        <rect x={x} y={y} width={width} height={height} rx="8" fill="#ffffff" fillOpacity="0.98" stroke="#cbd5e1" strokeWidth="1" />
        <g className="cursor-move" onPointerDown={startLegendDrag}>
          <rect x={x} y={y} width={width} height="24" rx="8" fill="#f8fafc" />
          <rect x={x} y={y + 16} width={width} height="8" fill="#f8fafc" />
          <line x1={x} y1={y + 24} x2={x + width} y2={y + 24} stroke="#e2e8f0" strokeWidth="0.9" />
          <circle cx={x + 12} cy={y + 12} r="3.2" fill="#e0f2fe" stroke="#0284c7" strokeWidth="0.8" pointerEvents="none" />
          <text x={x + 22} y={y + 15.5} fill="#0f172a" fontSize="8" fontWeight="900" pointerEvents="none">
            LEGENDA DAS LIGAÇÕES
          </text>
        </g>
        <g
          className="cursor-pointer"
          onClick={(event) => {
            event.stopPropagation();
            setShowWiringLegendCard(false);
          }}
        >
          <rect x={x + width - 22} y={y + 5} width="16" height="15" rx="4" fill="#fee2e2" stroke="#fecaca" strokeWidth="0.7" />
          <text x={x + width - 14} y={y + 15.5} fill="#dc2626" fontSize="9.5" fontWeight="950" textAnchor="middle" pointerEvents="none">
            ×
          </text>
        </g>
        {items.map((item, index) => {
          const lineY = y + 36 + index * rowH;
          const isComb = item.code === "PENTE";
          return (
            <g key={item.label}>
              <line
                x1={x + 12}
                y1={lineY}
                x2={x + 42}
                y2={lineY}
                stroke={item.color}
                strokeWidth={isComb ? 5 : 3.8}
                strokeLinecap="round"
                pointerEvents="none"
              />
              <circle cx={x + 12} cy={lineY} r="2.5" fill="#ffffff" stroke={isComb ? "#854d0e" : cableEdgeColor(item.color)} strokeWidth="0.8" pointerEvents="none" />
              <text x={x + 52} y={lineY + 2.8} fill="#0f172a" fontSize="7.5" fontWeight="900" pointerEvents="none">
                {item.code}
              </text>
              <text x={x + 82} y={lineY + 2.8} fill="#334155" fontSize="7.2" fontWeight="700" pointerEvents="none">
                {item.label}
              </text>
            </g>
          );
        })}
        <line x1={x + 12} y1={y + height - 18} x2={x + width - 12} y2={y + height - 18} stroke="#e2e8f0" strokeWidth="0.8" />
        <text x={x + 12} y={y + height - 7} fill="#64748b" fontSize="6.2" fontWeight="700" pointerEvents="none">
          Trajetos ortogonais e curvas de 90 graus
        </text>
      </g>
    );
  };

  const renderLegendToggle = () => {
    const x = PANEL_W - 160;
    const y = 38;
    return (
      <g
        id="legend-toggle"
        className="cursor-pointer"
        onClick={(event) => {
          event.stopPropagation();
          setShowLegend(true);
        }}
      >
        <rect x={x + 1} y={y + 2} width={128} height="26" rx="7" fill="#0f172a" fillOpacity="0.12" />
        <rect x={x} y={y} width={128} height="26" rx="7" fill="#ffffff" stroke="#cbd5e1" strokeWidth="0.9" />
        <circle cx={x + 15} cy={y + 13} r="5.5" fill="#e0f2fe" stroke="#0284c7" strokeWidth="0.8" />
        <text x={x + 15} y={y + 16} fill="#0369a1" fontSize="8" fontWeight="900" textAnchor="middle" pointerEvents="none">
          i
        </text>
        <text x={x + 29} y={y + 16.5} fill="#0f172a" fontSize="8" fontWeight="900" pointerEvents="none">
          Mostrar legenda
        </text>
      </g>
    );
  };

  function renderDuctedWiringPlan() {
    return (
    <g id="ducted-wiring-plan">
      {ductedWiringPlan.solarIncomingPhaseGroups.map(renderSolarIncomingPhaseGroup)}
      {ductedWiringPlan.servicePower.map(renderPowerServiceWire)}
      {ductedWiringPlan.solarProtectionPhaseGroups.map(renderSolarProtectionPhaseGroup)}
      {ductedWiringPlan.solarServiceToInverterGroups.map(renderSolarServiceToInverterGroup)}
      {ductedWiringPlan.phaseDistributionGroups.map(renderPhaseDistributionGroup)}
      {ductedWiringPlan.phaseOutputs.map(renderPhaseOutputWire)}
      {ductedWiringPlan.neutralBranches.map(renderNeutralBranchWire)}
      {ductedWiringPlan.groundBranches.map(renderGroundBranchWire)}
    </g>
    );
  }

  const connectionPinColor = (pin = {}) => {
    if (pin.kind === "neutral" || pin.kind === "blue") return COLORS.neutral;
    if (pin.kind === "ground" || pin.kind === "green") return COLORS.ground;
    if (pin.kind === "red") return COLORS.phaseB;
    if (pin.kind === "brown" || pin.kind === "orange") return COLORS.phaseC;
    return COLORS.phaseA;
  };

  const renderConnectionHotspots = () => {
    if (!showConnectionEditor) return null;
    const activeEndpoint = wireEndpointDrag?.endpoint || wireMoveMode;

    return (
      <g id="editable-connection-hotspots">
        {connectionPins.map((pin) => {
          const isHovered = hoveredPinId === pin.id;
          const isCurrentSource = selectedWireDescriptor?.wire?.source === pin.id;
          const isCurrentTarget = selectedWireDescriptor?.wire?.target === pin.id;
          const baseColor = connectionPinColor(pin);
          const shouldLabel = isHovered || isCurrentSource || isCurrentTarget;

          return (
            <g
              key={pin.id}
              className="cursor-crosshair"
              onClick={(event) => handleConnectionPinClick(event, pin.id)}
              onPointerEnter={() => setHoveredPinId(pin.id)}
              onPointerLeave={() => {
                if (!wireEndpointDrag) setHoveredPinId("");
              }}
            >
              <circle
                cx={pin.x}
                cy={pin.y}
                r={isHovered ? 12 : 8}
                fill="#ffffff"
                fillOpacity={isHovered ? 0.98 : 0.72}
                stroke={isHovered ? "#00d8b8" : baseColor}
                strokeWidth={isHovered || isCurrentSource || isCurrentTarget ? 2.4 : 1.4}
                filter={isHovered ? "url(#glow)" : undefined}
              />
              <circle
                cx={pin.x}
                cy={pin.y}
                r={isHovered ? 4.4 : 3.2}
                fill={baseColor}
                pointerEvents="none"
              />
              {(isCurrentSource || isCurrentTarget) && (
                <text
                  x={pin.x}
                  y={pin.y - 12}
                  fill={isCurrentSource ? "#00d8b8" : "#f97316"}
                  fontSize="6.5"
                  fontWeight="950"
                  textAnchor="middle"
                  pointerEvents="none"
                >
                  {isCurrentSource ? "ORIGEM" : "DESTINO"}
                </text>
              )}
              {shouldLabel && (
                <g pointerEvents="none">
                  <rect
                    x={pin.x + 10}
                    y={pin.y - 10}
                    width={Math.max(42, String(pin.label || pin.id).length * 4.3 + 12)}
                    height="16"
                    rx="5"
                    fill="#0f172a"
                    fillOpacity="0.9"
                  />
                  <text x={pin.x + 16} y={pin.y + 1.2} fill="#ffffff" fontSize="6.2" fontWeight="900">
                    {activeEndpoint ? `${activeEndpoint === "source" ? "Origem" : "Destino"} -> ` : ""}
                    {pin.label || pin.id}
                  </text>
                </g>
              )}
            </g>
          );
        })}
      </g>
    );
  };

  const renderDebugTerminals = () => {
    const isDebugActive = typeof window !== "undefined" && (
      window.__DEBUG_TERMINALS === true
      || window.location?.search?.includes("debug_terminals=1")
    );
    if (!isDebugActive) return null;

    return (
      <g id="debug-terminal-anchors" pointerEvents="none" opacity={0.95}>
        {connectionPins.map((pin) => (
          <g key={`debug-pin-${pin.id}`}>
            <line x1={pin.x - 6} y1={pin.y} x2={pin.x + 6} y2={pin.y} stroke="#ff0055" strokeWidth={1.2} />
            <line x1={pin.x} y1={pin.y - 6} x2={pin.x} y2={pin.y + 6} stroke="#ff0055" strokeWidth={1.2} />
            <circle cx={pin.x} cy={pin.y} r={2.5} fill="#ff0055" stroke="#ffffff" strokeWidth={0.6} />
            <rect x={pin.x + 4} y={pin.y - 12} width={Math.max(38, String(pin.id).length * 4.8 + 8)} height={12} rx={2} fill="#0f172a" fillOpacity={0.9} />
            <text x={pin.x + 8} y={pin.y - 3} fill="#00ffcc" fontSize={6.2} fontFamily="monospace" fontWeight="bold">
              {pin.id}
            </text>
          </g>
        ))}
      </g>
    );
  };

  const renderSelectedWireEndpointHandles = () => {
    const selectedWire = getEditableWire(selectedWireId);
    if (!isCableVisible(selectedWire) || isCableLocked(selectedWire)) return null;
    const visualMeta = wireRouteMetaRef.current[selectedWireId];

    let descriptor = selectedWireDescriptor;
    if (!descriptor && (String(selectedWireId).includes("-ground-") || String(selectedWireId).includes("-neutral-"))) {
      const isGround = String(selectedWireId).includes("-ground-");
      const parentId = String(selectedWireId).split(isGround ? "-ground-" : "-neutral-")[0];
      descriptor = routedWires.find(d => d.wire?.id === parentId);
    }

    const currentSource = selectedWire.source || visualMeta?.wire?.source || descriptor?.wire?.source;
    const currentTarget = selectedWire.target || visualMeta?.wire?.target || descriptor?.wire?.target;

    const sourcePoint = wireEndpointDrag?.endpoint === "source" && endpointDragCoords
      ? endpointDragCoords
      : (currentSource ? getPinCoords(currentSource, rails, panelHeight, infrastructure) : visualMeta?.sourcePoint || descriptor?.p1);

    const targetPoint = wireEndpointDrag?.endpoint === "target" && endpointDragCoords
      ? endpointDragCoords
      : (currentTarget ? getPinCoords(currentTarget, rails, panelHeight, infrastructure) : visualMeta?.targetPoint || descriptor?.p2);

    const handles = [
      { endpoint: "source", label: "Origem", point: sourcePoint, color: "#00d8b8", pin: currentSource },
      { endpoint: "target", label: "Destino", point: targetPoint, color: "#f97316", pin: currentTarget },
    ].filter((handle) => isValidWirePoint(handle.point));

    if (!handles.length) return null;

    return (
      <g id="selected-wire-endpoint-handles">
        {handles.map((handle) => {
          const isDragging = wireEndpointDrag?.endpoint === handle.endpoint;
          const isCurrentMoveMode = wireMoveMode === handle.endpoint;
          const labelWidth = Math.max(36, handle.label.length * 5.4 + 12);
          return (
            <g
              key={handle.endpoint}
              className="cursor-grab active:cursor-grabbing"
              onPointerDown={(event) => startWireEndpointDrag(event, handle.endpoint)}
              onClick={(event) => {
                event.stopPropagation();
                setActiveTab("wiring");
                setWireMoveMode(isCurrentMoveMode ? "" : handle.endpoint);
              }}
            >
              <circle cx={handle.point.x} cy={handle.point.y} r={WIRE_HANDLE_HIT_RADIUS} fill="transparent" />
              <circle
                cx={handle.point.x}
                cy={handle.point.y}
                r={WIRE_ENDPOINT_HANDLE_RADIUS.outer}
                fill={handle.color}
                fillOpacity={isCurrentMoveMode || isDragging ? "0.32" : "0.14"}
                stroke={handle.color}
                strokeWidth={isCurrentMoveMode || isDragging ? "2" : "1.15"}
                strokeDasharray={isDragging ? "0" : "3,2.5"}
              />
              <circle cx={handle.point.x} cy={handle.point.y} r={WIRE_ENDPOINT_HANDLE_RADIUS.inner} fill="#ffffff" stroke={handle.color} strokeWidth="1.55" />
              <circle cx={handle.point.x} cy={handle.point.y} r={WIRE_ENDPOINT_HANDLE_RADIUS.dot} fill={handle.color} />
              <rect
                x={handle.point.x - labelWidth / 2}
                y={handle.point.y + 10}
                width={labelWidth}
                height="13.5"
                rx="4"
                fill={handle.color}
                filter="url(#shadow)"
              />
              <text x={handle.point.x} y={handle.point.y + 19.6} fill="#ffffff" fontSize="5.8" fontWeight="950" textAnchor="middle" pointerEvents="none">
                {handle.label}
              </text>
              {isDragging && hoveredPinId && (
                <text x={handle.point.x} y={handle.point.y - 15} fill={handle.color} fontSize="6" fontWeight="950" textAnchor="middle" pointerEvents="none">
                  Solte no borne destacado
                </text>
              )}
            </g>
          );
        })}
      </g>
    );
  };

  const renderSelectedWireRouteHandles = () => {
    let wire, bends, allPoints, baseColor;
    const visualMeta = wireRouteMetaRef.current[selectedWireId];

    if (visualMeta?.routePoints?.length >= 2) {
      wire = getEditableWire(selectedWireId);
      bends = getWireRouteBends(wire);
      const basePoints = visualMeta.routePoints;
      allPoints = bends.length
        ? cleanRoutePoints([basePoints[0], ...bends, basePoints[basePoints.length - 1]])
        : basePoints;
      baseColor = visualMeta.color || wireDisplayColor(normalizedWireColor(wire));
    } else if (String(selectedWireId).includes("backbone") || String(selectedWireId).includes("main") || String(selectedWireId).includes("tie")) {
      wire = wires.find(w => w.id === selectedWireId) || { id: selectedWireId, route_points: [] };
      bends = getWireRouteBends(wire);
      let defaultRoute = [];
      if (selectedWireId === "ground-main") defaultRoute = getGroundBackboneRoute(panelHeight, infrastructure);
      else if (selectedWireId === "neutral-main") defaultRoute = getNeutralBackboneRoute(panelHeight, neutralBackboneEndY);
      else if (selectedWireId === "ground-bus-tie") defaultRoute = getGroundBusTieRoute(panelHeight, infrastructure);
      else if (selectedWireId === "neutral-bus-tie") defaultRoute = getNeutralBusTieRoute(infrastructure);

      if (!defaultRoute.length) return null;
      allPoints = cleanRoutePoints([defaultRoute[0], ...bends, defaultRoute[defaultRoute.length - 1]]);
      baseColor = selectedWireId.includes("ground") ? COLORS.ground : COLORS.neutral;
    } else if (String(selectedWireId).includes("-ground-") || String(selectedWireId).includes("-neutral-")) {
      wire = wires.find(w => w.id === selectedWireId) || { id: selectedWireId, route_points: [] };
      bends = getWireRouteBends(wire);
      const basePoints = wirePathsRef.current[selectedWireId] || [];
      if (!basePoints.length) return null;
      allPoints = cleanRoutePoints([basePoints[0], ...bends, basePoints[basePoints.length - 1]]);
      baseColor = selectedWireId.includes("ground") ? COLORS.ground : COLORS.neutral;
    } else if (selectedWireDescriptor) {
      wire = getEditableWire(selectedWireId);
      bends = getWireRouteBends(wire);
      const sourcePoint = wire.source ? getPinCoords(wire.source, rails, panelHeight, infrastructure) : selectedWireDescriptor.p1;
      const targetPoint = wire.target ? getPinCoords(wire.target, rails, panelHeight, infrastructure) : selectedWireDescriptor.p2;
      allPoints = cleanRoutePoints([
        isValidWirePoint(sourcePoint) ? sourcePoint : selectedWireDescriptor.p1,
        ...bends,
        isValidWirePoint(targetPoint) ? targetPoint : selectedWireDescriptor.p2,
      ]);
      baseColor = wireDisplayColor(selectedWireDescriptor.color);
    } else {
      return null;
    }

    if (!isCableVisible(wire) || isCableLocked(wire)) return null;

    const routeHandles = [];
    const segmentHandles = [];
    
    // Add real bends
    bends.forEach((point, index) => {
      routeHandles.push({ point, index, isVirtual: false });
    });

    // Add virtual midpoints for every segment
    for (let i = 0; i < allPoints.length - 1; i++) {
      const midpoint = getRouteMidpoint([allPoints[i], allPoints[i + 1]]);
      if (midpoint) {
        routeHandles.push({ point: midpoint, index: i, isVirtual: true });
        segmentHandles.push({
          index: i,
          start: allPoints[i],
          end: allPoints[i + 1],
          midpoint,
        });
      }
    }

    if (!routeHandles.length) return null;

    return (
      <g id="selected-wire-route-handles">
        {segmentHandles.map((segment) => {
          const isDragging = wireSegmentDrag?.wireId === wire.id && wireSegmentDrag?.segmentIndex === segment.index;
          const isHorizontal = Math.abs(segment.end.y - segment.start.y) <= Math.abs(segment.end.x - segment.start.x);
          return (
            <g
              key={`${wire.id}-segment-${segment.index}`}
              className={isHorizontal ? "cursor-ns-resize" : "cursor-ew-resize"}
              onPointerDown={(event) => startWireSegmentDrag(event, wire.id, segment.index, allPoints)}
              onClick={(event) => {
                event.stopPropagation();
                selectEditableWire(wire.id);
              }}
            >
              <line
                x1={segment.start.x}
                y1={segment.start.y}
                x2={segment.end.x}
                y2={segment.end.y}
                stroke="transparent"
                strokeWidth="18"
                strokeLinecap="round"
                pointerEvents="stroke"
              />
              <line
                x1={segment.start.x}
                y1={segment.start.y}
                x2={segment.end.x}
                y2={segment.end.y}
                stroke="#00d8b8"
                strokeWidth={isDragging ? "2" : "1.2"}
                strokeDasharray="4,4"
                strokeOpacity={isDragging ? "0.85" : "0.28"}
                strokeLinecap="round"
                pointerEvents="none"
              />
            </g>
          );
        })}
        {routeHandles.map((handle) => {
          const isDragging = wireRoutePointDrag?.wireId === wire.id && wireRoutePointDrag?.index === handle.index;
          const label = handle.isVirtual ? "Dobrar" : `Ponto ${handle.index + 1}`;
          const labelWidth = Math.max(34, label.length * 5.1 + 12);

          return (
            <g
              key={`${wire.id}-route-${handle.index}-${handle.isVirtual ? "virtual" : "bend"}`}
              className="cursor-grab active:cursor-grabbing"
              onPointerDown={(event) => startWireRoutePointDrag(event, wire.id, handle.index, handle.point, handle.isVirtual)}
              onDoubleClick={(event) => {
                event.stopPropagation();
                if (!handle.isVirtual) {
                  const newBends = bends.filter((_, i) => i !== handle.index);
                  setWireRoutePoints(wire.id, newBends);
                }
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                if (!handle.isVirtual) {
                  const newBends = bends.filter((_, i) => i !== handle.index);
                  setWireRoutePoints(wire.id, newBends);
                  setSelectedRoutePoint(null);
                }
              }}
              onClick={(event) => {
                event.stopPropagation();
                selectEditableWire(wire.id);
                if (!handle.isVirtual) {
                  setSelectedRoutePoint({ wireId: wire.id, index: handle.index });
                }
              }}
            >
              <circle cx={handle.point.x} cy={handle.point.y} r={WIRE_HANDLE_HIT_RADIUS} fill="transparent" />
              <circle cx={handle.point.x} cy={handle.point.y} r={WIRE_ROUTE_HANDLE_RADIUS.outer} fill="#ffffff" fillOpacity="0.86" stroke="#00d8b8" strokeWidth="1.1" strokeDasharray={isDragging ? "0" : "3,2.5"} />
              <circle cx={handle.point.x} cy={handle.point.y} r={WIRE_ROUTE_HANDLE_RADIUS.inner} fill={baseColor} stroke="#ffffff" strokeWidth="1.25" />
              <circle cx={handle.point.x} cy={handle.point.y} r={WIRE_ROUTE_HANDLE_RADIUS.dot} fill="#00d8b8" />
              <rect
                x={handle.point.x - labelWidth / 2}
                y={handle.point.y - 25}
                width={labelWidth}
                height="12.5"
                rx="4"
                fill={selectedRoutePoint?.wireId === wire.id && selectedRoutePoint?.index === handle.index ? "#0f766e" : "#00d8b8"}
                filter="url(#shadow)"
              />
              <text x={handle.point.x} y={handle.point.y - 16.5} fill="#ffffff" fontSize="5.6" fontWeight="950" textAnchor="middle" pointerEvents="none">
                {label}
              </text>
            </g>
          );
        })}
      </g>
    );
  };

  const renderComponentDragPreview = () => {
    if (!componentDrag?.active) return null;

    let draggedComp = null;
    for (const r of rails) {
      const found = (r.components || []).find((c) => c.id === componentDrag.componentId && c.type !== "spacer");
      if (found) {
        draggedComp = found;
        break;
      }
    }

    const compPoles = Math.max(1, Number(draggedComp?.poles) || 1);
    const targetRailIndex = Math.max(0, Math.min(rails.length - 1, Math.round((componentDrag.y - 190) / 240)));
    const targetRail = rails[targetRailIndex] || rails[0];
    const railY = 190 + targetRailIndex * 240;

    const rawSlot = Math.round((componentDrag.x - 160) / (MOD + 2)) + 1;
    const targetSlot = Math.max(1, Math.min(ROW_MAX - compPoles + 1, rawSlot));
    const snappedX = 160 + (targetSlot - 1) * (MOD + 2);
    const compW = compPoles * MOD;
    const compH = BRK_H;
    const compY = railY - 45;

    const badgeLabel = `Módulo DIN ${targetSlot}${compPoles > 1 ? `–${targetSlot + compPoles - 1}` : ""} · ${targetRail?.name || `Trilho T${targetRailIndex + 1}`}`;
    const badgeW = Math.max(140, badgeLabel.length * 7.5 + 24);

    return (
      <g id="component-drag-preview" pointerEvents="none">
        {/* Destaque do trilho selecionado */}
        <rect
          x="132"
          y={railY - 56}
          width={PANEL_W - 264}
          height="112"
          rx="8"
          fill="#00d8b8"
          fillOpacity="0.06"
          stroke="#00d8b8"
          strokeWidth="1.2"
          strokeDasharray="6,4"
        />

        {/* Fantasma do disjuntor na posição exata de encaixe (snap) */}
        <rect
          x={snappedX}
          y={compY}
          width={compW}
          height={compH}
          rx="6"
          fill="#00d8b8"
          fillOpacity="0.3"
          stroke="#00d8b8"
          strokeWidth="2.2"
          strokeDasharray="4,2"
          filter="url(#shadow)"
        />

        {/* Guias verticais de alinhamento com o trilho */}
        <line
          x1={snappedX}
          y1={railY - 50}
          x2={snappedX}
          y2={railY + 50}
          stroke="#00d8b8"
          strokeWidth="1"
          strokeDasharray="3,3"
        />
        <line
          x1={snappedX + compW}
          y1={railY - 50}
          x2={snappedX + compW}
          y2={railY + 50}
          stroke="#00d8b8"
          strokeWidth="1"
          strokeDasharray="3,3"
        />

        {/* Badge superior informando trilho e módulo DIN */}
        <rect
          x={snappedX + compW / 2 - badgeW / 2}
          y={compY - 26}
          width={badgeW}
          height="22"
          rx="6"
          fill="#0f172a"
          stroke="#00d8b8"
          strokeWidth="1.2"
          filter="url(#deviceShadow)"
        />
        <text
          x={snappedX + compW / 2}
          y={compY - 11}
          fill="#00d8b8"
          fontSize="9.5"
          fontWeight="900"
          textAnchor="middle"
        >
          {badgeLabel}
        </text>

        {/* Label dentro do fantasma */}
        <text
          x={snappedX + compW / 2}
          y={compY + compH / 2 + 4}
          fill="#ffffff"
          fontSize="10"
          fontWeight="bold"
          textAnchor="middle"
        >
          {draggedComp?.label || draggedComp?.id || "Dispositivo"}
        </text>
      </g>
    );
  };

  return (
    <div className="flex h-screen w-screen min-h-screen flex-col overflow-y-auto bg-[#F6F9FC]">
      {/* ── Studio Top Bar (Dark Emerald Nacif Energy) ── */}
      <div className="sticky top-0 z-30 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-[#031923] px-3 text-white shadow-sm">
        {/* Esquerda: Botão Voltar para a Home & Seletor de Projeto */}
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              flushPendingPanelSave();
              navigate("/");
            }}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-white/15 bg-[#082732] px-2.5 text-xs font-bold text-white transition hover:border-[#00D98A] hover:bg-[#00D98A] hover:text-[#031923]"
            title="Voltar para a Home"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Voltar para a Home</span>
          </Button>

          <div className="h-5 w-px bg-white/15 mx-1" />

          <Select value={selectedId} onValueChange={handleSelectProject}>
            <SelectTrigger
              className="h-8 min-w-[180px] max-w-[280px] sm:max-w-[360px] md:max-w-[420px] rounded-lg border-white/15 bg-[#082732] text-xs font-bold text-white shadow-none"
              title={activeProjectDisplayName}
            >
              <SelectValue placeholder="Selecionar projeto..." />
            </SelectTrigger>
            <SelectContent>
              {projects.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {cleanDisplayText(p.name || "") || "Projeto Elétrico"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {project && (
            <span
              className="hidden items-center gap-1.5 rounded-full border border-[#00D98A]/35 bg-[#082732] px-2.5 py-0.5 text-[11px] font-bold text-[#00F0A0] lg:flex"
              title={activeBoardDisplayLocation ? `${activeBoardDisplayName} · ${activeBoardDisplayLocation}` : activeBoardDisplayName}
            >
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#00F0A0]" />
              <span className="truncate max-w-[200px]">
                {activeBoardDisplayName}
                {activeBoardDisplayLocation ? ` · ${activeBoardDisplayLocation}` : ""}
              </span>
            </span>
          )}
        </div>

        {/* Direita: Ações Rápidas do Quadro */}
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            className="h-8 rounded-lg bg-[#00D98A] px-3 text-xs font-extrabold text-[#031923] hover:bg-[#00F0A0] shadow-xs"
            onClick={handleSavePanelLayout}
            disabled={!selectedId || savingLayout}
            title="Salvar alterações no projeto"
          >
            {savingLayout ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : savedLayout ? <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> : <Save className="mr-1 h-3.5 w-3.5" />}
            <span>{savingLayout ? "Salvando..." : savedLayout ? "Salvo" : "Salvar"}</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            className="h-8 rounded-lg border-white/15 bg-[#082732] px-2.5 text-xs font-bold text-white hover:bg-white/15 hover:text-white"
            onClick={handleExportSvg}
            title="Exportar Imagem do Quadro"
          >
            <Download className="mr-1 h-3.5 w-3.5 text-[#00F0A0]" />
            <span className="hidden sm:inline">Exportar</span>
          </Button>

          <Button
            size="sm"
            variant="outline"
            className="h-8 rounded-lg border-white/15 bg-[#082732] px-2.5 text-xs font-bold text-white hover:bg-white/15 hover:text-white"
            onClick={() => navigate(selectedId ? `/planta-ia?project=${selectedId}` : "/planta-ia")}
            title="Abrir Planta Elétrica"
          >
            <LayoutGrid className="mr-1 h-3.5 w-3.5 text-[#00F0A0]" />
            <span className="hidden md:inline">Planta IA</span>
          </Button>
        </div>
      </div>

      <div className="flex-1 p-3 md:p-4 space-y-4">

      {project && (
        <section className="overflow-hidden rounded-2xl border border-[#E5EBF1] bg-white p-4 sm:p-5 shadow-[0_2px_8px_rgba(16,24,40,0.04)]">
          {/* Linha Superior: Destaque Principal do Projeto Ativo + Resumo Técnico + Ações de Quadro */}
          <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 items-center gap-3.5">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#BCEFE0] bg-gradient-to-br from-[#DDFCF0] to-[#C2F7E2] text-[#006F51] shadow-2xs">
                <PanelTop className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-[#031923] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#00F0A0]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#00F0A0]" />
                    Projeto Ativo
                  </span>
                  <span className="rounded-md border border-[#E5EBF1] bg-[#F8FAFC] px-2 py-0.5 text-[10px] font-bold text-[#475569]">
                    {activeSupplyType} · {project?.voltage || 220}V
                  </span>
                  <span className="rounded-md border border-[#BCEFE0] bg-[#DDFCF0]/60 px-2 py-0.5 text-[10px] font-extrabold text-[#006F51]">
                    {panelBoards.length} {panelBoards.length === 1 ? "quadro cadastrado" : "quadros cadastrados"}
                  </span>
                </div>
                <h1
                  className="mt-1 truncate text-lg sm:text-[21px] font-extrabold tracking-tight text-[#101828] leading-tight"
                  title={activeProjectDisplayName}
                >
                  {activeProjectDisplayName}
                </h1>
              </div>
            </div>

            {/* Indicadores do Quadro Ativo + Botões de Gestão */}
            <div className="flex flex-wrap items-center gap-2 sm:justify-end">
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#E5EBF1] bg-[#F8FAFC] p-1.5 text-xs font-bold">
                <span className="rounded-lg bg-white px-2.5 py-1 text-[#101828] shadow-2xs tabular-nums">
                  {rails.length} {rails.length === 1 ? "trilho" : "trilhos"}
                </span>
                <span className="rounded-lg bg-[#DDFCF0] px-2.5 py-1 text-[#006F51] tabular-nums">
                  {getBoardUsedModules(activeBoard)} / {rails.length * 18} DIN
                </span>
                <span className="rounded-lg bg-white px-2.5 py-1 text-[#475569] shadow-2xs tabular-nums">
                  {visibleWires.length} {visibleWires.length === 1 ? "cabo" : "cabos"}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 rounded-xl border-[#00D98A]/50 bg-[#DDFCF0]/40 px-3 text-xs font-extrabold text-[#006F51] hover:bg-[#DDFCF0] hover:border-[#00D98A]"
                  onClick={handleAddBoard}
                >
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  Novo Quadro
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 rounded-xl border-red-200 px-3 text-xs font-bold text-red-600 hover:bg-red-50 hover:text-red-700 disabled:opacity-45"
                  onClick={handleDeleteActiveBoard}
                  disabled={panelBoards.length <= 1}
                  title={panelBoards.length <= 1 ? "O projeto deve possuir pelo menos 1 quadro" : "Excluir quadro ativo"}
                >
                  <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                  Excluir
                </Button>
              </div>
            </div>
          </div>

          {/* Linha Inferior: Seletor de Quadros (Esquerda) + Campos Rotulados de Edição (Direita) */}
          <div className="mt-4 grid grid-cols-1 gap-4 border-t border-[#E5EBF1] pt-4 lg:grid-cols-12 lg:items-end">
            {/* Coluna 1 (4 cols): Seletor de Quadros do Projeto */}
            <div className="space-y-1.5 lg:col-span-4">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#64748B]">
                  Quadro em Edição
                </span>
                <span className="text-[10.5px] font-bold text-[#00A86B]">
                  {activeBoardDisplayName}
                </span>
              </div>
              <div className="flex gap-2 overflow-x-auto pb-0.5">
                {panelBoards.map((board, boardIndex) => {
                  const isActive = board.id === activeBoardId;
                  const usedModules = getBoardUsedModules(board);
                  const railsCount = isActive ? rails.length : (board.layout?.rails?.length || 0);
                  const boardTitle = (isActive ? activeBoardDisplayName : cleanDisplayText(board.name || "")) || getDefaultBoardName(boardIndex);
                  const boardSector = isActive ? activeBoardDisplayLocation : cleanDisplayText(board.location || "");
                  return (
                    <button
                      key={board.id}
                      type="button"
                      onClick={() => handleSelectBoard(board.id)}
                      title={boardSector ? `${boardTitle} — ${boardSector}` : boardTitle}
                      className={`flex min-w-[175px] flex-1 items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-left transition ${
                        isActive
                          ? "border-[#00D98A] bg-[#DDFCF0]/55 text-[#031923] shadow-2xs ring-1 ring-[#00D98A]/30"
                          : "border-[#E5EBF1] bg-[#F8FAFC] text-[#475569] hover:border-[#CBD5E1] hover:bg-white"
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-extrabold text-[#101828]">{boardTitle}</span>
                        <span className="mt-0.5 block truncate text-[10.5px] font-semibold text-[#64748B]">
                          {boardSector ? `${boardSector} · ` : ""}{railsCount} trilhos · {usedModules} DIN
                        </span>
                      </span>
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                          isActive ? "bg-[#00A86B] ring-4 ring-[#00D98A]/20" : "bg-slate-300"
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Coluna 2 (8 cols): 3 Campos Rotulados (Nome do Projeto, Nome do Quadro, Local / Setor) */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:col-span-8">
              <div className="space-y-1.5">
                <Label
                  htmlFor="panel-project-name-input"
                  className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#64748B]"
                >
                  Nome do Projeto
                </Label>
                <Input
                  id="panel-project-name-input"
                  value={projectNameInput}
                  onFocus={() => { editingNameFieldRef.current = "projectName"; }}
                  onChange={(event) => handleUpdateProjectName(event.target.value)}
                  onBlur={handleCommitProjectName}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === "Escape") {
                      e.preventDefault();
                      e.currentTarget.blur();
                    }
                  }}
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={120}
                  className="h-10 rounded-xl border-[#E5EBF1] bg-[#F8FAFC] px-3 text-xs sm:text-[13px] font-extrabold text-[#101828] focus:bg-white"
                  placeholder="Nome do projeto"
                />
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="panel-board-name-input"
                  className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#64748B]"
                >
                  Nome do Quadro
                </Label>
                <Input
                  id="panel-board-name-input"
                  value={boardNameInput}
                  onFocus={() => { editingNameFieldRef.current = "boardName"; }}
                  onChange={(event) => handleUpdateBoardName(event.target.value)}
                  onBlur={handleCommitBoardName}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === "Escape") {
                      e.preventDefault();
                      e.currentTarget.blur();
                    }
                  }}
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={80}
                  className="h-10 rounded-xl border-[#E5EBF1] bg-[#F8FAFC] px-3 text-xs sm:text-[13px] font-extrabold text-[#101828] focus:bg-white"
                  placeholder="Ex: QD-01 Principal"
                />
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="panel-board-location-input"
                  className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#64748B]"
                >
                  Local / Setor
                </Label>
                <Input
                  id="panel-board-location-input"
                  value={boardLocationInput}
                  onFocus={() => { editingNameFieldRef.current = "boardLocation"; }}
                  onChange={(event) => handleUpdateBoardLocation(event.target.value)}
                  onBlur={handleCommitBoardLocation}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === "Escape") {
                      e.preventDefault();
                      e.currentTarget.blur();
                    }
                  }}
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={80}
                  className="h-10 rounded-xl border-[#E5EBF1] bg-[#F8FAFC] px-3 text-xs sm:text-[13px] font-semibold text-[#334155] focus:bg-white"
                  placeholder="Ex: Entrada / Distribuição"
                />
              </div>
            </div>
          </div>
        </section>
      )}

      {!project ? (
        <div className="p-24 rounded-2xl bg-white border-2 border-dashed border-[#BCEEE5] text-center max-w-4xl mx-auto shadow-sm">
          <LayoutGrid className="w-16 h-16 mx-auto text-primary/30 mb-5 animate-pulse" />
          <h3 className="text-lg font-bold text-slate-800">Nenhum projeto selecionado</h3>
          <p className="text-slate-500 text-sm mt-1 max-w-md mx-auto">Selecione um projeto no topo para carregar o editor visual do quadro de distribuição elétrico.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* COLUNA DO EDITOR VISUAL (SVG CANVAS) */}
          <div className="xl:col-span-8 space-y-4" ref={containerRef}>
            
            {/* BARRA SUPERIOR DE STATUS E ZOOM DO QUADRO */}
            <div className="flex min-h-[52px] flex-col justify-center rounded-2xl border border-[#E5EBF1] bg-white px-4 py-2.5 shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="min-w-0 flex items-center gap-2.5">
                  <Badge
                    variant={wiringMode ? "destructive" : "secondary"}
                    className={`h-8 rounded-xl px-3 text-[11px] font-extrabold uppercase tracking-wide shrink-0 ${
                      marqueeMode
                        ? "bg-[#DDFCF0] text-[#006F51] border border-[#00D98A]/40"
                        : wiringMode
                        ? ""
                        : "bg-[#F1F5F9] text-[#101828]"
                    }`}
                  >
                    <span
                      className={`mr-1.5 inline-block h-2 w-2 rounded-full ${
                        marqueeMode ? "bg-[#00A86B]" : wiringMode ? "bg-white animate-ping" : "bg-[#00A86B]"
                      }`}
                    />
                    {marqueeMode ? "Seleção em Massa" : wiringMode ? "Modo Conexão" : "Modo Navegação"}
                  </Badge>
                  <span className="truncate text-xs font-semibold text-[#64748B]">
                    {marqueeMode
                      ? "Arraste no quadro para selecionar múltiplos itens"
                      : wiringMode
                      ? wiringStart
                        ? "1º borne selecionado — clique no 2º borne"
                        : "Clique em dois bornes para conectar"
                      : `${activeBoardDisplayName}${activeBoardDisplayLocation ? ` · ${activeBoardDisplayLocation}` : ""}`}
                  </span>
                </div>

                <div data-preview-allow="true" className="flex items-center gap-1.5 shrink-0">
                  <div data-preview-allow="true" className="flex items-center rounded-xl border border-[#E5EBF1] bg-[#F8FAFC] p-0.5">
                    <Button variant="ghost" size="icon" data-preview-allow="true" className="h-7 w-7 rounded-lg text-slate-600 hover:bg-white hover:text-slate-900" onClick={() => setScale(s => clampPanelScale(+((s ?? fitScale) - 0.1).toFixed(2)))} aria-label="Diminuir zoom" title="Diminuir zoom">
                      <ZoomOut className="h-3.5 w-3.5" />
                    </Button>
                    <span className="flex h-7 min-w-12 items-center justify-center text-xs font-extrabold text-[#334155] tabular-nums">
                      {Math.round(activeScale * 100)}%
                    </span>
                    <Button variant="ghost" size="icon" data-preview-allow="true" className="h-7 w-7 rounded-lg text-slate-600 hover:bg-white hover:text-slate-900" onClick={() => setScale(s => clampPanelScale(+((s ?? fitScale) + 0.1).toFixed(2)))} aria-label="Aumentar zoom" title="Aumentar zoom">
                      <ZoomIn className="h-3.5 w-3.5" />
                    </Button>
                  </div>

                  <Button variant="outline" size="sm" data-preview-allow="true" className="h-8 rounded-xl border-[#E5EBF1] bg-white px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 gap-1.5" onClick={handleFitViewport} aria-label="Ajustar ao quadro" title="Ajustar visualização ao quadro">
                    <Maximize2 className="h-3.5 w-3.5 text-slate-500" />
                    <span className="hidden sm:inline">Ajustar</span>
                  </Button>
                </div>
              </div>
            </div>

            {/* PAINEL DE DESENHO VETORIAL + DOCK LATERAL DE FERRAMENTAS */}
            {/* BARRA FLUTUANTE DE EXCLUSÃO EM MASSA (BATCH DELETE) */}
            {(selectedComponentIds.length > 0 || selectedWireIds.length > 0) && (
              <div id="batch-delete-floating-bar" className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 rounded-2xl border border-slate-700/80 bg-slate-900/95 px-5 py-2.5 text-white shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-4 duration-200">
                <div className="flex items-center gap-2 pr-3 border-r border-slate-700">
                  <BoxSelect className="h-4 w-4 text-[#00d8b8]" />
                  <span className="text-xs font-bold text-slate-300">
                    Selecionados:
                  </span>
                  <Badge className="bg-[#00d8b8] text-slate-950 font-black text-xs h-5 px-2">
                    {selectedComponentIds.length + selectedWireIds.length}
                  </Badge>
                  <span className="text-[11px] text-slate-400">
                    ({selectedComponentIds.length} {selectedComponentIds.length === 1 ? "comp" : "comps"}, {selectedWireIds.length} {selectedWireIds.length === 1 ? "fio" : "fios"})
                  </span>
                </div>

                <Button
                  variant="destructive"
                  size="sm"
                  className="h-8 gap-1.5 px-3 font-bold text-xs shadow-md bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
                  onClick={handleBatchDelete}
                  title="Excluir todos os elementos selecionados (Delete ou Backspace)"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Deletar Selecionados</span>
                  <kbd className="hidden sm:inline-block ml-1 px-1.5 py-0.5 text-[10px] font-mono bg-rose-800 rounded border border-rose-500/50">Del</kbd>
                </Button>

                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg cursor-pointer"
                  onClick={clearMultiSelection}
                  title="Limpar seleção (Esc)"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            )}

            <div className="flex flex-col md:flex-row gap-3.5 items-stretch">
              {/* QUADRO LATERAL DE FERRAMENTAS DO QUADRO (CAD TOOL DOCK) */}
              <aside
                aria-label="Ferramentas do Quadro"
                className="print:hidden md:w-[172px] shrink-0"
              >
                <div className="md:sticky md:top-4 rounded-2xl border border-[#DCE5EE] bg-white p-3 shadow-[0_4px_18px_rgba(15,23,42,0.05)] space-y-3.5">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <div className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-[#00A86B]" />
                      <span className="text-[10px] font-black uppercase tracking-[0.12em] text-slate-500">
                        Ferramentas
                      </span>
                    </div>
                  </div>

                  {/* Grupo 1: Modos de Interação */}
                  <div className="space-y-1.5">
                    <span className="block px-1 text-[9.5px] font-extrabold uppercase tracking-wider text-slate-400">
                      Interação
                    </span>
                    <div className="grid grid-cols-3 md:grid-cols-1 gap-1.5">
                      <button
                        type="button"
                        data-preview-allow="true"
                        onClick={() => {
                          setMarqueeMode(false);
                          setWiringMode(false);
                          setWiringStart("");
                        }}
                        aria-label="Modo navegação"
                        title="Mover e selecionar dispositivos individualmente"
                        className={`flex items-center justify-center md:justify-start gap-2 rounded-xl px-2.5 py-2 text-xs font-bold transition-all border ${
                          !marqueeMode && !wiringMode
                            ? "border-[#031923] bg-[#031923] text-white shadow-sm"
                            : "border-slate-200/80 bg-slate-50/70 text-slate-700 hover:bg-slate-100 hover:border-slate-300"
                        }`}
                      >
                        <MousePointer2 className={`h-3.5 w-3.5 shrink-0 ${!marqueeMode && !wiringMode ? "text-[#00D98A]" : "text-slate-500"}`} />
                        <span className="truncate">Navegar</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const nextMode = !marqueeMode;
                          setMarqueeMode(nextMode);
                          if (nextMode) {
                            setWiringMode(false);
                            setWiringStart("");
                          }
                        }}
                        aria-label={marqueeMode ? "Desativar seleção retangular" : "Seleção retangular em massa (Marquee)"}
                        title={marqueeMode ? "Desativar seleção retangular" : "Arraste para selecionar múltiplos itens"}
                        className={`flex items-center justify-center md:justify-start gap-2 rounded-xl px-2.5 py-2 text-xs font-bold transition-all border ${
                          marqueeMode
                            ? "border-[#00C47C] bg-[#00D98A] text-[#031923] shadow-sm ring-2 ring-[#00D98A]/30"
                            : "border-slate-200/80 bg-slate-50/70 text-slate-700 hover:bg-slate-100 hover:border-slate-300"
                        }`}
                      >
                        <BoxSelect className={`h-3.5 w-3.5 shrink-0 ${marqueeMode ? "text-[#031923]" : "text-slate-500"}`} />
                        <span className="truncate">Selecionar</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const nextWiring = !wiringMode;
                          setWiringMode(nextWiring);
                          setWiringStart("");
                          if (nextWiring) setMarqueeMode(false);
                        }}
                        aria-label={wiringMode ? "Cancelar fiação" : "Fiação rápida"}
                        title={wiringMode ? "Cancelar modo de conexão" : "Conectar bornes manualmente com fio"}
                        className={`flex items-center justify-center md:justify-start gap-2 rounded-xl px-2.5 py-2 text-xs font-bold transition-all border ${
                          wiringMode
                            ? "border-rose-600 bg-rose-600 text-white shadow-sm ring-2 ring-rose-500/30"
                            : "border-slate-200/80 bg-slate-50/70 text-slate-700 hover:bg-slate-100 hover:border-slate-300"
                        }`}
                      >
                        <Cable className={`h-3.5 w-3.5 shrink-0 ${wiringMode ? "text-white" : "text-slate-500"}`} />
                        <span className="truncate">{wiringMode ? "Parar Fio" : "Ligar Fio"}</span>
                      </button>
                    </div>
                  </div>

                  {/* Grupo 2: Fiação Inteligente */}
                  <div className="space-y-1.5 border-t border-slate-100 pt-3">
                    <span className="block px-1 text-[9.5px] font-extrabold uppercase tracking-wider text-slate-400">
                      Fiação
                    </span>
                    <div className="grid grid-cols-2 md:grid-cols-1 gap-1.5">
                      <button
                        type="button"
                        onClick={handleOptimizeWires}
                        disabled={optimizingWires || wires.length === 0}
                        aria-label="Otimizar Fiação"
                        title="Reorganizar e alinhar automaticamente todos os cabos nas canaletas"
                        className="flex items-center justify-center md:justify-start gap-2 rounded-xl border border-sky-200 bg-gradient-to-r from-sky-50 to-cyan-50/80 px-2.5 py-2 text-xs font-extrabold text-sky-800 hover:from-sky-100 hover:to-cyan-100 hover:border-sky-300 shadow-2xs transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {optimizingWires ? (
                          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-sky-600" />
                        ) : (
                          <Wand2 className="h-3.5 w-3.5 shrink-0 text-sky-600" />
                        )}
                        <span className="truncate">{optimizingWires ? "Otimizando..." : "Otimizar Fios"}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleClearWires}
                        aria-label="Limpar fiação"
                        title="Remover todas as ligações visuais de cabos"
                        className="flex items-center justify-center md:justify-start gap-2 rounded-xl border border-rose-200/90 bg-rose-50/40 px-2.5 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50 hover:border-rose-300 hover:text-rose-700 transition-all"
                      >
                        <Trash2 className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">Limpar Fios</span>
                      </button>
                    </div>
                  </div>

                  {/* Grupo 3: Camadas e Exibição */}
                  <div className="space-y-1.5 border-t border-slate-100 pt-3">
                    <span className="block px-1 text-[9.5px] font-extrabold uppercase tracking-wider text-slate-400">
                      Exibição
                    </span>
                    <div className="grid grid-cols-2 md:grid-cols-1 gap-1.5">
                      <button
                        type="button"
                        data-preview-allow="true"
                        onClick={() => setShowLegend((current) => !current)}
                        aria-label={showLegend ? "Ocultar rótulos do quadro" : "Mostrar rótulos do quadro"}
                        title={showLegend ? "Ocultar títulos e rótulos do quadro" : "Mostrar títulos e rótulos do quadro"}
                        className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs font-bold transition-all border ${
                          showLegend
                            ? "border-[#00D98A]/50 bg-[#DDFCF0]/60 text-[#006F51] hover:bg-[#DDFCF0]"
                            : "border-slate-200/80 bg-white text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          {showLegend ? <Eye className="h-3.5 w-3.5 shrink-0 text-[#006F51]" /> : <EyeOff className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
                          <span className="truncate">Rótulos</span>
                        </span>
                        <span className={`hidden md:inline-block h-2 w-2 rounded-full shrink-0 ${showLegend ? "bg-[#00A86B]" : "bg-slate-300"}`} />
                      </button>

                      <button
                        type="button"
                        data-preview-allow="true"
                        onClick={() => setShowWiringLegendCard((current) => !current)}
                        aria-label="Alternar quadro de legenda de cores"
                        title="Exibir ou ocultar card flutuante de legenda das cores no quadro"
                        className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs font-bold transition-all border ${
                          showWiringLegendCard
                            ? "border-[#031923] bg-[#031923] text-white hover:bg-[#082732]"
                            : "border-slate-200/80 bg-white text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Info className={`h-3.5 w-3.5 shrink-0 ${showWiringLegendCard ? "text-[#00D98A]" : "text-slate-400"}`} />
                          <span className="truncate">Legenda</span>
                        </span>
                        <span className={`hidden md:inline-block h-2 w-2 rounded-full shrink-0 ${showWiringLegendCard ? "bg-[#00D98A]" : "bg-slate-300"}`} />
                      </button>
                    </div>
                  </div>
                </div>
              </aside>

              <div id="print-panel-area" ref={panelViewportRef} className="print-panel-area flex-1 min-w-0 overflow-auto rounded-2xl border border-slate-200 bg-[#eef2f6] p-6 shadow-lg min-h-[600px] flex items-center justify-center">
              <div
                style={{
                  width: PANEL_W * activeScale,
                  height: panelHeight * activeScale,
                  position: "relative",
                  transition: "width 0.2s, height 0.2s",
                }}
              >
                <div style={{ transformOrigin: "top left", transform: `scale(${activeScale})`, transition: "transform 0.2s" }}>
                  <svg
                    width={PANEL_W}
                    height={panelHeight}
                    viewBox={`0 0 ${PANEL_W} ${panelHeight}`}
                    xmlns="http://www.w3.org/2000/svg"
                    className="select-none"
                    style={{
                      fontFamily: "'Inter','Arial',sans-serif",
                      cursor: marqueeMode || wiringMode ? "crosshair" : undefined,
                      userSelect: "none",
                      WebkitUserSelect: "none",
                      MozUserSelect: "none",
                      msUserSelect: "none",
                    }}
                    ref={svgRef}
                    onPointerDown={(e) => {
                      e.preventDefault();

                      // 1. Modo de Seleção Retangular (Marquee) ativo: inicia seleção com botão esquerdo
                      if (marqueeMode && e.button === 0) {
                        startMarqueeFromEvent(e);
                        return;
                      }

                      // 2. Clique no fundo livre do quadro
                      if (!wiringMode && (e.target.tagName === "svg" || e.target.id === "panel-background" || e.target.id === "chassis-plate")) {
                        clearWireSelection({ exitWiringMode: false });
                        clearMultiSelection();
                        setSelectedComponentId("");

                        // Arrastar no fundo vazio com botão primário também aciona seleção retangular
                        if (e.button === 0 && !wireMoveMode && !wireEndpointDrag) {
                          startMarqueeFromEvent(e);
                        }
                      }
                    }}
                    onPointerMove={handleSvgPointerMove}
                    onPointerUp={handleSvgPointerUp}
                    onPointerCancel={() => {
                      setWireEndpointDrag(null);
                      setEndpointDragCoords(null);
	                      setWireRoutePointDrag(null);
	                      setLegendDrag(null);
	                      setComponentDrag(null);
	                      setTextDrag(null);
	                      setWireMoveMode("");
	                      setHoveredPinId("");
	                    }}
                    onClick={() => {
                      if (!wireEndpointDrag) setHoveredPinId("");
                    }}
                  >
                    {/* Definições de Gradientes Metálicos, Texturas e Efeitos de Profundidade */}
                    <defs>
                      <style>{`
                        text, tspan {
                          user-select: none;
                          -webkit-user-select: none;
                          -moz-user-select: none;
                          -ms-user-select: none;
                          pointer-events: none;
                        }
                        ::selection {
                          background: transparent !important;
                          color: inherit !important;
                        }
                      `}</style>
                      {/* Gradiente da chapa de fundo do gabinete eletrostático (RAL 7035 Industrial) */}
                      <linearGradient id="chassisPlateGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#f8fafc" />
                        <stop offset="40%" stopColor="#f1f5f9" />
                        <stop offset="80%" stopColor="#e2e8f0" />
                        <stop offset="100%" stopColor="#cbd5e1" />
                      </linearGradient>
                      {/* Borda chanfrada de estampagem metálica do gabinete */}
                      <linearGradient id="chassisBevelGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                        <stop offset="0%" stopColor="#cbd5e1" />
                        <stop offset="50%" stopColor="#94a3b8" />
                        <stop offset="100%" stopColor="#64748b" />
                      </linearGradient>
                      {/* Trilho DIN 35x7.5mm perfil ômega de aço zincado bicromatizado (EN 50022 / IEC 60715) */}
                      <linearGradient id="dinRailTopHat" x1="0%" y1="0%" x2="0%" y2="100%">
                        <stop offset="0%" stopColor="#64748b" />
                        <stop offset="14%" stopColor="#cbd5e1" />
                        <stop offset="28%" stopColor="#f8fafc" />
                        <stop offset="48%" stopColor="#94a3b8" />
                        <stop offset="52%" stopColor="#64748b" />
                        <stop offset="72%" stopColor="#f1f5f9" />
                        <stop offset="88%" stopColor="#cbd5e1" />
                        <stop offset="100%" stopColor="#475569" />
                      </linearGradient>
                      <linearGradient id="dinSlotHole" x1="0%" y1="0%" x2="0%" y2="100%">
                        <stop offset="0%" stopColor="#0f172a" />
                        <stop offset="50%" stopColor="#1e293b" />
                        <stop offset="100%" stopColor="#334155" />
                      </linearGradient>
                      {/* Canaleta perfurada industrial cinza chumbo (PVC finger duct) */}
                      <linearGradient id="fingerDuctBody" x1="0%" y1="0%" x2="100%" y2="0%">
                        <stop offset="0%" stopColor="#334155" />
                        <stop offset="25%" stopColor="#475569" />
                        <stop offset="80%" stopColor="#334155" />
                        <stop offset="100%" stopColor="#1e293b" />
                      </linearGradient>
                      {/* Latão usinado polido para barramentos de neutro e terra */}
                      <linearGradient id="brassGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                        <stop offset="0%" stopColor="#78350f" />
                        <stop offset="20%" stopColor="#d97706" />
                        <stop offset="45%" stopColor="#fde047" />
                        <stop offset="75%" stopColor="#f59e0b" />
                        <stop offset="100%" stopColor="#78350f" />
                      </linearGradient>
                      {/* Cobre eletrolítico puro avermelhado para barramentos */}
                      <linearGradient id="copperGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                        <stop offset="0%" stopColor="#7c2d12" />
                        <stop offset="20%" stopColor="#c2410c" />
                        <stop offset="45%" stopColor="#fed7aa" />
                        <stop offset="75%" stopColor="#ea580c" />
                        <stop offset="100%" stopColor="#7c2d12" />
                      </linearGradient>
                      {/* Alumínio / Estanhado / Prata polida para barramentos */}
                      <linearGradient id="silverGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                        <stop offset="0%" stopColor="#334155" />
                        <stop offset="20%" stopColor="#94a3b8" />
                        <stop offset="45%" stopColor="#ffffff" />
                        <stop offset="75%" stopColor="#cbd5e1" />
                        <stop offset="100%" stopColor="#475569" />
                      </linearGradient>
                      {/* Gaiola metálica niquelada do terminal de parafuso */}
                      <linearGradient id="screwCageGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#475569" />
                        <stop offset="40%" stopColor="#cbd5e1" />
                        <stop offset="70%" stopColor="#e2e8f0" />
                        <stop offset="100%" stopColor="#334155" />
                      </linearGradient>
                      {/* Cabeça de parafuso usinada em aço com fenda combinada Pozidriv */}
                      <linearGradient id="metallicScrew" x1="0%" y1="0%" x2="0%" y2="100%">
                        <stop offset="0%" stopColor="#e2e8f0" />
                        <stop offset="35%" stopColor="#94a3b8" />
                        <stop offset="70%" stopColor="#64748b" />
                        <stop offset="100%" stopColor="#1e293b" />
                      </linearGradient>
                      {/* Poliamida cinza industrial fosca para disjuntores (RAL 7035) */}
                      <linearGradient id="breakerBody" x1="0%" y1="0%" x2="100%" y2="0%">
                        <stop offset="0%" stopColor="#ffffff" />
                        <stop offset="10%" stopColor="#f8fafc" />
                        <stop offset="80%" stopColor="#f1f5f9" />
                        <stop offset="95%" stopColor="#e2e8f0" />
                        <stop offset="100%" stopColor="#cbd5e1" />
                      </linearGradient>
                      {/* Cartucho vermelho industrial Classe II para DPS */}
                      <linearGradient id="dpsBody" x1="0%" y1="0%" x2="100%" y2="0%">
                        <stop offset="0%" stopColor="#ef4444" />
                        <stop offset="20%" stopColor="#dc2626" />
                        <stop offset="80%" stopColor="#b91c1c" />
                        <stop offset="100%" stopColor="#7f1d1d" />
                      </linearGradient>
                      {/* Corpo do IDR com textura de plástico de engenharia */}
                      <linearGradient id="drBody" x1="0%" y1="0%" x2="100%" y2="0%">
                        <stop offset="0%" stopColor="#ffffff" />
                        <stop offset="15%" stopColor="#f8fafc" />
                        <stop offset="85%" stopColor="#f1f5f9" />
                        <stop offset="100%" stopColor="#e2e8f0" />
                      </linearGradient>
                      {/* Alavanca de desarme ergonômica com sombreamento tátil */}
                      <linearGradient id="toggleGlow" x1="0%" y1="0%" x2="0%" y2="100%">
                        <stop offset="0%" stopColor="#ffffff" stopOpacity="0.85" />
                        <stop offset="35%" stopColor="#ffffff" stopOpacity="0.15" />
                        <stop offset="100%" stopColor="#000000" stopOpacity="0.45" />
                      </linearGradient>
                      {/* Capa isolante amarela de barramento pente (Comb Busbar) */}
                      <linearGradient id="combBusbar" x1="0%" y1="0%" x2="0%" y2="100%">
                        <stop offset="0%" stopColor="#fef08a" />
                        <stop offset="25%" stopColor="#facc15" />
                        <stop offset="75%" stopColor="#eab308" />
                        <stop offset="100%" stopColor="#a16207" />
                      </linearGradient>
                      {/* Sombra de profundidade técnica */}
                      <filter id="shadow" x="-5%" y="-5%" width="110%" height="110%">
                        <feDropShadow dx="1.5" dy="3.5" stdDeviation="3" floodColor="#0f172a" floodOpacity="0.12" />
                      </filter>
                      <filter id="railShadow" x="-3%" y="-15%" width="106%" height="130%">
                        <feDropShadow dx="0" dy="4" stdDeviation="3.5" floodColor="#0f172a" floodOpacity="0.16" />
                      </filter>
                      <filter id="deviceShadow" x="-4%" y="-3%" width="108%" height="108%">
                        <feDropShadow dx="1" dy="3.5" stdDeviation="2.5" floodColor="#0f172a" floodOpacity="0.18" />
                      </filter>
                      <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
                        <feGaussianBlur stdDeviation="3" result="blur" />
                        <feComposite in="SourceGraphic" in2="blur" operator="over" />
                      </filter>
                    </defs>

                    {/* 1. ESTRUTURA DO GABINETE METÁLICO (CHASSIS BACKPLATE & CANALETAS) */}
                    {/* Borda externa com profundidade de estamparia */}
                    <rect x="14" y="14" width={PANEL_W - 28} height={panelHeight - 28} rx="14" fill="url(#chassisBevelGrad)" stroke="#64748b" strokeWidth="1.2" filter="url(#shadow)" />
                    {/* Chapa de fundo do quadro eletrostático */}
                    <rect x="18" y="18" width={PANEL_W - 36} height={panelHeight - 36} rx="11" fill="url(#chassisPlateGrad)" stroke="#cbd5e1" strokeWidth="1" />
                    
                    {/* Furos de fixação mecânica nos 4 cantos da chapa de fundo */}
                    {[
                      { cx: 32, cy: 32 },
                      { cx: PANEL_W - 32, cy: 32 },
                      { cx: 32, cy: panelHeight - 32 },
                      { cx: PANEL_W - 32, cy: panelHeight - 32 },
                    ].map((cornerScrew, idx) => (
                      <g key={`corner-screw-${idx}`}>
                        <circle cx={cornerScrew.cx} cy={cornerScrew.cy} r="6" fill="#cbd5e1" stroke="#94a3b8" strokeWidth="0.8" />
                        <circle cx={cornerScrew.cx} cy={cornerScrew.cy} r="4.2" fill="url(#metallicScrew)" stroke="#475569" strokeWidth="0.5" />
                        <line x1={cornerScrew.cx - 2.5} y1={cornerScrew.cy - 2.5} x2={cornerScrew.cx + 2.5} y2={cornerScrew.cy + 2.5} stroke="#334155" strokeWidth="0.9" />
                        <line x1={cornerScrew.cx - 2.5} y1={cornerScrew.cy + 2.5} x2={cornerScrew.cx + 2.5} y2={cornerScrew.cy - 2.5} stroke="#334155" strokeWidth="0.9" />
                      </g>
                    ))}

                    {/* Ponto de Aterramento da Carcaça do Painel (Canto inferior esquerdo) */}
                    <g id="chassis-ground-point" transform={`translate(48, ${panelHeight - 32})`}>
                      <circle cx="0" cy="0" r="5" fill="url(#brassGrad)" stroke="#92400e" strokeWidth="0.8" />
                      <circle cx="0" cy="0" r="3" fill="#fbbf24" />
                      <line x1="-2" y1="0" x2="2" y2="0" stroke="#78350f" strokeWidth="0.8" />
                      <line x1="0" y1="-2" x2="0" y2="2" stroke="#78350f" strokeWidth="0.8" />
                      <text x="8" y="2.8" fill="#475569" fontSize="6.5" fontWeight="900">⏚ PE</text>
                    </g>

                    {/* Canaletas Passa-fios Perfuradas Industriais (Finger Ducts nas laterais) */}
                    {/* Canaleta Lateral Esquerda */}
                    <g id="left-finger-duct">
                      <rect x="26" y="44" width="22" height={panelHeight - 88} rx="3" fill="url(#fingerDuctBody)" stroke="#1e293b" strokeWidth="0.8" />
                      <rect x="44" y="46" width="3" height={panelHeight - 92} fill="#0f172a" fillOpacity="0.4" />
                      {Array.from({ length: Math.floor((panelHeight - 100) / 22) }).map((_, i) => (
                        <g key={`duct-l-slot-${i}`}>
                          <rect x="36" y={52 + i * 22} width="11" height="8" rx="2" fill="#0f172a" stroke="#1e293b" strokeWidth="0.5" />
                          <line x1="28" y1={56 + i * 22} x2="36" y2={56 + i * 22} stroke="#64748b" strokeWidth="0.8" />
                        </g>
                      ))}
                    </g>

                    {/* Canaleta Lateral Direita */}
                    <g id="right-finger-duct">
                      <rect x={PANEL_W - 48} y="44" width="22" height={panelHeight - 88} rx="3" fill="url(#fingerDuctBody)" stroke="#1e293b" strokeWidth="0.8" />
                      <rect x={PANEL_W - 47} y="46" width="3" height={panelHeight - 92} fill="#0f172a" fillOpacity="0.4" />
                      {Array.from({ length: Math.floor((panelHeight - 100) / 22) }).map((_, i) => (
                        <g key={`duct-r-slot-${i}`}>
                          <rect x={PANEL_W - 47} y={52 + i * 22} width="11" height="8" rx="2" fill="#0f172a" stroke="#1e293b" strokeWidth="0.5" />
                          <line x1={PANEL_W - 36} y1={56 + i * 22} x2={PANEL_W - 28} y2={56 + i * 22} stroke="#64748b" strokeWidth="0.8" />
                        </g>
                      ))}
                    </g>

                    {/* Saída/Entrada no topo esquerdo (PE + N + L1 + L2 + L3) */}
                    {(() => {
                      const inputLayout = getThreePhaseOutputLayout(infrastructure);
                      if (inputLayout.hidden && selectedInfrastructureId !== "three-phase-output") return null;
                      const isSelected = selectedInfrastructureId === "three-phase-output";
                      const supplyType = inputLayout.supplyType || "trifasico";
                      const visibleTerminals = supplyType === "monofasico"
                        ? [THREE_PHASE_TERMINALS[0], THREE_PHASE_TERMINALS[1], THREE_PHASE_TERMINALS[2]]
                        : supplyType === "bifasico"
                          ? [THREE_PHASE_TERMINALS[0], THREE_PHASE_TERMINALS[1], THREE_PHASE_TERMINALS[2], THREE_PHASE_TERMINALS[3]]
                          : THREE_PHASE_TERMINALS;

                      return (
                        <g
                          id="three-phase-output"
                          className="cursor-pointer"
                          onClick={(event) => {
                            event.stopPropagation();
                            selectInfrastructure("three-phase-output");
                          }}
                        >
                          {isSelected && (
                            <rect
                              x={inputLayout.x - 8}
                              y={inputLayout.y - 8}
                              width={inputLayout.width + 16}
                              height={inputLayout.height + 16}
                              rx="7"
                              fill="none"
                              stroke="#00d8b8"
                              strokeWidth="1.4"
                              strokeDasharray="4,3"
                              pointerEvents="none"
                            />
                          )}
                          <rect
                            x={inputLayout.x}
                            y={inputLayout.y}
                            width={inputLayout.width}
                            height={inputLayout.height}
                            rx="5"
                            fill={inputLayout.color || "#f8fafc"}
                            stroke={isSelected ? "#00d8b8" : "#cbd5e1"}
                            strokeWidth={isSelected ? 1.5 : 1}
                            filter="url(#shadow)"
                            onPointerDown={(event) => startInfraTextDrag(event, "three-phase-output", inputLayout.x, inputLayout.y)}
                          />
                          <rect
                            x={inputLayout.x + 8}
                            y={inputLayout.y + 15}
                            width={inputLayout.width - 16}
                            height="13"
                            rx="2.5"
                            fill="url(#screwCageGrad)"
                            stroke="#64748b"
                            strokeWidth="0.55"
                            onPointerDown={(event) => startInfraTextDrag(event, "three-phase-output", inputLayout.x, inputLayout.y)}
                          />
                          {visibleTerminals.map((terminal) => {
                            const point = getThreePhaseOutputPin(terminal.index, infrastructure);
                            const pinId = `terminal_left_top:${terminal.index}`;
                            return (
                              <g key={pinId}>
                                <text x={point.x} y={inputLayout.y + 11} fill={terminal.fill} fontSize="8" fontWeight="950" textAnchor="middle">
                                  {terminal.label}
                                </text>
                                <circle cx={point.x} cy={point.y} r="4.8" fill="#334155" stroke="#e2e8f0" strokeWidth="0.7" />
                                <line x1={point.x - 3} y1={point.y} x2={point.x + 3} y2={point.y} stroke="#cbd5e1" strokeWidth="1" />
                                <line x1={point.x} y1={point.y - 3} x2={point.x + 3} y2={point.y} stroke="#cbd5e1" strokeWidth="1" />
                                <rect x={point.x - 8} y={inputLayout.y + inputLayout.height - 5} width="16" height="2.4" rx="1.2" fill={terminal.fill} fillOpacity="0.85" />
                                {(wiringMode || !!wireMoveMode) && (
                                  <circle
                                    cx={point.x}
                                    cy={point.y}
                                    r="9"
                                    fill={wiringStart === pinId ? "#00d8b8" : "#22c55e"}
                                    fillOpacity="0.76"
                                    className="animate-pulse cursor-pointer"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      handlePinClick(pinId);
                                    }}
                                  />
                                )}
                              </g>
                            );
                          })}
                        </g>
                      );
                    })()}

                    {/* 2. BARRAMENTO NEUTRO SUPERIOR (EDITÁVEL) */}
                    {(() => {
                      const neutralBus = infrastructure.find(i => i.id === "neutral-bus") || {};
                      const neutralLayout = getNeutralBusLayout(infrastructure);
                      if (neutralLayout.hidden && selectedInfrastructureId !== "neutral-bus") return null;
                      const isSelected = selectedInfrastructureId === "neutral-bus";
                      const pinCount = neutralLayout.pinCount || NEUTRAL_BUS.pinCount;
                      const metalFill = neutralBus.metalColor || (neutralBus.material === "copper" ? "url(#copperGrad)" : neutralBus.material === "silver" ? "url(#silverGrad)" : "url(#brassGrad)");
                      const holderFill = neutralBus.holderColor || neutralLayout.holderColor || "#0284c7";
                      const busHeight = neutralLayout.height || NEUTRAL_BUS.height;
                      const holderHeight = Math.max(28, busHeight + 10);

                      return (
                        <g
                          id="neutral-busbar"
                          className="cursor-pointer"
                          onClick={(event) => {
                            event.stopPropagation();
                            setSelectedInfrastructureId("neutral-bus");
                            setSelectedComponentId("");
                            setSelectedWireId("");
                            setSelectedTextWireId("");
                            setSelectedAnnotationId("");
                            setActiveTab("infra");
                          }}
                        >
                          {isSelected && (
                            <rect
                              x={neutralLayout.x - 20}
                              y={neutralLayout.y - 10}
                              width={neutralLayout.width + 40}
                              height={busHeight + 20}
                              rx="6"
                              fill="none"
                              stroke="#00d8b8"
                              strokeWidth="1.25"
                              strokeDasharray="4,3"
                              pointerEvents="none"
                            />
                          )}
                          {/* Suportes plásticos azuis antichama */}
                          <rect
                            x={neutralLayout.x - 14}
                            y={neutralLayout.y - 4}
                            width="20"
                            height={holderHeight}
                            rx="3"
                            fill={holderFill}
                            stroke={isSelected ? "#00d8b8" : "#0369a1"}
                            strokeWidth={isSelected ? 1.8 : 0.9}
                            onPointerDown={(event) => startInfraTextDrag(event, "neutral-bus", neutralLayout.x, neutralLayout.y)}
                          />
                          <rect
                            x={neutralLayout.x + neutralLayout.width - 6}
                            y={neutralLayout.y - 4}
                            width="20"
                            height={holderHeight}
                            rx="3"
                            fill={holderFill}
                            stroke={isSelected ? "#00d8b8" : "#0369a1"}
                            strokeWidth={isSelected ? 1.8 : 0.9}
                            onPointerDown={(event) => startInfraTextDrag(event, "neutral-bus", neutralLayout.x, neutralLayout.y)}
                          />
                          {/* Barra Metálica Maciça com Gradiente Realista */}
                          <rect
                            x={neutralLayout.x}
                            y={neutralLayout.y}
                            width={neutralLayout.width}
                            height={busHeight}
                            rx="2"
                            fill={metalFill}
                            stroke={isSelected ? "#00d8b8" : "#b45309"}
                            strokeWidth={isSelected ? 1.5 : 0.8}
                            onPointerDown={(event) => startInfraTextDrag(event, "neutral-bus", neutralLayout.x, neutralLayout.y)}
                          />
                          <rect x={neutralLayout.x + 2} y={neutralLayout.y + 2} width={neutralLayout.width - 4} height="3" fill="#fef08a" fillOpacity="0.4" pointerEvents="none" />
                          {/* Parafusos de fixação dos condutores de neutro */}
                          {Array.from({ length: pinCount }).map((_, i) => {
                            const sx = neutralLayout.pinStartX + i * neutralLayout.pinGap;
                            const pinId = `busbar_neutral:${i}`;
                            return (
                              <g key={i}>
                                <circle cx={sx} cy={neutralLayout.pinY} r="4.6" fill="#1e293b" />
                                <circle cx={sx} cy={neutralLayout.pinY} r="3.6" fill="url(#metallicScrew)" stroke="#0f172a" strokeWidth="0.3" />
                                <line x1={sx - 2.2} y1={neutralLayout.pinY} x2={sx + 2.2} y2={neutralLayout.pinY} stroke="#f1f5f9" strokeWidth="0.8" />
                                {(wiringMode || !!wireMoveMode) && (
                                  <circle
                                    cx={sx}
                                    cy={neutralLayout.pinY}
                                    r="8.5"
                                    fill={wiringStart === pinId ? "#00d8b8" : "#22c55e"}
                                    fillOpacity="0.85"
                                    className="animate-pulse cursor-pointer"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      handlePinClick(pinId);
                                    }}
                                  />
                                )}
                              </g>
                            );
                          })}
                          {showLegend && (() => {
                            const labelText = neutralBus.label || "N";
                            const badgeW = Math.max(22, labelText.length * 7 + 10);
                            const labelX = neutralBus.labelX ?? (neutralLayout.x + neutralLayout.width + 12);
                            const labelY = neutralBus.labelY ?? (neutralLayout.y + 11);
                            return (
                              <g
                                className="cursor-move"
                                onPointerDown={(event) => startInfraTextDrag(event, "neutral-bus", neutralLayout.x, neutralLayout.y)}
                              >
                                <rect
                                  x={labelX - 4}
                                  y={labelY - 11}
                                  width={badgeW}
                                  height="19"
                                  rx="4.5"
                                  fill="#ffffff"
                                  fillOpacity="0.96"
                                  stroke="#bae6fd"
                                  strokeWidth="0.9"
                                />
                                <text
                                  x={labelX + badgeW / 2 - 4}
                                  y={labelY + 2.5}
                                  fill={neutralBus.color || "#0369a1"}
                                  fontSize={neutralBus.fontSize || 9.5}
                                  fontWeight="950"
                                  textAnchor="middle"
                                >
                                  {labelText}
                                </text>
                              </g>
                            );
                          })()}
                        </g>
                      );
                    })()}

                    {/* 3. BARRAMENTO TERRA (BASE VERDE) */}
                    {(() => {
                      const groundBus = infrastructure.find(i => i.id === "ground-bus") || {};
                      const groundLayout = getGroundBusLayout(infrastructure, panelHeight);
                      if (groundLayout.hidden && selectedInfrastructureId !== "ground-bus") return null;
                      const groundY = groundLayout.y;
                      const isSelected = selectedInfrastructureId === "ground-bus";
                      const pinCount = groundLayout.pinCount || GROUND_BUS.pinCount;
                      const metalFill = groundBus.metalColor || (groundBus.material === "copper" ? "url(#copperGrad)" : groundBus.material === "silver" ? "url(#silverGrad)" : "url(#brassGrad)");
                      const holderFill = groundBus.holderColor || groundLayout.holderColor || "#15803d";
                      const busHeight = groundLayout.height || 15;
                      const holderHeight = Math.max(28, busHeight + 12);

                      return (
                        <g 
                          id="ground-bus" 
                          onClick={(event) => {
                            event.stopPropagation();
                            setSelectedInfrastructureId("ground-bus");
                            setSelectedComponentId("");
                            setSelectedWireId("");
                            setSelectedTextWireId("");
                            setSelectedAnnotationId("");
                            setActiveTab("infra");
                          }}
                          className="cursor-pointer"
                        >
                          {isSelected && (
                            <rect
                              x={groundLayout.x - 24}
                              y={groundLayout.y - 8}
                              width={groundLayout.width + 48}
                              height={busHeight + 26}
                              rx="6"
                              fill="none"
                              stroke="#00d8b8"
                              strokeWidth="1.25"
                              strokeDasharray="4,3"
                              pointerEvents="none"
                            />
                          )}
                          {/* Suportes plásticos verdes antichama */}
                          <rect x={groundLayout.x - 16} y={groundY} width="22" height={holderHeight} rx="3" fill={holderFill} stroke={isSelected ? "#00d8b8" : "#14532d"} strokeWidth={isSelected ? 1.8 : 0.9} onPointerDown={(event) => startInfraTextDrag(event, "ground-bus", groundLayout.x, groundLayout.y)} />
                          <rect x={groundLayout.x + groundLayout.width - 6} y={groundY} width="22" height={holderHeight} rx="3" fill={holderFill} stroke={isSelected ? "#00d8b8" : "#14532d"} strokeWidth={isSelected ? 1.8 : 0.9} onPointerDown={(event) => startInfraTextDrag(event, "ground-bus", groundLayout.x, groundLayout.y)} />
                          {/* Barra Metálica Maciça com Gradiente Realista */}
                          <rect x={groundLayout.x} y={groundY + 6} width={groundLayout.width} height={busHeight} rx="2" fill={metalFill} stroke={isSelected ? "#00d8b8" : "#b45309"} strokeWidth={isSelected ? 1.4 : 0.7} onPointerDown={(event) => startInfraTextDrag(event, "ground-bus", groundLayout.x, groundLayout.y)} />
                          <rect x={groundLayout.x + 2} y={groundY + 8} width={groundLayout.width - 4} height="3" fill="#fef08a" fillOpacity="0.4" pointerEvents="none" />
                          {/* Parafusos dos condutores de proteção terra */}
                          {Array.from({ length: pinCount }).map((_, i) => {
                            const sx = groundLayout.pinStartX + i * groundLayout.pinGap;
                            const pinId = `busbar_ground:${i}`;
                            return (
                              <g key={i}>
                                <circle cx={sx} cy={groundLayout.pinY} r="4.6" fill="#1e293b" />
                                <circle cx={sx} cy={groundLayout.pinY} r="3.6" fill="url(#metallicScrew)" stroke="#0f172a" strokeWidth="0.3" />
                                <line x1={sx - 2.2} y1={groundLayout.pinY} x2={sx + 2.2} y2={groundLayout.pinY} stroke="#f1f5f9" strokeWidth="0.8" />
                                {(wiringMode || !!wireMoveMode) && (
                                  <circle cx={sx} cy={groundLayout.pinY} r="8.5" fill={wiringStart === pinId ? "#00d8b8" : "#22c55e"} fillOpacity="0.85" className="animate-pulse cursor-pointer" onClick={(e) => { e.stopPropagation(); handlePinClick(pinId); }} />
                                )}
                              </g>
                            );
                          })}
                          {showLegend && (() => {
                            const labelText = groundBus.label || "BARRAMENTO DE PROTEÇÃO TERRA (PE)";
                            const labelXPos = groundBus.labelX ?? (groundLayout.x + groundLayout.width / 2);
                            const labelYPos = groundBus.labelY ?? (groundY - 8);
                            const badgeW = labelText.length * 6.5 + 20;
                            return (
                              <g
                                className={`cursor-move ${selectedTextWireId === "ground-bus" ? "stroke-emerald-500 stroke-[0.3]" : ""}`}
                                onPointerDown={(e) => startInfraTextDrag(e, "ground-bus", groundLayout.x, groundLayout.y)}
                              >
                                <rect
                                  x={labelXPos - badgeW / 2}
                                  y={labelYPos - 12}
                                  width={badgeW}
                                  height="18"
                                  rx="4.5"
                                  fill="#ffffff"
                                  fillOpacity="0.95"
                                  stroke="#bbf7d0"
                                  strokeWidth="0.85"
                                />
                                <text 
                                  x={labelXPos} 
                                  y={labelYPos + 1.2} 
                                  fill={groundBus.color || "#15803d"} 
                                  fontSize={groundBus.fontSize || 8.5} 
                                  fontWeight="900" 
                                  textAnchor="middle"
                                >
                                  {labelText}
                                </text>
                              </g>
                            );
                          })()}
                        </g>
                      );
                    })()}

                    {/* 3.1 BARRAMENTOS LIVRES ADICIONAIS (NEUTRO E TERRA SECUNDÁRIOS) */}
                    {infrastructure
                      .filter((item) => (item?.type === "free-neutral-bus" || item?.type === "free-ground-bus") && !item.deleted && !item.hidden)
                      .map((freeBus) => {
                        const isFreeNeutral = freeBus.type === "free-neutral-bus";
                        const isSelected = selectedInfrastructureId === freeBus.id;
                        const pinCount = Math.max(4, Number(freeBus.pinCount) || 8);
                        const busW = Math.max(120, Number(freeBus.width) || 220);
                        const busH = Math.max(10, Number(freeBus.height) || (isFreeNeutral ? 18 : 15));
                        const busX = Number(freeBus.x) || 200;
                        const busY = Number(freeBus.y) || 200;
                        const pinGap = (busW - 40) / Math.max(1, pinCount - 1);
                        const pinY = busY + busH / 2;
                        const holderFill = freeBus.holderColor || (isFreeNeutral ? "#0284c7" : "#15803d");
                        const metalFill = freeBus.metalColor || (freeBus.material === "copper" ? "url(#copperGrad)" : freeBus.material === "silver" ? "url(#silverGrad)" : "url(#brassGrad)");

                        return (
                          <g
                            key={freeBus.id}
                            id={freeBus.id}
                            className="cursor-pointer"
                            onClick={(event) => {
                              event.stopPropagation();
                              selectInfrastructure(freeBus.id);
                            }}
                          >
                            {isSelected && (
                              <rect
                                x={busX - 18}
                                y={busY - 8}
                                width={busW + 36}
                                height={busH + 16}
                                rx="6"
                                fill="none"
                                stroke="#00d8b8"
                                strokeWidth="1.25"
                                strokeDasharray="4,3"
                                pointerEvents="none"
                              />
                            )}
                            <rect x={busX - 14} y={busY - 4} width="18" height={busH + 8} rx="3" fill={holderFill} stroke={isSelected ? "#00d8b8" : "#0f172a"} strokeWidth="0.8" onPointerDown={(e) => startInfraTextDrag(e, freeBus.id, busX, busY)} />
                            <rect x={busX + busW - 4} y={busY - 4} width="18" height={busH + 8} rx="3" fill={holderFill} stroke={isSelected ? "#00d8b8" : "#0f172a"} strokeWidth="0.8" onPointerDown={(e) => startInfraTextDrag(e, freeBus.id, busX, busY)} />
                            <rect x={busX} y={busY} width={busW} height={busH} rx="2" fill={metalFill} stroke={isSelected ? "#00d8b8" : "#b45309"} strokeWidth="0.9" onPointerDown={(e) => startInfraTextDrag(e, freeBus.id, busX, busY)} />
                            {Array.from({ length: pinCount }).map((_, i) => {
                              const sx = busX + 20 + i * pinGap;
                              const pinId = `${freeBus.id}:${i}`;
                              return (
                                <g key={pinId}>
                                  <circle cx={sx} cy={pinY} r="4.6" fill="#1e293b" />
                                  <circle cx={sx} cy={pinY} r="3.6" fill="url(#metallicScrew)" stroke="#0f172a" strokeWidth="0.3" />
                                  <line x1={sx - 2.2} y1={pinY} x2={sx + 2.2} y2={pinY} stroke="#f1f5f9" strokeWidth="0.8" />
                                  {(wiringMode || !!wireMoveMode) && (
                                    <circle cx={sx} cy={pinY} r="8.5" fill={wiringStart === pinId ? "#00d8b8" : "#22c55e"} fillOpacity="0.85" className="animate-pulse cursor-pointer" onClick={(e) => { e.stopPropagation(); handlePinClick(pinId); }} />
                                  )}
                                </g>
                              );
                            })}
                            <g className="cursor-move" onPointerDown={(e) => startInfraTextDrag(e, freeBus.id, busX, busY)}>
                              <rect x={busX + busW + 8} y={busY - 2} width={Math.max(26, (freeBus.label || "").length * 7 + 10)} height="18" rx="4" fill="#ffffff" fillOpacity="0.95" stroke="#cbd5e1" strokeWidth="0.8" />
                              <text x={busX + busW + 12} y={busY + 11} fill={freeBus.labelColor || holderFill} fontSize="9" fontWeight="900">
                                {freeBus.label || (isFreeNeutral ? "N" : "PE")}
                              </text>
                            </g>
                          </g>
                        );
                      })}

                    {/* 4. RENDERIZAÇÃO DOS TRILHOS DIN EN 50022 */}
                    {rails.map((r, rIdx) => {
                      const railY = 190 + rIdx * 240;
                      const railX = 138;
                      const railWidth = PANEL_W - 276;
                      const slotCount = Math.floor((railWidth - 70) / 24);
                      const slotStartX = railX + 35;

                      return (
                        <g key={r.id} id={`din-rail-${r.id}`}>
                          {/* Sombra de profundidade do trilho na chapa de fundo */}
                          <rect x={railX} y={railY - 14} width={railWidth} height="28" rx="2.5" fill="#0f172a" fillOpacity="0.14" filter="url(#railShadow)" />

                          {/* Perfil Ômega Top-Hat EN 50022 em Aço Zincado */}
                          <rect x={railX} y={railY - 14} width={railWidth} height="28" rx="2" fill="url(#dinRailTopHat)" stroke="#475569" strokeWidth="0.85" />

                          {/* Aba superior chanfrada de fixação com specular highlight */}
                          <line x1={railX + 2} y1={railY - 13} x2={railX + railWidth - 2} y2={railY - 13} stroke="#ffffff" strokeOpacity="0.85" strokeWidth="0.8" />
                          <line x1={railX + 2} y1={railY - 7.5} x2={railX + railWidth - 2} y2={railY - 7.5} stroke="#334155" strokeOpacity="0.6" strokeWidth="0.6" />

                          {/* Canaleta central rebaixada onde ficam os rasgos oblongos */}
                          <rect x={railX + 4} y={railY - 6.5} width={railWidth - 8} height="13" fill="#64748b" fillOpacity="0.28" stroke="#334155" strokeWidth="0.5" />

                          {/* Ranhuras oblongas industriais (6.2x18mm slots espaçados a cada 24px) */}
                          {Array.from({ length: slotCount }).map((_, si) => {
                            const sx = slotStartX + si * 24;
                            return (
                              <g key={`slot-${r.id}-${si}`}>
                                <rect x={sx - 7} y={railY - 3.5} width="14" height="7" rx="3.5" fill="url(#dinSlotHole)" stroke="#334155" strokeWidth="0.5" />
                                <rect x={sx - 6} y={railY - 2.5} width="12" height="5" rx="2.5" fill="#0f172a" />
                              </g>
                            );
                          })}

                          {/* Aba inferior de retenção com chanfro de luz */}
                          <line x1={railX + 2} y1={railY + 7.5} x2={railX + railWidth - 2} y2={railY + 7.5} stroke="#ffffff" strokeOpacity="0.5" strokeWidth="0.6" />
                          <line x1={railX + 2} y1={railY + 13} x2={railX + railWidth - 2} y2={railY + 13} stroke="#334155" strokeOpacity="0.75" strokeWidth="0.8" />

                          {/* Parafusos de fixação mecânica do trilho na chapa de fundo */}
                          {[railX + 16, railX + Math.floor(railWidth / 2), railX + railWidth - 16].map((screwX, idx) => (
                            <g key={`rail-screw-${r.id}-${idx}`}>
                              <circle cx={screwX} cy={railY} r="5.5" fill="#cbd5e1" stroke="#64748b" strokeWidth="0.6" />
                              <circle cx={screwX} cy={railY} r="4" fill="url(#metallicScrew)" stroke="#1e293b" strokeWidth="0.4" />
                              <line x1={screwX - 2.5} y1={railY} x2={screwX + 2.5} y2={railY} stroke="#0f172a" strokeWidth="0.9" />
                              <line x1={screwX} y1={railY - 2.5} x2={screwX} y2={railY + 2.5} stroke="#0f172a" strokeWidth="0.9" />
                            </g>
                          ))}
                        </g>
                      );
                    })}

                    {/* 5. CABEAMENTO PROFISSIONAL ATRÁS DOS DISJUNTORES */}
                    {visibleWires.length > 0 && (
                      <g id="professional-wiring-under-devices">
                        {showNeutralBackbone && visibleWires.some(w => w.id === "neutral-main") && renderBackbonePath("neutral-main", getNeutralBackboneRoute(panelHeight, neutralBackboneEndY), COLORS.neutral, 5.6)}
                        {showNeutralBackbone && visibleWires.some(w => w.id === "neutral-bus-tie") && renderBackbonePath("neutral-bus-tie", getNeutralBusTieRoute(infrastructure), COLORS.neutral, 4.8)}
                        {visibleWires.some(w => w.id === "ground-main" || (w.conductorType === "ground" && w.source?.includes("terminal_left_top:0"))) && renderBackbonePath("ground-main", getGroundBackboneRoute(panelHeight, infrastructure), COLORS.ground, 5.8)}
                        {visibleWires.some(w => w.id === "ground-bus-tie") && renderBackbonePath("ground-bus-tie", getGroundBusTieRoute(panelHeight, infrastructure), COLORS.ground, 4.8)}
                        {renderDuctedWiringPlan()}
                      </g>
                    )}

                    {/* TÍTULOS DOS TRILHOS DIN COM BADGE DE ALTA LEGIBILIDADE */}
                    {showLegend && rails.map((r, rIdx) => {
                      const railY = 190 + rIdx * 240;
                      const titleText = r.name.toUpperCase();
                      const titleW = titleText.length * 6.6 + 24;
                      return (
                        <g key={`rail-title-${r.id}`} className="pointer-events-none">
                          <rect
                            x={152}
                            y={railY - 73}
                            width={titleW}
                            height="20"
                            rx="5"
                            fill="#ffffff"
                            fillOpacity="0.96"
                            stroke="#cbd5e1"
                            strokeWidth="0.9"
                          />
                          <text
                            x={164}
                            y={railY - 59}
                            fill="#1e293b"
                            fontSize="9.5"
                            fontWeight="900"
                            letterSpacing="0.4"
                          >
                            {titleText}
                          </text>
                        </g>
                      );
                    })}

                    {/* 6. RENDERIZAÇÃO DOS COMPONENTES ELÉTRICOS NOS TRILHOS */}
                    {rails.map((r, rIdx) => {
                      const railY = 190 + rIdx * 240;
                      let currentX = 160;
                      
                      return (
                        <g key={`comp-list-${r.id}`}>
                          {r.components.map(c => {
                            const compW = c.type === "spacer"
                              ? (Number(c.poles) || 1) * (MOD + 2) - 2
                              : c.poles * MOD;
                            const isSelected = selectedComponentId === c.id || selectedComponentIds.includes(String(c.id)) || Boolean(c.selected);
                            const x = currentX;
                            currentX += compW + 2;
                            
                            const y = railY - 45;
                            
                            if (c.type === "breaker") return renderBreaker(c, x, y, isSelected);
                            if (c.type === "dps") return renderDPS(c, x, y, isSelected);
                            if (c.type === "dr") return renderDR(c, x, y, isSelected);
                            if (c.type === "spacer") return renderSpacer(c, x, y);
                            if (c.type === "borne") return renderBorne(c, x, y, isSelected);
                            return null;
                          })}
                        </g>
                      );
                    })}

                    {/* 7. BARRAMENTOS PENTE VETORIAIS REALISTAS E ACESSÓRIOS LIVRES */}
                    {renderCombBusbars()}
                    {renderThreePhaseBusbars()}
                    {renderFreeDinRails()}
                    {renderTextAnnotations()}
                    {renderComponentDragPreview()}
                    {renderSelectedComponentOverlay()}
                    {/* 8. RETÂNGULO DE SELEÇÃO EM MASSA (MARQUEE / BOUNDING BOX) */}
                    {marqueeSelection && (
                      <g id="marquee-selection-layer" pointerEvents="none">
                        <rect
                          x={Math.min(marqueeSelection.startX, marqueeSelection.currentX)}
                          y={Math.min(marqueeSelection.startY, marqueeSelection.currentY)}
                          width={Math.max(1, Math.abs(marqueeSelection.currentX - marqueeSelection.startX))}
                          height={Math.max(1, Math.abs(marqueeSelection.currentY - marqueeSelection.startY))}
                          fill="#00d8b8"
                          fillOpacity="0.18"
                          stroke="#00d8b8"
                          strokeWidth="1.6"
                          strokeDasharray="4 3"
                          rx="3"
                        />
                      </g>
                    )}
                    {renderConnectionHotspots()}
                    {renderDebugTerminals()}
                    {renderSelectedWireRouteHandles()}
                    {renderSelectedWireEndpointHandles()}
                    {/* Preview line enquanto arrasta endpoint */}
                    {wireEndpointDrag && endpointDragCoords && (() => {
                      const dragEndpoint = wireEndpointDrag.endpoint;
                      const visualMeta = wireRouteMetaRef.current[selectedWireId];
                      const anchorPoint = selectedWireDescriptor
                        ? (dragEndpoint === "source" ? selectedWireDescriptor.p2 : selectedWireDescriptor.p1)
                        : visualMeta
                          ? (dragEndpoint === "source" ? visualMeta.targetPoint : visualMeta.sourcePoint)
                          : null;
                      const dragColor = dragEndpoint === "source" ? "#00d8b8" : "#f97316";
                      if (!anchorPoint || !Number.isFinite(anchorPoint.x)) return null;
                      return (
                        <g pointerEvents="none">
                          <line
                            x1={anchorPoint.x} y1={anchorPoint.y}
                            x2={endpointDragCoords.x} y2={endpointDragCoords.y}
                            stroke={dragColor}
                            strokeWidth={2.5}
                            strokeDasharray="8,5"
                            strokeLinecap="round"
                            opacity={0.7}
                          />
                          <circle cx={endpointDragCoords.x} cy={endpointDragCoords.y} r={6} fill={dragColor} fillOpacity={0.3} stroke={dragColor} strokeWidth={2} />
                          <circle cx={endpointDragCoords.x} cy={endpointDragCoords.y} r={2.5} fill={dragColor} />
                        </g>
                      );
                    })()}
                    {showWiringLegendCard && renderWiringLegend()}

                    {/* Tooltip flutuante inteligente de cabo posicionado para fora do quadro */}
                    {hoveredWireId && (() => {
                      const wire = wires.find(w => w.id === hoveredWireId) || getEditableWire(hoveredWireId);
                      const info = getWireDisplayInfo(wire);
                      const visualMeta = wireRouteMetaRef.current[hoveredWireId];
                      const pts = visualMeta?.routePoints || (wire?.route_points?.length ? wire.route_points : null);
                      if (!pts || pts.length < 2) return null;
                      const midIdx = Math.floor(pts.length / 2);
                      const anchorX = pts[midIdx]?.x ?? 200;
                      const anchorY = pts[midIdx]?.y ?? 200;
                      const tooltipW = 204;
                      const tooltipH = 62;
                      const isLeftPlaced = anchorX >= 550;
                      const clampedX = isLeftPlaced ? 22 : PANEL_W - tooltipW - 22;
                      const clampedY = Math.max(20, Math.min(panelHeight - tooltipH - 20, anchorY - tooltipH / 2));
                      const cardTargetX = isLeftPlaced ? clampedX + tooltipW : clampedX;
                      const cardTargetY = clampedY + tooltipH / 2;
                      const wireColorHex = wireDisplayColor(normalizedWireColor(wire));

                      return (
                        <g pointerEvents="none" className="animate-in fade-in duration-150">
                          {/* Linha guia suave conectando o cabo ao painel de informações fora do quadro */}
                          <line
                            x1={anchorX}
                            y1={anchorY}
                            x2={cardTargetX}
                            y2={cardTargetY}
                            stroke={wireColorHex}
                            strokeWidth="1.2"
                            strokeDasharray="4,3"
                            strokeOpacity="0.45"
                          />
                          <circle cx={anchorX} cy={anchorY} r="3.2" fill={wireColorHex} stroke="#ffffff" strokeWidth="1" />
                          <circle cx={anchorX} cy={anchorY} r="6" fill={wireColorHex} fillOpacity="0.2" />

                          {/* Card flutuante lateral (para fora da área de componentes) */}
                          <g transform={`translate(${clampedX}, ${clampedY})`}>
                            <rect
                              width={tooltipW}
                              height={tooltipH}
                              rx="7"
                              fill="#0f172a"
                              fillOpacity="0.96"
                              stroke="#334155"
                              strokeWidth="1.2"
                              filter="url(#shadow)"
                            />
                            {/* Barra vertical de acento de cor da fase/condutor */}
                            <rect
                              x="0"
                              y="0"
                              width="4.5"
                              height={tooltipH}
                              rx="2"
                              fill={wireColorHex}
                            />
                            <circle cx="16" cy="15" r="4" fill={wireColorHex} stroke="#ffffff" strokeWidth="0.8" />
                            <text x="26" y="18" fill="#f8fafc" fontSize="8" fontWeight="900">
                              {(info.main || "Cabo de Potência").slice(0, 26)}
                            </text>
                            <text x="14" y="31" fill="#94a3b8" fontSize="7" fontWeight="700">
                              Bitola: <tspan fill="#38bdf8" fontWeight="900">{wire.gauge || "2.5mm²"}</tspan> • {wire.routingMode === "manual" ? "Manual" : "Ortogonal"}
                            </text>
                            <text x="14" y="43" fill="#cbd5e1" fontSize="6.5" fontWeight="600">
                              Origem: {(info.origin || "-").slice(0, 26)}
                            </text>
                            <text x="14" y="53" fill="#cbd5e1" fontSize="6.5" fontWeight="600">
                              Destino: {(info.destination || "-").slice(0, 26)}
                            </text>
                          </g>
                        </g>
                      );
                    })()}
                  </svg>
                </div>
              </div>
              </div>
            </div>

            {/* TABELA DE CIRCUITOS VINCULADOS */}
            {project && metrics && (
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                <div className="flex justify-between items-center">
                  <h3 className="text-sm font-extrabold text-slate-800 uppercase tracking-wider">Circuitos do Projeto ({project.circuits?.length || 0})</h3>
                  <Badge variant="outline" className="border-primary/20 bg-primary/5 text-primary font-bold">NBR 5410</Badge>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 text-slate-500 font-extrabold uppercase text-[10px]">
                        <th className="py-2.5">Circuito</th>
                        <th className="py-2.5">Carga (W)</th>
                        <th className="py-2.5">Fase</th>
                        <th className="py-2.5">Bitola do Fio</th>
                        <th className="py-2.5">Disjuntor Sugerido</th>
                        <th className="py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-bold text-slate-700">
                      {project.circuits?.map((c, i) => (
                        <tr key={i}>
                          <td className="py-3">{getCircuitDisplayLabel(c, i)}</td>
                          <td className="py-3">{c.power_w} W</td>
                          <td className="py-3">Fase {c.phase || "A"}</td>
                          <td className="py-3">{c.wire_gauge || "2.5mm²"}</td>
                          <td className="py-3">{c.breaker_a || 16}A / {c.breaker_curve || "B"}</td>
                          <td className="py-3">
                            <span className={c.voltage_drop_ok !== false ? "text-emerald-600" : "text-red-500"}>
                              {c.voltage_drop_ok !== false ? "Conforme" : "Queda ΔU excessiva"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* COLUNA DO SIDEBAR DE CONTROLES */}
          <div className="xl:col-span-4 space-y-4">
            
            {/* TABS DE ALTERNÂNCIA (Alinhadas em altura e estilo com a toolbar do quadro) */}
            <div data-preview-allow="true" className="grid min-h-[52px] grid-cols-4 items-center gap-1 rounded-2xl border border-[#E5EBF1] bg-white p-1.5 shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
              {[
                { id: "components", label: "Componentes" },
                { id: "wiring", label: "Fiação / Cabos" },
                { id: "text", label: "Textos / Obs." },
                { id: "settings", label: "Estrutura" }
              ].map(tab => (
                <button
                  key={tab.id}
                  data-preview-allow="true"
                  onClick={() => setActiveTab(tab.id)}
                  className={`h-9 rounded-xl text-xs font-extrabold transition-all ${
                    activeTab === tab.id
                      ? "bg-[#DDFCF0] text-[#006F51] shadow-2xs ring-1 ring-[#00D98A]/40"
                      : "text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#101828]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* CONTEÚDO TAB: COMPONENTES */}
            {activeTab === "components" && (
              <div className="space-y-4">
                
                {/* COMPONENTE SELECIONADO ATUAL */}
                {selectedComponentId ? (
                  (() => {
                    const sel = getSelectedComponent();
                    if (!sel) return null;
                    const { component, railIndex } = sel;
                    const isCircuitBreaker = component.type === "breaker" && !component.isGeneral;
                    const displayLabel = getComponentDisplayLabel(component);
                    const identityEditKey = `component:${component.id}:identity`;
                    const currentRail = rails[railIndex] || { components: [] };
                    const railOccupied = currentRail.components
                      .filter((c) => c.type !== "spacer")
                      .reduce((acc, c) => acc + (Number(c.poles) || 1), 0);
                    const railFree = Math.max(0, 18 - railOccupied);
                    const circuitRef = component.circuitNumber || component.circuitLabel || component.label;
                    const busbarInfo = getComponentBusbarInfo(component, currentRail, railIndex);

                    return (
                      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3.5 animate-in fade-in duration-200">
                        {/* Header Compacto do Dispositivo */}
                        <div className="flex justify-between items-start pb-2 border-b border-slate-100">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-primary/10 text-primary">
                                {component.type.toUpperCase()}
                              </span>
                              <span className="text-[9px] font-extrabold text-slate-400">
                                {component.poles} DIN ({component.poles * 18}mm)
                              </span>
                              <span className="text-[9px] font-extrabold text-slate-400">
                                • Trilho T{railIndex + 1}
                              </span>
                            </div>
                            <h3 className="text-sm font-black text-slate-800 uppercase mt-1 truncate">{displayLabel}</h3>
                          </div>
                          <div className="flex items-center gap-1 shrink-0 ml-2">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100"
                              onClick={() => handleDuplicateComponent(component.id)}
                              title="Duplicar dispositivo"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 rounded-lg text-red-500 hover:text-red-700 hover:bg-red-50"
                              onClick={() => handleDeleteComponent(component.id)}
                              title="Excluir dispositivo"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 rounded-lg text-slate-400 hover:text-slate-600"
                              onClick={() => setSelectedComponentId("")}
                            >
                              <X className="w-4 h-4" />
                            </Button>
                          </div>
                        </div>

                        {/* Ação contextual: Adicionar Barramento quando o dispositivo estiver sem barramento pente */}
                        {busbarInfo.supported && !busbarInfo.hasBusbar && (
                          <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2">
                            <div className="min-w-0">
                              <p className="text-[11px] font-extrabold text-amber-950">Dispositivo sem barramento</p>
                              <p className="text-[10px] font-medium text-amber-800/80">
                                Adicione um barramento pente diretamente nos bornes superiores.
                              </p>
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => handleAddBusbarToComponent(component.id)}
                              className="h-8 shrink-0 rounded-lg bg-[#006F51] px-2.5 text-[11px] font-extrabold text-white hover:bg-[#005A42] shadow-2xs"
                            >
                              <Plus className="mr-1 h-3.5 w-3.5" />
                              Adicionar barramento
                            </Button>
                          </div>
                        )}

                        {/* Sub-Tabs do Inspector de Dispositivo */}
                        <div className="grid grid-cols-4 gap-1 p-0.5 rounded-lg bg-slate-100 text-[10.5px] font-bold text-slate-600">
                          {[
                            { id: "geral", label: "Geral" },
                            { id: "eletrica", label: "Elétrica" },
                            { id: "montagem", label: "Montagem" },
                            { id: "ligacoes", label: "Ligações" }
                          ].map(tab => (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setDeviceInspectorTab(tab.id)}
                              className={`py-1.5 rounded-md transition-all ${
                                deviceInspectorTab === tab.id ? "bg-white text-slate-900 shadow-sm font-black" : "text-slate-500 hover:text-slate-800"
                              }`}
                            >
                              {tab.label}
                            </button>
                          ))}
                        </div>

                        {/* SUB-TAB: GERAL */}
                        {deviceInspectorTab === "geral" && (
                          <div className="space-y-3 text-xs">
                            <div className="space-y-1">
                              <Label className="text-[10px] font-bold text-slate-500">
                                {isCircuitBreaker ? "Identificação" : "Nome do Dispositivo"}
                              </Label>
                              <Input
                                value={isCircuitBreaker ? (component.circuitLabel || component.label || "") : (component.label || "")}
                                onFocus={() => captureEditHistoryStart(identityEditKey)}
                                onBlur={() => commitEditHistory(identityEditKey)}
                                onChange={(e) => {
                                  if (isCircuitBreaker) {
                                    handleUpdateComponentFields({
                                      label: e.target.value,
                                      circuitLabel: e.target.value,
                                    }, { history: false });
                                  } else {
                                    handleUpdateComponent("label", e.target.value, { history: false });
                                  }
                                }}
                                className="bg-slate-50 rounded-lg h-8 font-bold text-slate-800 text-xs"
                                placeholder={isCircuitBreaker ? "Ex: C1 - Iluminação" : "Nome do dispositivo"}
                              />
                            </div>

                            {isCircuitBreaker && (
                              <div className="grid grid-cols-2 gap-2">
                                <div className="space-y-1">
                                  <Label className="text-[10px] font-bold text-slate-500">Nº Circuito</Label>
                                  <Input
                                    value={component.circuitNumber || ""}
                                    onFocus={() => captureEditHistoryStart(identityEditKey)}
                                    onBlur={() => commitEditHistory(identityEditKey)}
                                    onChange={(e) => handleUpdateComponentFields({ circuitNumber: e.target.value }, { history: false })}
                                    className="bg-slate-50 rounded-lg h-8 font-bold text-slate-800 text-xs"
                                    placeholder="Ex: C1"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <Label className="text-[10px] font-bold text-slate-500">Nome</Label>
                                  <Input
                                    value={component.name || ""}
                                    onFocus={() => captureEditHistoryStart(identityEditKey)}
                                    onBlur={() => commitEditHistory(identityEditKey)}
                                    onChange={(e) => handleUpdateComponentFields({ name: e.target.value }, { history: false })}
                                    className="bg-slate-50 rounded-lg h-8 font-bold text-slate-800 text-xs"
                                    placeholder="Ex: Iluminação Sala"
                                  />
                                </div>
                              </div>
                            )}

                            {isCircuitBreaker && (
                              <div className="space-y-1">
                                <Label className="text-[10px] font-bold text-slate-500">Descrição / Local</Label>
                                <Input
                                  value={component.description || ""}
                                  onFocus={() => captureEditHistoryStart(identityEditKey)}
                                  onBlur={() => commitEditHistory(identityEditKey)}
                                  onChange={(e) => handleUpdateComponentFields({ description: e.target.value }, { history: false })}
                                  className="bg-slate-50 rounded-lg h-8 font-bold text-slate-800 text-xs"
                                  placeholder="Ex: Pavimento térreo, cozinha ou suíte"
                                />
                              </div>
                            )}
                          </div>
                        )}

                        {/* SUB-TAB: ELÉTRICA */}
                        {deviceInspectorTab === "eletrica" && (
                          <div className="space-y-3 text-xs">
                            {component.type === "breaker" && (
                              <>
                                <div className="space-y-1">
                                  <Label className="text-[10px] font-bold text-slate-500">Fase</Label>
                                  <Select
                                    value={supplyTypeFromBreaker(component)}
                                    onValueChange={(val) => {
                                      const config = phaseTypeConfig[val] || phaseTypeConfig.Monofásico;
                                      handleUpdateComponentFields({
                                        supply_type: val,
                                        phase: config.phase,
                                        poles: config.poles,
                                      });
                                    }}
                                  >
                                    <SelectTrigger className="bg-slate-50 rounded-lg h-8 font-bold text-xs"><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                      {Object.entries(phaseTypeConfig).map(([value, config]) => (
                                        <SelectItem key={value} value={value}>{config.label}</SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                </div>

                                <div className="grid grid-cols-2 gap-2">
                                  <div className="space-y-1">
                                    <Label className="text-[10px] font-bold text-slate-500">Corrente (A)</Label>
                                    {component.isGeneral ? (
                                      <Input value={`${component.current}A (Geral)`} disabled className="bg-slate-100 rounded-lg h-8 font-bold text-slate-500 text-xs" />
                                    ) : (
                                      <Select value={String(component.current)} onValueChange={(val) => handleUpdateComponent("current", parseInt(val, 10))}>
                                        <SelectTrigger className="bg-slate-50 rounded-lg h-8 font-bold text-xs"><SelectValue /></SelectTrigger>
                                        <SelectContent>
                                          {[6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125].map(val => (
                                            <SelectItem key={val} value={String(val)}>{val} A</SelectItem>
                                          ))}
                                        </SelectContent>
                                      </Select>
                                    )}
                                  </div>
                                  <div className="space-y-1">
                                    <Label className="text-[10px] font-bold text-slate-500">Curva</Label>
                                    <Select value={component.curve || "C"} onValueChange={(val) => handleUpdateComponent("curve", val)}>
                                      <SelectTrigger className="bg-slate-50 rounded-lg h-8 font-bold text-xs"><SelectValue /></SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="B">Curva B</SelectItem>
                                        <SelectItem value="C">Curva C</SelectItem>
                                        <SelectItem value="D">Curva D</SelectItem>
                                      </SelectContent>
                                    </Select>
                                  </div>
                                </div>
                              </>
                            )}

                            {component.type === "dps" && (
                              <div className="space-y-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                                <div className="text-[10px] font-bold text-slate-700">DPS Classe II - Proteção Contra Surtos</div>
                                <div className="grid grid-cols-2 gap-2 text-[10px]">
                                  <div><span className="text-slate-400">Tensão Uc:</span> <strong className="text-slate-800">275 V</strong></div>
                                  <div><span className="text-slate-400">Imax:</span> <strong className="text-slate-800">20 kA</strong></div>
                                  <div><span className="text-slate-400">Varistor:</span> <strong className={component.dpsStatus === "OK" ? "text-emerald-600" : "text-red-500"}>{component.dpsStatus || "OK"}</strong></div>
                                  <div><span className="text-slate-400">Pólo:</span> <strong className="text-slate-800">Fase {component.phase}</strong></div>
                                </div>
                              </div>
                            )}

                            {component.type === "dr" && (
                              <div className="space-y-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                                <div className="text-[10px] font-bold text-slate-700">Interruptor Diferencial Residual (IDR)</div>
                                <div className="grid grid-cols-2 gap-2 text-[10px]">
                                  <div><span className="text-slate-400">Sensibilidade:</span> <strong className="text-slate-800">30 mA</strong></div>
                                  <div><span className="text-slate-400">Corrente In:</span> <strong className="text-slate-800">{component.current || 40} A</strong></div>
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {/* SUB-TAB: MONTAGEM */}
                        {deviceInspectorTab === "montagem" && (
                          <div className="space-y-3 text-xs">
                            {component.type !== "spacer" && (
                              <div className="space-y-1">
                                <Label className="text-[10px] font-bold text-slate-500">Módulos DIN (Largura)</Label>
                                <Select value={String(component.poles)} onValueChange={(val) => {
                                  const poles = parseInt(val, 10);
                                  if (component.type === "breaker") {
                                    const supplyType = poles === 4 ? "Tetrapolar" : poles === 3 ? "Trifásico" : poles === 2 ? "Bifásico" : "Monofásico";
                                    const config = phaseTypeConfig[supplyType] || phaseTypeConfig.Monofásico;
                                    handleUpdateComponentFields({
                                      poles,
                                      supply_type: supplyType,
                                      phase: config.phase,
                                    });
                                  } else {
                                    handleUpdateComponent("poles", poles);
                                  }
                                }}>
                                  <SelectTrigger className="bg-slate-50 rounded-lg h-8 font-bold text-xs"><SelectValue /></SelectTrigger>
                                  <SelectContent>
                                    {[1, 2, 3, 4].map(val => (
                                      <SelectItem key={val} value={String(val)}>{val} DIN ({val * 18} mm)</SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                            )}

                            <div className="space-y-2 rounded-xl bg-slate-50 p-2.5 border border-slate-200">
                              <div className="flex items-center justify-between">
                                <Label className="text-[10px] font-black uppercase tracking-wider text-slate-500">Posicionamento DIN</Label>
                                <span className="text-[10px] font-extrabold text-[#0f4f49] bg-[#E8FCF8] px-2 py-0.5 rounded border border-[#BCEEE5]">
                                  Módulo {component.dinPosition || component.startDin || component.slot || 1} de {ROW_MAX}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-8 flex-1 rounded-lg font-bold text-xs"
                                  onClick={() => handleMoveComponent("left")}
                                  title="Recuar 1 Módulo DIN (←)"
                                >
                                  <ChevronLeft className="w-3.5 h-3.5 mr-0.5" />
                                  Recuar
                                </Button>
                                <div className="flex items-center gap-1 bg-white px-2 py-1 rounded-lg border border-slate-200">
                                  <span className="text-[10px] font-bold text-slate-400">DIN</span>
                                  <Input
                                    type="number"
                                    min={1}
                                    max={ROW_MAX - (Number(component.poles) || 1) + 1}
                                    value={Number(component.dinPosition ?? component.startDin ?? component.slot ?? 1)}
                                    onChange={(e) => handleSetComponentSlot(e.target.value)}
                                    className="w-12 h-6 text-center font-black text-xs p-0 border-0 focus-visible:ring-0 bg-transparent"
                                  />
                                </div>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-8 flex-1 rounded-lg font-bold text-xs"
                                  onClick={() => handleMoveComponent("right")}
                                  title="Avançar 1 Módulo DIN (→)"
                                >
                                  Avançar
                                  <ChevronRight className="w-3.5 h-3.5 ml-0.5" />
                                </Button>
                              </div>
                            </div>

                            <div className="space-y-1.5">
                              <Label className="text-[10px] font-bold text-slate-500">Trilho Destino</Label>
                              <div className="grid grid-cols-4 gap-1">
                                {rails.map((r, idx) => (
                                  <Button
                                    key={r.id}
                                    size="sm"
                                    variant={railIndex === idx ? "default" : "secondary"}
                                    className="rounded-lg h-7 text-[10px] font-extrabold"
                                    onClick={() => handleMoveToRail(r.id)}
                                  >
                                    T{idx + 1}
                                  </Button>
                                ))}
                              </div>
                            </div>

                            {/* Ocupação do Trilho Atual */}
                            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[10px] space-y-1">
                              <div className="flex justify-between font-bold text-slate-600">
                                <span>Trilho T{railIndex + 1}</span>
                                <span>{railOccupied} / 18 DIN ({railFree} livres)</span>
                              </div>
                              <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                                <div className="bg-primary h-full transition-all" style={{ width: `${Math.min(100, (railOccupied / 18) * 100)}%` }} />
                              </div>
                            </div>
                          </div>
                        )}

                        {/* SUB-TAB: LIGAÇÕES / CONEXÕES */}
                        {deviceInspectorTab === "ligacoes" && (
                          <div className="space-y-3 text-xs">
                            <div className="space-y-2 rounded-xl bg-slate-50 p-3 border border-slate-200">
                              <div className="text-[10px] font-black uppercase text-slate-500">Conexões Técnicas</div>
                              <div className="space-y-1.5 text-[10px]">
                                <div className="flex items-center justify-between">
                                  <span className="text-slate-400 font-bold">Alimentação (Topo):</span>
                                  <span className="font-extrabold text-slate-800">Barramento Fase {component.phase || "L1"}</span>
                                </div>
                                <div className="flex items-center justify-between">
                                  <span className="text-slate-400 font-bold">Saída de Carga (Base):</span>
                                  <span className="font-extrabold text-slate-800">Circuito {circuitRef || "C1"}</span>
                                </div>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              <Button
                                size="sm"
                                variant={tracedCircuitId === circuitRef ? "default" : "outline"}
                                className="h-8 rounded-lg text-[10px] font-extrabold"
                                onClick={() => handleTrackCircuit(circuitRef)}
                              >
                                <Eye className="w-3.5 h-3.5 mr-1" />
                                {tracedCircuitId === circuitRef ? "Destacado" : "Rastrear"}
                              </Button>
                              <Button
                                size="sm"
                                variant={isIsolatedView && tracedCircuitId === circuitRef ? "default" : "outline"}
                                className="h-8 rounded-lg text-[10px] font-extrabold"
                                onClick={() => {
                                  if (tracedCircuitId !== circuitRef) handleTrackCircuit(circuitRef);
                                  handleToggleIsolateView();
                                }}
                              >
                                <Crosshair className="w-3.5 h-3.5 mr-1" />
                                Isolar
                              </Button>
                            </div>

                            <Button
                              size="sm"
                              variant="secondary"
                              className="w-full h-8 rounded-lg text-[10px] font-extrabold"
                              onClick={() => handleFocusElement("component", component.id)}
                            >
                              <Maximize2 className="w-3.5 h-3.5 mr-1.5" />
                              Centralizar no Quadro
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })()
                ) : (
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-white shadow-sm space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">Capacidade dos Trilhos</span>
                      <Badge variant="outline" className="text-[9px] font-black">{rails.length} Trilhos</Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {rails.map((r, idx) => {
                        const occupied = (r.components || [])
                          .filter((c) => c.type !== "spacer")
                          .reduce((acc, c) => acc + (Number(c.poles) || 1), 0);
                        const free = Math.max(0, 18 - occupied);
                        return (
                          <div key={r.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[10px] space-y-1.5">
                            <div className="flex justify-between items-center font-bold">
                              <span className="text-slate-800">T{idx + 1}</span>
                              <span className="text-slate-500 tabular-nums">{occupied}/18 DIN</span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                              <div
                                className="h-full rounded-full bg-[#00D98A] transition-all"
                                style={{ width: `${Math.min(100, (occupied / 18) * 100)}%` }}
                              />
                            </div>
                            <div className="text-[9.5px] text-emerald-700 font-extrabold tabular-nums">{free} DIN livres</div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* ADICIONAR NOVO COMPONENTE */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3.5">
                  <div className="flex justify-between items-center pb-2 border-b border-slate-100">
                    <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider">Adicionar Dispositivo</h3>
                    <Badge variant="outline" className="text-[9px] font-bold text-slate-500">Módulos DIN</Badge>
                  </div>

                  {/* Presets Rápidos */}
                  <div className="space-y-1.5">
                    <span className="text-[9.5px] font-bold uppercase tracking-wide text-slate-400">Presets Rápidos:</span>
                    <div className="flex flex-wrap gap-1">
                      {[
                        { label: "DJ 10A B", type: "breaker", current: "10", curve: "B", poles: 1, supply: "Monofásico" },
                        { label: "DJ 16A C", type: "breaker", current: "16", curve: "C", poles: 1, supply: "Monofásico" },
                        { label: "DJ 20A C", type: "breaker", current: "20", curve: "C", poles: 1, supply: "Monofásico" },
                        { label: "DJ 32A C", type: "breaker", current: "32", curve: "C", poles: 2, supply: "Bifásico" },
                        { label: "DPS", type: "dps", poles: 1, labelText: "DPS FASE" },
                        { label: "IDR 40A", type: "dr", poles: 2, labelText: "IDR GERAL" },
                        { label: "Reserva", type: "spacer", poles: 1, labelText: "RESERVA" },
                      ].map((preset, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            setNewCompType(preset.type);
                            if (preset.type === "breaker") {
                              setNewCompCurrent(preset.current);
                              setNewCompCurve(preset.curve);
                              setNewCompPoles(preset.poles);
                              setNewCompSupplyType(preset.supply);
                              setNewCompLabel(`C${(project?.circuits?.length || 0) + 1} DISJUNTOR`);
                            } else if (preset.type === "dps") {
                              setNewCompLabel("DPS FASE");
                              setNewCompPoles(1);
                            } else if (preset.type === "dr") {
                              setNewCompLabel("IDR GERAL");
                              setNewCompPoles(2);
                            } else if (preset.type === "spacer") {
                              setNewCompLabel("RESERVA");
                              setNewCompPoles(preset.poles || 1);
                            }
                          }}
                          className="px-2 py-1 rounded-md bg-slate-100 hover:bg-primary/10 hover:text-primary text-[10px] font-bold text-slate-600 transition-colors"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <form onSubmit={handleAddComponent} className="space-y-3 text-xs">
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[10px] font-bold text-slate-500">Tipo</Label>
                        <Select value={newCompType} onValueChange={(val) => {
                          setNewCompType(val);
                          if (val === "dps") {
                            setNewCompLabel("DPS FASE");
                            setNewCompPoles(1);
                          } else if (val === "dr") {
                            setNewCompLabel("IDR GERAL");
                            setNewCompPoles(2);
                          } else if (val === "borne") {
                            setNewCompLabel("BORNE X1");
                            setNewCompPoles(1);
                          } else if (val === "spacer") {
                            setNewCompLabel("RESERVA");
                            setNewCompPoles(1);
                          } else {
                            setNewCompLabel("DISJUNTOR");
                            setNewCompSupplyType("Monofásico");
                            setNewCompPhase(phaseTypeConfig.Monofásico.phase);
                            setNewCompPoles(phaseTypeConfig.Monofásico.poles);
                          }
                        }}>
                          <SelectTrigger className="bg-slate-50 rounded-lg h-8 font-bold text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="breaker">Disjuntor Termomagnético</SelectItem>
                            <SelectItem value="dps">DPS (Surtos)</SelectItem>
                            <SelectItem value="dr">IDR (Residual)</SelectItem>
                            <SelectItem value="borne">Borne SAK</SelectItem>
                            <SelectItem value="spacer">Espaçador / Reserva</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1">
                        <Label className="text-[10px] font-bold text-slate-500">Identificação</Label>
                        <Input
                          value={newCompLabel}
                          onChange={(e) => setNewCompLabel(e.target.value)}
                          className="bg-slate-50 rounded-lg h-8 font-bold text-xs"
                          placeholder="Ex: C02 CHUVEIRO"
                        />
                      </div>
                    </div>

                    {newCompType === "breaker" && (
                      <div className="grid grid-cols-3 gap-2">
                        <div className="space-y-1">
                          <Label className="text-[10px] font-bold text-slate-500">Fase</Label>
                          <Select
                            value={newCompSupplyType}
                            onValueChange={(val) => {
                              const config = phaseTypeConfig[val] || phaseTypeConfig.Monofásico;
                              setNewCompSupplyType(val);
                              setNewCompPhase(config.phase);
                              setNewCompPoles(config.poles);
                            }}
                          >
                            <SelectTrigger className="bg-slate-50 rounded-lg h-8 font-bold text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {Object.entries(phaseTypeConfig).map(([value, config]) => (
                                <SelectItem key={value} value={value}>{config.label}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[10px] font-bold text-slate-500">Corrente</Label>
                          <Select value={newCompCurrent} onValueChange={setNewCompCurrent}>
                            <SelectTrigger className="bg-slate-50 rounded-lg h-8 font-bold text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {[6, 10, 16, 20, 25, 32, 40, 50, 63].map(val => (
                                <SelectItem key={val} value={String(val)}>{val} A</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[10px] font-bold text-slate-500">Curva</Label>
                          <Select value={newCompCurve} onValueChange={setNewCompCurve}>
                            <SelectTrigger className="bg-slate-50 rounded-lg h-8 font-bold text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="B">Curva B</SelectItem>
                              <SelectItem value="C">Curva C</SelectItem>
                              <SelectItem value="D">Curva D</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[10px] font-bold text-slate-500">Módulos DIN</Label>
                        <Select value={String(newCompPoles)} onValueChange={(val) => {
                          const poles = parseInt(val, 10);
                          setNewCompPoles(poles);
                          if (newCompType === "breaker") {
                            const supplyType = poles === 4 ? "Tetrapolar" : poles === 3 ? "Trifásico" : poles === 2 ? "Bifásico" : "Monofásico";
                            const config = phaseTypeConfig[supplyType] || phaseTypeConfig.Monofásico;
                            setNewCompSupplyType(supplyType);
                            setNewCompPhase(config.phase);
                          }
                        }}>
                          <SelectTrigger className="bg-slate-50 rounded-lg h-8 font-bold text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {[1, 2, 3, 4].map(val => (
                              <SelectItem key={val} value={String(val)}>{val} DIN</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1">
                        <Label className="text-[10px] font-bold text-slate-500">Trilho</Label>
                        <Select value={newCompRail} onValueChange={setNewCompRail}>
                          <SelectTrigger className="bg-slate-50 rounded-lg h-8 font-bold text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {rails.map((r, idx) => (
                              <SelectItem key={r.id} value={r.id}>Trilho {idx + 1}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="checkbox"
                        id="autoRepeatInsertCheck"
                        checked={autoRepeatInsert}
                        onChange={(e) => setAutoRepeatInsert(e.target.checked)}
                        className="rounded border-slate-300 text-primary focus:ring-primary h-3.5 w-3.5"
                      />
                      <label htmlFor="autoRepeatInsertCheck" className="text-[10px] font-semibold text-slate-600 cursor-pointer">
                        Inserção contínua (manter formulário pronto)
                      </label>
                    </div>

                    <Button type="submit" className="w-full rounded-xl h-9 font-extrabold bg-primary text-white text-xs">
                      <Plus className="w-3.5 h-3.5 mr-1.5" />
                      Adicionar ao Trilho DIN
                    </Button>
                  </form>
                </div>
              </div>
            )}

            {/* CONTEÚDO TAB: CABOS / FIAÇÃO INTELIGENTE */}
            {activeTab === "wiring" && (
              <div className="space-y-4">
                
                {/* SELEÇÃO DO CABO ATUAL */}
                {selectedWireId ? (
                  (() => {
                    const wire = getEditableWire(selectedWireId);
                    const selectedWireRouteBends = getWireRouteBends(wire);
                    const selectedWireRoutePoint = selectedRoutePoint?.wireId === wire.id && Number.isInteger(selectedRoutePoint.index)
                      ? selectedWireRouteBends[selectedRoutePoint.index]
                      : null;
                    const selectedWireRouteMode = getCableRoutingMode(wire, selectedWireRouteBends);
                    const selectedWireLineStyle = getCableLineStyle(wire);
                    const selectedWireCornerRadius = getCableCornerRadius(wire);
                    const selectedWireLocked = isCableLocked(wire);
                    const selectedWireVisible = isCableVisible(wire);
                    const rawThicknessValue = Number(wire.visual_thickness ?? wire.thickness ?? wire.stroke_width);
                    const selectedWireThicknessValue = Number.isFinite(rawThicknessValue) && rawThicknessValue > 0
                      ? String(rawThicknessValue)
                      : "auto";
                    const wireInfo = getWireDisplayInfo(wire);
                    const selectedWireTitle = wireInfo.main || "Cabo sem nome";
                    const wireEditKey = `wire:${wire.id}:name`;
                    const wireLabelMeta = wire.labelMeta || {};
                    const wireLabelEditKey = `wire-label:${wire.id}`;
                    const wireLabelText = wireLabelMeta.text ?? destinationCircuitLabel(wire) ?? "";
                    const wireCircuitRef = destinationCircuitLabel(wire) || wire.name;

                    return (
                      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3.5 animate-in fade-in duration-200 text-xs">
                        {/* Header do Cabo */}
                        <div className="flex justify-between items-start pb-2 border-b border-slate-100">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="h-2.5 w-2.5 rounded-full shrink-0 border border-slate-300"
                                style={{ background: wireDisplayColor(normalizedWireColor(wire)) }}
                              />
                              <span className="text-[9px] font-black uppercase text-primary">Cabo Selecionado</span>
                              <Badge variant="outline" className="text-[9px] font-bold">{wire.gauge || "2.5mm²"}</Badge>
                            </div>
                            <h3 className="text-sm font-black text-slate-800 mt-0.5 truncate">{selectedWireTitle}</h3>
                          </div>
                          <Button variant="ghost" size="icon" className="h-7 w-7 rounded-lg text-slate-400 hover:text-slate-600 shrink-0" onClick={() => clearWireSelection()}>
                            <X className="w-4 h-4" />
                          </Button>
                        </div>

                        {/* Barra de Ações Rápidas de Roteamento Inteligente */}
                        <div className="space-y-1.5">
                          <span className="text-[9.5px] font-black uppercase tracking-wider text-slate-400">Ações de Roteamento:</span>
                          <div className="grid grid-cols-2 gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              className="h-7 rounded-lg text-[10px] font-black text-emerald-700 bg-emerald-50 hover:bg-emerald-100"
                              onClick={() => handleAutoRouteWire(wire.id)}
                            >
                              <Zap className="w-3 h-3 mr-1 text-emerald-600" />
                              Auto Route
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 rounded-lg text-[10px] font-bold text-slate-700 hover:bg-slate-50"
                              onClick={() => handleSimplifyWireRoute(wire.id)}
                            >
                              <Scissors className="w-3 h-3 mr-1 text-slate-500" />
                              Simplificar Rota
                            </Button>
                          </div>
                          <div className="grid grid-cols-3 gap-1">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 rounded-lg text-[9.5px] font-bold"
                              onClick={() => handleAddWireBendPoint(wire.id)}
                            >
                              <Plus className="w-3 h-3 mr-0.5" />
                              Dobra
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 rounded-lg text-[9.5px] font-bold"
                              disabled={selectedWireRouteBends.length === 0}
                              onClick={() => handleRemoveWireBendPoint(wire.id)}
                            >
                              <Minus className="w-3 h-3 mr-0.5" />
                              Remover
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant={tracedCircuitId === wireCircuitRef ? "default" : "outline"}
                              className="h-7 rounded-lg text-[9.5px] font-bold"
                              onClick={() => handleTrackCircuit(wireCircuitRef)}
                            >
                              <Eye className="w-3 h-3 mr-0.5" />
                              Rastrear
                            </Button>
                          </div>
                        </div>

                        {/* Terminais e Pontos de Conexão */}
                        <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-2.5 border border-slate-200 text-[10px]">
                          <div className="space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="font-black uppercase text-emerald-600">Origem</span>
                              <button
                                type="button"
                                className="text-[9px] text-slate-500 hover:text-emerald-700 underline font-bold"
                                onClick={() => setWireMoveMode(wireMoveMode === "source" ? "" : "source")}
                              >
                                {wireMoveMode === "source" ? "Cancelar" : "Mover"}
                              </button>
                            </div>
                            <span className="block truncate font-bold text-slate-700">{wireInfo.origin}</span>
                          </div>
                          <div className="space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="font-black uppercase text-orange-600">Destino</span>
                              <button
                                type="button"
                                className="text-[9px] text-slate-500 hover:text-orange-700 underline font-bold"
                                onClick={() => setWireMoveMode(wireMoveMode === "target" ? "" : "target")}
                              >
                                {wireMoveMode === "target" ? "Cancelar" : "Mover"}
                              </button>
                            </div>
                            <span className="block truncate font-bold text-slate-700">{wireInfo.destination}</span>
                          </div>
                        </div>

                        {/* Propriedades Técnicas */}
                        <div className="space-y-2.5">
                          <div className="space-y-1">
                            <Label className="text-[10px] font-bold text-slate-500">Nome do Cabo</Label>
                            <Input
                              value={wire.name || ""}
                              onFocus={() => captureEditHistoryStart(wireEditKey)}
                              onBlur={() => commitEditHistory(wireEditKey)}
                              onChange={(event) => handleUpdateWire(wire.id, "name", event.target.value, { history: false })}
                              className="h-8 rounded-lg bg-slate-50 text-xs font-bold"
                              placeholder="Ex: C1 Alimentação"
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <Label className="text-[10px] font-bold text-slate-500">Cor</Label>
                              <Select value={wire.color || normalizedWireColor(wire)} onValueChange={(val) => handleUpdateWire(wire.id, "color", val)}>
                                <SelectTrigger className="bg-slate-50 rounded-lg h-8 font-bold text-xs"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  {WIRE_COLOR_OPTIONS.map((option) => (
                                    <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>

                            <div className="space-y-1">
                              <Label className="text-[10px] font-bold text-slate-500">Bitola</Label>
                              <Select value={wire.gauge || "2.5mm²"} onValueChange={(val) => handleUpdateWire(wire.id, "gauge", val)}>
                                <SelectTrigger className="bg-slate-50 rounded-lg h-8 font-bold text-xs"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  {["1.5mm²", "2.5mm²", "4mm²", "6mm²", "10mm²", "16mm²"].map(g => (
                                    <SelectItem key={g} value={g}>{g}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <Label className="text-[10px] font-bold text-slate-500">Modo da Rota</Label>
                              <Select
                                value={selectedWireRouteMode}
                                disabled={selectedWireLocked}
                                onValueChange={(val) => setWireRoutingMode(wire.id, val)}
                              >
                                <SelectTrigger className="bg-slate-50 rounded-lg h-8 font-bold text-xs"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  {CABLE_ROUTING_MODES.map((option) => (
                                    <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>

                            <div className="space-y-1">
                              <Label className="text-[10px] font-bold text-slate-500">Raio de Curva</Label>
                              <Input
                                type="number"
                                min="0"
                                max="24"
                                step="1"
                                value={selectedWireCornerRadius}
                                onChange={(event) => handleUpdateWire(wire.id, "cornerRadius", Number(event.target.value))}
                                className="h-8 rounded-lg bg-slate-50 text-xs font-bold"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant={selectedWireLocked ? "default" : "outline"}
                              className="h-8 rounded-lg text-[10px] font-bold"
                              onClick={() => handleUpdateWire(wire.id, "locked", !selectedWireLocked)}
                            >
                              {selectedWireLocked ? "Desbloquear" : "Bloquear"}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant={selectedWireVisible ? "outline" : "default"}
                              className="h-8 rounded-lg text-[10px] font-bold"
                              onClick={() => handleUpdateWire(wire.id, "visible", !selectedWireVisible)}
                            >
                              {selectedWireVisible ? "Ocultar" : "Mostrar"}
                            </Button>
                          </div>
                        </div>

                        {/* Botão Excluir */}
                        <Button
                          variant="destructive"
                          size="sm"
                          className="w-full rounded-xl h-8 font-bold text-xs mt-2"
                          disabled={selectedWireLocked}
                          onClick={() => deleteSelectedElement()}
                        >
                          <Trash2 className="w-3.5 h-3.5 mr-1.5" />
                          Excluir Cabo Elétrico
                        </Button>
                      </div>
                    );
                  })()
                ) : visibleWires.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4 text-center">
                    <div className="mx-auto w-12 h-12 rounded-2xl bg-slate-50 text-slate-600 flex items-center justify-center border border-slate-200/80 shadow-inner">
                      <Cable className="w-6 h-6 text-slate-500" />
                    </div>
                    <div>
                      <div className="flex items-center justify-center gap-2">
                        <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">CONEXÕES</h3>
                        <Badge variant="outline" className="text-[9px] font-extrabold text-slate-500 bg-slate-50 border-slate-200">
                          0 ligações
                        </Badge>
                      </div>
                      <p className="mt-1.5 text-xs text-slate-500 leading-relaxed font-medium">
                        Nenhuma ligação criada. A estrutura e os circuitos estão prontos para montagem.
                      </p>
                    </div>

                    <div className="space-y-2 pt-1">
                      <Button
                        type="button"
                        size="sm"
                        className="w-full h-9 rounded-xl text-xs font-extrabold bg-primary hover:bg-primary/90 text-white shadow-sm"
                        onClick={() => {
                          setWiringMode(true);
                          setWiringStart("");
                        }}
                      >
                        <Plus className="w-3.5 h-3.5 mr-1.5" />
                        + Nova ligação
                      </Button>

                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="w-full h-9 rounded-xl text-xs font-extrabold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200/70"
                        onClick={() => setShowAutoConnectModal(true)}
                      >
                        <Zap className="w-3.5 h-3.5 mr-1.5 text-emerald-600" />
                        Auto conectar
                      </Button>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 text-left text-[10px] text-slate-500 space-y-1">
                      <span className="font-bold text-slate-700 block">💡 Como desenhar ligações:</span>
                      <p>1. Clique em <strong>+ Nova ligação</strong> para visualizar os bornes interativos.</p>
                      <p>2. Selecione o borne de origem e em seguida o borne de destino.</p>
                      <p>3. Ou use <strong>Auto conectar</strong> para rotear tudo automaticamente.</p>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* BARRA SUPERIOR DE AÇÕES DE CONEXÕES */}
                    <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm space-y-2.5 text-xs">
                      <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-800">CONEXÕES</span>
                          <Badge variant="outline" className="text-[9.5px] font-extrabold text-primary bg-primary/5 border-primary/20">
                            {visibleWires.length} ligações
                          </Badge>
                        </div>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 px-2 text-[10px] font-bold text-red-600 hover:text-red-700 hover:bg-red-50 rounded-lg"
                          onClick={() => setShowClearWiresModal(true)}
                        >
                          <Trash2 className="w-3 h-3 mr-1 text-red-500" />
                          Limpar fiação
                        </Button>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <Button
                          size="sm"
                          variant={wiringMode ? "destructive" : "default"}
                          className="h-8 rounded-xl text-[10px] font-extrabold"
                          onClick={() => {
                            setWiringMode(!wiringMode);
                            setWiringStart("");
                          }}
                        >
                          <Cable className="w-3.5 h-3.5 mr-1" />
                          {wiringMode ? "Cancelar Modo" : "+ Nova ligação"}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          className="h-8 rounded-xl text-[10px] font-extrabold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200/60"
                          onClick={() => setShowAutoConnectModal(true)}
                        >
                          <Zap className="w-3.5 h-3.5 mr-1 text-emerald-600" />
                          Auto conectar
                        </Button>
                      </div>
                    </div>

                    {/* AUDITORIA DE CONEXÕES & DIAGNÓSTICO */}
                    <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm space-y-2.5 text-xs">
                      <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                        <span className="text-[9px] font-black uppercase tracking-wider text-slate-400">Diagnóstico de Bornes</span>
                        <Badge variant="outline" className="text-[9px] font-black text-emerald-700 bg-emerald-50 border-emerald-200">
                          {panelDiagnostics.validCount} OK
                        </Badge>
                      </div>

                      <div className="grid grid-cols-3 gap-1 text-center text-[10px]">
                        <div className="p-1.5 rounded-lg bg-emerald-50 text-emerald-800 font-bold border border-emerald-100">
                          <span className="block text-xs font-black">{panelDiagnostics.validCount}</span>
                          <span className="text-[8.5px]">Corretas</span>
                        </div>
                        <div className="p-1.5 rounded-lg bg-amber-50 text-amber-800 font-bold border border-amber-100">
                          <span className="block text-xs font-black">{panelDiagnostics.warningCount}</span>
                          <span className="text-[8.5px]">Atenção</span>
                        </div>
                        <div className="p-1.5 rounded-lg bg-slate-50 text-slate-700 font-bold border border-slate-200">
                          <span className="block text-xs font-black">{panelDiagnostics.freePinsCount}</span>
                          <span className="text-[8.5px]">Livres</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 rounded-lg text-[9.5px] font-extrabold border-slate-200 hover:bg-slate-50"
                          onClick={() => setShowDiagnosticsModal(true)}
                        >
                          <Activity className="w-3 h-3 mr-1 text-primary" />
                          Auditar Quadro
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 rounded-lg text-[9.5px] font-extrabold text-slate-700 hover:bg-slate-50 border-slate-200"
                          onClick={handleAutoOrganizeAllWires}
                        >
                          <RotateCcw className="w-3 h-3 mr-1 text-slate-500" />
                          Reorganizar
                        </Button>
                      </div>
                    </div>

                    {/* FILTROS DE CABOS */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                          Lista de Condutores ({visibleWires.length})
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1">
                        {[
                          { id: "all", label: "Todos" },
                          { id: "phase", label: "Fases" },
                          { id: "neutral", label: "Neutro" },
                          { id: "ground", label: "PE (Terra)" },
                          { id: "warning", label: "Alertas" },
                        ].map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setWireFilterType(f.id)}
                            className={`px-2 py-1 rounded-md text-[9.5px] font-extrabold transition-colors ${
                              wireFilterType === f.id
                                ? "bg-primary text-white"
                                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>

                      {/* LISTA COMPACTA DE CABOS */}
                      <div className="max-h-[280px] overflow-y-auto space-y-1.5 pr-1 divide-y divide-slate-100">
                        {visibleWires
                          .filter((w) => {
                            if (wireFilterType === "phase") return !w.color?.includes("green") && !w.color?.includes("blue");
                            if (wireFilterType === "neutral") return w.color?.includes("blue");
                            if (wireFilterType === "ground") return w.color?.includes("green");
                            if (wireFilterType === "warning") {
                              const p1 = getPinCoords(w.source, rails, panelHeight, infrastructure);
                              const p2 = getPinCoords(w.target, rails, panelHeight, infrastructure);
                              return !isValidWirePoint(p1) || !isValidWirePoint(p2);
                            }
                            return true;
                          })
                          .map((w) => {
                            const info = getWireDisplayInfo(w);
                            const isSelectedConnection = selectedWireId === w.id;
                            return (
                              <div
                                key={w.id}
                                onClick={() => selectEditableWire(w.id)}
                                className={`pt-1.5 text-xs font-bold cursor-pointer hover:bg-slate-50 p-2 rounded-xl border transition-all ${
                                  isSelectedConnection
                                    ? "bg-emerald-50/80 border-emerald-200 ring-1 ring-emerald-200 shadow-sm"
                                    : "bg-white border-slate-200/80"
                                }`}
                              >
                                <div className="flex items-center gap-2">
                                  <span
                                    className="h-2.5 w-2.5 shrink-0 rounded-full border border-slate-300"
                                    style={{ background: wireDisplayColor(normalizedWireColor(w)) }}
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center justify-between">
                                      <span className="truncate text-[10px] font-black uppercase text-slate-800">{info.main}</span>
                                      <span className="text-[8.5px] font-extrabold text-slate-400">{w.gauge || "2.5mm²"}</span>
                                    </div>
                                    <div className="mt-0.5 flex items-center justify-between text-[8.5px] font-bold text-slate-400">
                                      <span className="truncate">{info.origin} → {info.destination}</span>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    </div>
                  </>
                )}

              </div>
            )}

            {/* CONTEÚDO TAB: TEXTOS */}
            {activeTab === "text" && (() => {
              const selectedAnnotation = textAnnotations.find((item) => item.id === selectedAnnotationId);
              const selectedWireText = selectedTextWireId
                ? wires.find((w) => w.id === selectedTextWireId) || getEditableWire(selectedTextWireId)
                : null;
              const labelMeta = selectedWireText?.labelMeta || {};
              const labeledWires = visibleWires.filter((wire) => !wire.labelMeta?.hidden && (destinationCircuitLabel(wire) || wire.labelMeta?.text));

              return (
                <div className="space-y-5">
                  <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">Adicionar texto / observação</h3>
                        <p className="mt-1 text-[10px] font-semibold leading-normal text-slate-500">
                          Crie notas livres no quadro e arraste o texto diretamente no desenho.
                        </p>
                      </div>
                      <Badge variant="outline" className="border-emerald-100 bg-emerald-50 text-[10px] font-black text-emerald-700">
                        {textAnnotations.length} obs.
                      </Badge>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      {Object.entries(ANNOTATION_PRESETS).map(([key, preset]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => {
                            setAnnotationPreset(key);
                            setNewAnnotationText(preset.text);
                          }}
                          className={`rounded-lg border px-3 py-2 text-left text-[10px] font-extrabold transition ${
                            annotationPreset === key
                              ? "border-primary bg-primary/10 text-primary"
                              : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-white"
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    <div className="space-y-1">
                      <Label className="text-[10px] font-bold text-slate-500">Conteúdo</Label>
                      <Textarea
                        value={newAnnotationText}
                        onChange={(event) => setNewAnnotationText(event.target.value)}
                        className="min-h-[92px] rounded-lg bg-slate-50 text-xs font-semibold leading-relaxed"
                        placeholder="Digite uma observação, nota técnica, alerta ou instrução de montagem"
                      />
                    </div>

                    <Button
                      type="button"
                      className="h-10 w-full rounded-xl text-xs font-extrabold"
                      onClick={() => handleCreateAnnotation(annotationPreset)}
                    >
                      <Plus className="mr-1.5 h-4 w-4" />
                      Adicionar no quadro
                    </Button>
                  </div>

                  {selectedAnnotation && (
                    <div className="rounded-xl border-2 border-primary/20 bg-primary/5 p-5 shadow-sm space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-primary">Observação selecionada</span>
                          <h3 className="mt-0.5 text-sm font-extrabold text-slate-800">{selectedAnnotation.label || "Texto livre"}</h3>
                        </div>
                        <Button variant="ghost" size="icon" className="h-7 w-7 rounded-lg text-slate-400 hover:text-slate-600" onClick={() => setSelectedAnnotationId("")}>
                          <X className="h-4 w-4" />
                        </Button>
                      </div>

                      <div className="space-y-1">
                        <Label className="text-[10px] font-bold text-slate-500">Texto</Label>
                        <Textarea
                          value={selectedAnnotation.text || ""}
                          onChange={(event) => updateInfrastructure(selectedAnnotation.id, { text: event.target.value })}
                          className="min-h-[96px] rounded-lg bg-white text-xs font-semibold leading-relaxed"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <Label className="text-[10px] font-bold text-slate-500">Cor do texto</Label>
                          <input
                            type="color"
                            className="h-9 w-full rounded-lg border border-slate-200 bg-white p-1"
                            value={selectedAnnotation.color || "#0f172a"}
                            onChange={(event) => updateInfrastructure(selectedAnnotation.id, { color: event.target.value })}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[10px] font-bold text-slate-500">Fundo</Label>
                          <input
                            type="color"
                            className="h-9 w-full rounded-lg border border-slate-200 bg-white p-1"
                            value={selectedAnnotation.background || "#ffffff"}
                            onChange={(event) => updateInfrastructure(selectedAnnotation.id, { background: event.target.value })}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-3">
                        <div className="space-y-1">
                          <Label className="text-[10px] font-bold text-slate-500">Tamanho</Label>
                          <Input
                            type="number"
                            step="0.5"
                            value={selectedAnnotation.fontSize ?? 9}
                            onChange={(event) => updateInfrastructure(selectedAnnotation.id, { fontSize: Number(event.target.value) })}
                            className="h-9 rounded-lg bg-white text-xs font-bold"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[10px] font-bold text-slate-500">Largura</Label>
                          <Input
                            type="number"
                            value={selectedAnnotation.width ?? 214}
                            onChange={(event) => updateInfrastructure(selectedAnnotation.id, { width: Number(event.target.value) })}
                            className="h-9 rounded-lg bg-white text-xs font-bold"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[10px] font-bold text-slate-500">Rotação</Label>
                          <Input
                            type="number"
                            step="5"
                            value={selectedAnnotation.rotation ?? 0}
                            onChange={(event) => updateInfrastructure(selectedAnnotation.id, { rotation: Number(event.target.value) })}
                            className="h-9 rounded-lg bg-white text-xs font-bold"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <Label className="text-[10px] font-bold text-slate-500">Posição X</Label>
                          <Input
                            type="number"
                            value={Math.round(selectedAnnotation.x ?? 0)}
                            onChange={(event) => updateInfrastructure(selectedAnnotation.id, { x: Number(event.target.value) })}
                            className="h-9 rounded-lg bg-white text-xs font-bold"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[10px] font-bold text-slate-500">Posição Y</Label>
                          <Input
                            type="number"
                            value={Math.round(selectedAnnotation.y ?? 0)}
                            onChange={(event) => updateInfrastructure(selectedAnnotation.id, { y: Number(event.target.value) })}
                            className="h-9 rounded-lg bg-white text-xs font-bold"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          type="button"
                          variant={selectedAnnotation.showBox === false ? "outline" : "secondary"}
                          className="h-9 rounded-lg text-xs font-bold"
                          onClick={() => updateInfrastructure(selectedAnnotation.id, { showBox: selectedAnnotation.showBox === false })}
                        >
                          {selectedAnnotation.showBox === false ? "Mostrar caixa" : "Ocultar caixa"}
                        </Button>
                        <Button
                          type="button"
                          variant="destructive"
                          className="h-9 rounded-lg text-xs font-bold"
                          onClick={() => handleDeleteAnnotation(selectedAnnotation.id)}
                        >
                          <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                          Remover
                        </Button>
                      </div>
                    </div>
                  )}

                  {selectedWireText && (
                    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                      <h3 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">Editar rótulo de cabo</h3>
                      <div className="space-y-1">
                        <Label className="text-[10px] font-bold text-slate-500">Conteúdo</Label>
                        <Input
                          value={labelMeta.text ?? destinationCircuitLabel(selectedWireText)}
                          onFocus={() => captureEditHistoryStart(`wire-label:${selectedWireText.id}`)}
                          onBlur={() => commitEditHistory(`wire-label:${selectedWireText.id}`)}
                          onChange={(event) => updateWireLabelMeta(selectedWireText.id, { text: event.target.value }, { history: false })}
                          className="h-9 rounded-lg bg-slate-50 text-xs font-bold"
                        />
                      </div>
                      <div className="grid grid-cols-3 gap-3">
                        <div className="space-y-1">
                          <Label className="text-[10px] font-bold text-slate-500">Tamanho</Label>
                          <Input type="number" step="0.5" value={labelMeta.fontSize || 7} onChange={(event) => updateWireLabelMeta(selectedWireText.id, { fontSize: Number(event.target.value) })} className="h-9 rounded-lg bg-slate-50 text-xs font-bold" />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[10px] font-bold text-slate-500">Rotação</Label>
                          <Input type="number" step="5" value={labelMeta.rotation ?? (selectedWireText.color?.includes("green") ? 0 : -90)} onChange={(event) => updateWireLabelMeta(selectedWireText.id, { rotation: Number(event.target.value) })} className="h-9 rounded-lg bg-slate-50 text-xs font-bold" />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[10px] font-bold text-slate-500">Cor</Label>
                          <input type="color" className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 p-1" value={labelMeta.color || "#0f172a"} onChange={(event) => updateWireLabelMeta(selectedWireText.id, { color: event.target.value })} />
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
                    <h3 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">Textos no quadro</h3>
                    <div className="space-y-2">
                      {textAnnotations.length === 0 && (
                        <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-3 text-center text-[10px] font-semibold text-slate-500">
                          Nenhuma observação livre adicionada.
                        </div>
                      )}
                      {textAnnotations.map((annotation) => (
                        <button
                          key={annotation.id}
                          type="button"
                          onClick={() => {
                            setSelectedAnnotationId(annotation.id);
                            setSelectedTextWireId("");
                          }}
                          className={`w-full rounded-lg border px-3 py-2 text-left text-[10px] font-bold transition ${
                            selectedAnnotationId === annotation.id ? "border-primary bg-primary/10 text-primary" : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-white"
                          }`}
                        >
                          <span className="block truncate">{annotation.text || annotation.label || "Observação"}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
                    <h3 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">Rótulos de cabos</h3>
                    <div className="max-h-[190px] space-y-2 overflow-y-auto pr-1">
                      {labeledWires.length === 0 && (
                        <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-3 text-center text-[10px] font-semibold text-slate-500">
                          Nenhum rótulo automático disponível neste quadro.
                        </div>
                      )}
                      {labeledWires.map((wire) => (
                        <button
                          key={wire.id}
                          type="button"
                          onClick={() => {
                            setSelectedTextWireId(wire.id);
                            setSelectedAnnotationId("");
                          }}
                          className={`w-full rounded-lg border px-3 py-2 text-left text-[10px] font-bold transition ${
                            selectedTextWireId === wire.id ? "border-primary bg-primary/10 text-primary" : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-white"
                          }`}
                        >
                          <span className="block truncate">{wire.labelMeta?.text || destinationCircuitLabel(wire) || getWireDisplayInfo(wire).main}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* CONTEÚDO TAB: ESTRUTURA E CONFIGURAÇÕES */}
            {activeTab === "infra" && selectedInfrastructureId && (() => {
              const infraId = selectedInfrastructureId;
              const infraItem = infrastructure.find((i) => i.id === infraId) || {};
              const isGroundBus = isGroundBusId(infraId);
              const isNeutralBus = isNeutralBusId(infraId);
              const isInputBus = isInputBusId(infraId);
              const isFreeNeutral = isFreeNeutralBusId(infraId);
              const isFreeGround = isFreeGroundBusId(infraId);
              const isFreeBus = isFreeNeutral || isFreeGround;
              const isCombBusbar = isCombBusbarId(infraId);
              const isThreePhase = isThreePhaseBusbarId(infraId);
              const isFreeDin = isFreeDinRailId(infraId);
              const isScalableProperty = isCombBusbar || isThreePhase || isFreeDin;

              const combBusbarInfo = (() => {
                if (!isScalableProperty) return null;
                if (isFreeCombBusbarId(infraId) || isThreePhase || isFreeDin) {
                  return {
                    free: true,
                    railIndex: null,
                    groupIndex: null,
                    defaultX: 220,
                    defaultY: 360,
                    defaultWidth: 180,
                    x: Number.isFinite(Number(infraItem.x)) ? Number(infraItem.x) : 220,
                    y: Number.isFinite(Number(infraItem.y)) ? Number(infraItem.y) : 360,
                    width: Number.isFinite(Number(infraItem.width)) ? Number(infraItem.width) : 180,
                    height: Number.isFinite(Number(infraItem.height)) ? Number(infraItem.height) : (isFreeDin ? 24 : 8),
                    toothHeight: Number.isFinite(Number(infraItem.toothHeight)) ? Number(infraItem.toothHeight) : 10,
                    toothGap: Number.isFinite(Number(infraItem.toothGap)) ? Number(infraItem.toothGap) : MOD,
                    rotation: Number.isFinite(Number(infraItem.rotation)) ? Number(infraItem.rotation) : 0,
                  };
                }
                const [, railId = "", groupIndexRaw = "0"] = String(infraId).split(":");
                const railIndex = rails.findIndex((rail) => String(rail.id) === railId);
                const rail = railIndex >= 0 ? rails[railIndex] : null;
                const groupIndex = Number(groupIndexRaw);
                const group = rail ? getCombBusbarGroups(rail)[Number.isFinite(groupIndex) ? groupIndex : 0] : null;
                if (!group?.length) return null;
                const first = group[0];
                const last = group[group.length - 1];
                const defaultX = first.x + 4;
                const defaultWidth = (last.x + last.width) - first.x - 8;
                const defaultY = (190 + railIndex * 240) - 45 - 4;
                return {
                  railIndex,
                  groupIndex: Number.isFinite(groupIndex) ? groupIndex : 0,
                  defaultX,
                  defaultY,
                  defaultWidth,
                  x: Number.isFinite(Number(infraItem.x)) ? Number(infraItem.x) : defaultX,
                  y: Number.isFinite(Number(infraItem.y)) ? Number(infraItem.y) : defaultY,
                  width: Number.isFinite(Number(infraItem.width)) ? Number(infraItem.width) : defaultWidth,
                  height: Number.isFinite(Number(infraItem.height)) ? Number(infraItem.height) : 8,
                  toothHeight: Number.isFinite(Number(infraItem.toothHeight)) ? Number(infraItem.toothHeight) : 10,
                  rotation: Number.isFinite(Number(infraItem.rotation)) ? Number(infraItem.rotation) : 0,
                };
              })();

              const busLayout = isNeutralBus
                ? getNeutralBusLayout(infrastructure)
                : isGroundBus
                  ? getGroundBusLayout(infrastructure, panelHeight)
                  : isInputBus
                    ? getThreePhaseOutputLayout(infrastructure)
                    : null;

              const titleText = isInputBus
                ? "Editar Alimentação Principal"
                : isFreeNeutral
                  ? "Editar Neutro Adicional"
                  : isFreeGround
                    ? "Editar Terra Adicional"
                    : isNeutralBus
                      ? "Editar Barramento de Neutro (N)"
                      : isGroundBus
                        ? "Editar Barramento de Terra (PE)"
                        : isThreePhase
                          ? "Editar Barramento Trifásico"
                          : isFreeDin
                            ? "Editar Trilho DIN Livre"
                            : isFreeCombBusbarId(infraId)
                              ? "Editar Barramento Pente Livre"
                              : isCombBusbar
                                ? "Editar Barramento Pente"
                                : "Editar Infraestrutura";

              const subtitleText = isInputBus
                ? "Configuração de alimentação e tipo de fase (PE, N, L1, L2, L3)."
                : isNeutralBus || isGroundBus
                  ? "Bornes, acabamento metálico, suportes plásticos e dimensões."
                  : isScalableProperty
                    ? "Ajustes finos e dimensões ficam salvos automaticamente."
                    : "Ajuste o texto e o posicionamento.";

              const currentPinCount = Number.isFinite(Number(infraItem.pinCount))
                ? Number(infraItem.pinCount)
                : (busLayout?.pinCount || (isNeutralBus ? NEUTRAL_BUS.pinCount : GROUND_BUS.pinCount));

              const currentMaterial = infraItem.material || "brass";
              const currentHolderColor = infraItem.holderColor || (isNeutralBus ? "#0284c7" : "#15803d");
              const currentWidth = Math.round(infraItem.width ?? (busLayout?.width || (isNeutralBus ? NEUTRAL_BUS.width : GROUND_BUS.width)));
              const currentHeight = Math.round(infraItem.height ?? (busLayout?.height || (isNeutralBus ? NEUTRAL_BUS.height : 15)));
              const currentX = Math.round(infraItem.x ?? (busLayout?.x || (isNeutralBus ? NEUTRAL_BUS.x : GROUND_BUS.x)));
              const currentY = Math.round(infraItem.y ?? (busLayout?.y || (isNeutralBus ? NEUTRAL_BUS.y : (panelHeight - 68))));
              const isHidden = !!infraItem.hidden;

              return (
                <div className="flex h-full flex-col p-4 bg-slate-50/50">
                  {/* Header do Editor */}
                  <div className="flex items-start justify-between pb-3 border-b border-slate-200 mb-4">
                    <div>
                      <h2 className="text-sm font-black text-slate-800 uppercase tracking-tight">
                        {titleText}
                      </h2>
                      <p className="text-xs font-semibold text-slate-500">
                        {subtitleText}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0 ml-2">
                      {(isScalableProperty || isFreeBus) && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 rounded-lg text-red-500 hover:text-red-700 hover:bg-red-50"
                          onClick={() => handleDeleteInfrastructure(infraId)}
                          title="Excluir este elemento"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 rounded-lg text-slate-400 hover:text-slate-600"
                        onClick={() => { setSelectedInfrastructureId(""); setActiveTab("settings"); }}
                        title="Fechar editor"
                      >
                        <X className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto pr-2 space-y-4">
                    {/* BARRAMENTOS PENTE E TRIFÁSICOS */}
                    {isScalableProperty && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 shadow-sm">
                        {combBusbarInfo ? (
                          <div className="space-y-4">
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <span className="text-[10px] font-black uppercase tracking-[0.18em] text-amber-700">
                                  {combBusbarInfo.free ? "Barramento livre" : `Trilho ${combBusbarInfo.railIndex + 1} · grupo ${combBusbarInfo.groupIndex + 1}`}
                                </span>
                                <p className="mt-1 text-[10px] font-semibold leading-normal text-amber-800">
                                  {combBusbarInfo.free ? "Arraste o pente diretamente no desenho ou ajuste os valores finos abaixo." : "O ajuste não muda a ordem dos disjuntores; ele só posiciona e dimensiona o barramento pente."}
                                </p>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-8 shrink-0 rounded-lg border-amber-300 bg-white text-[10px] font-extrabold text-amber-700 hover:text-amber-800"
                                  onClick={() => resetInfrastructureItem(infraId)}
                                >
                                  Resetar
                                </Button>
                                <Button
                                  type="button"
                                  variant="destructive"
                                  size="sm"
                                  className="h-8 rounded-lg text-[10px] font-extrabold"
                                  onClick={() => handleDeleteInfrastructure(infraId)}
                                  title="Excluir este barramento"
                                >
                                  <Trash2 className="w-3 h-3 mr-1" />
                                  Excluir
                                </Button>
                              </div>
                            </div>

                            <div>
                              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Identificação opcional</label>
                              <input
                                type="text"
                                className="w-full px-3 py-2 bg-white border border-amber-200 rounded-lg text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                value={infraItem.label || ""}
                                onChange={(event) => updateInfrastructure(infraId, { label: event.target.value })}
                                placeholder="Ex: PENTE FASES"
                              />
                            </div>

                            <div className="grid grid-cols-3 gap-3">
                              <div>
                                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Posição X</label>
                                <input
                                  type="number"
                                  className="w-full px-3 py-2 bg-white border border-amber-200 rounded-lg text-sm font-medium"
                                  value={Math.round(combBusbarInfo.x)}
                                  onChange={(event) => updateInfrastructure(infraId, { x: Number(event.target.value) })}
                                />
                              </div>
                              <div>
                                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Posição Y</label>
                                <input
                                  type="number"
                                  className="w-full px-3 py-2 bg-white border border-amber-200 rounded-lg text-sm font-medium"
                                  value={Math.round(combBusbarInfo.y)}
                                  onChange={(event) => updateInfrastructure(infraId, { y: Number(event.target.value) })}
                                />
                              </div>
                              <div>
                                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Rotação</label>
                                <input
                                  type="number"
                                  step="5"
                                  className="w-full px-3 py-2 bg-white border border-amber-200 rounded-lg text-sm font-medium"
                                  value={Math.round(combBusbarInfo.rotation)}
                                  onChange={(event) => updateInfrastructure(infraId, { rotation: Number(event.target.value) })}
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-3 gap-3">
                              <div>
                                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Comprimento</label>
                                <input
                                  type="number"
                                  min="18"
                                  max={PANEL_W - 40}
                                  className="w-full px-3 py-2 bg-white border border-amber-200 rounded-lg text-sm font-medium"
                                  value={Math.round(combBusbarInfo.width)}
                                  onChange={(event) => updateInfrastructure(infraId, { width: Number(event.target.value) })}
                                />
                              </div>
                              <div>
                                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Altura</label>
                                <input
                                  type="number"
                                  min="4"
                                  max={isThreePhase ? panelHeight : 40}
                                  disabled={isFreeDin}
                                  className="w-full px-3 py-2 bg-white border border-amber-200 rounded-lg text-sm font-medium"
                                  value={Math.round(combBusbarInfo.height)}
                                  onChange={(event) => updateInfrastructure(infraId, { height: Number(event.target.value) })}
                                />
                              </div>
                              {(!isThreePhase && !isFreeDin) && (
                                <div>
                                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Altura dentes</label>
                                  <input
                                    type="number"
                                    min="4"
                                    max="22"
                                    className="w-full px-3 py-2 bg-white border border-amber-200 rounded-lg text-sm font-medium"
                                    value={Math.round(combBusbarInfo.toothHeight)}
                                    onChange={(event) => updateInfrastructure(infraId, { toothHeight: Number(event.target.value) })}
                                  />
                                </div>
                              )}
                            </div>

                            {combBusbarInfo.free && (
                              <div>
                                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Espaçamento dos dentes</label>
                                <input
                                  type="number"
                                  min="8"
                                  max="60"
                                  className="w-full px-3 py-2 bg-white border border-amber-200 rounded-lg text-sm font-medium"
                                  value={Math.round(combBusbarInfo.toothGap)}
                                  onChange={(event) => updateInfrastructure(infraId, { toothGap: Number(event.target.value) })}
                                />
                              </div>
                            )}

                            <div className="grid grid-cols-3 gap-3">
                              <div>
                                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Isolador</label>
                                <input
                                  type="color"
                                  className="w-full h-[38px] p-1 bg-white border border-amber-200 rounded-lg cursor-pointer"
                                  value={infraItem.color || COLORS.yellowComb}
                                  onChange={(event) => updateInfrastructure(infraId, { color: event.target.value })}
                                />
                              </div>
                              <div>
                                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Metal</label>
                                <input
                                  type="color"
                                  className="w-full h-[38px] p-1 bg-white border border-amber-200 rounded-lg cursor-pointer"
                                  value={infraItem.conductorColor || "#ca8a04"}
                                  onChange={(event) => updateInfrastructure(infraId, { conductorColor: event.target.value })}
                                />
                              </div>
                              <div>
                                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Texto</label>
                                <input
                                  type="color"
                                  className="w-full h-[38px] p-1 bg-white border border-amber-200 rounded-lg cursor-pointer"
                                  value={infraItem.labelColor || "#854d0e"}
                                  onChange={(event) => updateInfrastructure(infraId, { labelColor: event.target.value })}
                                />
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-3 text-xs font-semibold text-amber-800">
                            <p>Este barramento pente não está mais disponível porque o grupo de disjuntores mudou.</p>
                            <Button
                              type="button"
                              variant="outline"
                              className="h-9 rounded-lg border-amber-300 bg-white text-xs font-extrabold text-amber-700"
                              onClick={() => resetInfrastructureItem(infraId)}
                            >
                              Limpar ajuste salvo
                            </Button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* BARRAMENTO DE NEUTRO OU TERRA (CUSTOMIZAÇÃO TOTAL) */}
                    {(isNeutralBus || isGroundBus) && (
                      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-4">
                        {/* 1. Identificação e Visibilidade */}
                        <div className="space-y-2">
                          <div>
                            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                              Identificação no Quadro
                            </label>
                            <input
                              type="text"
                              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                              value={infraItem.label ?? (isNeutralBus ? "N" : "BARRAMENTO DE PROTEÇÃO TERRA (PE)")}
                              onChange={(e) => updateInfrastructure(infraId, { label: e.target.value })}
                              placeholder={isNeutralBus ? "Ex: N (GERAL) ou N (IDR 01)" : "Ex: BARRAMENTO TERRA (PE)"}
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => updateInfrastructure(infraId, { hidden: !isHidden })}
                            className={`w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-extrabold transition-all border ${
                              isHidden
                                ? "bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100"
                                : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                            }`}
                          >
                            {isHidden ? (
                              <>
                                <EyeOff className="w-3.5 h-3.5 text-amber-600" />
                                Barramento Oculto (Clique para Exibir)
                              </>
                            ) : (
                              <>
                                <Eye className="w-3.5 h-3.5 text-emerald-600" />
                                Barramento Visível no Quadro
                              </>
                            )}
                          </button>
                        </div>

                        {/* 2. Quantidade de Bornes de Parafuso */}
                        <div className="pt-2 border-t border-slate-100 space-y-2">
                          <div className="flex items-center justify-between">
                            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                              Bornes / Terminais de Parafuso
                            </label>
                            <span className="text-xs font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                              {currentPinCount} Terminais
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <input
                              type="range"
                              min="4"
                              max="32"
                              value={currentPinCount}
                              onChange={(e) => updateInfrastructure(infraId, { pinCount: Number(e.target.value) })}
                              className="w-full accent-emerald-500 cursor-pointer"
                            />
                            <input
                              type="number"
                              min="4"
                              max="32"
                              value={currentPinCount}
                              onChange={(e) => updateInfrastructure(infraId, { pinCount: Math.max(4, Math.min(32, Number(e.target.value) || 4)) })}
                              className="w-16 px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-center"
                            />
                          </div>

                          {/* Presets Rápidos */}
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <span className="text-[9px] font-extrabold text-slate-400 uppercase">Presets:</span>
                            {[6, 8, 10, 12, 16, 20, 24].map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => {
                                  const recWidth = Math.max(currentWidth, preset * (isNeutralBus ? 22 : 30) + 40);
                                  updateInfrastructure(infraId, { pinCount: preset, width: recWidth });
                                }}
                                className={`px-2 py-1 rounded-md text-[10px] font-extrabold transition-all ${
                                  currentPinCount === preset
                                    ? "bg-emerald-600 text-white shadow-xs"
                                    : "bg-slate-50 border border-slate-200 text-slate-600 hover:border-slate-300"
                                }`}
                              >
                                {preset}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* 3. Acabamento Metálico do Barramento */}
                        <div className="pt-2 border-t border-slate-100 space-y-2">
                          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                            Acabamento Metálico da Barra
                          </label>
                          <div className="grid grid-cols-3 gap-2">
                            <button
                              type="button"
                              onClick={() => updateInfrastructure(infraId, { material: "brass", metalColor: null })}
                              className={`flex flex-col items-center justify-center p-2 rounded-xl border text-center transition-all ${
                                currentMaterial === "brass" && !infraItem.metalColor
                                  ? "border-amber-500 ring-2 ring-amber-400/30 bg-amber-50/60"
                                  : "border-slate-200 bg-white hover:border-slate-300"
                              }`}
                            >
                              <div className="w-full h-4 rounded bg-gradient-to-r from-amber-600 via-yellow-400 to-amber-700 shadow-xs mb-1" />
                              <span className="text-[10px] font-extrabold text-slate-800">Latão</span>
                              <span className="text-[8px] font-medium text-slate-500">Dourado NBR</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => updateInfrastructure(infraId, { material: "copper", metalColor: null })}
                              className={`flex flex-col items-center justify-center p-2 rounded-xl border text-center transition-all ${
                                currentMaterial === "copper" && !infraItem.metalColor
                                  ? "border-orange-500 ring-2 ring-orange-400/30 bg-orange-50/60"
                                  : "border-slate-200 bg-white hover:border-slate-300"
                              }`}
                            >
                              <div className="w-full h-4 rounded bg-gradient-to-r from-orange-700 via-orange-300 to-amber-800 shadow-xs mb-1" />
                              <span className="text-[10px] font-extrabold text-slate-800">Cobre</span>
                              <span className="text-[8px] font-medium text-slate-500">Eletrolítico</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => updateInfrastructure(infraId, { material: "silver", metalColor: null })}
                              className={`flex flex-col items-center justify-center p-2 rounded-xl border text-center transition-all ${
                                currentMaterial === "silver" && !infraItem.metalColor
                                  ? "border-slate-500 ring-2 ring-slate-400/30 bg-slate-100"
                                  : "border-slate-200 bg-white hover:border-slate-300"
                              }`}
                            >
                              <div className="w-full h-4 rounded bg-gradient-to-r from-slate-400 via-slate-100 to-slate-500 shadow-xs mb-1" />
                              <span className="text-[10px] font-extrabold text-slate-800">Prata</span>
                              <span className="text-[8px] font-medium text-slate-500">Niquelado</span>
                            </button>
                          </div>
                          <div className="flex items-center justify-between pt-1">
                            <span className="text-[9px] font-bold text-slate-500 uppercase">Cor Metálica Livre:</span>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="color"
                                value={infraItem.metalColor || "#d97706"}
                                onChange={(e) => updateInfrastructure(infraId, { material: "custom", metalColor: e.target.value })}
                                className="w-6 h-6 p-0.5 bg-white border border-slate-200 rounded cursor-pointer"
                                title="Cor personalizada da barra"
                              />
                              {infraItem.metalColor && (
                                <button
                                  type="button"
                                  onClick={() => updateInfrastructure(infraId, { metalColor: null, material: "brass" })}
                                  className="text-[10px] text-slate-500 hover:text-slate-800 underline"
                                >
                                  Resetar
                                </button>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* 4. Suporte Isolador Plástico */}
                        <div className="pt-2 border-t border-slate-100 space-y-2">
                          <div className="flex items-center justify-between">
                            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                              Isoladores de Fixação
                            </label>
                            <span className="text-[9px] font-semibold text-slate-500">Poliamida Antichama</span>
                          </div>
                          <div className="flex items-center gap-2">
                            {[
                              { color: "#0284c7", name: "Azul Neutro" },
                              { color: "#16a34a", name: "Verde Terra" },
                              { color: "#0f172a", name: "Preto Industrial" },
                              { color: "#dc2626", name: "Vermelho" },
                              { color: "#64748b", name: "Cinza" },
                            ].map((preset) => (
                              <button
                                key={preset.color}
                                type="button"
                                onClick={() => updateInfrastructure(infraId, { holderColor: preset.color })}
                                className={`w-7 h-7 rounded-lg border-2 transition-transform shadow-xs ${
                                  currentHolderColor.toLowerCase() === preset.color.toLowerCase()
                                    ? "scale-110 border-slate-900 ring-2 ring-emerald-400"
                                    : "border-transparent hover:scale-105"
                                }`}
                                style={{ backgroundColor: preset.color }}
                                title={preset.name}
                              />
                            ))}
                            <input
                              type="color"
                              value={currentHolderColor}
                              onChange={(e) => updateInfrastructure(infraId, { holderColor: e.target.value })}
                              className="w-7 h-7 p-0.5 bg-white border border-slate-200 rounded-lg cursor-pointer ml-auto"
                              title="Cor livre do suporte"
                            />
                          </div>
                        </div>

                        {/* 5. Dimensões Físicas */}
                        <div className="pt-2 border-t border-slate-100 space-y-2">
                          <div className="flex items-center justify-between">
                            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                              Comprimento da Barra (Largura)
                            </label>
                            <span className="text-xs font-black text-slate-700 bg-slate-100 px-2 py-0.5 rounded">
                              {currentWidth} px
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              type="range"
                              min="120"
                              max="650"
                              value={currentWidth}
                              onChange={(e) => updateInfrastructure(infraId, { width: Number(e.target.value) })}
                              className="w-full accent-emerald-500 cursor-pointer"
                            />
                            <input
                              type="number"
                              min="120"
                              max="650"
                              value={currentWidth}
                              onChange={(e) => updateInfrastructure(infraId, { width: Math.max(120, Math.min(650, Number(e.target.value) || 120)) })}
                              className="w-16 px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-center"
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-2 pt-1">
                            <div>
                              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                                Espessura (Altura)
                              </label>
                              <input
                                type="number"
                                min="10"
                                max="36"
                                value={currentHeight}
                                onChange={(e) => updateInfrastructure(infraId, { height: Number(e.target.value) })}
                                className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold"
                              />
                            </div>
                            <div className="flex items-end">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="w-full h-8 rounded-lg text-[10px] font-extrabold border-slate-200 text-slate-700 hover:bg-slate-50"
                                onClick={() => {
                                  const recWidth = Math.max(140, currentPinCount * (isNeutralBus ? 22 : 30) + 40);
                                  updateInfrastructure(infraId, { width: recWidth });
                                }}
                                title="Ajusta o comprimento para comportar com folga todos os parafusos"
                              >
                                Ajustar aos Bornes
                              </Button>
                            </div>
                          </div>
                        </div>

                        {/* 6. Posição e Alinhamento */}
                        <div className="pt-2 border-t border-slate-100 space-y-2">
                          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                            Posição no Quadro
                          </label>
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className="text-[9px] font-bold text-slate-400 uppercase block mb-1">Posição X</label>
                              <input
                                type="number"
                                className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold"
                                value={currentX}
                                onChange={(e) => updateInfrastructure(infraId, { x: Number(e.target.value) })}
                              />
                            </div>
                            <div>
                              <label className="text-[9px] font-bold text-slate-400 uppercase block mb-1">Posição Y</label>
                              <input
                                type="number"
                                className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold"
                                value={currentY}
                                onChange={(e) => updateInfrastructure(infraId, { y: Number(e.target.value) })}
                              />
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 pt-1">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="flex-1 h-8 rounded-lg text-[10px] font-extrabold border-slate-200 text-slate-700 hover:bg-slate-50"
                              onClick={() => {
                                const centeredX = Math.round((PANEL_W - currentWidth) / 2);
                                updateInfrastructure(infraId, { x: centeredX });
                              }}
                            >
                              Centralizar
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 rounded-lg text-[10px] font-extrabold border-slate-200 text-slate-700 hover:bg-slate-50"
                              onClick={() => {
                                if (isNeutralBus) {
                                  updateInfrastructure(infraId, { y: 110 });
                                } else {
                                  updateInfrastructure(infraId, { y: Math.max(150, panelHeight - 68) });
                                }
                              }}
                            >
                              {isNeutralBus ? "Topo" : "Base"}
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 rounded-lg text-[10px] font-extrabold border-amber-300 text-amber-700 hover:bg-amber-50"
                              onClick={() => resetInfrastructureItem(infraId)}
                              title="Restaurar dimensões e posição padrão"
                            >
                              Resetar
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* BLOCO DE ENTRADA / ALIMENTAÇÃO PRINCIPAL */}
                    {isInputBus && (
                      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-4">
                        <div className="space-y-2">
                          <div>
                            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                              Rótulo do Bloco
                            </label>
                            <input
                              type="text"
                              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                              value={infraItem.label ?? "ENTRADA DE ENERGIA"}
                              onChange={(e) => updateInfrastructure(infraId, { label: e.target.value })}
                            />
                          </div>

                          <div>
                            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                              Tipo de Fornecimento / Alimentação
                            </label>
                            <Select
                              value={infraItem.supplyType || "trifasico"}
                              onValueChange={(val) => updateInfrastructure(infraId, { supplyType: val })}
                            >
                              <SelectTrigger className="h-9 rounded-lg bg-slate-50 text-xs font-extrabold border-slate-200">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="monofasico">Monofásico (1F + N + PE · 3 Bornes)</SelectItem>
                                <SelectItem value="bifasico">Bifásico (2F + N + PE · 4 Bornes)</SelectItem>
                                <SelectItem value="trifasico">Trifásico (3F + N + PE · 5 Bornes)</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-slate-100 space-y-2">
                          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                            Dimensões e Posicionamento
                          </label>
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className="text-[9px] font-bold text-slate-400 uppercase block mb-1">Posição X</label>
                              <input
                                type="number"
                                className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold"
                                value={Math.round(infraItem.x ?? THREE_PHASE_OUTPUT.x)}
                                onChange={(e) => updateInfrastructure(infraId, { x: Number(e.target.value) })}
                              />
                            </div>
                            <div>
                              <label className="text-[9px] font-bold text-slate-400 uppercase block mb-1">Posição Y</label>
                              <input
                                type="number"
                                className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold"
                                value={Math.round(infraItem.y ?? THREE_PHASE_OUTPUT.y)}
                                onChange={(e) => updateInfrastructure(infraId, { y: Number(e.target.value) })}
                              />
                            </div>
                            <div>
                              <label className="text-[9px] font-bold text-slate-400 uppercase block mb-1">Largura</label>
                              <input
                                type="number"
                                min="100"
                                max="350"
                                className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold"
                                value={Math.round(infraItem.width ?? THREE_PHASE_OUTPUT.width)}
                                onChange={(e) => updateInfrastructure(infraId, { width: Number(e.target.value) })}
                              />
                            </div>
                            <div>
                              <label className="text-[9px] font-bold text-slate-400 uppercase block mb-1">Altura</label>
                              <input
                                type="number"
                                min="28"
                                max="70"
                                className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold"
                                value={Math.round(infraItem.height ?? THREE_PHASE_OUTPUT.height)}
                                onChange={(e) => updateInfrastructure(infraId, { height: Number(e.target.value) })}
                              />
                            </div>
                          </div>

                          <div className="flex items-center gap-2 pt-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="flex-1 h-8 rounded-lg text-[10px] font-extrabold border-slate-200 text-slate-700"
                              onClick={() => {
                                updateInfrastructure(infraId, {
                                  x: THREE_PHASE_OUTPUT.x,
                                  y: THREE_PHASE_OUTPUT.y,
                                  width: THREE_PHASE_OUTPUT.width,
                                  height: THREE_PHASE_OUTPUT.height,
                                });
                              }}
                            >
                              Posição Padrão
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 rounded-lg text-[10px] font-extrabold border-amber-300 text-amber-700"
                              onClick={() => resetInfrastructureItem(infraId)}
                            >
                              Resetar
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}

                  </div>
                </div>
              );
            })()}

            {activeTab === "settings" && (
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                  <h3 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">Quadro Ativo</h3>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1 sm:col-span-2">
                      <Label htmlFor="settings-project-name-input" className="text-[10px] font-bold text-slate-500">Nome do projeto</Label>
                      <Input
                        id="settings-project-name-input"
                        value={projectNameInput}
                        onFocus={() => { editingNameFieldRef.current = "projectName"; }}
                        onChange={(event) => handleUpdateProjectName(event.target.value)}
                        onBlur={handleCommitProjectName}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === "Escape") {
                            e.preventDefault();
                            e.currentTarget.blur();
                          }
                        }}
                        autoComplete="off"
                        spellCheck={false}
                        maxLength={120}
                        className="h-9 rounded-lg bg-white text-sm font-bold"
                        placeholder="Nome do projeto"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="settings-board-name-input" className="text-[10px] font-bold text-slate-500">Nome do quadro</Label>
                      <Input
                        id="settings-board-name-input"
                        value={boardNameInput}
                        onFocus={() => { editingNameFieldRef.current = "boardName"; }}
                        onChange={(event) => handleUpdateBoardName(event.target.value)}
                        onBlur={handleCommitBoardName}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === "Escape") {
                            e.preventDefault();
                            e.currentTarget.blur();
                          }
                        }}
                        autoComplete="off"
                        spellCheck={false}
                        maxLength={80}
                        className="h-9 rounded-lg bg-white text-sm font-bold"
                        placeholder="Ex: QD-01 Principal"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="settings-board-location-input" className="text-[10px] font-bold text-slate-500">Local / setor</Label>
                      <Input
                        id="settings-board-location-input"
                        value={boardLocationInput}
                        onFocus={() => { editingNameFieldRef.current = "boardLocation"; }}
                        onChange={(event) => handleUpdateBoardLocation(event.target.value)}
                        onBlur={handleCommitBoardLocation}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === "Escape") {
                            e.preventDefault();
                            e.currentTarget.blur();
                          }
                        }}
                        autoComplete="off"
                        spellCheck={false}
                        maxLength={80}
                        className="h-9 rounded-lg bg-white text-sm font-bold"
                        placeholder="Ex: Pavimento térreo"
                      />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <Label className="text-[10px] font-bold text-slate-500">Tipo de fase do quadro</Label>
                      <Select value={activeSupplyType} onValueChange={handleUpdateBoardSupply}>
                        <SelectTrigger className="h-9 rounded-lg bg-white text-sm font-bold">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Monofásico">Monofásico - fase preta + neutro azul claro</SelectItem>
                          <SelectItem value="Bifásico">Bifásico - preto + vermelho</SelectItem>
                          <SelectItem value="Trifásico">Trifásico - preto + vermelho + marrom</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-[11px] font-extrabold">
                    <span className="rounded-lg bg-emerald-50 px-2 py-2 text-emerald-700">{rails.length} trilhos</span>
                    <span className="rounded-lg bg-emerald-50 px-2 py-2 text-emerald-700">{getBoardUsedModules(activeBoard)} DIN usados</span>
                    <span className="rounded-lg bg-slate-50 px-2 py-2 text-slate-600">{visibleWires.length} cabos</span>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                  <h3 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">Dimensões do Quadro</h3>
                  
                  <div className="space-y-1">
                    <Label className="text-[10px] font-bold text-slate-500">Quantidade de Trilhos DIN</Label>
                    <Select value={String(rails.length)} onValueChange={(val) => {
                      const size = parseInt(val, 10);
                      let nextRails = [...rails];
                      if (size > rails.length) {
                        // Adicionar trilho
                        for (let i = rails.length; i < size; i++) {
                          nextRails.push({
                            id: `rail_${i+1}`,
                            name: `Trilho DIN T${i+1} (Expansão)`,
                            components: [{ id: `spacer_${Date.now()}_${i}`, type: "spacer", poles: 18, label: "RESERVA" }]
                          });
                        }
                      } else if (size < rails.length) {
                        nextRails = nextRails.slice(0, size);
                      }
                      updateRails(nextRails);
                    }}>
                      <SelectTrigger className="bg-white rounded-lg h-9 font-bold"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="1">1 Trilho DIN (Até 18 Módulos)</SelectItem>
                        <SelectItem value="2">2 Trilhos DIN (Até 36 Módulos)</SelectItem>
                        <SelectItem value="3">3 Trilhos DIN (Até 54 Módulos)</SelectItem>
                        <SelectItem value="4">4 Trilhos DIN (Até 72 Módulos)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="p-4 bg-yellow-50/50 rounded-xl border border-yellow-200 space-y-2">
                    <h4 className="text-xs font-bold text-yellow-800 flex items-center gap-1.5">
                      <Info className="w-3.5 h-3.5" />
                      Regras NBR 5410 de Reserva
                    </h4>
                    <p className="text-[10px] text-yellow-700 leading-normal font-medium">
                      Quadros elétricos devem prever espaço reserva para expansões futuras:
                      <br />• Até 6 circuitos: mínimo 2 módulos livres.
                      <br />• 7 a 12 circuitos: mínimo 3 módulos livres.
                      <br />• 13 a 30 circuitos: mínimo 4 módulos livres.
                      <br />• Acima de 30 circuitos: mínimo 15% de reserva.
                    </p>
                  </div>
                </div>

                {/* GERENCIADOR DE BARRAMENTOS DO QUADRO */}
                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider">
                        Gerenciador de Barramentos
                      </h3>
                      <p className="text-[10px] font-semibold text-slate-500">
                        Configure bornes, materiais e adicione barramentos auxiliares.
                      </p>
                    </div>
                    <Badge variant="secondary" className="text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border-emerald-200">
                      Totalmente Customizável
                    </Badge>
                  </div>

                  {/* Lista de Barramentos Ativos */}
                  <div className="space-y-2">
                    {/* Neutro Principal */}
                    {(() => {
                      const nItem = infrastructure.find((i) => i.id === "neutral-bus") || {};
                      const nLayout = getNeutralBusLayout(infrastructure);
                      const pCount = nLayout.pinCount || NEUTRAL_BUS.pinCount;
                      const mat = nItem.material || "brass";
                      const matName = mat === "copper" ? "Cobre" : mat === "silver" ? "Prata" : "Latão";
                      return (
                        <div
                          onClick={() => selectInfrastructure("neutral-bus")}
                          className="flex items-center justify-between p-3 rounded-xl border border-sky-100 bg-sky-50/50 hover:bg-sky-50 hover:border-sky-300 transition-all cursor-pointer group"
                        >
                          <div className="flex items-center gap-2.5">
                            <div className="w-3.5 h-7 rounded-sm bg-sky-600 shadow-xs flex items-center justify-center text-[9px] font-black text-white">
                              N
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-extrabold text-slate-800 group-hover:text-sky-700">
                                  {nItem.label || "Barramento de Neutro (N)"}
                                </span>
                                {nItem.hidden && (
                                  <span className="text-[9px] font-bold text-amber-600 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200">
                                    Oculto
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] font-medium text-slate-500">
                                {pCount} bornes · Acabamento {matName} · Largura {Math.round(nLayout.width)}px
                              </span>
                            </div>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-[10px] font-extrabold border-sky-200 text-sky-700 hover:bg-sky-100 rounded-lg"
                          >
                            Editar
                          </Button>
                        </div>
                      );
                    })()}

                    {/* Terra Principal */}
                    {(() => {
                      const gItem = infrastructure.find((i) => i.id === "ground-bus") || {};
                      const gLayout = getGroundBusLayout(infrastructure, panelHeight);
                      const pCount = gLayout.pinCount || GROUND_BUS.pinCount;
                      const mat = gItem.material || "brass";
                      const matName = mat === "copper" ? "Cobre" : mat === "silver" ? "Prata" : "Latão";
                      return (
                        <div
                          onClick={() => selectInfrastructure("ground-bus")}
                          className="flex items-center justify-between p-3 rounded-xl border border-emerald-100 bg-emerald-50/50 hover:bg-emerald-50 hover:border-emerald-300 transition-all cursor-pointer group"
                        >
                          <div className="flex items-center gap-2.5">
                            <div className="w-3.5 h-7 rounded-sm bg-emerald-600 shadow-xs flex items-center justify-center text-[8px] font-black text-white">
                              PE
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-extrabold text-slate-800 group-hover:text-emerald-700">
                                  {gItem.label || "Barramento de Proteção Terra (PE)"}
                                </span>
                                {gItem.hidden && (
                                  <span className="text-[9px] font-bold text-amber-600 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200">
                                    Oculto
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] font-medium text-slate-500">
                                {pCount} bornes · Acabamento {matName} · Largura {Math.round(gLayout.width)}px
                              </span>
                            </div>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-[10px] font-extrabold border-emerald-200 text-emerald-700 hover:bg-emerald-100 rounded-lg"
                          >
                            Editar
                          </Button>
                        </div>
                      );
                    })()}

                    {/* Bloco de Entrada */}
                    {(() => {
                      const inItem = infrastructure.find((i) => i.id === "three-phase-output") || {};
                      const inLayout = getThreePhaseOutputLayout(infrastructure);
                      const supply = inLayout.supplyType || "trifasico";
                      const supplyLabel = supply === "monofasico" ? "Monofásico 1F+N+PE" : supply === "bifasico" ? "Bifásico 2F+N+PE" : "Trifásico 3F+N+PE";
                      return (
                        <div
                          onClick={() => selectInfrastructure("three-phase-output")}
                          className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-slate-100 hover:border-slate-300 transition-all cursor-pointer group"
                        >
                          <div className="flex items-center gap-2.5">
                            <div className="w-3.5 h-7 rounded-sm bg-slate-700 shadow-xs flex items-center justify-center text-[7px] font-black text-white">
                              IN
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-extrabold text-slate-800 group-hover:text-slate-900">
                                  {inItem.label || "Entrada de Alimentação"}
                                </span>
                              </div>
                              <span className="text-[10px] font-medium text-slate-500">
                                {supplyLabel}
                              </span>
                            </div>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-[10px] font-extrabold border-slate-200 text-slate-700 hover:bg-slate-200 rounded-lg"
                          >
                            Editar
                          </Button>
                        </div>
                      );
                    })()}

                    {/* Barramentos Livres Adicionados (Neutros e Terras Extras) */}
                    {infrastructure
                      .filter((item) => isFreeNeutralBusId(item.id) || isFreeGroundBusId(item.id))
                      .map((item) => {
                        const isFreeN = isFreeNeutralBusId(item.id);
                        return (
                          <div
                            key={item.id}
                            onClick={() => selectInfrastructure(item.id)}
                            className={`flex items-center justify-between p-3 rounded-xl border transition-all cursor-pointer group ${
                              isFreeN ? "border-sky-200 bg-sky-50/70 hover:bg-sky-100/70" : "border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100/70"
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              <div
                                className={`w-3.5 h-7 rounded-sm shadow-xs flex items-center justify-center text-[8px] font-black text-white ${
                                  isFreeN ? "bg-sky-600" : "bg-emerald-600"
                                }`}
                              >
                                {isFreeN ? "N" : "PE"}
                              </div>
                              <div>
                                <span className="text-xs font-extrabold text-slate-800">
                                  {item.label || (isFreeN ? "Barramento Neutro Livre" : "Barramento Terra Livre")}
                                </span>
                                <span className="block text-[10px] font-medium text-slate-500">
                                  {item.pinCount || 8} bornes · Acabamento {item.material || "brass"}
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center gap-1">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 text-[10px] font-extrabold rounded-lg"
                              >
                                Editar
                              </Button>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 text-red-500 hover:text-red-700 hover:bg-red-50 rounded-lg"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteInfrastructure(item.id);
                                }}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                  </div>

                  {/* Botões para Adicionar Novos Barramentos */}
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                      Adicionar Barramentos ao Quadro
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        type="button"
                        className="h-9 rounded-xl bg-sky-600 text-xs font-extrabold text-white hover:bg-sky-700 shadow-xs"
                        onClick={addFreeNeutralBusbar}
                      >
                        <Plus className="h-3.5 w-3.5 mr-1" />
                        + Neutro Adicional
                      </Button>
                      <Button
                        type="button"
                        className="h-9 rounded-xl bg-emerald-600 text-xs font-extrabold text-white hover:bg-emerald-700 shadow-xs"
                        onClick={addFreeGroundBusbar}
                      >
                        <Plus className="h-3.5 w-3.5 mr-1" />
                        + Terra Adicional
                      </Button>
                    </div>
                  </div>
                </div>

	                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
	                  <h3 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">Ações Estruturais</h3>
	                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-3">
	                    <div>
	                      <h4 className="text-xs font-black uppercase tracking-wide text-amber-800">Infraestrutura Livre</h4>
	                      <p className="mt-1 text-[10px] font-semibold leading-normal text-amber-700">
	                        Adicione elementos estruturais independentes que podem ser rotacionados e reposicionados.
	                      </p>
	                    </div>
                        <div className="space-y-2">
                          <Button
                            type="button"
                            className="h-9 w-full rounded-xl bg-amber-500 text-xs font-extrabold text-white hover:bg-amber-600"
                            onClick={addFreeCombBusbar}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Barramento Pente Livre
                          </Button>
                          <Button
                            type="button"
                            className="h-9 w-full rounded-xl bg-orange-600 text-xs font-extrabold text-white hover:bg-orange-700"
                            onClick={addThreePhaseBusbar}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Barramento Trifásico Vertical
                          </Button>
                          <Button
                            type="button"
                            className="h-9 w-full rounded-xl bg-slate-600 text-xs font-extrabold text-white hover:bg-slate-700"
                            onClick={addFreeDinRail}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Trilho DIN Livre
                          </Button>
                        </div>
	                  </div>
                  <Button
                    variant="outline"
                    className="w-full rounded-xl text-xs font-bold text-slate-700 h-9"
                    onClick={() => setShowAutoConnectModal(true)}
                  >
                    <Zap className="h-3.5 w-3.5 mr-1.5 text-emerald-600" />
                    Auto Conectar Fiação Recomendada
                  </Button>
                  <Button
                    variant="outline"
                    className="h-9 w-full rounded-xl border-red-200 text-xs font-bold text-red-600 hover:text-red-700"
                    onClick={handleResetLayout}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Redefinir estrutura do quadro
                  </Button>
                </div>
              </div>
            )}

          </div>
        </div>
      )}

      {/* MODAL DE CONFIRMAÇÃO: LIMPAR FIAÇÃO DO QUADRO */}
      {showClearWiresModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col">
            <div className="p-6 text-center space-y-4">
              <div className="mx-auto w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center border border-red-100 shadow-inner">
                <Trash2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">Limpar fiação do quadro?</h3>
                <p className="mt-2 text-xs text-slate-600 leading-relaxed font-medium">
                  As ligações visuais serão removidas. Os componentes, circuitos e configurações elétricas serão preservados.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 px-6 py-4 bg-slate-50 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                className="rounded-xl text-xs font-bold"
                onClick={() => setShowClearWiresModal(false)}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                variant="destructive"
                className="rounded-xl text-xs font-extrabold bg-red-600 hover:bg-red-700 text-white shadow-sm"
                onClick={handleClearWiresConfirm}
              >
                <Trash2 className="w-3.5 h-3.5 mr-1.5" />
                Limpar fiação
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE CONFIRMAÇÃO: AUTO CONECTAR LIGAÇÕES */}
      {showAutoConnectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col">
            <div className="p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100 shadow-inner shrink-0">
                  <Zap className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">Auto Conectar Ligações</h3>
                  <p className="text-xs text-slate-500 font-semibold">Geração automática de rotas conforme projeto elétrico</p>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-4 space-y-3 text-xs">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                  Resumo das ligações calculadas:
                </span>
                <div className="grid grid-cols-3 gap-2 text-center text-[10px] font-bold">
                  <div className="p-2.5 rounded-lg bg-white border border-slate-200 shadow-2xs">
                    <span className="block text-sm font-black text-slate-800">{autoConnectPreview.phaseCount}</span>
                    <span className="text-slate-500">Fases</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-blue-50/80 border border-blue-100 text-blue-900 shadow-2xs">
                    <span className="block text-sm font-black text-blue-700">{autoConnectPreview.neutralCount}</span>
                    <span className="text-blue-600">Neutros</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-emerald-50/80 border border-emerald-100 text-emerald-900 shadow-2xs">
                    <span className="block text-sm font-black text-emerald-700">{autoConnectPreview.groundCount}</span>
                    <span className="text-emerald-600">PE (Terra)</span>
                  </div>
                </div>
                <div className="text-[10px] text-slate-500 font-medium space-y-1 pt-1 border-t border-slate-200/60 leading-normal">
                  <p>• Alimentação geral e proteção (DPS / IDR).</p>
                  <p>• Distribuição para disjuntores e bornes de carga dos circuitos.</p>
                  <p>• Barramentos de Neutro e Aterramento PE integrados.</p>
                </div>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 px-6 py-4 bg-slate-50 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                className="rounded-xl text-xs font-bold"
                onClick={() => setShowAutoConnectModal(false)}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                className="rounded-xl text-xs font-extrabold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
                onClick={handleAutoConnectConfirm}
              >
                <Zap className="w-3.5 h-3.5 mr-1.5" />
                Criar ligações
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE AUDITORIA E DIAGNÓSTICO DE LIGAÇÕES DO QUADRO */}
      {showDiagnosticsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between p-5 border-b border-slate-100 bg-slate-50">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-primary/10 text-primary">
                  <Activity className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-800">Auditoria de Ligações do Quadro</h3>
                  <p className="text-xs text-slate-500 font-semibold">Verificação técnica automática de bornes, circuitos e condutores</p>
                </div>
              </div>
              <Button variant="ghost" size="icon" className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-600" onClick={() => setShowDiagnosticsModal(false)}>
                <X className="w-4 h-4" />
              </Button>
            </div>

            {/* Badges de Resumo */}
            <div className="grid grid-cols-3 gap-3 p-5 bg-white border-b border-slate-100">
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-100">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-xs font-bold text-emerald-800">Conectadas</span>
                </div>
                <div className="text-lg font-black text-emerald-900 mt-1">{panelDiagnostics.validCount} cabos</div>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-100">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span className="text-xs font-bold text-amber-800">Incompletas / Alertas</span>
                </div>
                <div className="text-lg font-black text-amber-900 mt-1">{panelDiagnostics.warningCount} itens</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center gap-2">
                  <Cable className="w-4 h-4 text-slate-600 shrink-0" />
                  <span className="text-xs font-bold text-slate-700">Bornes Livres</span>
                </div>
                <div className="text-lg font-black text-slate-900 mt-1">{panelDiagnostics.freePinsCount} bornes</div>
              </div>
            </div>

            {/* Lista Detalhada */}
            <div className="p-5 overflow-y-auto space-y-2 flex-1 divide-y divide-slate-100">
              {panelDiagnostics.warnings?.length > 0 ? (
                panelDiagnostics.warnings.map((diag, idx) => (
                  <div key={idx} className="pt-2 flex items-center justify-between text-xs gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-black text-slate-800">{diag.title}</span>
                        <p className="text-[11px] text-slate-500 font-semibold">{diag.description}</p>
                      </div>
                    </div>
                    {diag.id && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-[10px] font-bold rounded-lg shrink-0"
                        onClick={() => {
                          handleFocusElement(diag.type, diag.id);
                          setShowDiagnosticsModal(false);
                        }}
                      >
                        <Maximize2 className="w-3 h-3 mr-1" />
                        Focar no Quadro
                      </Button>
                    )}
                  </div>
                ))
              ) : (
                <div className="py-8 text-center space-y-2">
                  <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                  <h4 className="text-sm font-black text-slate-800">Todas as ligações estão em conformidade</h4>
                  <p className="text-xs text-slate-500">Nenhum circuito quebrado, cabo solto ou borne desconectado detectado.</p>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-slate-100 bg-slate-50 flex justify-between items-center">
              <Button
                variant="outline"
                size="sm"
                className="h-8 rounded-xl text-xs font-bold"
                onClick={() => {
                  handleAutoOrganizeAllWires();
                  setShowDiagnosticsModal(false);
                }}
              >
                <Zap className="w-3.5 h-3.5 mr-1.5 text-emerald-600" />
                Auto Organizar Todas as Rotas
              </Button>
              <Button
                size="sm"
                className="h-8 rounded-xl text-xs font-extrabold px-4 bg-primary text-white"
                onClick={() => setShowDiagnosticsModal(false)}
              >
                Fechar
              </Button>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
