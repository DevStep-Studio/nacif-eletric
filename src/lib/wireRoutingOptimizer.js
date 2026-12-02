/**
 * wireRoutingOptimizer.js
 *
 * Motor de Otimização Inteligente e Alinhamento Global dos Cabos do Quadro Elétrico.
 * NACIF Solutions Eletric — Padrões CAD / NBR 5410 / NR-10
 *
 * Princípios Arquiteturais:
 * 1. Zero Travessia de Prateleiras/Trilhos DIN: cabos inter-trilhos contornam estritamente
 *    pelas canaletas verticais laterais (esquerda x∈[58,126] ou direita x∈[724,792]).
 * 2. Alocação Concêntrica em Feixes Paralelos (River/Bus Routing):
 *    curvas de 90° perfeitamente aninhadas em ambos os extremos, eliminando cruzamentos
 *    internos nos feixes (ex.: L1/L2/L3 na canaleta esquerda, Neutro na direita).
 * 3. Zero Sobreposição de Fios: mapa global de ocupação por intervalo (horizontal e vertical)
 *    + passo final de de-sobreposição colinear garantindo espaçamento uniforme e legível.
 * 4. Bandas Horizontais Separadas por Função: saídas para canaletas laterais, distribuição
 *    no mesmo corredor (Cascade Bending) e chegadas laterais ocupam faixas distintas acima
 *    dos títulos dos trilhos sempre que o espaço permite.
 * 5. Determinismo e Idempotência Estrita: IDs, bornes, cores e bitolas 100% preservados.
 */

import {
  ROUTING_GRID_SIZE,
  PORT_EXIT_OFFSET,
  OBSTACLE_PADDING,
  DEFAULT_CORNER_RADIUS,
  PANEL_DESIGN_WIDTH,
  DIN_RAIL_X,
  DIN_RAIL_WIDTH,
  getThreePhaseOutputLayout,
  getNeutralBusLayout,
  getGroundBusLayout,
  collectExcludedObstacleIdsForPin,
  resolvePinPosition,
  extractPanelObstacles,
  inferTerminalDirection,
  simplifyOrthogonalPoints,
  isOrthogonalPath,
  pathIntersectsObstacles,
  calculateOrthogonalRoute,
  snapToGrid,
  arePointsEqual,
  RouteOccupancyMap,
} from "./orthogonalRouter.js";

// Espaçamento visual padrão entre cabos paralelos no feixe (nítido, legível, padrão CAD)
export const DEFAULT_COMPACT_WIRE_SPACING = 10;
export const MIN_COMPACT_WIRE_SPACING = 6;
export const MAX_COMPACT_WIRE_SPACING = 14;

const PHASE_PRIORITY = {
  black: 1,
  red: 2,
  brown: 3,
  orange: 4,
  blue: 5,
  green: 6,
};

const getRailIndexForComponent = (rails = [], compId = "") => {
  if (!compId) return -1;
  for (let idx = 0; idx < rails.length; idx++) {
    if ((rails[idx].components || []).some((c) => c.id === compId || c.circuit_id === compId)) {
      return idx;
    }
  }
  return -1;
};

/**
 * Calcula os corredores horizontais e verticais livres disponíveis no quadro,
 * alinhados com a geometria real dos trilhos DIN (x=138..712) e canaletas laterais.
 */
export function identifyPanelCorridors(rails = [], infrastructure = [], panelHeight = 820) {
  const horizontalCorridors = [];
  const verticalCorridors = [];

  const threePhaseLayout = getThreePhaseOutputLayout(infrastructure);
  const neutralLayout = getNeutralBusLayout(infrastructure);
  const groundLayout = getGroundBusLayout(infrastructure, panelHeight);

  const topBarsBottomY = Math.min(
    108,
    Math.max(
      76,
      threePhaseLayout.hidden ? 76 : threePhaseLayout.y + threePhaseLayout.height,
      neutralLayout.hidden ? 76 : neutralLayout.y + neutralLayout.height
    )
  );

  // Corredor superior (entre bloco de entrada/barramento de neutro e o primeiro trilho)
  const firstRailY = rails.length > 0 ? 190 : 250;
  const topMinY = Math.max(90, Math.round(topBarsBottomY + 8));
  const topPreferredMaxY = Math.max(topMinY + 20, firstRailY - 76); // acima do badge "TRILHO DIN SUPERIOR" (117)
  const topMaxY = Math.max(topPreferredMaxY, firstRailY - 54); // acima do corpo dos disjuntores (145 - padding 8 = 137)
  const topDuct = {
    id: "corr_top",
    name: "Canaleta Superior",
    zone: 0,
    minY: topMinY,
    preferredMaxY: topPreferredMaxY,
    maxY: topMaxY,
    baseY: snapToGrid(Math.round((topMinY + topPreferredMaxY) / 2)),
    minX: 56,
    maxX: PANEL_DESIGN_WIDTH - 56,
  };
  horizontalCorridors.push(topDuct);

  // Corredores entre trilhos consecutivos (Inter-Rail Ducts)
  const interRailDucts = [];
  for (let r = 0; r < rails.length - 1; r++) {
    const railCurrentY = 190 + r * 240;
    const railNextY = 190 + (r + 1) * 240;
    const corridorTop = railCurrentY + 76; // abaixo do corpo inferior do trilho r (railCurrentY + 65 + padding 8 = +73)
    const corridorPreferredBottom = railNextY - 78; // acima do badge de título do trilho r+1 (railNextY - 73)
    const corridorBottom = railNextY - 54; // acima dos dispositivos do trilho r+1 (railNextY - 45 - padding 8 = -53)
    const midY = snapToGrid(Math.round((corridorTop + corridorPreferredBottom) / 2));

    const duct = {
      id: `corr_rail_${r}_${r + 1}`,
      name: `Canaleta Trilho ${r + 1}-${r + 2}`,
      zone: r + 1,
      railIndexAbove: r,
      railIndexBelow: r + 1,
      minY: corridorTop,
      preferredMaxY: corridorPreferredBottom,
      maxY: corridorBottom,
      baseY: midY,
      minX: 56,
      maxX: PANEL_DESIGN_WIDTH - 56,
    };
    interRailDucts.push(duct);
    horizontalCorridors.push(duct);
  }

  // Corredor inferior (abaixo do último trilho, acima do barramento de terra)
  const lastRailY = rails.length > 0 ? 190 + (rails.length - 1) * 240 : 190;
  const bottomCorridorTop = lastRailY + 76;
  const bottomPreferredMax = Math.max(bottomCorridorTop + 36, Math.round(groundLayout.y - 16));
  const bottomCorridorBottom = Math.max(bottomPreferredMax, panelHeight - 62);
  const bottomBaseY = snapToGrid(Math.round((bottomCorridorTop + bottomPreferredMax) / 2));
  const bottomDuct = {
    id: "corr_bottom",
    name: "Canaleta Inferior",
    zone: rails.length,
    minY: bottomCorridorTop,
    preferredMaxY: bottomPreferredMax,
    maxY: bottomCorridorBottom,
    baseY: bottomBaseY,
    minX: 56,
    maxX: PANEL_DESIGN_WIDTH - 56,
  };
  horizontalCorridors.push(bottomDuct);

  // Canaleta vertical esquerda (livre entre canaleta preta x=48 e trilho DIN x=138)
  const leftMinX = 58;
  const leftMaxX = DIN_RAIL_X - 12; // 126
  const leftDuct = {
    id: "corr_vert_left",
    name: "Canaleta Vertical Esquerda",
    side: "left",
    minX: leftMinX,
    maxX: leftMaxX,
    baseX: 84,
    minY: 70,
    maxY: panelHeight - 50,
  };
  verticalCorridors.push(leftDuct);

  // Canaleta vertical direita (livre entre trilho DIN x=712 e canaleta preta x=802)
  const rightMinX = DIN_RAIL_X + DIN_RAIL_WIDTH + 12; // 724
  const rightMaxX = PANEL_DESIGN_WIDTH - 58; // 792
  const rightDuct = {
    id: "corr_vert_right",
    name: "Canaleta Vertical Direita",
    side: "right",
    minX: rightMinX,
    maxX: rightMaxX,
    baseX: 752,
    minY: 70,
    maxY: panelHeight - 50,
  };
  verticalCorridors.push(rightDuct);

  return {
    horizontalCorridors,
    verticalCorridors,
    topDuct,
    interRailDucts,
    bottomDuct,
    leftDuct,
    rightDuct,
  };
}

