import { guardTrialExport } from "./trialGate.js";
import { jsPDF } from "jspdf";
import { NACIF_LOGO_DARK_BASE64, NACIF_SYMBOL_BASE64 } from "./solarLogoAsset.js";

const MARGEM = 16;
const LETRAS = ["A", "B", "C", "D", "E"];
const COR_NAVY = [14, 23, 38];
const COR_TEAL = [0, 216, 184];
const COR_VERDE_ESCURO = [0, 111, 81];
const COR_TEXTO = [52, 64, 84];
const COR_TITULO = [16, 24, 40];
const COR_MUTED = [100, 116, 139];

const NORMA_POR_ID = {
  condutores: "ABNT NBR 5410",
  dr: "ABNT NBR 5410",
  dps: "ABNT NBR 5410",
  aterramento: "ABNT NBR 5410",
  fotovoltaico: "ABNT NBR 16690",
};

function desenharCabecalhoPagina(doc, subtituloDireita) {
  const largura = doc.internal.pageSize.getWidth();
  doc.setFillColor(...COR_NAVY);
  doc.rect(0, 0, largura, 20.3, "F");
  doc.setFillColor(...COR_TEAL);
  doc.rect(0, 20.3, largura, 0.7, "F");

  try {
    doc.addImage(NACIF_LOGO_DARK_BASE64, "PNG", MARGEM, 4.3, 36, 11.1, undefined, "FAST");
  } catch {
    try {
      doc.addImage(NACIF_SYMBOL_BASE64, "PNG", MARGEM, 4.2, 12, 11.2, undefined, "FAST");
    } catch {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.setTextColor(255, 255, 255);
      doc.text("NACIF ENERGY", MARGEM, 12);
    }
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.8);
  doc.setTextColor(255, 255, 255);
  doc.text("APOSTILA TÉCNICA DE CAPACITAÇÃO", largura - MARGEM, 9.2, { align: "right" });

  const sub = String(subtituloDireita || "Engenharia Elétrica & Solar");
  const subCurto = sub.length > 48 ? `${sub.slice(0, 45)}...` : sub;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.4);
  doc.setTextColor(186, 200, 218);
  doc.text(subCurto, largura - MARGEM, 14.6, { align: "right" });
}

function desenharRodapePaginas(doc) {
  const largura = doc.internal.pageSize.getWidth();
  const altura = doc.internal.pageSize.getHeight();
  const total = doc.getNumberOfPages();
  const dataEmissao = new Date().toLocaleDateString("pt-BR");

  for (let p = 1; p <= total; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(MARGEM, altura - 13, largura - MARGEM, altura - 13);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(...COR_TITULO);
    doc.text("NACIF ENERGY", MARGEM, altura - 8);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(...COR_MUTED);
    doc.text(`· Material Didático de Engenharia · ${dataEmissao}`, MARGEM + 21, altura - 8);
    doc.text(`Página ${p} de ${total}`, largura - MARGEM, altura - 8, { align: "right" });
  }
}

