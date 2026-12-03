import { getMaterialSymbolDataUri } from "./materialSymbolUtils.js";

const normalize = (value = "") => (
  String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
);

export const CATEGORY_STYLES = {
  protecao: {
    label: "PROTEÇÃO",
    badgeClass: "border-[#BCEEE5] bg-[#F2FFFC] text-[#004E82]",
    color: "#004E82",
  },
  cabos: {
    label: "CABOS",
    badgeClass: "border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]",
    color: "#1D4ED8",
  },
  quadro: {
    label: "QUADRO",
    badgeClass: "border-[#CBD5E1] bg-[#F8FAFC] text-[#334155]",
    color: "#334155",
  },
  conectores: {
    label: "CONECTORES",
    badgeClass: "border-[#DDD6FE] bg-[#F5F3FF] text-[#6D28D9]",
    color: "#6D28D9",
  },
  infraestrutura: {
    label: "INFRAESTRUTURA",
    badgeClass: "border-[#CCFBF1] bg-[#F0FDFA] text-[#0F766E]",
    color: "#0F766E",
  },
  acabamentos: {
    label: "ACABAMENTOS",
    badgeClass: "border-[#FED7AA] bg-[#FFF7ED] text-[#C2410C]",
    color: "#C2410C",
  },
  consumiveis: {
    label: "CONSUMÍVEIS",
    badgeClass: "border-[#FEF08A] bg-[#FEFCE8] text-[#854D0E]",
    color: "#854D0E",
  },
  identificacao: {
    label: "IDENTIFICAÇÃO",
    badgeClass: "border-[#E2E8F0] bg-[#F1F5F9] text-[#475569]",
    color: "#475569",
  },
  telecom: {
    label: "TELECOM",
    badgeClass: "border-[#BAE6FD] bg-[#F0F9FF] text-[#0369A1]",
    color: "#0369A1",
  },
  solar: {
    label: "SOLAR FV",
    badgeClass: "border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]",
    color: "#047857",
  },
  material: {
    label: "MATERIAL",
    badgeClass: "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]",
    color: "#475569",
  },
};