/**
 * Determina o corredor horizontal (zona vertical entre trilhos DIN) de um pino.
 */
export function getDuctForPin(pinId, point, rails = [], corridors = {}, panelHeight = 820) {
  const pin = String(pinId || "").toLowerCase();
  const { topDuct, interRailDucts = [], bottomDuct, horizontalCorridors = [] } = corridors;

  if (pin.startsWith("terminal_left_top:") || pin.startsWith("busbar_neutral:")) {
    return topDuct;
  }
  if (pin.startsWith("busbar_ground:")) {
    return bottomDuct;
  }
  if (pin.startsWith("load_out:")) {
    const parts = String(pinId || "").split(":");
    const compId = parts[1];
    const poleToken = String(parts[2] || "").toLowerCase();
    if (poleToken === "ground") {
      // Escolhe a canaleta horizontal mais próxima da cota Y da saída de terra
      const containing = horizontalCorridors.find((c) => point && point.y >= c.minY - 24 && point.y <= c.maxY + 24);
      return containing || bottomDuct;
    }
    const railIdx = getRailIndexForComponent(rails, compId);
    if (railIdx >= 0) {
      if (railIdx >= rails.length - 1) return bottomDuct;
      return interRailDucts[railIdx] || bottomDuct;
    }
    return bottomDuct;
  }
  if (pin.startsWith("feed_in:")) {
    const compId = String(pinId || "").split(":")[1];
    const railIdx = Math.max(0, getRailIndexForComponent(rails, compId));
    if (railIdx === 0) return topDuct;
    return interRailDucts[railIdx - 1] || topDuct;
  }
  if (pin.startsWith("comp:")) {
    const parts = String(pinId || "").split(":");
    const compId = parts[1];
    const term = String(parts[2] || "").toLowerCase();
    const railIdx = getRailIndexForComponent(rails, compId);
    if (railIdx >= 0) {
      if (term === "top") {
        if (railIdx === 0) return topDuct;
        return interRailDucts[railIdx - 1] || topDuct;
      }
      if (railIdx >= rails.length - 1) return bottomDuct;
      return interRailDucts[railIdx] || bottomDuct;
    }
  }

  // Fallback pela cota Y real em relação aos trilhos DIN
  if (point && Number.isFinite(point.y)) {
    for (let r = 0; r < rails.length; r++) {
      const railY = 190 + r * 240;
      if (point.y < railY) {
        return r === 0 ? topDuct : (interRailDucts[r - 1] || topDuct);
      }
    }
    return bottomDuct;
  }

  return topDuct;
}

/**
 * Extrai o ID do componente a partir de uma string de pino (ex: "comp:gen_brk:top:0" -> "gen_brk").
 */
export function extractComponentIdFromPin(pinId) {
  if (!pinId || typeof pinId !== "string") return null;
  if (pinId.startsWith("comp:") || pinId.startsWith("load_out:") || pinId.startsWith("feed_in:")) {
    const parts = pinId.split(":");
    return parts[1] || null;
  }
  return null;
}

/**
 * Valida estritamente se o caminho respeita os sentidos físicos de saída e entrada dos terminais.
 */
export function obeysTerminalDirections(path, srcDir, dstDir) {
  if (!Array.isArray(path) || path.length < 2) return false;
  const p0 = path[0];
  const p1 = path[1];

  if (srcDir === "UP") {
    if (Math.abs(p1.x - p0.x) > 0.5) return false;
    if (p1.y >= p0.y - 0.5) return false;
  } else if (srcDir === "DOWN") {
    if (Math.abs(p1.x - p0.x) > 0.5) return false;
    if (p1.y <= p0.y + 0.5) return false;
  } else if (srcDir === "LEFT") {
    if (Math.abs(p1.y - p0.y) > 0.5) return false;
    if (p1.x >= p0.x - 0.5) return false;
  } else if (srcDir === "RIGHT") {
    if (Math.abs(p1.y - p0.y) > 0.5) return false;
    if (p1.x <= p0.x + 0.5) return false;
  }

  const last = path.length - 1;
  const pPenultimate = path[last - 1];
  const pLast = path[last];

  if (dstDir === "UP") {
    if (Math.abs(pPenultimate.x - pLast.x) > 0.5) return false;
    if (pPenultimate.y >= pLast.y - 0.5) return false;
  } else if (dstDir === "DOWN") {
    if (Math.abs(pPenultimate.x - pLast.x) > 0.5) return false;
    if (pPenultimate.y <= pLast.y + 0.5) return false;
  } else if (dstDir === "LEFT") {
    if (Math.abs(pPenultimate.y - pLast.y) > 0.5) return false;
    if (pPenultimate.x >= pLast.x - 0.5) return false;
  } else if (dstDir === "RIGHT") {
    if (Math.abs(pPenultimate.y - pLast.y) > 0.5) return false;
    if (pPenultimate.x <= pLast.x + 0.5) return false;
  }

  return true;
}

/**
 * Elimina degraus, zigue-zagues e desvios desnecessários de uma rota ortogonal.
 * Preserva o alinhamento de entrada e saída de terminais elétricos e evita sobreposição
 * com outras rotas já alocadas quando `occupancyMap` é informado.
 */
