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

// Sombra projetada suave (sol a noroeste -> sombra para sudeste no hemisfério sul ao meio-dia é desprezível; usamos leve deslocamento)
const shadowRect = (x, y, w, h, rx = 2) =>
  `<rect x="${x + 3}" y="${y + 4}" width="${w}" height="${h}" rx="${rx}" fill="#000" opacity=".28"/>`;
const shadowCircle = (cx, cy, r) => `<circle cx="${cx + 3}" cy="${cy + 4}" r="${r}" fill="#000" opacity=".28"/>`;

const BODIES = {
  caixa_dagua: () => `
    ${shadowCircle(50, 50, 46)}
    <circle cx="50" cy="50" r="46" fill="#2f6fa8"/>
    <path d="M50 4a46 46 0 0 1 0 92a46 46 0 0 0 0-92z" fill="#245a8a" opacity=".55"/>
    <circle cx="50" cy="50" r="40" fill="none" stroke="#1f4f7a" stroke-width="1.5" opacity=".7"/>
    <circle cx="50" cy="50" r="31" fill="#3a7cb8"/>
    <circle cx="50" cy="50" r="31" fill="none" stroke="#1e4b74" stroke-width="1.2"/>
    ${Array.from({ length: 12 }, (_, i) => {
      const a = (i * Math.PI) / 6;
      return `<line x1="${50 + Math.cos(a) * 32}" y1="${50 + Math.sin(a) * 32}" x2="${50 + Math.cos(a) * 44}" y2="${50 + Math.sin(a) * 44}" stroke="#244f78" stroke-width="1.4" opacity=".6"/>`;
    }).join("")}
    <circle cx="50" cy="50" r="13" fill="#4a8bc4"/>
    <circle cx="50" cy="50" r="13" fill="none" stroke="#1e4b74" stroke-width="1.2"/>
    <circle cx="46" cy="46" r="4" fill="#fff" opacity=".18"/>
    <path d="M22 26a36 36 0 0 1 20-12" stroke="#fff" stroke-width="3" fill="none" opacity=".18" stroke-linecap="round"/>`,

  caixa_dagua_retangular: () => `
    ${shadowRect(3, 6, 94, 86, 6)}
    <rect x="3" y="6" width="94" height="86" rx="6" fill="#5c8fb5"/>
    <rect x="3" y="49" width="94" height="43" rx="6" fill="#4e7fa3" opacity=".7"/>
    <rect x="9" y="12" width="82" height="74" rx="4" fill="none" stroke="#3d6a8c" stroke-width="1.4"/>
    ${[26, 42, 58, 74].map((x) => `<line x1="${x}" y1="12" x2="${x}" y2="86" stroke="#3d6a8c" stroke-width="1" opacity=".55"/>`).join("")}
    <rect x="38" y="34" width="24" height="30" rx="2" fill="#6d9ec2" stroke="#365f7e" stroke-width="1.2"/>
    <rect x="11" y="14" width="78" height="5" rx="2" fill="#fff" opacity=".14"/>`,

  chamine: () => `
    ${shadowRect(8, 8, 84, 84, 2)}
    <rect x="8" y="8" width="84" height="84" rx="2" fill="#8c4a35"/>
    ${[22, 36, 50, 64, 78].map((y) => `<line x1="8" y1="${y}" x2="92" y2="${y}" stroke="#6b3727" stroke-width="1"/>`).join("")}
    <rect x="8" y="50" width="84" height="42" fill="#6f3a2a" opacity=".45"/>
    <rect x="16" y="16" width="68" height="68" rx="2" fill="#7b7b78"/>
    <rect x="16" y="50" width="68" height="34" fill="#626260" opacity=".6"/>
    <rect x="30" y="30" width="40" height="40" rx="2" fill="#1b1b1a"/>
    <rect x="33" y="33" width="34" height="34" fill="#2d2b29"/>
    <rect x="18" y="18" width="64" height="4" fill="#fff" opacity=".12"/>`,

  claraboia: () => `
    ${shadowRect(6, 6, 88, 88, 6)}
    <rect x="6" y="6" width="88" height="88" rx="6" fill="#d9dcdd"/>
    <rect x="6" y="50" width="88" height="44" rx="6" fill="#bfc3c5" opacity=".6"/>
    <rect x="16" y="16" width="68" height="68" rx="14" fill="#8fb3c6"/>
    <path d="M16 50h68v20a14 14 0 0 1-14 14H30a14 14 0 0 1-14-14z" fill="#6f95aa" opacity=".7"/>
    <rect x="16" y="16" width="68" height="68" rx="14" fill="none" stroke="#9aa0a3" stroke-width="1.5"/>
    <ellipse cx="38" cy="34" rx="14" ry="7" fill="#fff" opacity=".35" transform="rotate(-30 38 34)"/>`,

  antena: () => `
    ${shadowCircle(50, 50, 44)}
    <circle cx="50" cy="50" r="44" fill="#d6d8d6"/>
    <path d="M50 6a44 44 0 0 1 0 88z" fill="#b9bcba" opacity=".7"/>
    ${[34, 24, 14].map((r) => `<circle cx="50" cy="50" r="${r}" fill="none" stroke="#a6a9a7" stroke-width="1"/>`).join("")}
    <line x1="50" y1="50" x2="50" y2="14" stroke="#555" stroke-width="2.4"/>
    <line x1="50" y1="50" x2="22" y2="70" stroke="#555" stroke-width="1.6" opacity=".7"/>
    <line x1="50" y1="50" x2="78" y2="70" stroke="#555" stroke-width="1.6" opacity=".7"/>
    <rect x="44" y="8" width="12" height="10" rx="2" fill="#3a3a3a"/>
    <circle cx="50" cy="50" r="4" fill="#666"/>
    <ellipse cx="34" cy="30" rx="12" ry="6" fill="#fff" opacity=".3" transform="rotate(-35 34 30)"/>`,

  ar_condicionado: () => `
    ${shadowRect(2, 6, 96, 88, 4)}
    <rect x="2" y="6" width="96" height="88" rx="4" fill="#e7e8e4"/>
    <rect x="2" y="56" width="96" height="38" rx="4" fill="#cfd0cb" opacity=".7"/>
    <circle cx="36" cy="50" r="30" fill="#55595a"/>
    <circle cx="36" cy="50" r="30" fill="none" stroke="#3a3d3e" stroke-width="2"/>
    ${[22, 14, 6].map((r) => `<circle cx="36" cy="50" r="${r}" fill="none" stroke="#7c8081" stroke-width="1.2"/>`).join("")}
    <line x1="6" y1="50" x2="66" y2="50" stroke="#7c8081" stroke-width="1.2"/>
    <line x1="36" y1="20" x2="36" y2="80" stroke="#7c8081" stroke-width="1.2"/>
    ${[72, 78, 84, 90].map((x) => `<line x1="${x}" y1="14" x2="${x}" y2="86" stroke="#b5b7b2" stroke-width="1.4"/>`).join("")}
    <rect x="4" y="8" width="92" height="4" fill="#fff" opacity=".3"/>`,

  exaustor: () => `
    ${shadowCircle(50, 50, 44)}
    <circle cx="50" cy="50" r="44" fill="#b9bdbf"/>
    ${Array.from({ length: 16 }, (_, i) => {
      const a = (i * Math.PI) / 8;
      const b = a + 0.32;
      return `<path d="M50 50L${50 + Math.cos(a) * 44} ${50 + Math.sin(a) * 44}A44 44 0 0 1 ${50 + Math.cos(b) * 44} ${50 + Math.sin(b) * 44}z" fill="#8f9496"/>`;
    }).join("")}
    <path d="M50 6a44 44 0 0 1 0 88z" fill="#000" opacity=".12"/>
    <circle cx="50" cy="50" r="10" fill="#d7dadb" stroke="#7b8082" stroke-width="1.5"/>
    <ellipse cx="34" cy="30" rx="12" ry="5" fill="#fff" opacity=".3" transform="rotate(-35 34 30)"/>`,

  respiro: () => `
    ${shadowCircle(50, 50, 40)}
    <circle cx="50" cy="50" r="40" fill="#e2e3df"/>
    <path d="M50 10a40 40 0 0 1 0 80z" fill="#c4c6c1" opacity=".7"/>
    <circle cx="50" cy="50" r="26" fill="#2a2a29"/>
    <circle cx="50" cy="50" r="40" fill="none" stroke="#a6a8a3" stroke-width="2"/>`,

  platibanda: () => `
    <rect x="0" y="22" width="100" height="78" fill="#000" opacity=".3"/>
    <rect x="0" y="0" width="100" height="100" fill="#c9c4b8"/>
    <rect x="0" y="0" width="100" height="30" fill="#ddd9cf"/>
    <rect x="0" y="70" width="100" height="30" fill="#a8a296"/>
    ${[12, 30, 48, 66, 84].map((x) => `<line x1="${x}" y1="0" x2="${x}" y2="100" stroke="#9b9589" stroke-width="1.2" opacity=".6"/>`).join("")}`,

  telha_translucida: () => `
    ${shadowRect(4, 2, 92, 96, 1)}
    <rect x="4" y="2" width="92" height="96" fill="#cfe0dc" opacity=".92"/>
    ${[14, 32, 50, 68, 86].map((x) => `<rect x="${x - 4}" y="2" width="8" height="96" fill="#b4ccc7"/><line x1="${x + 3}" y1="2" x2="${x + 3}" y2="98" stroke="#fff" stroke-width="1.4" opacity=".5"/>`).join("")}
    <rect x="4" y="2" width="92" height="96" fill="none" stroke="#8fa8a2" stroke-width="1.5"/>`,

  arvore: () => `
    <circle cx="56" cy="58" r="42" fill="#000" opacity=".32"/>
    <circle cx="50" cy="50" r="44" fill="#2f4f24"/>
    <circle cx="38" cy="40" r="22" fill="#3e6630"/>
    <circle cx="62" cy="36" r="18" fill="#3a5f2d"/>
    <circle cx="58" cy="62" r="24" fill="#355a29"/>
    <circle cx="34" cy="64" r="16" fill="#3a612d"/>
    <circle cx="34" cy="34" r="10" fill="#507d3d" opacity=".8"/>
    <circle cx="58" cy="28" r="8" fill="#4d7a3b" opacity=".8"/>
    <circle cx="46" cy="54" r="7" fill="#4a7439" opacity=".7"/>
    <circle cx="70" cy="66" r="10" fill="#26411d" opacity=".6"/>`,

  painel_existente: () => `
    ${shadowRect(3, 2, 94, 96, 1)}
    <rect x="3" y="2" width="94" height="96" fill="#c8cbcd"/>
    <rect x="6" y="4" width="88" height="92" fill="#1d2a44"/>
    ${[17, 28, 39, 50, 61, 72, 83].map((x) => `<line x1="${x}" y1="4" x2="${x}" y2="96" stroke="#3a4a6a" stroke-width=".9"/>`).join("")}
    ${Array.from({ length: 11 }, (_, i) => 4 + (i + 1) * (92 / 12)).map((y) => `<line x1="6" y1="${y}" x2="94" y2="${y}" stroke="#3a4a6a" stroke-width=".9"/>`).join("")}
    <path d="M6 4h40L6 40z" fill="#fff" opacity=".08"/>`,

  custom: () => `
    ${shadowRect(6, 6, 88, 88, 4)}
    <rect x="6" y="6" width="88" height="88" rx="4" fill="#8a8a86"/>
    <rect x="6" y="50" width="88" height="44" rx="4" fill="#6f6f6b" opacity=".6"/>
    <rect x="14" y="14" width="72" height="72" rx="2" fill="none" stroke="#5c5c58" stroke-width="1.5"/>
    <rect x="8" y="8" width="84" height="4" fill="#fff" opacity=".15"/>`,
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
