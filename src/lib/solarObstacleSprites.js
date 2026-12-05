/**
 * Sprites realistas (vista de topo / satélite) para obstáculos de telhado.
 * Cada sprite é desenhado em viewBox 0..100 dentro de uma pegada retangular
 * com dimensões reais (metros). Sombreamento em camadas planas, sem gradientes
 * decorativos, para casar com imagens de satélite.
 */

// footprint: largura x profundidade em metros (pegada real da vista de topo)
export const OBSTACLE_CATALOG = [
  { type: "caixa_dagua", name: "Caixa d'água (1000 L)", footprint: [1.5, 1.5], round: true },
  { type: "caixa_dagua_retangular", name: "Caixa d'água retangular / fibra", footprint: [2.0, 1.2] },
  { type: "chamine", name: "Chaminé", footprint: [0.6, 0.6] },
  { type: "claraboia", name: "Clarabóia / Domus", footprint: [1.0, 1.0] },
  { type: "antena", name: "Antena / Parabólica", footprint: [0.9, 0.9], round: true },
  { type: "ar_condicionado", name: "Ar-condicionado (condensadora)", footprint: [0.9, 0.35] },
  { type: "exaustor", name: "Exaustor eólico", footprint: [0.6, 0.6], round: true },
  { type: "respiro", name: "Respiro / Tubo de ventilação", footprint: [0.2, 0.2], round: true },
  { type: "platibanda", name: "Platibanda / Muro", footprint: [3.0, 0.2] },
  { type: "telha_translucida", name: "Telha translúcida", footprint: [1.1, 2.4] },
  { type: "arvore", name: "Árvore / Sombra", footprint: [5.0, 5.0], round: true },
  { type: "painel_existente", name: "Painel solar existente", footprint: [1.13, 2.28] },
  { type: "custom", name: "Obstáculo personalizado", footprint: [2.0, 2.0] },
];

const CATALOG_BY_TYPE = Object.fromEntries(OBSTACLE_CATALOG.map((item) => [item.type, item]));

export function getObstacleCatalogEntry(type) {
  return CATALOG_BY_TYPE[String(type || "").toLowerCase()] || CATALOG_BY_TYPE.custom;
}

/** Raio de exclusão padrão (metade da maior dimensão da pegada). */
export function getObstacleDefaultRadius(type) {
  const [w, h] = getObstacleCatalogEntry(type).footprint;
  return Math.round((Math.max(w, h) / 2) * 100) / 100;
}

/**
 * Dimensões (m) do sprite para um obstáculo. A maior dimensão acompanha o
 * diâmetro configurado (2 × radiusM), mantendo a proporção real do tipo.
 */
export function getObstacleSpriteSize(obs = {}) {
  const entry = getObstacleCatalogEntry(obs.type);
  const [w, h] = entry.footprint;
  const radius = Number(obs.radiusM) > 0 ? Number(obs.radiusM) : Math.max(w, h) / 2;
  const scale = (radius * 2) / Math.max(w, h);
  return { widthM: w * scale, heightM: h * scale };
}

// Sombra projetada (luz de noroeste): leve deslocamento para sudeste + penumbra.
const shadowRect = (x, y, w, h, rx = 2) =>
  `<rect x="${x + 4}" y="${y + 5}" width="${w}" height="${h}" rx="${rx + 2}" fill="#000" opacity=".14"/>` +
  `<rect x="${x + 2.5}" y="${y + 3}" width="${w}" height="${h}" rx="${rx}" fill="#000" opacity=".26"/>`;
const shadowCircle = (cx, cy, r) =>
  `<circle cx="${cx + 4}" cy="${cy + 5}" r="${r + 1.5}" fill="#000" opacity=".14"/>` +
  `<circle cx="${cx + 2.5}" cy="${cy + 3}" r="${r}" fill="#000" opacity=".26"/>`;