export function removeRedundantOrthogonalBends(
  points = [],
  obstacles = [],
  padding = OBSTACLE_PADDING,
  excludedIds = new Set(),
  terminalDirs = {},
  occupancyMap = null,
  wireId = null
) {
  if (!Array.isArray(points) || points.length <= 4) return points;
  const { srcDir, dstDir } = terminalDirs;

  const isFreeOfOverlap = (candidatePath) => {
    if (!occupancyMap) return true;
    return occupancyMap.getRoutePenalty(candidatePath, wireId) === 0;
  };

  let current = simplifyOrthogonalPoints(points);
  let changed = true;
  let passes = 0;

  while (changed && passes < 4) {
    passes++;
    changed = false;
    const next = [...current];

    for (let i = 0; i < next.length - 3; i++) {
      const p0 = next[i];
      const p2 = next[i + 2];
      const p3 = next[i + 3];

      const candidateL1 = [p0, { x: p0.x, y: p3.y }, p3];
      const testPath1 = simplifyOrthogonalPoints([...next.slice(0, i), ...candidateL1, ...next.slice(i + 4)]);
      if (
        isOrthogonalPath(candidateL1) &&
        obeysTerminalDirections(testPath1, srcDir, dstDir) &&
        !pathIntersectsObstacles(candidateL1, obstacles, padding, excludedIds) &&
        isFreeOfOverlap(testPath1)
      ) {
        next.splice(i + 1, 2, { x: p0.x, y: p3.y });
        changed = true;
        break;
      }

      const candidateL2 = [p0, { x: p3.x, y: p0.y }, p3];
      const testPath2 = simplifyOrthogonalPoints([...next.slice(0, i), ...candidateL2, ...next.slice(i + 4)]);
      if (
        isOrthogonalPath(candidateL2) &&
        obeysTerminalDirections(testPath2, srcDir, dstDir) &&
        !pathIntersectsObstacles(candidateL2, obstacles, padding, excludedIds) &&
        isFreeOfOverlap(testPath2)
      ) {
        next.splice(i + 1, 2, { x: p3.x, y: p0.y });
        changed = true;
        break;
      }

      if (i < next.length - 4) {
        const p4 = next[i + 4];
        const candidateZ = [p0, { x: p0.x, y: p2.y }, { x: p4.x, y: p2.y }, p4];
        const testPathZ = simplifyOrthogonalPoints([...next.slice(0, i), ...candidateZ, ...next.slice(i + 5)]);
        if (
          isOrthogonalPath(candidateZ) &&
          obeysTerminalDirections(testPathZ, srcDir, dstDir) &&
          !pathIntersectsObstacles(candidateZ, obstacles, padding, excludedIds) &&
          isFreeOfOverlap(testPathZ)
        ) {
          next.splice(i + 1, 3, { x: p0.x, y: p2.y }, { x: p4.x, y: p2.y });
          changed = true;
          break;
        }
      }
    }

    current = simplifyOrthogonalPoints(next);
  }

  return current;
}

/**
 * Intervalo horizontal livre de colisões dentro de uma canaleta horizontal.
 * Garante espaçamento mínimo `spacing` entre quaisquer segmentos sobrepostos em X.
 */
class CorridorIntervalAllocator {
  constructor(duct, baseSpacing) {
    this.duct = duct;
    this.baseSpacing = baseSpacing;
    this.segments = []; // { y, minX, maxX, wireId, band }
  }

  hasConflict(y, minX, maxX, spacing, excludeWireId = null) {
    const yRound = Math.round(y);
    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i];
      if (excludeWireId && seg.wireId === excludeWireId) continue;
      if (Math.abs(seg.y - yRound) < spacing - 0.5) {
        const overlapMin = Math.max(seg.minX, minX);
        const overlapMax = Math.min(seg.maxX, maxX);
        if (overlapMax - overlapMin > 2) return true;
      }
    }
    return false;
  }

  maxOccupiedYForRange(minX, maxX, maxBand = Infinity, margin = 0) {
    let maxY = -Infinity;
    const loX = minX - margin;
    const hiX = maxX + margin;
    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i];
      if (seg.band > maxBand) continue;
      const overlapMin = Math.max(seg.minX, loX);
      const overlapMax = Math.min(seg.maxX, hiX);
      if (overlapMax - overlapMin > 2) {
        if (seg.y > maxY) maxY = seg.y;
      }
    }
    return maxY;
  }

  allocate(preferredStartY, minX, maxX, wireId, band, step, minAllowedY, maxAllowedY, { strictForward = false } = {}) {
    const lo = Math.round(minAllowedY);
    const hi = Math.round(maxAllowedY);
    const hardMax = Math.round(this.duct.maxY);
    const start = Math.max(lo, Math.min(hardMax, Math.round(preferredStartY)));

    // 1. Varredura descendente a partir de start até hi (mantém ordem concêntrica estrita)
    for (let y = start; y <= hi; y += step) {
      if (!this.hasConflict(y, minX, maxX, step, wireId)) {
        this.segments.push({ y, minX, maxX, wireId, band });
        return y;
      }
    }

    // 2. Varredura mais fina (step reduzido até MIN_COMPACT_WIRE_SPACING) dentro de [start, hi]
    const fineStep = Math.max(MIN_COMPACT_WIRE_SPACING, Math.floor(step * 0.75));
    for (let y = start; y <= hi; y += fineStep) {
      if (!this.hasConflict(y, minX, maxX, fineStep, wireId)) {
        this.segments.push({ y, minX, maxX, wireId, band });
        return y;
      }
    }

    // 3. Expande de hi até o limite físico da canaleta (duct.maxY) preservando monotonicidade
    for (let y = Math.max(start, hi + fineStep); y <= hardMax; y += fineStep) {
      if (!this.hasConflict(y, minX, maxX, fineStep, wireId)) {
        this.segments.push({ y, minX, maxX, wireId, band });
        return y;
      }
    }

    // 4. Se permitido (não-concêntrico), procura ascendente em [lo, start)
    if (!strictForward) {
      for (let y = start - fineStep; y >= lo; y -= fineStep) {
        if (!this.hasConflict(y, minX, maxX, fineStep, wireId)) {
          this.segments.push({ y, minX, maxX, wireId, band });
          return y;
        }
      }
    }

    // 5. Fallback determinístico absoluto sem sobrepor exatamente a mesma linha
    const scanLo = strictForward ? start : lo;
    for (let y = scanLo; y <= hardMax; y += MIN_COMPACT_WIRE_SPACING) {
      if (!this.hasConflict(y, minX, maxX, MIN_COMPACT_WIRE_SPACING, wireId)) {
        this.segments.push({ y, minX, maxX, wireId, band });
        return y;
      }
    }

    this.segments.push({ y: start, minX, maxX, wireId, band });
    return start;
  }
}

/**
 * Decide se um cabo inter-dutos deve navegar pela canaleta vertical esquerda ou direita.
 */
function chooseVerticalSideForInterDuctWire(meta, leftDuct, rightDuct) {
  const src = String(meta.wire.source || "");
  const dst = String(meta.wire.target || "");

  // 1. PE principal (entrada -> barramento terra): sempre canaleta esquerda
  if (
    src === "terminal_left_top:0" ||
    dst === "terminal_left_top:0" ||
    src.includes("backbone_ground") ||
    dst.includes("backbone_ground")
  ) {
    return "left";
  }

  // 2. Saída de carga de aterramento (x=710 na direita): sempre canaleta direita
  if (src.endsWith(":ground") || dst.endsWith(":ground")) {
    return "right";
  }

  // 3. Alimentadores principais vindos do bloco de entrada topo-esquerdo (L1, L2, L3, N):
  // agrupados de forma concêntrica na canaleta esquerda (como no modelo de referência)
  if (src.startsWith("terminal_left_top:") || dst.startsWith("terminal_left_top:")) {
    const otherX = src.startsWith("terminal_left_top:") ? meta.p2.x : meta.p1.x;
    if (otherX <= 620) return "left";
  }

  // 4. Barramento de Neutro (topo-direito): forte afinidade pela canaleta direita
  // para separar o barramento de neutro do feixe de fases da esquerda
  const touchesNeutralBus = src.startsWith("busbar_neutral:") || dst.startsWith("busbar_neutral:");
  const leftCost = Math.abs(meta.p1.x - leftDuct.baseX) + Math.abs(meta.p2.x - leftDuct.baseX);
  const rightCost = Math.abs(rightDuct.baseX - meta.p1.x) + Math.abs(rightDuct.baseX - meta.p2.x);

  if (touchesNeutralBus) {
    return rightCost <= leftCost + 140 ? "right" : "left";
  }

  // 5. Demais cabos (DPS, inter-trilhos, terra): lado com menor trajeto horizontal
  return leftCost <= rightCost ? "left" : "right";
}

/**
 * Calcula passo vertical adaptativo dentro de uma canaleta lateral para evitar que
 * múltiplos cabos se empilhem no limite da canaleta.
 */
