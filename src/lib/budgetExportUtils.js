import { guardTrialExport } from "./trialGate.js";
import { stampPdfWithPlanWatermark } from "./planEnforcement.js";
import { jsPDF } from "jspdf";
import { NACIF_LOGO_DARK_BASE64, NACIF_SYMBOL_BASE64 } from "./solarLogoAsset.js";
import { calcItemSubtotal, classificarEscopoMaterial, roundMoney } from "./budgetFinancialMath.js";

// Paleta oficial Nacif (cores sólidas, sem gradiente e sem transparência).
const NACIF_PDF = {
  navy: [3, 25, 35], // #031923
  accent: [46, 206, 174], // #2ECEAE
  black: [1, 1, 1], // #010101
  white: [255, 255, 255], // #FFFFFF
  surface: [246, 249, 252], // #F6F9FC
  line: [214, 223, 232],
  muted: [88, 104, 118],
};

const DEFAULT_ACCENT_HEX = "#2ECEAE";

const formatBRL = (value = 0) =>
  `R$ ${Number(value || 0).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const formatMoney = (value = 0) =>
  Number(value || 0).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const formatQty = (value = 0) => {
  const numeric = Number(value) || 0;
  return Number.isInteger(numeric)
    ? String(numeric)
    : numeric.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
};

const sanitizeFileName = (name = "") =>
  (name || "projeto")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9_\-\.]/g, "_")
    .toLowerCase();

/**
 * Converte "#RRGGBB" em [r, g, b]. Cores inválidas voltam ao turquesa Nacif.
 */
const CATEGORY_LABELS = {
  protecao: "proteção",
  infraestrutura: "infraestrutura",
  acabamentos: "acabamentos",
  consumiveis: "consumíveis",
  conectores: "conectores",
  identificacao: "identificação",
  cabos: "cabos",
  quadro: "quadro",
};

function formatCategoryLabel(category) {
  const raw = String(category || "").trim();
  return CATEGORY_LABELS[raw.toLowerCase()] || raw;
}

export function parseBrandColor(hex, fallback = NACIF_PDF.accent) {
  const clean = String(hex || "").trim().replace(/^#/, "");
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return fallback;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
}

// Escolhe texto escuro ou claro conforme a luminância do fundo (contraste legível).
const readableOn = (rgb) => {
  const [r, g, b] = rgb.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.4 ? NACIF_PDF.navy : NACIF_PDF.white;
};

/**
 * Gera o documento jsPDF do Orçamento em layout minimalista (A4 retrato).
 * Cor de destaque e logo podem ser escolhidos pelo cliente (brandColor / logoUrl).
 */
export function buildBudgetPDFDoc({
  project = {},
  budget = {},
  budgetName = "",
  budgetStatus = "",
  materials = [],
  services = [],
  totals = {},
  commercialTerms = {},
  brandName = "NACIF Energy",
  logoUrl = null,
  brandColor = DEFAULT_ACCENT_HEX,
  exportAuth = null,
  exportScope = "all", // "all" | "eletrico" | "solar"
} = {}) {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const accent = parseBrandColor(brandColor);
  const pageWidth = 210;
  const pageHeight = 297;
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2; // 182mm
  const bottomLimit = pageHeight - 20;
  let curY = 0;

  const projectName = String(budgetName || budget.name || budget.project_name || project.name || "Projeto Elétrico");
  const clientName = String(budget.client_name || project.client_name || "Não informado");
  const address = String(budget.client_address || project.address || "Local não informado");
  const supplyInfo = `${project.supply_type || "Padrão"} · ${project.voltage ? `${project.voltage}V` : "220V"}`;
  const dateStr = budget.created_date ? new Date(budget.created_date).toLocaleDateString("pt-BR") : new Date().toLocaleDateString("pt-BR");
  const proposalId = budget.id
    ? `PROP-${String(budget.id).slice(-6).toUpperCase()}`
    : `PROP-${project.id ? String(project.id).slice(-6).toUpperCase() : Date.now().toString().slice(-6)}`;

  const addLogo = (lx, ly, lw, lh) => {
    const logoType = /^data:image\/(png|jpe?g);/i.exec(String(logoUrl || ""));
    try {
      if (logoType) {
        const fmt = logoType[1].toLowerCase().startsWith("jp") ? "JPEG" : "PNG";
        // Mantém a proporção da logo escolhida pelo cliente dentro da caixa lw x lh.
        const { width: iw, height: ih } = doc.getImageProperties(logoUrl);
        const scale = Math.min(lw / iw, lh / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        doc.addImage(logoUrl, fmt, lx, ly + (lh - dh) / 2, dw, dh, undefined, "FAST");
      } else {
        doc.addImage(NACIF_LOGO_DARK_BASE64, "PNG", lx, ly, lw, lh, undefined, "FAST");
      }
    } catch {
      try {
        doc.addImage(NACIF_SYMBOL_BASE64, "PNG", lx, ly, lh, lh, undefined, "FAST");
      } catch {
        /* sem logo: o documento segue apenas com o nome */
      }
    }
  };

  // Cabeçalho: faixa sólida na cor Nacif (a logo padrão é clara) + filete de destaque.
  const drawHeader = (isFirstPage) => {
    const h = isFirstPage ? 20 : 12;
    doc.setFillColor(...NACIF_PDF.navy);
    doc.rect(0, 0, pageWidth, h, "F");
    doc.setFillColor(...accent);
    doc.rect(0, h, pageWidth, 0.8, "F");

    if (isFirstPage) {
      addLogo(marginX, 4, 36, 11);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10.5);
      doc.setTextColor(...NACIF_PDF.white);
      const docHeading = exportScope === "eletrico"
        ? "ORÇAMENTO ELÉTRICO (INTEGRADOR)"
        : exportScope === "solar"
          ? "ORÇAMENTO KIT SOLAR"
          : "ORÇAMENTO";
      doc.text(docHeading, pageWidth - marginX, 9, { align: "right" });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.text(`${proposalId}  ·  ${dateStr}`, pageWidth - marginX, 14.5, { align: "right" });
      curY = h + 9;
    } else {
      addLogo(marginX, 2, 22, 7);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(...NACIF_PDF.white);
      doc.text(`${proposalId} (continuação)`, pageWidth - marginX, 7.5, { align: "right" });
      curY = h + 8;
    }
  };

  const newPage = () => {
    doc.addPage();
    drawHeader(false);
  };

  const ensureSpace = (needed) => {
    if (curY + needed > bottomLimit) newPage();
  };

  const drawFooter = (pageNo, totalPages) => {
    doc.setDrawColor(...NACIF_PDF.line);
    doc.setLineWidth(0.2);
    doc.line(marginX, pageHeight - 13, marginX + contentWidth, pageHeight - 13);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...NACIF_PDF.muted);
    doc.text(`${brandName} · Proposta ${proposalId}`, marginX, pageHeight - 8.5);
    doc.text(`Página ${pageNo} de ${totalPages}`, marginX + contentWidth, pageHeight - 8.5, { align: "right" });
  };

  const drawSectionTitle = (title, badge = "", minSpace = 26) => {
    ensureSpace(minSpace);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...NACIF_PDF.navy);
    doc.text(title, marginX, curY + 4);
    if (badge) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(...NACIF_PDF.muted);
      doc.text(badge, marginX + contentWidth, curY + 4, { align: "right" });
    }
    doc.setDrawColor(...accent);
    doc.setLineWidth(0.6);
    doc.line(marginX, curY + 6, marginX + 14, curY + 6);
    curY += 10;
  };

  drawHeader(true);

  // Dados do projeto e do contratante (textos longos quebram linha, sem truncar).
  const colGap = 8;
  const colW = (contentWidth - colGap) / 2;
  const infoBlocks = [
    [
      ["Projeto / Obra", projectName],
      ["Cliente", clientName],
    ],
    [
      ["Alimentação", supplyInfo],
      ["Endereço / Local", address],
      ...(budgetStatus ? [["Status", String(budgetStatus)]] : []),
    ],
  ];
  const measure = (pairs, width) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.4);
    return pairs.reduce((acc, [, value]) => acc + 3.6 + doc.splitTextToSize(String(value), width).length * 4 + 2.4, 0);
  };
  const infoH = Math.max(measure(infoBlocks[0], colW), measure(infoBlocks[1], colW)) + 6;
  doc.setFillColor(...NACIF_PDF.surface);
  doc.rect(marginX, curY, contentWidth, infoH, "F");
  infoBlocks.forEach((pairs, colIdx) => {
    let y = curY + 6;
    const x = marginX + 5 + colIdx * (colW + colGap);
    pairs.forEach(([label, value]) => {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(...NACIF_PDF.muted);
      doc.text(label.toUpperCase(), x, y);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.4);
      doc.setTextColor(...NACIF_PDF.black);
      const lines = doc.splitTextToSize(String(value), colW - 8);
      doc.text(lines, x, y + 4);
      y += 3.6 + lines.length * 4 + 2.4;
    });
  });
  curY += infoH + 8;

  // Tabelas de itens
  const col = { idx: 8, name: 88, qty: 16, unit: 12, price: 29, total: 29 };

  const drawTableHeader = (isServices) => {
    doc.setFillColor(...NACIF_PDF.surface);
    doc.rect(marginX, curY, contentWidth, 6.5, "F");
    doc.setDrawColor(...NACIF_PDF.navy);
    doc.setLineWidth(0.3);
    doc.line(marginX, curY + 6.5, marginX + contentWidth, curY + 6.5);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(...NACIF_PDF.navy);
    let x = marginX + 1.5;
    doc.text("#", x, curY + 4.4);
    x += col.idx;
    doc.text(isServices ? "SERVIÇO" : "MATERIAL", x, curY + 4.4);
    x += col.name;
    doc.text("QTD", x + col.qty - 1.5, curY + 4.4, { align: "right" });
    x += col.qty;
    doc.text("UN.", x + 1, curY + 4.4);
    x += col.unit;
    doc.text("UNIT. (R$)", x + col.price - 1.5, curY + 4.4, { align: "right" });
    x += col.price;
    doc.text("TOTAL (R$)", x + col.total - 1.5, curY + 4.4, { align: "right" });
    curY += 7.5;
  };

  const drawRow = (item, idx, isServices) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.8);
    const category = item.category ? ` · ${formatCategoryLabel(item.category)}` : "";
    const lines = doc.splitTextToSize(`${item.name || "Item"}${category}`, col.name - 3);
    const rowH = Math.max(6, lines.length * 3.8 + 2.4);
    if (curY + rowH > bottomLimit) {
      newPage();
      drawTableHeader(isServices);
    }
    const rowTotal = (Number(item.qty) || 0) * (Number(item.price) || 0);
    const textY = curY + 4;
    let x = marginX + 1.5;
    // O cabeçalho repetido muda fonte e cor: restaurar antes de desenhar a linha.
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.8);
    doc.setTextColor(...NACIF_PDF.muted);
    doc.text(String(idx + 1), x, textY);
    x += col.idx;
    doc.setTextColor(...NACIF_PDF.black);
    doc.text(lines, x, textY);
    x += col.name;
    doc.text(formatQty(item.qty), x + col.qty - 1.5, textY, { align: "right" });
    x += col.qty;
    doc.text(String(item.unit || "un"), x + 1, textY);
    x += col.unit;
    doc.text(formatMoney(item.price), x + col.price - 1.5, textY, { align: "right" });
    x += col.price;
    doc.setFont("helvetica", "bold");
    doc.text(formatMoney(rowTotal), x + col.total - 1.5, textY, { align: "right" });
    doc.setDrawColor(...NACIF_PDF.line);
    doc.setLineWidth(0.15);
    doc.line(marginX, curY + rowH, marginX + contentWidth, curY + rowH);
    curY += rowH;
  };

  const classifiedMaterials = (Array.isArray(materials) ? materials : []).map((m) => ({
    ...m,
    escopo: classificarEscopoMaterial(m),
  }));
  const solarMaterials = classifiedMaterials.filter((m) => m.escopo === "solar");
  const electricalMaterials = classifiedMaterials.filter((m) => m.escopo === "eletrico");

  const sumItems = (list) => roundMoney(list.reduce((acc, m) => acc + calcItemSubtotal(m.qty, m.price), 0));
  const solarSubtotalRaw = sumItems(solarMaterials);
  const electricalSubtotalRaw = sumItems(electricalMaterials);
  const prodAdjPct = Number(totals.productAdjustmentPct ?? 0);
  const solarSubtotal = roundMoney(Math.max(0, solarSubtotalRaw * (1 + prodAdjPct / 100)));
  const electricalSubtotal = roundMoney(Math.max(0, electricalSubtotalRaw * (1 + prodAdjPct / 100)));

  const drawSubtotalRow = (label, value) => {
    ensureSpace(8);
    doc.setFillColor(...NACIF_PDF.surface);
    doc.rect(marginX, curY, contentWidth, 6.5, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...NACIF_PDF.navy);
    doc.text(label, marginX + 2, curY + 4.4);
    doc.text(formatBRL(value), marginX + contentWidth - 1.5, curY + 4.4, { align: "right" });
    curY += 9;
  };

  const hasBothScopes = exportScope === "all" && solarMaterials.length > 0 && electricalMaterials.length > 0;

  if (exportScope === "solar") {
    drawSectionTitle("1. Equipamentos & Kit Solar (CC — NBR 16690)", `${solarMaterials.length} ${solarMaterials.length === 1 ? "item" : "itens"}`);
    drawTableHeader(false);
    solarMaterials.forEach((m, idx) => drawRow(m, idx, false));
    drawSubtotalRow("Subtotal Kit Solar (NBR 16690):", solarSubtotal);
  } else if (exportScope === "eletrico") {
    drawSectionTitle("1. Materiais Elétricos & Infraestrutura (CA — NBR 5410)", `${electricalMaterials.length} ${electricalMaterials.length === 1 ? "item" : "itens"}`);
    drawTableHeader(false);
    electricalMaterials.forEach((m, idx) => drawRow(m, idx, false));
    drawSubtotalRow("Orçamento de Materiais Elétricos (Integrador):", electricalSubtotal);
  } else if (hasBothScopes) {
    drawSectionTitle("1A. Equipamentos & Kit Solar (CC — NBR 16690)", `${solarMaterials.length} ${solarMaterials.length === 1 ? "item" : "itens"}`);
    drawTableHeader(false);
    solarMaterials.forEach((m, idx) => drawRow(m, idx, false));
    drawSubtotalRow("Subtotal Solar (Kit FV):", solarSubtotal);

    curY += 2;
    drawSectionTitle("1B. Materiais Elétricos & Infraestrutura (CA — NBR 5410)", `${electricalMaterials.length} ${electricalMaterials.length === 1 ? "item" : "itens"}`);
    drawTableHeader(false);
    electricalMaterials.forEach((m, idx) => drawRow(m, idx, false));
    drawSubtotalRow("Subtotal Elétrico (Infraestrutura CA):", electricalSubtotal);
  } else if (solarMaterials.length > 0) {
    drawSectionTitle("1. Equipamentos & Kit Solar (CC — NBR 16690)", `${solarMaterials.length} ${solarMaterials.length === 1 ? "item" : "itens"}`);
    drawTableHeader(false);
    solarMaterials.forEach((m, idx) => drawRow(m, idx, false));
    drawSubtotalRow("Subtotal Solar (Kit FV):", solarSubtotal);
  } else {
    drawSectionTitle("1. Materiais Elétricos & Infraestrutura (CA — NBR 5410)", `${electricalMaterials.length} ${electricalMaterials.length === 1 ? "item" : "itens"}`);
    drawTableHeader(false);
    electricalMaterials.forEach((m, idx) => drawRow(m, idx, false));
  }

  const actualServices = exportScope === "all"
    ? (Array.isArray(services) && services.length > 0
      ? services
      : (Array.isArray(budget.services) && budget.services.length > 0 ? budget.services : []))
    : [];

  if (actualServices.length > 0) {
    curY += 4;
    drawSectionTitle("2. Serviços e execução", `${actualServices.length} ${actualServices.length === 1 ? "atividade" : "atividades"}`);
    drawTableHeader(true);
    actualServices.forEach((s, idx) => drawRow(s, idx, true));
  }

  curY += 8;

  // Composição financeira (todas as linhas, sem corte) e total em destaque.
  const isSingleScopeDoc = exportScope === "eletrico" || exportScope === "solar";
  const discountAmount = isSingleScopeDoc ? 0 : Number(totals.discountAmount || totals.discount_amount || 0);
  const surchargeAmount = isSingleScopeDoc ? 0 : Number(totals.surchargeAmount || totals.surcharge_amount || 0);
  const marginAmount = isSingleScopeDoc ? 0 : Number(totals.marginAmount || totals.marginBrl || totals.margin_amount || 0);
  const marginPct = Number(totals.marginPct ?? totals.margin ?? 0);
  const docGrandTotal = exportScope === "eletrico"
    ? electricalSubtotal
    : exportScope === "solar"
      ? solarSubtotal
      : Number(totals.total || 0);

  const finRows = exportScope === "eletrico"
    ? [["Materiais Elétricos (NBR 5410)", formatBRL(electricalSubtotal)]]
    : exportScope === "solar"
      ? [["Kit Fotovoltaico (NBR 16690)", formatBRL(solarSubtotal)]]
      : [
          ...(solarMaterials.length > 0 && electricalMaterials.length > 0
            ? [
                ["Kit Solar (CC — NBR 16690)", formatBRL(solarSubtotal)],
                ["Materiais Elétricos (CA — NBR 5410)", formatBRL(electricalSubtotal)],
              ]
            : [["Materiais e equipamentos", formatBRL(totals.materialTotal || totals.baseMaterialTotal || 0)]]),
          ["Serviços e mão de obra", formatBRL(totals.servicesTotal || totals.laborCost || 0)],
          ...(marginAmount > 0 ? [[`Margem BDI (${marginPct}%)`, formatBRL(marginAmount)]] : []),
          ...(surchargeAmount > 0 ? [["Acréscimos e taxas", `+ ${formatBRL(surchargeAmount)}`]] : []),
          ...(discountAmount > 0 ? [["Desconto concedido", `- ${formatBRL(discountAmount)}`]] : []),
        ];

  const validityDays = commercialTerms?.validityDays || budget.validity_days || 15;
  const executionDeadline = commercialTerms?.executionTime || budget.execution_deadline || "15 dias úteis";
  const paymentTerms = commercialTerms?.paymentTerms || budget.payment_terms || "50% entrada e 50% na conclusão";
  const notesText = commercialTerms?.notes || budget.notes;
  const conditions = [
    `Validade da proposta: ${validityDays} dias corridos.`,
    `Prazo de execução: ${executionDeadline}.`,
    `Pagamento: ${paymentTerms}.`,
    "Dimensionamento conforme ABNT NBR 5410.",
    "Mão de obra qualificada NR-10, com emissão de ART/TRT.",
    notesText ? `Observações: ${String(notesText)}` : "Garantia de 12 meses para os serviços elétricos instalados.",
  ];
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.6);
  const condLines = conditions.flatMap((c) => doc.splitTextToSize(`• ${c}`, colW - 2));
  const leftH = 8 + condLines.length * 4;
  const rightH = 8 + finRows.length * 5.6 + 15;
  const blockH = Math.max(leftH, rightH);
  ensureSpace(blockH + 4);

  // Esquerda: condições comerciais
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...NACIF_PDF.navy);
  doc.text("Condições comerciais", marginX, curY + 4);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.6);
  doc.setTextColor(...NACIF_PDF.black);
  doc.text(condLines, marginX, curY + 10);

  // Direita: composição financeira
  const rightX = marginX + colW + colGap;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...NACIF_PDF.navy);
  doc.text("Composição financeira", rightX, curY + 4);
  finRows.forEach(([label, value], idx) => {
    const y = curY + 11 + idx * 5.6;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...NACIF_PDF.muted);
    doc.text(label, rightX, y);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...NACIF_PDF.black);
    doc.text(value, rightX + colW, y, { align: "right" });
  });
  const totalY = curY + 11 + finRows.length * 5.6 - 2;
  doc.setFillColor(...NACIF_PDF.navy);
  doc.rect(rightX, totalY, colW, 11, "F");
  doc.setFillColor(...accent);
  doc.rect(rightX, totalY, 1.6, 11, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.4);
  doc.setTextColor(...NACIF_PDF.white);
  const totalBannerLabel = exportScope === "eletrico"
    ? "ORÇAMENTO ELÉTRICO (INTEGRADOR)"
    : exportScope === "solar"
      ? "TOTAL KIT SOLAR"
      : "TOTAL DA PROPOSTA";
  doc.text(totalBannerLabel, rightX + 5, totalY + 6.9);
  doc.setFontSize(10.5);
  doc.text(formatBRL(docGrandTotal), rightX + colW - 3, totalY + 7, { align: "right" });

  curY += blockH + 8;

  // Assinaturas (sempre em uma página com espaço suficiente)
  ensureSpace(30);
  const signW = (contentWidth - 16) / 2;
  const signLine = (x, name, role) => {
    doc.setDrawColor(...NACIF_PDF.navy);
    doc.setLineWidth(0.3);
    doc.line(x, curY + 16, x + signW, curY + 16);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.6);
    doc.setTextColor(...NACIF_PDF.black);
    const nameLines = doc.splitTextToSize(String(name).toUpperCase(), signW);
    doc.text(nameLines, x + signW / 2, curY + 20, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.8);
    doc.setTextColor(...NACIF_PDF.muted);
    doc.text(role, x + signW / 2, curY + 20 + nameLines.length * 3.6, { align: "center" });
  };
  signLine(marginX, clientName, "Contratante / aceite da proposta");
  signLine(marginX + signW + 16, brandName, "Responsável técnico");

  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    drawFooter(i, totalPages);
  }

  const sanitized = sanitizeFileName(projectName);
  const scopeSuffix = exportScope === "eletrico" ? "_eletrico_integrador" : exportScope === "solar" ? "_kit_solar" : "";
  const baseName = sanitized.startsWith("orcamento") ? sanitized : `orcamento_${sanitized}`;
  if (exportAuth) { stampPdfWithPlanWatermark(doc, exportAuth); }
  const fileName = `${baseName}${scopeSuffix}.pdf`;
  return { doc, fileName };
}

/**
 * Gera e baixa o Orçamento em PDF
 */
export function downloadBudgetPDF(options = {}) {
  if (!guardTrialExport("Orçamento em PDF", { projectName: options?.budgetName || options?.budget?.name || options?.project?.name, itemCount: options?.materials?.length })) return null;
  const { doc, fileName } = buildBudgetPDFDoc(options);
  doc.save(fileName);
  return fileName;
}

/**
 * Gera e baixa o Orçamento em formato CSV (compatível com Excel / Google Sheets)
 */
export function downloadBudgetCSV({
  project = {},
  budget = {},
  budgetName = "",
  materials = [],
  services = [],
  totals = {},
  exportAuth = null,
  exportScope = "all",
} = {}) {
  if (!guardTrialExport("Planilha do orçamento", { projectName: budgetName || budget?.name || project?.name, itemCount: materials?.length })) return null;
  const projectName = budgetName || budget.name || budget.project_name || project.name || "Projeto Elétrico";
  const rows = [
    ["Escopo", "Tipo", "Item", "Descrição", "Categoria", "Quantidade", "Unidade", "Preço Unitário (R$)", "Total (R$)"],
  ];

  const classifiedMaterials = (Array.isArray(materials) ? materials : []).map((m) => ({
    ...m,
    escopo: classificarEscopoMaterial(m),
  }));
  const scopedMaterials = exportScope === "all"
    ? classifiedMaterials
    : classifiedMaterials.filter((m) => m.escopo === exportScope);

  scopedMaterials.forEach((m, idx) => {
    const qty = Number(m.qty) || 0;
    const price = Number(m.price) || 0;
    const itemTotal = qty * price;
    rows.push([
      m.escopo === "solar" ? "Solar (NBR 16690)" : "Elétrico (NBR 5410)",
      "Material",
      idx + 1,
      `"${String(m.name || "").replace(/"/g, '""')}"`,
      `"${String(m.category || "Material").replace(/"/g, '""')}"`,
      qty.toFixed(2).replace(".", ","),
      m.unit || "un",
      price.toFixed(2).replace(".", ","),
      itemTotal.toFixed(2).replace(".", ","),
    ]);
  });

  const actualServices = exportScope === "all"
    ? (Array.isArray(services) && services.length > 0
      ? services
      : (Array.isArray(budget.services) && budget.services.length > 0 ? budget.services : []))
    : [];

  actualServices.forEach((s, idx) => {
    const qty = Number(s.qty) || 0;
    const price = Number(s.price) || 0;
    const itemTotal = qty * price;
    rows.push([
      "Serviços",
      "Serviço",
      idx + 1,
      `"${String(s.name || "").replace(/"/g, '""')}"`,
      `"${String(s.category || "Serviço").replace(/"/g, '""')}"`,
      qty.toFixed(2).replace(".", ","),
      s.unit || "un",
      price.toFixed(2).replace(".", ","),
      itemTotal.toFixed(2).replace(".", ","),
    ]);
  });

  const scopedMatTotal = roundMoney(scopedMaterials.reduce((acc, m) => acc + calcItemSubtotal(m.qty, m.price), 0));
  rows.push([]);
  if (exportScope === "eletrico") {
    rows.push(["", "", "", "", "", "", "", "Orçamento de Materiais Elétricos (Integrador):", scopedMatTotal.toFixed(2).replace(".", ",")]);
  } else if (exportScope === "solar") {
    rows.push(["", "", "", "", "", "", "", "Total Kit Solar (NBR 16690):", scopedMatTotal.toFixed(2).replace(".", ",")]);
  } else {
    rows.push(["", "", "", "", "", "", "", "Subtotal Solar (Kit FV):", (Number(totals.solarMaterialTotal || 0)).toFixed(2).replace(".", ",")]);
    rows.push(["", "", "", "", "", "", "", "Subtotal Elétrico (Infraestrutura):", (Number(totals.electricalMaterialTotal || 0)).toFixed(2).replace(".", ",")]);
    rows.push(["", "", "", "", "", "", "", "Total Materiais:", (Number(totals.materialTotal || totals.baseMaterialTotal || 0)).toFixed(2).replace(".", ",")]);
    rows.push(["", "", "", "", "", "", "", "Total Serviços:", (Number(totals.servicesTotal || totals.laborCost || 0)).toFixed(2).replace(".", ",")]);
    if (Number(totals.discountAmount || 0) > 0) {
      rows.push(["", "", "", "", "", "", "", "Desconto Aplicado (-):", `-${Number(totals.discountAmount).toFixed(2).replace(".", ",")}`]);
    }
    if (Number(totals.surchargeAmount || 0) > 0) {
      rows.push(["", "", "", "", "", "", "", "Acréscimos / Taxas (+):", `+${Number(totals.surchargeAmount).toFixed(2).replace(".", ",")}`]);
    }
    rows.push(["", "", "", "", "", "", "", `Margem BDI (${totals.marginPct ?? totals.margin ?? 0}%):`, (Number(totals.marginAmount || 0)).toFixed(2).replace(".", ",")]);
    rows.push(["", "", "", "", "", "", "", "TOTAL DO ORÇAMENTO:", (Number(totals.total || 0)).toFixed(2).replace(".", ",")]);
  }

  if (exportAuth?.watermark) rows.unshift([exportAuth.watermark]);
  const csvContent = "\uFEFF" + rows.map((r) => r.join(";")).join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const sanitized = sanitizeFileName(projectName);
  const scopeSuffix = exportScope === "eletrico" ? "_eletrico_integrador" : exportScope === "solar" ? "_kit_solar" : "";
  const baseName = sanitized.startsWith("orcamento") ? sanitized : `orcamento_${sanitized}`;
  a.download = `${baseName}${scopeSuffix}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