// Sombreamento volumétrico (só dentro dos sprites, para realismo de satélite).
const radial = (id, stops, cx = 38, cy = 34, r = 70) =>
  `<radialGradient id="${id}" cx="${cx}%" cy="${cy}%" r="${r}%">${stops
    .map(([o, c, op = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${op}"/>`)
    .join("")}</radialGradient>`;
const linear = (id, stops, x2 = 0, y2 = 1) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops
    .map(([o, c, op = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${op}"/>`)
    .join("")}</linearGradient>`;
const polar = (n, fn) => Array.from({ length: n }, (_, i) => fn((i * 2 * Math.PI) / n, i)).join("");
const pt = (cx, cy, r, a) => `${(cx + Math.cos(a) * r).toFixed(2)} ${(cy + Math.sin(a) * r).toFixed(2)}`;

const BODIES = {
  // Caixa d'água de fibra azul (1000 L): corpo cônico, aba da tampa, tampa com nervuras e respiro central.
  caixa_dagua: () => `
    <defs>
      ${radial("ob-cx-body", [["0", "#4f9bd6"], [".65", "#2c6fae"], ["1", "#1b4c7c"]])}
      ${radial("ob-cx-lid", [["0", "#6db3e6"], [".7", "#3b84c2"], ["1", "#2a679f"]], 40, 36, 66)}
    </defs>
    ${shadowCircle(50, 50, 46)}
    <circle cx="50" cy="50" r="46" fill="url(#ob-cx-body)"/>
    <circle cx="50" cy="50" r="46" fill="none" stroke="#163f66" stroke-width="1.2"/>
    <circle cx="50" cy="50" r="38.5" fill="none" stroke="#1d5288" stroke-width="2.4" opacity=".55"/>
    <circle cx="50" cy="50" r="36" fill="url(#ob-cx-lid)"/>
    ${polar(16, (a) => `<line x1="${pt(50, 50, 15, a).replace(" ", '" y1="')}" x2="${pt(50, 50, 35, a).replace(" ", '" y2="')}" stroke="#235e95" stroke-width="1.6" opacity=".55"/>`)}
    <circle cx="50" cy="50" r="36" fill="none" stroke="#1b4c7c" stroke-width="1"/>
    <circle cx="50" cy="50" r="13" fill="#3f8ac8" stroke="#1d5288" stroke-width="1.4"/>
    <circle cx="50" cy="50" r="5" fill="#1b4c7c"/>
    <circle cx="50" cy="50" r="2.4" fill="#0e2c48"/>
    <path d="M22 30a34 34 0 0 1 22-16" stroke="#fff" stroke-width="4" fill="none" opacity=".28" stroke-linecap="round"/>
    <path d="M78 72a34 34 0 0 1-20 14" stroke="#000" stroke-width="3" fill="none" opacity=".12" stroke-linecap="round"/>`,

  // Reservatório retangular de fibra/polietileno com tampa de inspeção.
  caixa_dagua_retangular: () => `
    <defs>
      ${linear("ob-cr-body", [["0", "#5aa0d4"], ["1", "#2b6597"]])}
      ${linear("ob-cr-lid", [["0", "#7ab6e0"], ["1", "#3c7cb2"]], 1, 1)}
    </defs>
    ${shadowRect(3, 6, 94, 86, 8)}
    <rect x="3" y="6" width="94" height="86" rx="8" fill="url(#ob-cr-body)"/>
    <rect x="3" y="6" width="94" height="86" rx="8" fill="none" stroke="#1d4f7c" stroke-width="1.2"/>
    <rect x="9" y="12" width="82" height="74" rx="5" fill="none" stroke="#215a8c" stroke-width="1.6" opacity=".7"/>
    ${[24, 38, 62, 76].map((x) => `<rect x="${x - 1.5}" y="13" width="3" height="72" rx="1.5" fill="#fff" opacity=".12"/><line x1="${x + 1.5}" y1="13" x2="${x + 1.5}" y2="85" stroke="#1d4f7c" stroke-width=".9" opacity=".45"/>`).join("")}
    <rect x="38" y="33" width="24" height="32" rx="3" fill="url(#ob-cr-lid)" stroke="#1d4f7c" stroke-width="1.3"/>
    <rect x="47" y="37" width="6" height="3" rx="1" fill="#1d4f7c" opacity=".7"/>
    <rect x="9" y="12" width="82" height="5" rx="2.5" fill="#fff" opacity=".2"/>`,

  // Chaminé de alvenaria com coroamento de concreto e boca escura.
  chamine: () => `
    <defs>
      ${linear("ob-ch-brick", [["0", "#a65b40"], ["1", "#6e3626"]], 1, 1)}
      ${linear("ob-ch-cap", [["0", "#9d9d98"], ["1", "#64645f"]], 1, 1)}
    </defs>
    ${shadowRect(8, 8, 84, 84, 2)}
    <rect x="8" y="8" width="84" height="84" rx="2" fill="url(#ob-ch-brick)"/>
    ${[19, 30, 41, 52, 63, 74, 85].map((y, i) => `<line x1="8" y1="${y}" x2="92" y2="${y}" stroke="#5a2a1c" stroke-width=".9" opacity=".7"/>${[20, 40, 60, 80].map((x) => `<line x1="${x + (i % 2) * 10}" y1="${y - 11}" x2="${x + (i % 2) * 10}" y2="${y}" stroke="#5a2a1c" stroke-width=".7" opacity=".5"/>`).join("")}`).join("")}
    <rect x="15" y="15" width="70" height="70" rx="2" fill="url(#ob-ch-cap)"/>
    <rect x="15" y="15" width="70" height="70" rx="2" fill="none" stroke="#4d4d49" stroke-width="1"/>
    <rect x="29" y="29" width="42" height="42" rx="2" fill="#141312"/>
    <rect x="29" y="29" width="42" height="9" fill="#000" opacity=".5"/>
    <rect x="35" y="35" width="30" height="30" fill="#24201d" opacity=".9"/>
    <rect x="17" y="17" width="66" height="3" fill="#fff" opacity=".18"/>`,

  // Clarabóia tipo domus em acrílico, com reflexo especular e moldura.
  claraboia: () => `
    <defs>
      ${radial("ob-cl-dome", [["0", "#e8f4fb"], [".35", "#a9cde2"], ["1", "#5d8aa4"]], 34, 30, 80)}
      ${linear("ob-cl-frame", [["0", "#eceeef"], ["1", "#b4b8ba"]], 1, 1)}
    </defs>
    ${shadowRect(6, 6, 88, 88, 8)}
    <rect x="6" y="6" width="88" height="88" rx="8" fill="url(#ob-cl-frame)"/>
    <rect x="6" y="6" width="88" height="88" rx="8" fill="none" stroke="#8d9395" stroke-width="1.2"/>
    <rect x="15" y="15" width="70" height="70" rx="18" fill="url(#ob-cl-dome)"/>
    <rect x="15" y="15" width="70" height="70" rx="18" fill="none" stroke="#6e8796" stroke-width="1.4"/>
    <rect x="24" y="24" width="52" height="52" rx="12" fill="none" stroke="#fff" stroke-width="1" opacity=".35"/>
    <ellipse cx="38" cy="33" rx="15" ry="7" fill="#fff" opacity=".55" transform="rotate(-32 38 33)"/>
    <ellipse cx="66" cy="70" rx="10" ry="4" fill="#24475c" opacity=".25" transform="rotate(-32 66 70)"/>`,

  // Antena parabólica: prato com nervuras, braço do LNB e sombra do braço.
  antena: () => `
    <defs>
      ${radial("ob-an-dish", [["0", "#f4f5f4"], [".55", "#d3d6d4"], ["1", "#9fa3a1"]], 62, 64, 70)}
    </defs>
    ${shadowCircle(50, 50, 44)}
    <circle cx="50" cy="50" r="44" fill="url(#ob-an-dish)"/>
    <circle cx="50" cy="50" r="44" fill="none" stroke="#7e8280" stroke-width="1.4"/>
    ${[34, 23, 12].map((r) => `<circle cx="50" cy="50" r="${r}" fill="none" stroke="#a9adab" stroke-width=".9" opacity=".8"/>`).join("")}
    ${polar(12, (a) => `<line x1="${pt(50, 50, 6, a).replace(" ", '" y1="')}" x2="${pt(50, 50, 43, a).replace(" ", '" y2="')}" stroke="#b2b5b3" stroke-width=".7" opacity=".7"/>`)}
    <line x1="52" y1="53" x2="52" y2="17" stroke="#000" stroke-width="3" opacity=".18"/>
    <line x1="50" y1="88" x2="50" y2="16" stroke="#4a4d4c" stroke-width="2.6" stroke-linecap="round"/>
    <line x1="24" y1="78" x2="48" y2="20" stroke="#5b5f5d" stroke-width="1.5" opacity=".8"/>
    <line x1="76" y1="78" x2="52" y2="20" stroke="#5b5f5d" stroke-width="1.5" opacity=".8"/>
    <rect x="43" y="9" width="14" height="12" rx="3" fill="#2e3130"/>
    <rect x="45" y="10.5" width="10" height="3" rx="1.5" fill="#fff" opacity=".25"/>
    <circle cx="50" cy="50" r="4" fill="#777b79"/>
    <path d="M14 36a38 38 0 0 1 22-22" stroke="#fff" stroke-width="4" fill="none" opacity=".45" stroke-linecap="round"/>`,

  // Condensadora de ar-condicionado: gabinete, grade do ventilador com pás e aletas laterais.
  ar_condicionado: () => `
    <defs>
      ${linear("ob-ac-case", [["0", "#f4f5f2"], ["1", "#c9cbc5"]])}
      ${radial("ob-ac-fan", [["0", "#3c4143"], [".8", "#22272a"], ["1", "#141719"]], 50, 50, 55)}
    </defs>
    ${shadowRect(2, 6, 96, 88, 5)}
    <rect x="2" y="6" width="96" height="88" rx="5" fill="url(#ob-ac-case)"/>
    <rect x="2" y="6" width="96" height="88" rx="5" fill="none" stroke="#a3a59f" stroke-width="1.2"/>
    <circle cx="36" cy="50" r="31" fill="#a9aba6"/>
    <circle cx="36" cy="50" r="28.5" fill="url(#ob-ac-fan)"/>
    ${polar(3, (a) => `<path d="M36 50Q${pt(36, 50, 18, a - 0.5)} ${pt(36, 50, 26, a + 0.2)}Q${pt(36, 50, 14, a + 0.6)} 36 50z" fill="#5a6064" opacity=".9"/>`)}
    ${[24, 17, 10].map((r) => `<circle cx="36" cy="50" r="${r}" fill="none" stroke="#8f9496" stroke-width="1" opacity=".85"/>`).join("")}
    <line x1="7" y1="50" x2="65" y2="50" stroke="#8f9496" stroke-width="1"/>
    <line x1="36" y1="21" x2="36" y2="79" stroke="#8f9496" stroke-width="1"/>
    <circle cx="36" cy="50" r="4.5" fill="#b7bab5" stroke="#6d7174" stroke-width="1"/>
    ${[71, 75, 79, 83, 87, 91].map((x) => `<rect x="${x}" y="13" width="2" height="74" rx="1" fill="#9a9c96"/><rect x="${x + 2}" y="13" width="1" height="74" fill="#fff" opacity=".5"/>`).join("")}
    <rect x="4" y="8" width="92" height="4" rx="2" fill="#fff" opacity=".55"/>`,

  // Exaustor eólico (turbina): pás curvas metálicas e cúpula central.
  exaustor: () => `
    <defs>
      ${radial("ob-ex-body", [["0", "#eef0f1"], [".55", "#b8bdc0"], ["1", "#7d8386"]], 36, 32, 75)}
      ${radial("ob-ex-cap", [["0", "#ffffff"], ["1", "#9ea4a7"]], 36, 32, 70)}
    </defs>
    ${shadowCircle(50, 50, 44)}
    <circle cx="50" cy="50" r="44" fill="url(#ob-ex-body)"/>
    ${polar(18, (a) => `<path d="M${pt(50, 50, 11, a)}Q${pt(50, 50, 30, a + 0.55)} ${pt(50, 50, 44, a + 0.32)}" fill="none" stroke="#6b7174" stroke-width="2" opacity=".75"/><path d="M${pt(50, 50, 12, a + 0.08)}Q${pt(50, 50, 30, a + 0.63)} ${pt(50, 50, 43, a + 0.42)}" fill="none" stroke="#fff" stroke-width="1" opacity=".45"/>`)}
    <circle cx="50" cy="50" r="44" fill="none" stroke="#6b7174" stroke-width="1.4"/>
    <path d="M50 6a44 44 0 0 1 0 88z" fill="#000" opacity=".1"/>
    <circle cx="50" cy="50" r="12" fill="url(#ob-ex-cap)" stroke="#6b7174" stroke-width="1.2"/>
    <circle cx="50" cy="50" r="3" fill="#5d6366"/>`,

  // Respiro / tubo de PVC com chapéu.
  respiro: () => `
    <defs>${radial("ob-rs-cap", [["0", "#f3f3f0"], [".7", "#cfd0cb"], ["1", "#9c9e99"]])}</defs>
    ${shadowCircle(50, 50, 40)}
    <circle cx="50" cy="50" r="40" fill="url(#ob-rs-cap)"/>
    <circle cx="50" cy="50" r="40" fill="none" stroke="#8b8d88" stroke-width="2"/>
    <circle cx="50" cy="50" r="24" fill="#1f1f1e"/>
    <path d="M30 40a22 22 0 0 1 14-14" stroke="#000" stroke-width="5" fill="none" opacity=".4"/>
    <path d="M20 38a32 32 0 0 1 16-16" stroke="#fff" stroke-width="3" fill="none" opacity=".5" stroke-linecap="round"/>`,

  // Platibanda / muro: topo com rufo e face sombreada.
  platibanda: () => `
    <defs>${linear("ob-pl-top", [["0", "#e6e2d8"], ["1", "#b3ad9f"]])}</defs>
    <rect x="0" y="24" width="100" height="76" fill="#000" opacity=".28"/>
    <rect x="0" y="0" width="100" height="100" fill="url(#ob-pl-top)"/>
    <rect x="0" y="0" width="100" height="14" fill="#f2f0ea" opacity=".7"/>
    <rect x="0" y="82" width="100" height="18" fill="#000" opacity=".16"/>
    ${[10, 27, 44, 61, 78, 95].map((x) => `<line x1="${x}" y1="0" x2="${x}" y2="100" stroke="#8f897c" stroke-width="1" opacity=".55"/>`).join("")}`,

  // Telha translúcida (policarbonato ondulado).
  telha_translucida: () => `
    <defs>${linear("ob-tt-wave", [["0", "#e9f4f1"], [".5", "#b9d3cd"], ["1", "#e9f4f1"]], 1, 0)}</defs>
    ${shadowRect(4, 2, 92, 96, 1)}
    <rect x="4" y="2" width="92" height="96" fill="#d3e5e1" opacity=".95"/>
    ${[9, 22.5, 36, 49.5, 63, 76.5, 90].map((x) => `<rect x="${x - 6.5}" y="2" width="13" height="96" fill="url(#ob-tt-wave)"/><line x1="${x - 2}" y1="2" x2="${x - 2}" y2="98" stroke="#fff" stroke-width="1.4" opacity=".7"/>`).join("")}
    ${[20, 50, 80].map((y) => `<circle cx="16" cy="${y}" r="1.4" fill="#6f8e87"/><circle cx="84" cy="${y}" r="1.4" fill="#6f8e87"/>`).join("")}
    <rect x="4" y="2" width="92" height="96" fill="none" stroke="#86a39c" stroke-width="1.5"/>`,

  // Copa de árvore: massas de folhagem com luz de noroeste.
  arvore: () => `
    <defs>
      ${radial("ob-tr-crown", [["0", "#5f8f45"], [".6", "#3a6229"], ["1", "#22401a"]], 38, 34, 72)}
      ${radial("ob-tr-leaf", [["0", "#6e9e50"], ["1", "#2f5223"]], 35, 30, 80)}
    </defs>
    <circle cx="57" cy="60" r="43" fill="#000" opacity=".3"/>
    <circle cx="50" cy="50" r="44" fill="url(#ob-tr-crown)"/>
    ${[[36, 38, 20], [63, 34, 17], [60, 63, 22], [33, 64, 16], [50, 50, 14], [74, 50, 12], [24, 48, 11]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#ob-tr-leaf)" opacity=".92"/>`).join("")}
    ${[[30, 30, 6], [56, 26, 5], [44, 46, 4], [24, 56, 4], [66, 44, 4]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#8ab868" opacity=".45"/>`).join("")}
    <circle cx="50" cy="50" r="44" fill="none" stroke="#1b3314" stroke-width="1" opacity=".5"/>`,

  // Painel FV existente: células monocristalinas, barramentos e moldura de alumínio.
  painel_existente: () => `
    <defs>
      ${linear("ob-pv-glass", [["0", "#1f3150"], ["1", "#0d1729"]], 1, 1)}
      ${linear("ob-pv-frame", [["0", "#e6e9ec"], ["1", "#9aa1a8"]], 1, 1)}
    </defs>
    ${shadowRect(3, 2, 94, 96, 1)}
    <rect x="3" y="2" width="94" height="96" fill="url(#ob-pv-frame)"/>
    <rect x="6" y="4" width="88" height="92" fill="url(#ob-pv-glass)"/>
    ${[17, 28, 39, 50, 61, 72, 83].map((x) => `<line x1="${x}" y1="4" x2="${x}" y2="96" stroke="#7d8aa0" stroke-width=".6" opacity=".55"/>`).join("")}
    ${Array.from({ length: 11 }, (_, i) => 4 + (i + 1) * (92 / 12)).map((y) => `<line x1="6" y1="${y.toFixed(2)}" x2="94" y2="${y.toFixed(2)}" stroke="#7d8aa0" stroke-width=".6" opacity=".55"/>`).join("")}
    <path d="M6 4h44L6 44z" fill="#fff" opacity=".1"/>`,

  custom: () => `
    <defs>${linear("ob-cu-body", [["0", "#a3a39e"], ["1", "#6a6a66"]], 1, 1)}</defs>
    ${shadowRect(6, 6, 88, 88, 4)}
    <rect x="6" y="6" width="88" height="88" rx="4" fill="url(#ob-cu-body)"/>
    <rect x="14" y="14" width="72" height="72" rx="2" fill="none" stroke="#55554f" stroke-width="1.5"/>
    <path d="M14 14L86 86M86 14L14 86" stroke="#55554f" stroke-width="1" opacity=".4"/>
    <rect x="8" y="8" width="84" height="4" fill="#fff" opacity=".22"/>`,
};

/**
 * Retorna o markup interno do SVG (sem a tag <svg>) para viewBox="0 0 100 100".
 * O sprite é esticado para a pegada real via preserveAspectRatio="none".
 */
export function getObstacleSpriteMarkup(type) {
  const key = getObstacleCatalogEntry(type).type;
  return (BODIES[key] || BODIES.custom)();
}

/** SVG completo com proporção real (para prévias no catálogo). */
export function getObstacleSpriteSvg(type, sizePx = 28) {
  const entry = getObstacleCatalogEntry(type);
  const [w, h] = entry.footprint;
  const k = sizePx / Math.max(w, h);
  const pw = Math.max(4, Math.round(w * k));
  const ph = Math.max(4, Math.round(h * k));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${pw}" height="${ph}" viewBox="0 0 100 100" preserveAspectRatio="none">${getObstacleSpriteMarkup(entry.type)}</svg>`;
}

export function getObstacleSpriteDataUri(type, sizePx = 28) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(getObstacleSpriteSvg(type, sizePx))}`;
}

/** Converte metros em deltas de lat/lng em torno de uma latitude. */
export function metersToLatLngDelta(lat, dxM, dyM) {
  const dLat = dyM / 111320;
  const dLng = dxM / (111320 * Math.max(0.01, Math.cos((Number(lat) * Math.PI) / 180)));
  return { dLat, dLng };
}