export const PRODUCT_CATALOG_DEFAULTS = [
  // 1. Sinalização e identificação primeiro (evita conflito com "cabos" ou "terminais" no nome)
  {
    matcher: (term) =>
      (term.includes("placa") && (term.includes("advertencia") || term.includes("sinaliza") || term.includes("nbr 16690"))) ||
      term.includes("advertencia solar"),
    imageUrl: "/products/solar-warning-signs.svg",
    brand: "Kit NBR 16690",
    specShort: "Placas de sinalização fotovoltaica UV · NBR 16690",
    categoryKey: "identificacao",
  },
  {
    matcher: (term) => term.includes("anilha") || term.includes("etiqueta") || term.includes("identifica"),
    imageUrl: "/products/wire-markers.jpg",
    brand: "HellermannTyton",
    specShort: "Marcadores anilha para cabos e bornes",
    categoryKey: "identificacao",
  },

  // 2. Equipamentos Solares Fotovoltaicos (antes de quadro/dps/cabo/conector)
  {
    matcher: (term) => term.includes("string box") || term.includes("stringbox"),
    imageUrl: "/products/solar-stringbox.svg",
    brand: "Clamper / WEG Solar",
    specShort: "String Box IP65 c/ DPS e Seccionadora · NBR 16690",
    categoryKey: "solar",
  },
  {
    matcher: (term) => term.includes("bateria") || term.includes("lifepo4") || /\bbess\b/.test(term),
    imageUrl: "/products/solar-battery.svg",
    brand: "BYD / Dyness / Pylontech",
    specShort: "Banco de Baterias Lítio LiFePO4 ciclo profundo",
    categoryKey: "solar",
  },
  {
    matcher: (term) => term.includes("mc4") || term.includes("kit tronco"),
    imageUrl: "/products/solar-mc4.svg",
    brand: "Stäubli / Multi-Contact",
    specShort: "Conectores fotovoltaicos MC4 IP68 · 1500Vcc",
    categoryKey: "solar",
  },
  {
    matcher: (term) => term.includes("microinversor") || term.includes("inversor"),
    imageUrl: "/products/solar-inverter.svg",
    brand: "WEG / Growatt / Fronius",
    specShort: "Inversor solar MPPT · Portaria INMETRO / NBR 16690",
    categoryKey: "solar",
  },
  {
    matcher: (term) =>
      (term.includes("modulo") || term.includes("painel")) &&
      (term.includes("fotovolta") || term.includes("solar") || /\b\d{3,4}\s*wp?\b/.test(term) || /canadian|jinko|trina|longi|ja solar|risen|dah|astronergy|weg/.test(term)),
    imageUrl: "/products/solar-module.svg",
    brand: "Tier 1 Fotovoltaico",
    specShort: "Módulo fotovoltaico monocristalino · INMETRO",
    categoryKey: "solar",
  },
  {
    matcher: (term) =>
      term.includes("estrutura") && (term.includes("fixacao") || term.includes("aluminio") || term.includes("telhado") || term.includes("solar")),
    imageUrl: "/products/solar-structure.svg",
    brand: "SSM / Romagnole / SolarGroup",
    specShort: "Estrutura alumínio anodizado 6005-T6 + inox 304",
    categoryKey: "solar",
  },

  // 3. Aterramento
  {
    matcher: (term) =>
      term.includes("haste") ||
      (term.includes("aterramento") && (term.includes("conector") || term.includes("grampo") || term.includes("haste"))),
    imageUrl: "/products/grounding-rod.svg",
    brand: "Intelli / Termotécnica",
    specShort: "Haste cobre alta camada / conector de aterramento",
    categoryKey: "infraestrutura",
  },

  // 4. Proteção Elétrica (Disjuntores, IDR/DR, DPS)
  {
    matcher: (term) => term.includes("disjuntor") && (term.includes("3p") || term.includes("tripolar") || term.includes("trifas")),
    imageUrl: "/products/breaker-3p.jpg",
    brand: "Schneider / WEG",
    specShort: "Curva C · 3P · 6kA · NBR NM 60898",
    categoryKey: "protecao",
  },
  {
    matcher: (term) => term.includes("disjuntor") && (term.includes("2p") || term.includes("bipolar") || term.includes("bifas")),
    imageUrl: "/products/breaker-2p.jpg",
    brand: "Siemens / WEG",
    specShort: "Curva C · 2P · 4.5kA · NBR NM 60898",
    categoryKey: "protecao",
  },
  {
    matcher: (term) => term.includes("disjuntor"),
    imageUrl: "/products/breaker-1p.jpg",
    brand: "WEG / Schneider",
    specShort: "Curva C · 1P · 4.5kA · NBR NM 60898",
    categoryKey: "protecao",
  },
  {
    matcher: (term) =>
      (/\b(i?dr)\b/.test(term) || term.includes("diferencial")) &&
      (term.includes("tetrapolar") || term.includes("4p") || term.includes("tripolar") || term.includes("3p") || term.includes("trifas")),
    imageUrl: "/products/idr-4p.svg",
    brand: "WEG / Schneider",
    specShort: "IDR Multipolar · 4P · 30mA · Classe AC",
    categoryKey: "protecao",
  },
  {
    matcher: (term) => /\b(i?dr)\b/.test(term) || term.includes("diferencial"),
    imageUrl: "/products/idr-2p.jpg",
    brand: "Schneider / WEG",
    specShort: "IDR Bipolar · 2P · 30mA · Classe AC",
    categoryKey: "protecao",
  },
  {
    matcher: (term) => term.includes("dps") || term.includes("surto"),
    imageUrl: "/products/dps.jpg",
    brand: "Clamper Front V",
    specShort: "Classe II · 1P · 20kA/45kA · 275V",
    categoryKey: "protecao",
  },

  // 5. Conexões de eletroduto ANTES de eletroduto genérico
  {
    matcher: (term) => term.includes("curva") || term.includes("luva") || term.includes("bucha e arruela"),
    imageUrl: "/products/conduit-fittings.svg",
    brand: "Tigre",
    specShort: "Conexões em PVC rosqueável / soldável",
    categoryKey: "infraestrutura",
  },
  {
    matcher: (term) => term.includes("condulete"),
    imageUrl: "/products/condulete.svg",
    brand: "Tramontina / Wetzel",
    specShort: "Condulete alumínio fundido c/ tampa",
    categoryKey: "infraestrutura",
  },

  // 6. Cabos, Quadros, Trilhos, Barramentos
  {
    matcher: (term) => term.includes("cabo") || term.includes("fio") || term.includes("condutor"),
    imageUrl: "/products/cable.png",
    brand: "Cobrecom / Prysmian",
    specShort: "Cobre flexível 750V · Antichama BWF",
    categoryKey: "cabos",
  },
  {
    matcher: (term) => term.includes("quadro"),
    imageUrl: "/products/panel.jpg",
    brand: "Steck / Tigre",
    specShort: "Quadro DIN · IP40 · Porta fumê",
    categoryKey: "quadro",
  },
  {
    matcher: (term) => term.includes("trilho"),
    imageUrl: "/products/din-rail.jpg",
    brand: "Altex / Steck",
    specShort: "Trilho DIN 35x7.5mm zincado perfurado",
    categoryKey: "quadro",
  },
  {
    matcher: (term) => term.includes("barramento") && (term.includes("neutro") || term.includes("terra")),
    imageUrl: "/products/busbar-neutral.jpg",
    brand: "Steck",
    specShort: "Barramento neutro/terra c/ base isolada",
    categoryKey: "quadro",
  },
  {
    matcher: (term) => term.includes("barramento"),
    imageUrl: "/products/busbar-phase.jpg",
    brand: "Legrand / Steck",
    specShort: "Barramento cobre isolado / tipo pente 80A",
    categoryKey: "quadro",
  },

  // 7. Conectores e Terminais
  {
    matcher: (term) => term.includes("wago") || term.includes("emenda"),
    imageUrl: "/products/connector-wago.svg",
    brand: "WAGO 221",
    specShort: "Conector alavanca 3 vias · 32A 450V",
    categoryKey: "conectores",
  },
  {
    matcher: (term) => term.includes("borne") || term.includes("sak"),
    imageUrl: "/products/terminal-block.jpg",
    brand: "Phoenix / Weidmüller",
    specShort: "Borne de passagem parafuso trilho DIN",
    categoryKey: "conectores",
  },
  {
    matcher: (term) => term.includes("terminal") && (term.includes("tubular") || term.includes("ilhos")),
    imageUrl: "/products/terminal-ferrule.svg",
    brand: "HellermannTyton",
    specShort: "Terminal tubular ilhós cobre estanhado",
    categoryKey: "conectores",
  },
  {
    matcher: (term) => term.includes("terminal") && (term.includes("olhal") || term.includes("garfo")),
    imageUrl: "/products/terminal-lug.svg",
    brand: "Magnet / Hellermann",
    specShort: "Terminal olhal/garfo pré-isolado M5",
    categoryKey: "conectores",
  },

  // 8. Acabamentos e Iluminação
  {
    matcher: (term) => term.includes("tomada"),
    imageUrl: "/products/outlet-10a.svg",
    brand: "WEG / Tramontina",
    specShort: "Tomada 2P+T NBR 14136 com placa",
    categoryKey: "acabamentos",
  },
  {
    matcher: (term) => term.includes("interruptor"),
    imageUrl: "/products/switch-simple.svg",
    brand: "Tramontina Liz / Pial",
    specShort: "Interruptor modular 10A 250V~ com placa",
    categoryKey: "acabamentos",
  },
  {
    matcher: (term) =>
      term.includes("ponto de luz") ||
      term.includes("plafon") ||
      term.includes("soquete") ||
      term.includes("luminaria") ||
      term.includes("lampada"),
    imageUrl: "/products/lamp-plafon.svg",
    brand: "Taschibra / Tramontina",
    specShort: "Ponto de iluminação / plafon soquete E27 ou LED",
    categoryKey: "acabamentos",
  },

  // 9. Infraestrutura, Caixas, Consumíveis e Telecom
  {
    matcher: (term) => term.includes("caixa") && (term.includes("4x2") || term.includes("4x4") || term.includes("luz") || term.includes("passagem") || term.includes("embutir")),
    imageUrl: "/products/box-4x2.svg",
    brand: "Tigre / Tramontina",
    specShort: "Caixa PVC embutir c/ orelhas reforçadas",
    categoryKey: "infraestrutura",
  },
  {
    matcher: (term) => term.includes("eletroduto") || term.includes("canaleta"),
    imageUrl: "/products/conduit-flexible.svg",
    brand: "Tigre / Kanaflex",
    specShort: "Eletroduto / canaleta isolante PVC antichama",
    categoryKey: "infraestrutura",
  },
  {
    matcher: (term) => term.includes("parafuso") || term.includes("bucha") || term.includes("fixador") || term.includes("abracadeira"),
    imageUrl: "/products/fasteners-kit.svg",
    brand: "Fischer / Âncora",
    specShort: "Kit fixação, buchas nylon e abraçadeiras",
    categoryKey: "consumiveis",
  },
  {
    matcher: (term) => term.includes("fita isolante"),
    imageUrl: "/products/tape-insulating.svg",
    brand: "3M Imperial",
    specShort: "Fita isolante antichama 750V 18mmx20m",
    categoryKey: "consumiveis",
  },
  {
    matcher: (term) => term.includes("rack") || term.includes("cftv") || term.includes("telecom"),
    imageUrl: "/products/rack-telecom.svg",
    brand: "Intelbras / Max Eletron",
    specShort: "Rack parede 19 polegadas 6U",
    categoryKey: "telecom",
  },
];

