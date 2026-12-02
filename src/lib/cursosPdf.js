import { jsPDF } from "jspdf";

const MARGEM = 20;
const LETRAS = ["A", "B", "C", "D", "E"];

/** Gera o documento jsPDF da apostila de um módulo (A4 retrato, minimalista). */
export function gerarApostilaDoc(modulo) {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const largura = doc.internal.pageSize.getWidth();
  const altura = doc.internal.pageSize.getHeight();
  const util = largura - MARGEM * 2;
  let y = 32;

  const garantirEspaco = (h) => {
    if (y + h > altura - 20) {
      doc.addPage();
      y = 32;
    }
  };
  const paragrafo = (texto, tamanho = 10.5, estilo = "normal", cor = [52, 64, 84]) => {
    doc.setFont("helvetica", estilo);
    doc.setFontSize(tamanho);
    doc.setTextColor(...cor);
    const linhas = doc.splitTextToSize(texto, util);
    const lh = tamanho * 0.45;
    linhas.forEach((l) => {
      garantirEspaco(lh);
      doc.text(l, MARGEM, y);
      y += lh;
    });
  };

  paragrafo("Apostila de treinamento", 10, "normal", [100, 116, 139]);
  y += 2;
  paragrafo(modulo.titulo, 20, "bold", [16, 24, 40]);
  y += 2;
  paragrafo(modulo.resumo);
  y += 6;

  modulo.aulas.forEach((aula, i) => {
    garantirEspaco(16);
    paragrafo(`${i + 1}. ${aula.titulo}`, 13, "bold", [0, 111, 81]);
    y += 1;
    paragrafo(aula.texto);
    y += 5;
  });

  garantirEspaco(20);
  paragrafo("Questões", 15, "bold", [16, 24, 40]);
  y += 3;
  modulo.questoes.forEach((q, i) => {
    garantirEspaco(30);
    paragrafo(`${i + 1}. ${q.pergunta}`, 10.5, "bold", [16, 24, 40]);
    q.opcoes.forEach((op, j) => paragrafo(`   ${LETRAS[j]}) ${op}`));
    y += 4;
  });

  doc.addPage();
  y = 32;
  paragrafo("Gabarito", 15, "bold", [16, 24, 40]);
  y += 3;
  modulo.questoes.forEach((q, i) => {
    paragrafo(`${i + 1}. ${LETRAS[q.correta]}) ${q.opcoes[q.correta]}`, 10.5, "bold", [0, 111, 81]);
    paragrafo(q.explicacao);
    y += 3;
  });

  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p += 1) {
    doc.setPage(p);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(16, 24, 40);
    doc.text("Nacif Energy", MARGEM, 15);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(100, 116, 139);
    doc.text(modulo.titulo, largura - MARGEM, 15, { align: "right" });
    doc.setDrawColor(229, 235, 241);
    doc.line(MARGEM, 19, largura - MARGEM, 19);
    doc.setFontSize(9);
    doc.text(`Página ${p} de ${total}`, largura / 2, altura - 10, { align: "center" });
  }
  return doc;
}

export function baixarApostila(modulo) {
  gerarApostilaDoc(modulo).save(`apostila-${modulo.id}.pdf`);
}