function assignVerticalTracksForSide(sideWires = [], vertDuct, baseStep) {
  if (!sideWires.length) return;
  const isLeft = vertDuct.side === "left";

  // Calcula metadados topológicos de cada cabo para ordenação sem cruzamento
  sideWires.forEach((meta) => {
    const srcZone = meta.srcDuct?.zone ?? 0;
    const dstZone = meta.dstDuct?.zone ?? 0;
    meta.minZone = Math.min(srcZone, dstZone);
    meta.maxZone = Math.max(srcZone, dstZone);
    const srcIsTop = srcZone <= dstZone;
    meta.topEndX = srcIsTop ? meta.p1.x : meta.p2.x;
    meta.bottomEndX = srcIsTop ? meta.p2.x : meta.p1.x;
    meta.isPeMain =
      meta.wire.source === "terminal_left_top:0" ||
      meta.wire.target === "terminal_left_top:0" ||
      String(meta.wire.source || "").includes("backbone_ground") ||
      String(meta.wire.id || "").includes("ground-main");
  });

  // Ordena do cabo MAIS EXTERNO (outerRank = 0) para o MAIS INTERNO (outerRank = N - 1):
  // - Canaleta esquerda: outerRank 0 = menor X (mais à esquerda), N-1 = maior X (mais próximo do trilho)
  // - Canaleta direita:  outerRank 0 = maior X (mais à direita),  N-1 = menor X (mais próximo do trilho)
  // Regra planar:
  // 1) PE principal sempre na faixa mais externa da esquerda.
  // 2) Cabos que começam em zonas mais altas (minZone menor) ficam mais externos para que
  //    cabos de zonas inferiores entrem pelo lado interno sem cruzar.
  // 3) Entre cabos da mesma zona inicial, os que vão mais fundo (maxZone maior) ficam mais externos
  //    para que os mais curtos saiam antes pelo lado interno sem cruzar.
  // 4) Dentro do mesmo feixe (mesmo minZone/maxZone), ordena por topEndX (ASC na esquerda, DESC na direita)
  //    para produzir curvas concêntricas perfeitas sem nenhum cruzamento!
  sideWires.sort((a, b) => {
    if (isLeft) {
      if (a.isPeMain && !b.isPeMain) return -1;
      if (!a.isPeMain && b.isPeMain) return 1;
    }
    if (a.minZone !== b.minZone) return a.minZone - b.minZone;
    if (a.maxZone !== b.maxZone) return b.maxZone - a.maxZone;
    if (Math.abs(a.topEndX - b.topEndX) > 3) {
      return isLeft ? a.topEndX - b.topEndX : b.topEndX - a.topEndX;
    }
    if (Math.abs(a.bottomEndX - b.bottomEndX) > 3) {
      return isLeft ? a.bottomEndX - b.bottomEndX : b.bottomEndX - a.bottomEndX;
    }
    const pA = PHASE_PRIORITY[a.color] || 9;
    const pB = PHASE_PRIORITY[b.color] || 9;
    if (pA !== pB) return pA - pB;
    return a.index - b.index;
  });

  const count = sideWires.length;
  const availableWidth = Math.max(24, vertDuct.maxX - vertDuct.minX);
  const vStep = count <= 1
    ? baseStep
    : Math.max(MIN_COMPACT_WIRE_SPACING, Math.min(baseStep, Math.floor(availableWidth / (count - 1))));

  if (isLeft) {
    // Feixe esquerdo alinhado limpo com folga da canaleta preta (x=48) e do trilho DIN (x=138)
    const span = (count - 1) * vStep;
    const startX = Math.max(vertDuct.minX + 4, Math.min(72, Math.round(vertDuct.maxX - span - 14)));
    sideWires.forEach((meta, outerRank) => {
      meta.vertOuterRank = outerRank;
      meta.vertTotalTracks = count;
      meta.vertTrackX = Math.min(vertDuct.maxX, Math.round(startX + outerRank * vStep));
    });
  } else {
    // Feixe direito espelhado: mais interno abraça ~740 (folga do trilho 712) e externos vão para a direita
    const span = (count - 1) * vStep;
    const innerStartX = Math.max(vertDuct.minX + 8, Math.min(744, Math.round(vertDuct.maxX - span - 8)));
    sideWires.forEach((meta, outerRank) => {
      meta.vertOuterRank = outerRank;
      meta.vertTotalTracks = count;
      const innerRank = count - 1 - outerRank;
      meta.vertTrackX = Math.min(vertDuct.maxX, Math.round(innerStartX + innerRank * vStep));
    });
  }
}

/**
 * Classifica um cabo no mesmo corredor horizontal para ordenação Cascade Bending sem cruzamentos.
 */
function sortSameDuctWiresPlanar(groupWires = [], ductId = "") {
  return [...groupWires].sort((a, b) => {
    const aIsDown = a.p2.y >= a.p1.y;
    const bIsDown = b.p2.y >= b.p1.y;
    const aSrcX = aIsDown ? a.p1.x : a.p2.x;
    const aDstX = aIsDown ? a.p2.x : a.p1.x;
    const bSrcX = bIsDown ? b.p1.x : b.p2.x;
    const bDstX = bIsDown ? b.p2.x : b.p1.x;

    const aGoingRight = aDstX >= aSrcX;
    const bGoingRight = bDstX >= bSrcX;

    // Agrupa primeiro por sentido horizontal (indo à direita vs indo à esquerda)
    if (aGoingRight !== bGoingRight) {
      return aGoingRight ? -1 : 1;
    }

    // Regra matemática de Cascade Bending (0 cruzamentos dentro do feixe):
    // - Indo à direita: maior X superior vira mais alto (menor Y), menor X superior desce mais (maior Y)
    // - Indo à esquerda: menor X superior vira mais alto (menor Y), maior X superior desce mais (maior Y)
    if (Math.abs(aSrcX - bSrcX) > 3) {
      return aGoingRight ? bSrcX - aSrcX : aSrcX - bSrcX;
    }

    if (ductId === "corr_bottom" && Math.abs(aDstX - bDstX) > 3) {
      return aGoingRight ? aDstX - bDstX : bDstX - aDstX;
    }

    if (Math.abs(aDstX - bDstX) > 3) {
      return aGoingRight ? bDstX - aDstX : aDstX - bDstX;
    }

    const pA = PHASE_PRIORITY[a.color] || 9;
    const pB = PHASE_PRIORITY[b.color] || 9;
    if (pA !== pB) return pA - pB;
    return a.index - b.index;
  });
}

/**
 * Tenta construir rota limpa no mesmo corredor horizontal respeitando direções dos bornes.
 */
