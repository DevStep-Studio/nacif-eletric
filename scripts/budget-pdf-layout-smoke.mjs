// Teste do PDF de orçamento minimalista: paginação, textos longos, cor e logo do cliente.
// Usa apenas dados de exemplo (nenhum dado real de cliente). Uso: node scripts/budget-pdf-layout-smoke.mjs [pasta-saida]
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { buildBudgetPDFDoc, parseBrandColor } from "../src/lib/budgetExportUtils.js";
import { NACIF_SYMBOL_BASE64 } from "../src/lib/solarLogoAsset.js";

const outDir = process.argv[2] || "";

const project = {
  id: "exemplo-0001",
  name: "Residência Exemplo com Nome Muito Longo para Validar a Quebra de Linha no Cabeçalho",
  client_name: "Maria de Fátima Albuquerque Cavalcanti de Souza e Silva Filho",
  address: "Avenida Exemplo das Palmeiras Imperiais, 1234, Bloco C, Apto 502 - Bairro Jardim Modelo - Cidade Exemplo/UF",
  supply_type: "Trifásico",
  voltage: 220,
};

const makeItems = (n, prefix, unit) =>
  Array.from({ length: n }, (_, i) => ({
    name: `${prefix} ${i + 1} - descrição técnica detalhada do item para validar quebra de linha e alinhamento das colunas numéricas`,
    category: i % 2 ? "Proteção" : "Cabos",
    qty: i % 3 === 0 ? 2.5 : i + 1,
    unit,
    price: 19.9 + i * 7.35,
  }));

const totals = {
  materialTotal: 9876.54,
  servicesTotal: 3210.98,
  marginAmount: 1500,
  marginPct: 12,
  surchargeAmount: 120,
  discountAmount: 350,
  total: 14357.52,
};

const base = {
  project,
  budgetName: project.name,
  budgetStatus: "Em análise",
  totals,
  commercialTerms: {
    validityDays: 10,
    paymentTerms: "30% de entrada, 40% na entrega dos materiais e 30% na conclusão da obra",
    executionTime: "20 dias úteis",
    notes: "Observação longa para validar que o texto completo aparece no documento e não é cortado em 50 caracteres como antes.",
  },
};

// 1. Documento extenso: precisa paginar e manter todas as linhas.
const big = buildBudgetPDFDoc({ ...base, materials: makeItems(60, "Material", "un"), services: makeItems(12, "Serviço", "vb") });
assert.ok(big.doc.getNumberOfPages() >= 3, "documento extenso deve ter 3 ou mais páginas");

// 2. Documento curto: uma página.
const small = buildBudgetPDFDoc({ ...base, materials: makeItems(3, "Material", "un"), services: makeItems(1, "Serviço", "vb") });
assert.equal(small.doc.getNumberOfPages(), 1, "documento curto deve caber em 1 página");

// 3. Cor escolhida pelo cliente e fallback para cor inválida.
assert.deepEqual(parseBrandColor("#2ECEAE"), [46, 206, 174]);
assert.deepEqual(parseBrandColor("2eceae"), [46, 206, 174]);
assert.deepEqual(parseBrandColor("zzz"), [46, 206, 174]);
assert.deepEqual(parseBrandColor("#abc"), [170, 187, 204]);

// 4. Logo do cliente (data URL PNG) e cor personalizada não quebram a geração.
const custom = buildBudgetPDFDoc({
  ...base,
  materials: makeItems(5, "Material", "un"),
  services: [],
  brandColor: "#F6B100",
  logoUrl: NACIF_SYMBOL_BASE64,
  brandName: "Empresa Exemplo",
});
assert.ok(custom.doc.output("arraybuffer").byteLength > 3000);

// 5. Sem materiais nem serviços: ainda gera o documento.
const empty = buildBudgetPDFDoc({ project: {}, totals: { total: 0 } });
assert.equal(empty.doc.getNumberOfPages(), 1);

if (outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "orcamento-extenso.pdf"), Buffer.from(big.doc.output("arraybuffer")));
  fs.writeFileSync(path.join(outDir, "orcamento-curto.pdf"), Buffer.from(small.doc.output("arraybuffer")));
  fs.writeFileSync(path.join(outDir, "orcamento-cor-logo-cliente.pdf"), Buffer.from(custom.doc.output("arraybuffer")));
}

console.log(`OK budget-pdf-layout-smoke: extenso=${big.doc.getNumberOfPages()}p curto=${small.doc.getNumberOfPages()}p`);

// Imagem e nome dos itens: mapeamento por objeto e fallback neutro.
{
  const { getMaterialDataUriForPrint, getMaterialProductInfo } = await import("../src/lib/materialProductCatalog.js");
  const explicit = "https://exemplo.test/foto-item.jpg";
  assert.equal(getMaterialDataUriForPrint({ name: "Item exemplo", image: explicit }), explicit, "imagem explícita do item deve ir ao PDF");
  const unknown = getMaterialProductInfo({ name: "Componente exemplo inexistente no catálogo xyz" });
  assert.equal(unknown.imageUrl, null, "item desconhecido não deve herdar foto de disjuntor");
  assert.ok(getMaterialDataUriForPrint("Componente exemplo inexistente no catálogo xyz").startsWith("data:"), "fallback neutro para impressão");
  const longName = "Cabo flexível 750V ".repeat(12).trim();
  assert.equal(getMaterialProductInfo({ name: longName }).name, longName, "nome não pode ser truncado");
  console.log("OK budget-item-imagem-nome");
}