export function getMaterialProductInfo(materialOrName) {
  const isObject = typeof materialOrName === "object" && materialOrName !== null;
  const rawName = isObject ? materialOrName.name || "" : String(materialOrName || "");
  const term = normalize(rawName);
  const explicitImage = isObject ? (materialOrName.image || materialOrName.imageUrl || materialOrName.thumbnail || materialOrName.photo) : null;
  const explicitBrand = isObject ? (materialOrName.brand || materialOrName.manufacturer) : null;
  const explicitCategory = isObject ? materialOrName.category : null;

  const catalogEntry = PRODUCT_CATALOG_DEFAULTS.find((entry) => entry.matcher(term)) || {
    // Sem correspondência no catálogo: sem foto (o thumb usa o símbolo neutro)
    imageUrl: null,
    brand: "Base de fornecedores",
    specShort: "Material elétrico padronizado NBR 5410",
    categoryKey: "material",
  };

  const categoryKey = normalize(explicitCategory) || catalogEntry.categoryKey;
  const categoryConfig = CATEGORY_STYLES[categoryKey] || CATEGORY_STYLES.material;

  return {
    name: rawName,
    imageUrl: explicitImage || catalogEntry.imageUrl,
    brand: explicitBrand || catalogEntry.brand,
    specShort: catalogEntry.specShort,
    categoryKey,
    categoryLabel: categoryConfig.label,
    badgeClass: categoryConfig.badgeClass,
    badgeColor: categoryConfig.color,
  };
}

export function getMaterialDataUriForPrint(materialOrName) {
  const info = getMaterialProductInfo(materialOrName);
  if (info.imageUrl && (info.imageUrl.startsWith("data:") || info.imageUrl.startsWith("http"))) {
    return info.imageUrl;
  }
  // For relative paths like /products/..., provide the reliable SVG data URI as 100% self-contained print asset
  return getMaterialSymbolDataUri(info.name);
}