function buildSameDuctPath(meta, laneY, obstacles, obstaclePadding) {
  // Caso especial: saída horizontal (ex.: load_out:*:ground com dstDir === "LEFT")
  if (meta.dstDir === "LEFT" || meta.dstDir === "RIGHT") {
    const turnX = meta.dstDir === "LEFT"
      ? Math.min(meta.p1.x, meta.p2.x - 16)
      : Math.max(meta.p1.x, meta.p2.x + 16);
    const directL = simplifyOrthogonalPoints([
      meta.p1,
      { x: meta.p1.x, y: meta.p2.y },
      meta.p2,
    ]);
    if (
      isOrthogonalPath(directL) &&
      obeysTerminalDirections(directL, meta.srcDir, meta.dstDir) &&
      !pathIntersectsObstacles(directL, obstacles, obstaclePadding, meta.excludedIds)
    ) {
      return directL;
    }
    const stepped = simplifyOrthogonalPoints([
      meta.p1,
      { x: meta.p1.x, y: laneY },
      { x: turnX, y: laneY },
      { x: turnX, y: meta.p2.y },
      meta.p2,
    ]);
    if (
      isOrthogonalPath(stepped) &&
      obeysTerminalDirections(stepped, meta.srcDir, meta.dstDir) &&
      !pathIntersectsObstacles(stepped, obstacles, obstaclePadding, meta.excludedIds)
    ) {
      return stepped;
    }
    return null;
  }

  const candidate = simplifyOrthogonalPoints([
    meta.p1,
    { x: meta.p1.x, y: laneY },
    { x: meta.p2.x, y: laneY },
    meta.p2,
  ]);
  if (
    isOrthogonalPath(candidate) &&
    obeysTerminalDirections(candidate, meta.srcDir, meta.dstDir) &&
    !pathIntersectsObstacles(candidate, obstacles, obstaclePadding, meta.excludedIds)
  ) {
    return candidate;
  }
  return null;
}

/**
 * Pós-processamento global de de-sobreposição colinear:
 * verifica todos os segmentos horizontais e verticais internos entre cabos distintos e
 * desloca automaticamente qualquer segmento que ainda esteja sobreposto (ex.: rotas fallback).
 */
function deOverlapWireRoutes(routesByWireIdx, wireMetaByIdx, obstacles, obstaclePadding, step) {
  // Qualquer espaçamento >= MIN_COMPACT_WIRE_SPACING (6px) já é estritamente livre de sobreposição
  const minClearance = MIN_COMPACT_WIRE_SPACING;
  const verifiedOcc = new RouteOccupancyMap({ spacing: minClearance });

  const canUsePath = (pts, meta) => (
    Array.isArray(pts) &&
    pts.length >= 2 &&
    isOrthogonalPath(pts) &&
    arePointsEqual(pts[0], meta.p1, 2) &&
    arePointsEqual(pts[pts.length - 1], meta.p2, 2) &&
    obeysTerminalDirections(pts, meta.srcDir, meta.dstDir) &&
    !pathIntersectsObstacles(pts, obstacles, obstaclePadding, meta.excludedIds)
  );

  for (let wireIdx = 0; wireIdx < routesByWireIdx.length; wireIdx++) {
    const pts = routesByWireIdx[wireIdx];
    const meta = wireMetaByIdx.get(wireIdx);
    if (!pts || !meta || !meta.isRoutable) continue;

    let current = simplifyOrthogonalPoints(pts);
    const wireId = meta.wire.id;

    // 1. Checa segmentos horizontais internos (onde i >= 1 e i <= current.length - 2)
    for (let i = 1; i < current.length - 1; i++) {
      const pA = current[i - 1];
      const pB = current[i];
      if (Math.abs(pA.y - pB.y) > 1) continue;
      // Só move se pA e pB não forem terminais fixos (i > 1 e i < current.length - 1)
      if (i === 1 && Math.abs(current[0].y - pA.y) <= 1 && Math.abs(current[0].x - pA.x) <= 1) continue;
      if (i === current.length - 1) continue;

      const minX = Math.min(pA.x, pB.x);
      const maxX = Math.max(pA.x, pB.x);
      if (!verifiedOcc.isHorizontalOccupied(pA.y, minX, maxX, wireId)) continue;

      for (let attempt = 1; attempt <= 12; attempt++) {
        let resolved = false;
        for (const dir of [1, -1]) {
          const candY = Math.round(pA.y + attempt * step * dir);
          if (candY < 90) continue;
          if (verifiedOcc.isHorizontalOccupied(candY, minX, maxX, wireId)) continue;
          const shifted = current.map((pt, idx) =>
            idx === i - 1 || idx === i ? { x: pt.x, y: candY } : pt
          );
          const cleaned = simplifyOrthogonalPoints(shifted);
          if (canUsePath(cleaned, meta) && verifiedOcc.getRoutePenalty(cleaned, wireId) === 0) {
            current = cleaned;
            resolved = true;
            break;
          }
        }
        if (resolved) break;
      }
    }

    // 2. Checa segmentos verticais internos (i > 1 e i < current.length - 1)
    for (let i = 2; i < current.length - 1; i++) {
      const pA = current[i - 1];
      const pB = current[i];
      if (Math.abs(pA.x - pB.x) > 1) continue;

      const minY = Math.min(pA.y, pB.y);
      const maxY = Math.max(pA.y, pB.y);
      if (!verifiedOcc.isVerticalOccupied(pA.x, minY, maxY, wireId)) continue;

      for (let attempt = 1; attempt <= 12; attempt++) {
        let resolved = false;
        for (const dir of [1, -1]) {
          const candX = Math.round(pA.x + attempt * step * dir);
          if (candX < 54 || candX > PANEL_DESIGN_WIDTH - 54) continue;
          if (verifiedOcc.isVerticalOccupied(candX, minY, maxY, wireId)) continue;
          const shifted = current.map((pt, idx) =>
            idx === i - 1 || idx === i ? { x: candX, y: pt.y } : pt
          );
          const cleaned = simplifyOrthogonalPoints(shifted);
          if (canUsePath(cleaned, meta) && verifiedOcc.getRoutePenalty(cleaned, wireId) === 0) {
            current = cleaned;
            resolved = true;
            break;
          }
        }
        if (resolved) break;
      }
    }

    routesByWireIdx[wireIdx] = current;
    verifiedOcc.registerRoute(current, wireId);
  }
}

/**
 * Algoritmo Principal de Otimização e Alinhamento Global dos Cabos do Quadro
 * Padrão CAD / NBR 5410 — Roteamento Concêntrico em Canaletas Laterais + Cascade Bending
 *
 * @param {Object} params
 * @param {Array} params.wires - Lista de cabos atuais do quadro
 * @param {Array} params.rails - Trilhos DIN e componentes montados
 * @param {Array} params.infrastructure - Barramentos e infraestrutura do quadro
 * @param {number} params.panelHeight - Altura total útil do quadro em pixels
 * @param {Object} params.options - Opções adicionais de ajuste fino
 * @returns {Object} { optimizedWires, stats }
 */