function renderizarModuloNoDoc(doc, modulo, { numeroModulo = 1, iniciarNovaPagina = false } = {}) {
  const largura = doc.internal.pageSize.getWidth();
  const altura = doc.internal.pageSize.getHeight();
  const util = largura - MARGEM * 2;
  const normaRef = NORMA_POR_ID[modulo.id] || "ABNT NBR 5410";

  if (iniciarNovaPagina) {
    doc.addPage();
  }
  desenharCabecalhoPagina(doc, modulo.titulo);

  let y = 28;

  const garantirEspaco = (h) => {
    if (y + h > altura - 20) {
      doc.addPage();
      desenharCabecalhoPagina(doc, modulo.titulo);
      y = 28;
    }
  };

  // Faixa de identificação do módulo
  doc.setFillColor(246, 249, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  const resumoLinhas = doc.splitTextToSize(String(modulo.resumo || ""), util - 12);
  const boxH = Math.max(24, 15 + resumoLinhas.length * 4.4);
  doc.rect(MARGEM, y, util, boxH, "FD");
  doc.setFillColor(...COR_TEAL);
  doc.rect(MARGEM, y, 2.4, boxH, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...COR_VERDE_ESCURO);
  doc.text(
    `MÓDULO ${String(numeroModulo).padStart(2, "0")}  ·  ${normaRef}  ·  ${modulo.aulas.length} AULAS & ${modulo.questoes.length} QUESTÕES`,
    MARGEM + 6,
    y + 6.2
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14.5);
  doc.setTextColor(...COR_TITULO);
  doc.text(String(modulo.titulo), MARGEM + 6, y + 13.2);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.2);
  doc.setTextColor(...COR_MUTED);
  doc.text(resumoLinhas, MARGEM + 6, y + 18.8);
  y += boxH + 7;

  // Seção de Aulas
  doc.setFillColor(241, 245, 249);
  doc.rect(MARGEM, y, util, 8, "F");
  doc.setFillColor(...COR_VERDE_ESCURO);
  doc.rect(MARGEM, y, 2.2, 8, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.2);
  doc.setTextColor(...COR_TITULO);
  doc.text("1. FUNDAMENTAÇÃO TEÓRICA E CRITÉRIOS TÉCNICOS", MARGEM + 5, y + 5.4);
  y += 12;

  modulo.aulas.forEach((aula, i) => {
    const linhasTexto = doc.splitTextToSize(String(aula.texto || ""), util - 8);
    const blocoH = linhasTexto.length * 4.6 + 12;
    garantirEspaco(blocoH);

    doc.setFillColor(252, 253, 255);
    doc.setDrawColor(229, 235, 241);
    doc.setLineWidth(0.25);
    doc.rect(MARGEM, y, util, blocoH, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(...COR_VERDE_ESCURO);
    doc.text(`Aula ${i + 1} — ${aula.titulo}`, MARGEM + 4, y + 6.2);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(...COR_TEXTO);
    doc.text(linhasTexto, MARGEM + 4, y + 11.5);

    y += blocoH + 4;
  });

  // Seção de Questões
  y += 2;
  garantirEspaco(24);
  doc.setFillColor(241, 245, 249);
  doc.rect(MARGEM, y, util, 8, "F");
  doc.setFillColor(...COR_NAVY);
  doc.rect(MARGEM, y, 2.2, 8, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.2);
  doc.setTextColor(...COR_TITULO);
  doc.text("2. EXERCÍCIOS DE FIXAÇÃO", MARGEM + 5, y + 5.4);
  y += 12;

  modulo.questoes.forEach((q, i) => {
    const pergLinhas = doc.splitTextToSize(`${i + 1}. ${q.pergunta}`, util - 4);
    const opcoesLinhas = q.opcoes.map((op, j) => doc.splitTextToSize(`(${LETRAS[j]}) ${op}`, util - 10));
    const totalLinhasOpcoes = opcoesLinhas.reduce((acc, l) => acc + l.length, 0);
    const alturaQuestao = pergLinhas.length * 4.5 + totalLinhasOpcoes * 4.3 + 6;
    garantirEspaco(alturaQuestao);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.8);
    doc.setTextColor(...COR_TITULO);
    doc.text(pergLinhas, MARGEM, y);
    y += pergLinhas.length * 4.5 + 1.5;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.2);
    doc.setTextColor(...COR_TEXTO);
    opcoesLinhas.forEach((linhasOp) => {
      doc.text(linhasOp, MARGEM + 4, y);
      y += linhasOp.length * 4.3;
    });
    y += 3.5;
  });

  // Seção de Gabarito Comentado
  garantirEspaco(36);
  y += 2;
  doc.setFillColor(221, 252, 240);
  doc.rect(MARGEM, y, util, 8, "F");
  doc.setFillColor(...COR_VERDE_ESCURO);
  doc.rect(MARGEM, y, 2.2, 8, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.2);
  doc.setTextColor(...COR_VERDE_ESCURO);
  doc.text("3. GABARITO COMENTADO", MARGEM + 5, y + 5.4);
  y += 12;

  modulo.questoes.forEach((q, i) => {
    const respTitulo = `${i + 1}. Alternativa ${LETRAS[q.correta]} — ${q.opcoes[q.correta]}`;
    const respLinhas = doc.splitTextToSize(respTitulo, util - 6);
    const expLinhas = doc.splitTextToSize(String(q.explicacao || ""), util - 6);
    const hGab = respLinhas.length * 4.3 + expLinhas.length * 4.2 + 5;
    garantirEspaco(hGab);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.2);
    doc.setTextColor(...COR_VERDE_ESCURO);
    doc.text(respLinhas, MARGEM + 2, y);
    y += respLinhas.length * 4.3 + 0.8;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.8);
    doc.setTextColor(...COR_TEXTO);
    doc.text(expLinhas, MARGEM + 2, y);
    y += expLinhas.length * 4.2 + 3.2;
  });
}

/** Gera o documento jsPDF da apostila de um módulo (A4 retrato, identidade NACIF Energy). */
export function gerarApostilaDoc(modulo, numeroModulo = 1) {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  renderizarModuloNoDoc(doc, modulo, { numeroModulo, iniciarNovaPagina: false });
  desenharRodapePaginas(doc);
  return doc;
}

/** Gera um caderno consolidado em PDF contendo todos os módulos informados. */
export function gerarCadernoCompletoDoc(modulos = []) {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const lista = Array.isArray(modulos) ? modulos : [];
  lista.forEach((mod, idx) => {
    renderizarModuloNoDoc(doc, mod, {
      numeroModulo: idx + 1,
      iniciarNovaPagina: idx > 0,
    });
  });
  desenharRodapePaginas(doc);
  return doc;
}

export function baixarApostila(modulo, numeroModulo = 1) {
  if (!guardTrialExport("Apostila em PDF")) return;
  gerarApostilaDoc(modulo, numeroModulo).save(`apostila-${modulo.id}.pdf`);
}

export function baixarCadernoCompleto(modulos = []) {
  if (!guardTrialExport("Caderno completo em PDF")) return;
  gerarCadernoCompletoDoc(modulos).save("caderno-completo-capacitacao-nacif-energy.pdf");
}