export function optimizePanelWiring({
  wires = [],
  rails = [],
  infrastructure = [],
  panelHeight = 820,
  options = {},
} = {}) {
  if (!Array.isArray(wires) || wires.length === 0) {
    return {
      optimizedWires: wires || [],
      stats: { totalWires: 0, optimizedCount: 0, bendsReduced: 0, lengthSaved: 0 },
    };
  }

  const minWireSpacing = Math.max(
    MIN_COMPACT_WIRE_SPACING,
    Math.min(MAX_COMPACT_WIRE_SPACING, Number(options.minWireSpacing) || DEFAULT_COMPACT_WIRE_SPACING)
  );
  const obstaclePadding = Math.max(4, Math.min(10, Number(options.obstaclePadding) || 8));
  const portExitOffset = Math.max(14, Number(options.portExitOffset) || PORT_EXIT_OFFSET);
  const step = Math.max(MIN_COMPACT_WIRE_SPACING, Math.min(12, Math.round(minWireSpacing)));

  // 1. Extração da geometria real e obstáculos sólidos (incluindo prateleiras DIN)
  const obstacles = extractPanelObstacles(rails, infrastructure, options);
  const corridors = identifyPanelCorridors(rails, infrastructure, panelHeight);
  const { horizontalCorridors, topDuct, bottomDuct, leftDuct, rightDuct } = corridors;
  const batchOccupancy = new RouteOccupancyMap({ spacing: step });

  const ductAllocators = new Map();
  horizontalCorridors.forEach((duct) => {
    ductAllocators.set(duct.id, new CorridorIntervalAllocator(duct, step));
  });

  // 2. Mapeamento de descritores de cada cabo (sem mutar o array de entrada)
  const wireMetaList = [];
  const wireMetaByIdx = new Map();

  wires.forEach((rawWire, index) => {
    if (!rawWire || rawWire.deleted) {
      const entry = { wire: rawWire, index, isRoutable: false };
      wireMetaList.push(entry);
      wireMetaByIdx.set(index, entry);
      return;
    }

    const wire = { ...rawWire };

    // Correção automática de condutor de fase indevidamente conectado no barramento de neutro
    const isNeutral = wire.color === "blue" || wire.conductorType === "neutral";
    const srcIsBusbarN = String(wire.source || "").startsWith("busbar_neutral:");
    const tgtIsBusbarN = String(wire.target || "").startsWith("busbar_neutral:");
    if (!isNeutral && (srcIsBusbarN || tgtIsBusbarN)) {
      const otherPin = srcIsBusbarN ? wire.target : wire.source;
      const poleMatch = String(otherPin).match(/:(?:top|bottom):(\d+)/);
      const poleIdx = poleMatch ? parseInt(poleMatch[1], 10) : 0;
      const phaseNum = (poleIdx % 3) + 1;
      const correctedSource = `terminal_left_top:${phaseNum}`;
      if (srcIsBusbarN) wire.source = correctedSource;
      if (tgtIsBusbarN) wire.target = correctedSource;
      wire.conductorType = "phase";
      if (!wire.color || wire.color === "blue") {
        wire.color = phaseNum === 1 ? "black" : phaseNum === 2 ? "red" : "brown";
      }
    }

    const p1 = resolvePinPosition(wire.source, rails, panelHeight, infrastructure);
    const p2 = resolvePinPosition(wire.target, rails, panelHeight, infrastructure);

    if (
      !p1 ||
      !p2 ||
      !Number.isFinite(p1.x) ||
      !Number.isFinite(p1.y) ||
      !Number.isFinite(p2.x) ||
      !Number.isFinite(p2.y)
    ) {
      const entry = { wire, index, isRoutable: false };
      wireMetaList.push(entry);
      wireMetaByIdx.set(index, entry);
      return;
    }

    const srcDir = inferTerminalDirection(wire.source, p1, rails, panelHeight);
    const dstDir = inferTerminalDirection(wire.target, p2, rails, panelHeight);

    const srcCompId = wire.sourceComponentId || extractComponentIdFromPin(wire.source);
    const dstCompId = wire.targetComponentId || extractComponentIdFromPin(wire.target);

    const excludedIds = new Set();
    if (srcCompId) excludedIds.add(String(srcCompId));
    if (dstCompId) excludedIds.add(String(dstCompId));
    collectExcludedObstacleIdsForPin(wire.source, excludedIds);
    collectExcludedObstacleIdsForPin(wire.target, excludedIds);

    const srcDuct = getDuctForPin(wire.source, p1, rails, corridors, panelHeight);
    const dstDuct = getDuctForPin(wire.target, p2, rails, corridors, panelHeight);

    const color = wire.color || "black";
    const conductorType =
      wire.conductorType || (color === "blue" ? "neutral" : color === "green" ? "ground" : "phase");

    const entry = {
      wire,
      index,
      isRoutable: true,
      p1: { x: Math.round(p1.x), y: Math.round(p1.y) },
      p2: { x: Math.round(p2.x), y: Math.round(p2.y) },
      srcDir,
      dstDir,
      srcCompId,
      dstCompId,
      srcDuct,
      dstDuct,
      color,
      gauge: wire.gauge || "2.5mm²",
      conductorType,
      excludedIds,
    };
    wireMetaList.push(entry);
    wireMetaByIdx.set(index, entry);
  });

  // 3. Classificação estrita de cabos:
  // - Diretos colineares (somente se estiverem no MESMO corredor e sem cruzar trilho DIN/obstáculo!)
  // - Mesmo corredor horizontal (sameDuctGroups)
  // - Inter-corredores / Inter-trilhos (interDuctWires -> canaleta vertical esquerda ou direita)
  const directCollinearWires = [];
  const sameDuctGroups = new Map();
  const interDuctWires = [];

  wireMetaList.forEach((meta) => {
    if (!meta.isRoutable) return;

    const sameDuct = Boolean(meta.srcDuct?.id && meta.dstDuct?.id && meta.srcDuct.id === meta.dstDuct.id);
    const isXCollinear = Math.abs(meta.p1.x - meta.p2.x) <= 3;
    const isDirectFacing = meta.p1.y < meta.p2.y
      ? meta.srcDir === "DOWN" && (meta.dstDir === "UP" || String(meta.wire.target || "").startsWith("load_out:"))
      : meta.srcDir === "UP" && (meta.dstDir === "DOWN" || String(meta.wire.source || "").startsWith("load_out:"));

    if (sameDuct && isXCollinear && isDirectFacing) {
      const candidateDirect = simplifyOrthogonalPoints([
        meta.p1,
        { x: meta.p1.x, y: meta.p2.y },
        meta.p2,
      ]);
      if (
        isOrthogonalPath(candidateDirect) &&
        !pathIntersectsObstacles(candidateDirect, obstacles, obstaclePadding, meta.excludedIds)
      ) {
        meta.directPath = candidateDirect;
        directCollinearWires.push(meta);
        return;
      }
    }

    if (sameDuct) {
      if (!sameDuctGroups.has(meta.srcDuct.id)) {
        sameDuctGroups.set(meta.srcDuct.id, []);
      }
      sameDuctGroups.get(meta.srcDuct.id).push(meta);
      meta.assignedCorridor = meta.srcDuct;
      return;
    }

    interDuctWires.push(meta);
  });

  // 4. Atribuição de lado (canaleta esquerda vs direita) e faixas verticais concêntricas
  const leftDuctWires = [];
  const rightDuctWires = [];

  interDuctWires.forEach((meta) => {
    const side = chooseVerticalSideForInterDuctWire(meta, leftDuct, rightDuct);
    if (side === "left") {
      meta.assignedVertDuct = leftDuct;
      leftDuctWires.push(meta);
    } else {
      meta.assignedVertDuct = rightDuct;
      rightDuctWires.push(meta);
    }
  });

  assignVerticalTracksForSide(leftDuctWires, leftDuct, step);
  assignVerticalTracksForSide(rightDuctWires, rightDuct, step);

  // 5. Alocação Unificada e em Bandas para CADA Canaleta Horizontal
  // Ordem de bandas de cima (minY) para baixo (preferredMaxY / maxY):
  //   Band 0: Extremidades inter-dutos conectadas a pinos na BORDA SUPERIOR do corredor (pinY < duct.minY, ex.: bloco de entrada, barramento neutro ou bornes inferiores do trilho acima)
  //           -> Separa primeiro saídas que descem (otherZone > duct.zone: outerRank ASC) e saídas que sobem (otherZone < duct.zone: outerRank DESC)
  //   Band 1: Cabos do MESMO corredor horizontal (ex.: IDR GERAL -> disjuntores 2..5, ou Entrada -> DJ Geral)
  //           -> Ordenação Cascade Bending sem cruzamentos
  //   Band 2: Extremidades inter-dutos conectadas a pinos na BORDA INFERIOR do corredor (pinY >= duct.minY, ex.: bornes superiores do trilho abaixo ou barramento terra)
  //           -> Regra concêntrica: otherZone < duct.zone usa outerRank DESC (mais interno mais alto, mais externo mais baixo); otherZone > duct.zone usa outerRank ASC
  horizontalCorridors.forEach((duct) => {
    const allocator = ductAllocators.get(duct.id);
    if (!allocator) return;

    const upperEdgeEnds = []; // pinos fisicamente ACIMA do corredor (evita sobreposição vertical com Band 1/2!)
    const lowerEdgeEnds = []; // pinos fisicamente ABAIXO do corredor

    const pushEnd = (meta, end, point, otherZone) => {
      const item = {
        meta,
        end,
        pinX: point.x,
        pinY: point.y,
        trackX: meta.vertTrackX,
        side: meta.assignedVertDuct.side,
        outerRank: meta.vertOuterRank ?? 0,
        verticalGoesDown: otherZone > duct.zone,
        minX: Math.min(point.x, meta.vertTrackX),
        maxX: Math.max(point.x, meta.vertTrackX),
      };
      if (point.y < duct.minY) {
        upperEdgeEnds.push(item);
      } else {
        lowerEdgeEnds.push(item);
      }
    };

    interDuctWires.forEach((meta) => {
      if (meta.srcDuct?.id === duct.id) {
        pushEnd(meta, "src", meta.p1, meta.dstDuct?.zone ?? duct.zone);
      }
      if (meta.dstDuct?.id === duct.id) {
        pushEnd(meta, "dst", meta.p2, meta.srcDuct?.zone ?? duct.zone);
      }
    });

    const sameDuctList = sortSameDuctWiresPlanar(sameDuctGroups.get(duct.id) || [], duct.id);

    // Calcula passo horizontal adaptativo para caber com folga acima do título do trilho
    const upperLeftCount = upperEdgeEnds.filter((e) => e.side === "left").length;
    const upperRightCount = upperEdgeEnds.filter((e) => e.side === "right").length;
    const lowerLeftCount = lowerEdgeEnds.filter((e) => e.side === "left").length;
    const lowerRightCount = lowerEdgeEnds.filter((e) => e.side === "right").length;
    const estimatedStackedTracks =
      Math.max(upperLeftCount, upperRightCount) +
      sameDuctList.length +
      lowerLeftCount +
      lowerRightCount;
    const preferredSpan = Math.max(24, duct.preferredMaxY - duct.minY);
    const hStep = estimatedStackedTracks <= 1
      ? step
      : Math.max(
          MIN_COMPACT_WIRE_SPACING,
          Math.min(step, Math.floor(preferredSpan / Math.max(1, estimatedStackedTracks - 1)))
        );

    const allocateConcentricSubgroup = (items, band, startY) => {
      if (!items.length) return startY;
      const availableToMax = Math.max(0, duct.maxY - startY);
      const localStep = items.length <= 1
        ? hStep
        : Math.max(
            MIN_COMPACT_WIRE_SPACING,
            Math.min(hStep, Math.floor(availableToMax / Math.max(1, items.length - 1)))
          );
      let cursorY = startY;
      items.forEach((item) => {
        const y = allocator.allocate(
          cursorY,
          item.minX,
          item.maxX,
          item.meta.wire.id,
          band,
          localStep,
          duct.minY,
          duct.preferredMaxY,
          { strictForward: true }
        );
        if (item.end === "src") item.meta.laneY_src = y;
        else item.meta.laneY_dst = y;
        cursorY = y + localStep;
      });
      return cursorY;
    };

    // 5A. Band 0: Extremidades saindo/chegando da BORDA SUPERIOR do corredor
    ["left", "right"].forEach((side) => {
      const sideAll = upperEdgeEnds.filter((item) => item.side === side);
      if (!sideAll.length) return;
      // Primeiro quem vai para baixo (outerRank ASC = mais externo mais alto), depois quem vai para cima (outerRank DESC)
      const goingDown = sideAll
        .filter((item) => item.verticalGoesDown)
        .sort((a, b) => a.outerRank - b.outerRank);
      const goingUp = sideAll
        .filter((item) => !item.verticalGoesDown)
        .sort((a, b) => b.outerRank - a.outerRank);

      let cursorY = duct.minY;
      cursorY = allocateConcentricSubgroup(goingDown, 0, cursorY);
      if (goingUp.length) {
        const upMinX = Math.min(...goingUp.map((i) => i.minX));
        const upMaxX = Math.max(...goingUp.map((i) => i.maxX));
        const blocked = allocator.maxOccupiedYForRange(upMinX, upMaxX, 0, 8);
        cursorY = blocked > -Infinity ? blocked + hStep : duct.minY;
        allocateConcentricSubgroup(goingUp, 0, cursorY);
      }
    });

    // 5B. Band 1: Cabos no mesmo corredor (Cascade Bending planar)
    let prevBand1Y = null;
    let prevBand1Dir = null;
    sameDuctList.forEach((meta) => {
      const minX = Math.min(meta.p1.x, meta.p2.x);
      const maxX = Math.max(meta.p1.x, meta.p2.x);
      const aIsDown = meta.p2.y >= meta.p1.y;
      const dir = (aIsDown ? meta.p2.x >= meta.p1.x : meta.p1.x >= meta.p2.x) ? "right" : "left";

      // Margem lateral de 8px impede que troncos verticais adjacentes colidam com Band 0
      const blockedAbove = allocator.maxOccupiedYForRange(minX, maxX, 0, 8);
      let preferredY = blockedAbove > -Infinity ? blockedAbove + hStep : duct.minY;
      if (prevBand1Y !== null && prevBand1Dir === dir) {
        preferredY = Math.max(preferredY, prevBand1Y + hStep);
      }

      const y = allocator.allocate(
        preferredY,
        minX,
        maxX,
        meta.wire.id,
        1,
        hStep,
        duct.minY,
        duct.preferredMaxY
      );
      meta.sameDuctLaneY = y;
      prevBand1Y = y;
      prevBand1Dir = dir;
    });

    // 5C. Band 2: Extremidades entrando/saindo da BORDA INFERIOR do corredor
    ["right", "left"].forEach((side) => {
      const sideAll = lowerEdgeEnds.filter((item) => item.side === side);
      if (!sideAll.length) return;

      // Vertical vindo de cima: outerRank DESC (mais interno mais alto, mais externo mais baixo)
      // Vertical indo para baixo: outerRank ASC (mais externo mais alto)
      const fromAbove = sideAll
        .filter((item) => !item.verticalGoesDown)
        .sort((a, b) => b.outerRank - a.outerRank);
      const toBelow = sideAll
        .filter((item) => item.verticalGoesDown)
        .sort((a, b) => a.outerRank - b.outerRank);

      const ordered = [...fromAbove, ...toBelow];
      const bundleMinX = Math.min(...ordered.map((i) => i.minX));
      const bundleMaxX = Math.max(...ordered.map((i) => i.maxX));
      // Margem lateral de 8px garante folga total de hastes verticais de Band 0/1
      const blockedAbove = allocator.maxOccupiedYForRange(bundleMinX, bundleMaxX, 2, 8);
      let cursorY = blockedAbove > -Infinity ? blockedAbove + hStep : duct.minY;

      if (blockedAbove === -Infinity && duct.id !== "corr_top") {
        const bundleHeight = (ordered.length - 1) * hStep;
        cursorY = Math.max(duct.minY, Math.round(duct.baseY - bundleHeight / 2));
      }

      allocateConcentricSubgroup(ordered, 2, cursorY);
    });
  });

  // 6. Geração das Rotas Ortogonais em Ordem Estrutural (Colineares -> Mesmo Corredor -> Inter-Dutos)
  const routesByWireIdx = new Array(wires.length).fill(null);

  // 6A. Colineares diretos primeiro (registram suas verticais fixas de saída)
  directCollinearWires.forEach((meta) => {
    routesByWireIdx[meta.index] = meta.directPath;
    batchOccupancy.registerRoute(meta.directPath, meta.wire.id);
  });

  // 6B. Cabos no mesmo corredor horizontal
  sameDuctGroups.forEach((groupWires) => {
    groupWires.forEach((meta) => {
      const laneY = Number.isFinite(meta.sameDuctLaneY)
        ? meta.sameDuctLaneY
        : meta.assignedCorridor?.baseY || topDuct.baseY;
      const path = buildSameDuctPath(meta, laneY, obstacles, obstaclePadding);
      if (path) {
        routesByWireIdx[meta.index] = path;
        batchOccupancy.registerRoute(path, meta.wire.id);
      }
    });
  });

  // 6C. Cabos inter-dutos via canaleta vertical lateral (Esquerda / Direita)
  interDuctWires.forEach((meta) => {
    const trackX = meta.vertTrackX || meta.assignedVertDuct?.baseX || leftDuct.baseX;
    const laneY_src = Number.isFinite(meta.laneY_src)
      ? meta.laneY_src
      : meta.srcDuct?.baseY || topDuct.baseY;
    const laneY_dst = Number.isFinite(meta.laneY_dst)
      ? meta.laneY_dst
      : meta.dstDuct?.baseY || bottomDuct.baseY;

    let candidate = null;
    if (meta.dstDir === "LEFT" || meta.dstDir === "RIGHT") {
      // Ex.: chegada horizontal em saída lateral de terra (load_out:*:ground)
      const approachX = meta.dstDir === "LEFT"
        ? Math.min(trackX, meta.p2.x - 16)
        : Math.max(trackX, meta.p2.x + 16);
      candidate = simplifyOrthogonalPoints([
        meta.p1,
        { x: meta.p1.x, y: laneY_src },
        { x: approachX, y: laneY_src },
        { x: approachX, y: meta.p2.y },
        meta.p2,
      ]);
    } else {
      candidate = simplifyOrthogonalPoints([
        meta.p1,
        { x: meta.p1.x, y: laneY_src },
        { x: trackX, y: laneY_src },
        { x: trackX, y: laneY_dst },
        { x: meta.p2.x, y: laneY_dst },
        meta.p2,
      ]);
    }

    if (
      candidate &&
      isOrthogonalPath(candidate) &&
      obeysTerminalDirections(candidate, meta.srcDir, meta.dstDir) &&
      !pathIntersectsObstacles(candidate, obstacles, obstaclePadding, meta.excludedIds)
    ) {
      routesByWireIdx[meta.index] = candidate;
      batchOccupancy.registerRoute(candidate, meta.wire.id);
    }
  });

  // 6D. Fallback gracioso com desvio estrito de obstáculos e polimento somente para rotas fallback
  wireMetaList.forEach((meta) => {
    if (!meta.isRoutable || routesByWireIdx[meta.index]) return;

    const chosenOffset = ((meta.index % 5) - 2) * step;
    let fallbackPath = calculateOrthogonalRoute(meta.p1, meta.p2, obstacles, {
      sourceSide: meta.srcDir,
      targetSide: meta.dstDir,
      portExitOffset,
      obstaclePadding,
      sourceComponentId: meta.srcCompId || meta.wire.sourceComponentId,
      targetComponentId: meta.dstCompId || meta.wire.targetComponentId,
      sourcePin: meta.wire.source,
      targetPin: meta.wire.target,
      laneOffset: chosenOffset,
      laneIndex: meta.index,
      wireSpacing: step,
      occupancyMap: batchOccupancy,
      wireId: meta.wire.id,
    });

    const polished = removeRedundantOrthogonalBends(
      fallbackPath,
      obstacles,
      obstaclePadding,
      meta.excludedIds,
      { srcDir: meta.srcDir, dstDir: meta.dstDir },
      batchOccupancy,
      meta.wire.id
    );

    const isPolishedSafe =
      isOrthogonalPath(polished) &&
      polished.length >= 2 &&
      arePointsEqual(polished[0], meta.p1, 2) &&
      arePointsEqual(polished[polished.length - 1], meta.p2, 2) &&
      obeysTerminalDirections(polished, meta.srcDir, meta.dstDir) &&
      !pathIntersectsObstacles(polished, obstacles, obstaclePadding, meta.excludedIds);

    const finalFallback = simplifyOrthogonalPoints(isPolishedSafe ? polished : fallbackPath);
    routesByWireIdx[meta.index] = finalFallback;
    batchOccupancy.registerRoute(finalFallback, meta.wire.id);
  });

  // 7. Pós-passagem Global de De-Sobreposição Colinear (garantia absoluta contra fios sobrepostos)
  deOverlapWireRoutes(routesByWireIdx, wireMetaByIdx, obstacles, obstaclePadding, step);

  // 8. Montagem do resultado final e estatísticas
  let totalBendsBefore = 0;
  let totalBendsAfter = 0;
  let totalLengthBefore = 0;
  let totalLengthAfter = 0;

  const optimizedWires = wires.map((rawWire, wireIndex) => {
    const meta = wireMetaByIdx.get(wireIndex);
    if (!meta || !meta.isRoutable) return rawWire;

    const existingPoints =
      Array.isArray(rawWire.route?.points) && rawWire.route.points.length >= 2
        ? rawWire.route.points
        : Array.isArray(rawWire.route_points) && rawWire.route_points.length > 0
          ? [meta.p1, ...rawWire.route_points, meta.p2]
          : [];

    if (existingPoints.length >= 2) {
      totalBendsBefore += Math.max(0, existingPoints.length - 2);
      for (let i = 1; i < existingPoints.length; i++) {
        totalLengthBefore += Math.hypot(
          existingPoints[i].x - existingPoints[i - 1].x,
          existingPoints[i].y - existingPoints[i - 1].y
        );
      }
    }

    const finalPath = simplifyOrthogonalPoints(routesByWireIdx[wireIndex] || existingPoints || [meta.p1, meta.p2]);
    const waypointsOnly = finalPath.length > 2 ? finalPath.slice(1, -1) : [];

    totalBendsAfter += Math.max(0, finalPath.length - 2);
    for (let i = 1; i < finalPath.length; i++) {
      totalLengthAfter += Math.hypot(
        finalPath[i].x - finalPath[i - 1].x,
        finalPath[i].y - finalPath[i - 1].y
      );
    }

    return {
      ...meta.wire,
      sourceComponentId: meta.wire.sourceComponentId || meta.srcCompId || null,
      targetComponentId: meta.wire.targetComponentId || meta.dstCompId || null,
      cornerRadius: Number.isFinite(meta.wire.cornerRadius)
        ? meta.wire.cornerRadius
        : DEFAULT_CORNER_RADIUS,
      route: {
        mode: "orthogonal",
        points: finalPath,
      },
      points: finalPath,
      route_points: waypointsOnly,
    };
  });

  const bendsReduced = Math.max(0, totalBendsBefore - totalBendsAfter);
  const lengthSaved = Math.max(0, Math.round(totalLengthBefore - totalLengthAfter));

  return {
    optimizedWires,
    stats: {
      totalWires: wires.length,
      optimizedCount: wireMetaList.filter((m) => m.isRoutable).length,
      bendsReduced,
      lengthSaved,
    },
  };
}
