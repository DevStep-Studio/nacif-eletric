import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  Award,
  BookOpen,
  Cable,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileDown,
  FileText,
  GitBranch,
  GraduationCap,
  ListChecks,
  NotebookPen,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sun,
  XCircle,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { TooltipProvider } from "@/components/ui/tooltip";
import PageHeader from "@/components/PageHeader";
import FilterBar from "@/components/nacif/FilterBar";
import MetricCard from "@/components/nacif/MetricCard";
import EmptyState from "@/components/nacif/EmptyState";
import { MODULOS, notaModulo } from "@/lib/treinamentosConteudo";
import { baixarApostila } from "@/lib/cursosPdf";

const PREFIXO = "nacif.treinamentos.";
const LETRAS_OPCAO = ["A", "B", "C", "D", "E"];

function ler(chave, padrao) {
  try {
    const v = window.localStorage.getItem(PREFIXO + chave);
    return v === null ? padrao : JSON.parse(v);
  } catch {
    return padrao;
  }
}

function gravar(chave, valor) {
  try {
    window.localStorage.setItem(PREFIXO + chave, JSON.stringify(valor));
  } catch {
    /* armazenamento indisponível */
  }
}

const MODULE_META = {
  condutores: {
    code: "MÓDULO 01",
    norm: "ABNT NBR 5410",
    track: "nbr5410",
    trackLabel: "Dimensionamento",
    durationMin: 15,
    icon: Cable,
    iconBox: "bg-[#E1FCEF] text-[#007A52] border-[#BCEFE0]",
    normBadge: "bg-[#F0FDF7] text-[#006F51] border-[#C6F1DE]",
    toolLabel: "Praticar na Calculadora",
    toolPath: "/calculator",
  },
  dr: {
    code: "MÓDULO 02",
    norm: "ABNT NBR 5410",
    track: "nbr5410",
    trackLabel: "Proteção & Segurança",
    durationMin: 12,
    icon: ShieldCheck,
    iconBox: "bg-[#EDF5FF] text-[#1D4ED8] border-[#CFE3FE]",
    normBadge: "bg-[#EFF6FF] text-[#1E40AF] border-[#DBEAFE]",
    toolLabel: "Aplicar no Quadro Elétrico",
    toolPath: "/panel-generator",
  },
  dps: {
    code: "MÓDULO 03",
    norm: "ABNT NBR 5410",
    track: "nbr5410",
    trackLabel: "Surtos & Circuitos",
    durationMin: 14,
    icon: Zap,
    iconBox: "bg-[#FFF8E6] text-[#B45309] border-[#FDE4B4]",
    normBadge: "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]",
    toolLabel: "Aplicar no Quadro Elétrico",
    toolPath: "/panel-generator",
  },
  aterramento: {
    code: "MÓDULO 04",
    norm: "ABNT NBR 5410",
    track: "nbr5410",
    trackLabel: "Infraestrutura TN-S",
    durationMin: 12,
    icon: GitBranch,
    iconBox: "bg-[#F4F0FF] text-[#5B4AE8] border-[#E1D8FE]",
    normBadge: "bg-[#F5F3FF] text-[#5B21B6] border-[#DDD6FE]",
    toolLabel: "Ver no Diagrama Unifilar",
    toolPath: "/unifilar",
  },
  fotovoltaico: {
    code: "MÓDULO 05",
    norm: "ABNT NBR 16690",
    track: "solar",
    trackLabel: "Energia Solar",
    durationMin: 16,
    icon: Sun,
    iconBox: "bg-[#E6FAF7] text-[#007A68] border-[#B6F0E6]",
    normBadge: "bg-[#E6FAF7] text-[#006B5B] border-[#B6F0E6]",
    toolLabel: "Abrir Projeto Solar",
    toolPath: "/solar-project",
  },
};

const getModuleMeta = (modulo, idx) =>
  MODULE_META[modulo.id] || {
    code: `MÓDULO ${String(idx + 1).padStart(2, "0")}`,
    norm: "ABNT NBR 5410",
    track: "nbr5410",
    trackLabel: "Engenharia Elétrica",
    durationMin: 12,
    icon: BookOpen,
    iconBox: "bg-[#E1FCEF] text-[#007A52] border-[#BCEFE0]",
    normBadge: "bg-[#F0FDF7] text-[#006F51] border-[#C6F1DE]",
    toolLabel: "Consultar Biblioteca NBR",
    toolPath: "/nbr-library",
  };

function Quiz({ modulo, onConcluir, onNextModule, hasNextModule }) {
  const [indice, setIndice] = useState(0);
  const [respostas, setRespostas] = useState([]);
  const [fim, setFim] = useState(false);

  const total = modulo.questoes.length;
  const q = modulo.questoes[indice];
  const escolhaAtual = respostas[indice] ?? null;

  const acertosAtuais = useMemo(
    () =>
      respostas.reduce((acc, resp, qIdx) => {
        if (resp !== undefined && resp !== null && resp === modulo.questoes[qIdx]?.correta) {
          return acc + 1;
        }
        return acc;
      }, 0),
    [respostas, modulo.questoes]
  );

  const responder = (opcaoIdx) => {
    if (escolhaAtual !== null) return;
    setRespostas((prev) => {
      const next = [...prev];
      next[indice] = opcaoIdx;
      return next;
    });
  };

  const proxima = () => {
    if (indice + 1 >= total) {
      setFim(true);
      onConcluir(acertosAtuais);
    } else {
      setIndice((prev) => prev + 1);
    }
  };

  const reiniciar = () => {
    setIndice(0);
    setRespostas([]);
    setFim(false);
  };

  if (fim) {
    const nota = notaModulo(acertosAtuais, total);
    const aprovado = nota >= 7;

    return (
      <div className="rounded-2xl border border-[#E5EBF1] bg-white p-6 shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
        <div className="flex flex-col items-center text-center">
          <div
            className={`flex h-14 w-14 items-center justify-center rounded-2xl border ${
              aprovado
                ? "border-[#BCEFE0] bg-[#DDFCF0] text-[#006F51]"
                : "border-amber-200 bg-amber-50 text-amber-700"
            }`}
          >
            <Award className="h-7 w-7" />
          </div>

          <span
            className={`mt-3 inline-flex items-center rounded-full px-3 py-0.5 text-[11px] font-bold ${
              aprovado ? "bg-[#DDFCF0] text-[#006F51]" : "bg-amber-100 text-amber-800"
            }`}
          >
            {nota === 10
              ? "Domínio máximo atingido"
              : aprovado
              ? "Módulo aprovado com sucesso"
              : "Recomendado revisar os conceitos"}
          </span>

          <p className="mt-2 text-4xl font-extrabold tracking-tight text-[#101828] tabular-nums">
            {nota.toFixed(1)}
            <span className="text-lg font-bold text-[#64748B]"> / 10</span>
          </p>
          <p className="mt-1 text-xs font-semibold text-[#64748B]">
            Você acertou <strong className="text-[#101828]">{acertosAtuais}</strong> de{" "}
            <strong className="text-[#101828]">{total}</strong> questões neste simulado.
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <Button
              type="button"
              variant="outline"
              onClick={reiniciar}
              className="h-9 rounded-xl border-[#E5EBF1] bg-white px-4 text-xs font-bold text-[#101828] hover:bg-[#F6F9FC]"
            >
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
              Refazer simulado
            </Button>

            {hasNextModule && (
              <Button
                type="button"
                onClick={onNextModule}
                className="h-9 rounded-xl bg-[#00D98A] px-4 text-xs font-extrabold text-[#031923] hover:bg-[#00C47C]"
              >
                <span>Próximo módulo</span>
                <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-[#E5EBF1] bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(16,24,40,0.03)] space-y-5">
      {/* Cabeçalho do Simulado + Trilha de Questões */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[#F1F5F9] pb-4">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#007A52]">
            Simulado Avaliativo
          </span>
          <h3 className="text-base font-extrabold text-[#101828]">
            Questão {indice + 1} de {total}
          </h3>
        </div>

        <div className="flex items-center gap-1.5">
          {modulo.questoes.map((_, qIdx) => {
            const resp = respostas[qIdx];
            const respondida = resp !== undefined && resp !== null;
            const acertou = respondida && resp === modulo.questoes[qIdx].correta;
            const ativa = qIdx === indice;

            let pillClass = "bg-[#F1F5F9] text-[#64748B] border-[#E2E8F0]";
            if (respondida) {
              pillClass = acertou
                ? "bg-[#DDFCF0] text-[#006F51] border-[#BCEFE0]"
                : "bg-[#FEE4E2] text-[#D92D20] border-[#FECDCA]";
            } else if (ativa) {
              pillClass = "bg-[#031923] text-white border-[#031923]";
            }

            return (
              <span
                key={qIdx}
                className={`flex h-7 w-7 items-center justify-center rounded-lg border text-[11px] font-extrabold tabular-nums transition-all ${pillClass}`}
              >
                {qIdx + 1}
              </span>
            );
          })}
        </div>
      </div>

      {/* Enunciado */}
      <p className="text-[15px] font-bold leading-snug text-[#101828]">{q.pergunta}</p>

      {/* Alternativas */}
      <div className="space-y-2.5">
        {q.opcoes.map((op, i) => {
          const isCorrect = i === q.correta;
          const isSelected = i === escolhaAtual;

          let containerStyle =
            "border-[#E5EBF1] bg-white hover:border-[#CBEAD9] hover:bg-[#F8FAFC] text-[#101828]";
          let badgeStyle = "bg-[#F1F5F9] text-[#475467] border-[#E2E8F0]";

          if (escolhaAtual !== null) {
            if (isCorrect) {
              containerStyle = "border-[#00A86B] bg-[#ECFDF5] text-[#064E3B]";
              badgeStyle = "bg-[#00A86B] text-white border-[#00A86B]";
            } else if (isSelected) {
              containerStyle = "border-[#D92D20] bg-[#FEF3F2] text-[#912018]";
              badgeStyle = "bg-[#D92D20] text-white border-[#D92D20]";
            } else {
              containerStyle = "border-[#EDF2F7] bg-[#F8FAFC]/60 text-[#94A3B8]";
            }
          }

          return (
            <button
              key={i}
              type="button"
              onClick={() => responder(i)}
              disabled={escolhaAtual !== null}
              className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-left text-xs sm:text-sm font-medium transition-all ${containerStyle}`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-[11px] font-extrabold ${badgeStyle}`}
                >
                  {LETRAS_OPCAO[i]}
                </span>
                <span className="leading-snug">{op}</span>
              </div>

              {escolhaAtual !== null && isCorrect && (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#00A86B]" />
              )}
              {escolhaAtual !== null && isSelected && !isCorrect && (
                <XCircle className="h-4 w-4 shrink-0 text-[#D92D20]" />
              )}
            </button>
          );
        })}
      </div>

      {/* Feedback Imediato Comentado */}
      {escolhaAtual !== null && (
        <div
          className={`flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between ${
            escolhaAtual === q.correta
              ? "border-[#BCEFE0] bg-[#F3FDF8]"
              : "border-[#FECDCA] bg-[#FEF3F2]"
          }`}
        >
          <div className="space-y-1">
            <p
              className={`text-xs font-extrabold uppercase tracking-wider ${
                escolhaAtual === q.correta ? "text-[#006F51]" : "text-[#D92D20]"
              }`}
            >
              {escolhaAtual === q.correta ? "Resposta correta" : "Resposta incorreta"}
            </p>
            <p className="text-xs font-medium leading-relaxed text-[#344054]">{q.explicacao}</p>
          </div>

          <Button
            type="button"
            onClick={proxima}
            className="h-9 shrink-0 rounded-xl bg-[#031923] px-4 text-xs font-bold text-white hover:bg-[#092C3D]"
          >
            <span>{indice + 1 >= total ? "Ver resultado final" : "Próxima questão"}</span>
            <ChevronRight className="ml-1 h-4 w-4" />
          </Button>
        </div>
      )}
    </div>
  );
}

export default function Treinamentos() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [ativoId, setAtivoId] = useState(() => {
    const paramId = searchParams.get("modulo");
    return MODULOS.some((m) => m.id === paramId) ? paramId : null;
  });
  const [progresso, setProgresso] = useState(() => ler("progresso", {}));
  const [notas, setNotas] = useState(() => ler("notas", {}));
  const [aulasLidas, setAulasLidas] = useState(() => ler("aulasLidas", {}));
  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState("todos");
  const quizRef = useRef(null);

  useEffect(() => {
    const paramId = searchParams.get("modulo");
    if (paramId && MODULOS.some((m) => m.id === paramId)) {
      setAtivoId(paramId);
    }
  }, [searchParams]);

  const enrichedModules = useMemo(
    () =>
      MODULOS.map((m, idx) => {
        const meta = getModuleMeta(m, idx);
        const prog = progresso[m.id] || null;
        const lidas = Array.isArray(aulasLidas[m.id]) ? aulasLidas[m.id] : [];
        const hasNotes = Boolean(notas[m.id] && String(notas[m.id]).trim().length > 0);
        return {
          ...m,
          index: idx,
          meta,
          prog,
          lidas,
          hasNotes,
          concluido: Boolean(prog?.concluido),
          emEstudo: !prog?.concluido && (lidas.length > 0 || hasNotes || (prog?.tentativas ?? 0) > 0),
        };
      }),
    [progresso, aulasLidas, notas]
  );

  const ativo = useMemo(
    () => enrichedModules.find((m) => m.id === ativoId) || null,
    [enrichedModules, ativoId]
  );

  const abrirModulo = (id) => {
    setAtivoId(id);
    setSearchParams({ modulo: id });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const fecharModulo = () => {
    setAtivoId(null);
    if (searchParams.has("modulo")) setSearchParams({});
  };

  const concluir = (acertos) => {
    if (!ativo) return;
    const nota = notaModulo(acertos, ativo.questoes.length);
    const atual = progresso[ativo.id] || {};
    const novo = {
      ...progresso,
      [ativo.id]: {
        concluido: true,
        melhorNota: Math.max(atual.melhorNota ?? 0, nota),
        tentativas: (atual.tentativas ?? 0) + 1,
      },
    };
    setProgresso(novo);
    gravar("progresso", novo);
  };

  const salvarNota = (texto) => {
    if (!ativo) return;
    const novo = { ...notas, [ativo.id]: texto };
    setNotas(novo);
    gravar("notas", novo);
  };

  const alternarAulaLida = (moduloId, aulaIdx) => {
    const listaAtual = Array.isArray(aulasLidas[moduloId]) ? aulasLidas[moduloId] : [];
    const jaLida = listaAtual.includes(aulaIdx);
    const novaLista = jaLida
      ? listaAtual.filter((i) => i !== aulaIdx)
      : [...listaAtual, aulaIdx];
    const novo = { ...aulasLidas, [moduloId]: novaLista };
    setAulasLidas(novo);
    gravar("aulasLidas", novo);
  };

  const marcarTodasAulasEIrAoQuiz = () => {
    if (!ativo) return;
    const todas = ativo.aulas.map((_, idx) => idx);
    const novo = { ...aulasLidas, [ativo.id]: todas };
    setAulasLidas(novo);
    gravar("aulasLidas", novo);
    quizRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // Estatísticas globais da trilha
  const stats = useMemo(() => {
    const concluidosCount = enrichedModules.filter((m) => m.concluido).length;
    const pendentesCount = enrichedModules.length - concluidosCount;
    const totalAulas = enrichedModules.reduce((acc, m) => acc + m.aulas.length, 0);
    const totalLidas = enrichedModules.reduce((acc, m) => acc + m.lidas.length, 0);
    const comNotasCount = enrichedModules.filter((m) => m.hasNotes).length;
    const avaliados = enrichedModules.filter((m) => typeof m.prog?.melhorNota === "number");
    const mediaNotas =
      avaliados.length > 0
        ? avaliados.reduce((acc, m) => acc + m.prog.melhorNota, 0) / avaliados.length
        : null;
    const proximoModulo =
      enrichedModules.find((m) => !m.concluido) || enrichedModules[0] || null;

    return {
      concluidosCount,
      pendentesCount,
      totalAulas,
      totalLidas,
      comNotasCount,
      mediaNotas,
      proximoModulo,
    };
  }, [enrichedModules]);

  const filterTabs = useMemo(
    () => [
      { id: "todos", label: "Todos os módulos", count: enrichedModules.length },
      { id: "pendentes", label: "Em aberto", count: stats.pendentesCount },
      { id: "concluidos", label: "Concluídos", count: stats.concluidosCount },
      {
        id: "nbr5410",
        label: "NBR 5410",
        count: enrichedModules.filter((m) => m.meta.track === "nbr5410").length,
      },
      {
        id: "solar",
        label: "Solar NBR 16690",
        count: enrichedModules.filter((m) => m.meta.track === "solar").length,
      },
    ],
    [enrichedModules, stats.pendentesCount, stats.concluidosCount]
  );

  const filteredModules = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedModules.filter((m) => {
      if (activeTab === "pendentes" && m.concluido) return false;
      if (activeTab === "concluidos" && !m.concluido) return false;
      if ((activeTab === "nbr5410" || activeTab === "solar") && m.meta.track !== activeTab) {
        return false;
      }
      if (q) {
        const aulasTxt = m.aulas.map((a) => `${a.titulo} ${a.texto}`).join(" ");
        const hay = `${m.titulo} ${m.resumo} ${m.meta.norm} ${m.meta.trackLabel} ${aulasTxt}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedModules, activeTab, search]);

  return (
    <TooltipProvider>
      <div className="mx-auto w-full max-w-[1440px] space-y-5 pb-12">
        {/* =================================================================== */}
        {/* VISÃO 1: CATÁLOGO DE TREINAMENTOS INTERATIVOS                       */}
        {/* =================================================================== */}
        {!ativo && (
          <>
            <PageHeader
              icon={GraduationCap}
              badge={`${stats.concluidosCount}/${MODULOS.length} CONCLUÍDOS`}
              title="Treinamentos"
              subtitle="Aulas técnicas interativas, simulados com correção normativa imediata e caderno de anotações pessoais."
              actionsPlacement="right"
              actions={
                <>
                  <Button
                    asChild
                    variant="outline"
                    className="border-[#E5EBF1] bg-white text-[#101828] shadow-2xs hover:bg-[#F6F9FC]"
                  >
                    <Link to="/cursos">
                      <FileText className="mr-1.5 text-[#00A86B]" />
                      Apostilas em PDF
                    </Link>
                  </Button>

                  {stats.proximoModulo && (
                    <Button
                      type="button"
                      onClick={() => abrirModulo(stats.proximoModulo.id)}
                      className="bg-gradient-to-r from-[#00D98A] to-[#00C87F] font-extrabold text-[#031923] shadow-[0_4px_14px_rgba(0,217,138,0.26)] hover:brightness-105"
                    >
                      <Play className="mr-1.5 fill-current" />
                      {stats.concluidosCount === 0
                        ? "Iniciar Trilha"
                        : stats.concluidosCount < MODULOS.length
                        ? "Continuar Trilha"
                        : "Revisar Trilha"}
                    </Button>
                  )}
                </>
              }
            />

            {/* Indicadores Consolidados de Estudo */}
            <section className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
              <MetricCard
                icon={GraduationCap}
                value={`${stats.concluidosCount}/${MODULOS.length} módulos`}
                label="Trilha concluída"
                hint="Módulos com simulado avaliativo finalizado."
              />
              <MetricCard
                icon={Award}
                value={stats.mediaNotas !== null ? `${stats.mediaNotas.toFixed(1)} / 10` : "—"}
                label="Média de aproveitamento"
                hint="Média calculada a partir da sua melhor nota em cada módulo concluído."
              />
              <MetricCard
                icon={BookOpen}
                value={`${stats.totalLidas}/${stats.totalAulas} aulas`}
                label="Tópicos estudados"
                hint="Aulas marcadas como lidas durante o estudo guiado."
              />
              <MetricCard
                icon={NotebookPen}
                value={`${stats.comNotasCount} ${stats.comNotasCount === 1 ? "registro" : "registros"}`}
                label="Caderno de anotações"
                hint="Anotações técnicas salvas localmente neste navegador."
              />
            </section>

            {/* Barra de Filtros e Pesquisa */}
            <FilterBar
              tabs={filterTabs}
              activeTab={activeTab}
              onTabChange={setActiveTab}
              searchValue={search}
              onSearchChange={setSearch}
              searchPlaceholder="Buscar treinamento, aula ou norma..."
            />

            {/* Grade de Módulos de Treinamento */}
            {filteredModules.length === 0 ? (
              <div className="rounded-2xl border border-[#E5EBF1] bg-white p-8">
                <EmptyState
                  icon={GraduationCap}
                  title="Nenhum módulo encontrado"
                  description="Ajuste a busca ou altere o filtro selecionado acima."
                  action={
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setSearch("");
                        setActiveTab("todos");
                      }}
                      className="mt-2 h-9 rounded-xl border-[#E5EBF1] text-xs font-bold"
                    >
                      Mostrar todos os módulos
                    </Button>
                  }
                />
              </div>
            ) : (
              <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {filteredModules.map((m) => {
                  const Icon = m.meta.icon;
                  const aulasPct = Math.round((m.lidas.length / Math.max(1, m.aulas.length)) * 100);
                  const displayPct = m.concluido ? 100 : aulasPct;

                  return (
                    <article
                      key={m.id}
                      onClick={() => abrirModulo(m.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          abrirModulo(m.id);
                        }
                      }}
                      className="group flex cursor-pointer flex-col justify-between rounded-2xl border border-[#E5EBF1] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.03)] transition-all duration-200 hover:border-[#00A86B]/50 hover:shadow-[0_8px_24px_rgba(3,25,35,0.06)] focus:outline-none focus:ring-2 focus:ring-[#00D98A]"
                    >
                      <div className="space-y-4">
                        {/* Cabeçalho do Card */}
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <div
                              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-transform duration-200 group-hover:scale-105 ${m.meta.iconBox}`}
                            >
                              <Icon className="h-5 w-5" />
                            </div>
                            <div>
                              <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#64748B]">
                                {m.meta.code} · {m.meta.trackLabel}
                              </span>
                              <span
                                className={`mt-1 inline-flex items-center rounded-md border px-2 py-0.5 text-[10.5px] font-bold ${m.meta.normBadge}`}
                              >
                                {m.meta.norm}
                              </span>
                            </div>
                          </div>

                          {m.concluido ? (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#BCEFE0] bg-[#DDFCF0] px-2.5 py-0.5 text-[10.5px] font-bold text-[#006F51]">
                              <CheckCircle2 className="h-3 w-3" />
                              Nota {m.prog.melhorNota.toFixed(1)}
                            </span>
                          ) : m.emEstudo ? (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10.5px] font-bold text-amber-800">
                              Em estudo
                            </span>
                          ) : (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#F2F4F7] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#475467]">
                              Não iniciado
                            </span>
                          )}
                        </div>

                        {/* Título & Descrição */}
                        <div>
                          <h2 className="text-[16px] font-extrabold leading-snug tracking-tight text-[#101828] transition-colors group-hover:text-[#006F51]">
                            {m.titulo}
                          </h2>
                          <p className="mt-1.5 text-xs font-medium leading-relaxed text-[#64748B]">
                            {m.resumo}
                          </p>
                        </div>

                        {/* Barra de Progresso do Módulo */}
                        <div className="rounded-xl border border-[#EDF2F7] bg-[#F8FAFC] p-3 space-y-2">
                          <div className="flex items-center justify-between text-[11px] font-semibold text-[#475467]">
                            <span className="inline-flex items-center gap-1.5">
                              <BookOpen className="h-3.5 w-3.5 text-[#00A86B]" />
                              {m.aulas.length} aulas · {m.questoes.length} questões
                            </span>
                            <span className="inline-flex items-center gap-1 text-[#64748B]">
                              <Clock className="h-3 w-3" />~{m.meta.durationMin} min
                            </span>
                          </div>

                          <div className="flex items-center gap-2.5">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E2E8F0]">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-[#00A86B] to-[#00D98A] transition-all duration-300"
                                style={{ width: `${displayPct}%` }}
                              />
                            </div>
                            <span className="text-[10.5px] font-extrabold text-[#101828] tabular-nums">
                              {displayPct}%
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Rodapé de Ações do Card */}
                      <div className="mt-4 flex items-center gap-2 pt-3 border-t border-[#F1F5F9]">
                        <Button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            abrirModulo(m.id);
                          }}
                          className="h-9 flex-1 rounded-xl bg-[#031923] text-xs font-bold text-white shadow-2xs transition hover:bg-[#092C3D]"
                        >
                          <span>
                            {m.concluido
                              ? "Revisar treinamento"
                              : m.emEstudo
                              ? "Continuar estudo"
                              : "Iniciar treinamento"}
                          </span>
                          <ArrowRight className="ml-1.5 h-3.5 w-3.5 text-[#00F0A0]" />
                        </Button>

                        <Button
                          type="button"
                          variant="outline"
                          onClick={(e) => {
                            e.stopPropagation();
                            baixarApostila(m, m.index + 1);
                          }}
                          title="Baixar apostila em PDF deste módulo"
                          className="h-9 rounded-xl border-[#E5EBF1] bg-white px-3 text-xs font-bold text-[#101828] hover:border-[#CBEAD9] hover:bg-[#F6F9FC]"
                        >
                          <FileDown className="h-3.5 w-3.5 text-[#007A52]" />
                        </Button>
                      </div>
                    </article>
                  );
                })}
              </section>
            )}

            {/* Banner Inferior de Integração com Apostilas e Biblioteca NBR */}
            <section className="flex flex-col justify-between gap-4 rounded-2xl border border-[#BCEAD1] bg-gradient-to-r from-[#F3FDF8] via-[#ECFBF3] to-white p-5 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#CBEAD9] bg-white text-[#00A86B] shadow-2xs">
                  <Sparkles className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-[#101828]">
                    Prefere estudar com o material impresso ou offline?
                  </h3>
                  <p className="mt-0.5 text-xs font-medium leading-relaxed text-[#476E5A]">
                    Todas as aulas e exercícios desta trilha também estão disponíveis diagramados em PDF A4 com gabarito comentado.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                <Button
                  asChild
                  variant="outline"
                  className="h-9 rounded-xl border-[#CBEAD9] bg-white px-3.5 text-xs font-bold text-[#101828] hover:bg-[#F6F9FC]"
                >
                  <Link to="/nbr-library">
                    <BookOpen className="mr-1.5 h-3.5 w-3.5 text-[#007A52]" />
                    Biblioteca NBR
                  </Link>
                </Button>
                <Button
                  asChild
                  className="h-9 rounded-xl bg-[#00D98A] px-3.5 text-xs font-extrabold text-[#031923] hover:bg-[#00C47C]"
                >
                  <Link to="/cursos">
                    <FileDown className="mr-1.5 h-3.5 w-3.5" />
                    Ver Cursos em PDF
                  </Link>
                </Button>
              </div>
            </section>
          </>
        )}

        {/* =================================================================== */}
        {/* VISÃO 2: AMBIENTE DE ESTUDO INTERATIVO DO MÓDULO SELECIONADO        */}
        {/* =================================================================== */}
        {ativo && (
          <div className="space-y-5">
            {/* Barra de Navegação Superior do Módulo */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={fecharModulo}
                className="h-9 rounded-xl border-[#E5EBF1] bg-white px-3.5 text-xs font-bold text-[#101828] hover:bg-[#F6F9FC]"
              >
                <ChevronLeft className="mr-1 h-4 w-4" />
                Voltar aos módulos
              </Button>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => baixarApostila(ativo, ativo.index + 1)}
                  className="h-9 rounded-xl border-[#E5EBF1] bg-white px-3.5 text-xs font-bold text-[#101828] hover:bg-[#F6F9FC]"
                >
                  <FileDown className="mr-1.5 h-3.5 w-3.5 text-[#007A52]" />
                  Baixar PDF deste módulo
                </Button>

                {ativo.index > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => abrirModulo(enrichedModules[ativo.index - 1].id)}
                    className="h-9 rounded-xl border-[#E5EBF1] bg-white px-3 text-xs font-bold text-[#101828] hover:bg-[#F6F9FC]"
                  >
                    <ChevronLeft className="mr-1 h-3.5 w-3.5" />
                    Anterior
                  </Button>
                )}

                {ativo.index < enrichedModules.length - 1 && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => abrirModulo(enrichedModules[ativo.index + 1].id)}
                    className="h-9 rounded-xl border-[#E5EBF1] bg-white px-3 text-xs font-bold text-[#101828] hover:bg-[#F6F9FC]"
                  >
                    Próximo
                    <ChevronRight className="ml-1 h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </div>

            {/* Banner Executivo do Módulo Ativo */}
            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#012224] via-[#013B30] to-[#054A42] p-5 sm:p-6 text-white shadow-[0_10px_26px_rgba(2,38,42,0.14)]">
              <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-[#00F0A0]/15 blur-3xl" />
              <div className="relative z-10 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="space-y-1.5 max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md border border-[#00F0A0]/35 bg-[#053830]/90 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#00F0A0]">
                      {ativo.meta.code}
                    </span>
                    <span className="rounded-md bg-white/10 px-2.5 py-0.5 text-[10.5px] font-bold text-white">
                      {ativo.meta.norm}
                    </span>
                    <span className="text-xs font-medium text-emerald-100/80">
                      · {ativo.aulas.length} aulas · {ativo.questoes.length} questões
                    </span>
                  </div>
                  <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                    {ativo.titulo}
                  </h1>
                  <p className="text-xs sm:text-sm font-medium text-emerald-100/85 leading-relaxed">
                    {ativo.resumo}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 lg:shrink-0">
                  <div className="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 backdrop-blur-xs">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-100/75">
                      Leitura das aulas
                    </p>
                    <p className="text-sm font-extrabold text-white tabular-nums">
                      {ativo.lidas.length} de {ativo.aulas.length} concluídas
                    </p>
                  </div>

                  <div className="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 backdrop-blur-xs">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-100/75">
                      Melhor nota
                    </p>
                    <p className="text-sm font-extrabold text-[#00F0A0] tabular-nums">
                      {ativo.prog?.melhorNota !== undefined ? `${ativo.prog.melhorNota.toFixed(1)} / 10` : "Não avaliado"}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Grade Principal 12 Colunas: Aulas + Quiz (8) | Painel Lateral (4) */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
              <div className="space-y-5 lg:col-span-8">
                {/* Bloco de Aulas Estruturadas */}
                <div className="rounded-2xl border border-[#E5EBF1] bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(16,24,40,0.03)] space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F1F5F9] pb-3.5">
                    <div className="flex items-center gap-2">
                      <BookOpen className="h-4 w-4 text-[#00A86B]" />
                      <h2 className="text-base font-extrabold text-[#101828]">
                        Conteúdo das Aulas
                      </h2>
                    </div>

                    <button
                      type="button"
                      onClick={marcarTodasAulasEIrAoQuiz}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#007A52] hover:text-[#005A42] transition"
                    >
                      <ListChecks className="h-3.5 w-3.5" />
                      <span>Concluir leitura e ir ao simulado</span>
                    </button>
                  </div>

                  <div className="space-y-3.5">
                    {ativo.aulas.map((aula, idx) => {
                      const lida = ativo.lidas.includes(idx);
                      return (
                        <section
                          key={aula.titulo}
                          className={`rounded-xl border p-4 transition-all ${
                            lida
                              ? "border-[#BCEFE0] bg-[#F6FEFA]"
                              : "border-[#E5EBF1] bg-[#F8FAFC]/70"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-2.5">
                              <span
                                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold ${
                                  lida
                                    ? "bg-[#00A86B] text-white"
                                    : "bg-[#031923] text-[#00F0A0]"
                                }`}
                              >
                                {idx + 1}
                              </span>
                              <h3 className="text-sm font-extrabold text-[#101828]">
                                {aula.titulo}
                              </h3>
                            </div>

                            <button
                              type="button"
                              onClick={() => alternarAulaLida(ativo.id, idx)}
                              className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold transition ${
                                lida
                                  ? "border-[#BCEFE0] bg-[#DDFCF0] text-[#006F51]"
                                  : "border-[#E2E8F0] bg-white text-[#64748B] hover:border-[#00A86B] hover:text-[#101828]"
                              }`}
                            >
                              <Check className="h-3 w-3" />
                              <span>{lida ? "Aula lida" : "Marcar lida"}</span>
                            </button>
                          </div>

                          <p className="mt-2.5 text-sm leading-relaxed text-[#344054]">
                            {aula.texto}
                          </p>
                        </section>
                      );
                    })}
                  </div>
                </div>

                {/* Simulado Interativo */}
                <div ref={quizRef}>
                  <Quiz
                    key={ativo.id}
                    modulo={ativo}
                    onConcluir={concluir}
                    hasNextModule={ativo.index < enrichedModules.length - 1}
                    onNextModule={() => abrirModulo(enrichedModules[ativo.index + 1].id)}
                  />
                </div>
              </div>

              {/* Coluna Lateral: Aplicação Prática, Anotações e Navegação da Trilha */}
              <div className="space-y-4 lg:col-span-4">
                {/* Aplicação Prática na Plataforma */}
                <div className="rounded-2xl border border-[#E5EBF1] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.03)] space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-extrabold uppercase tracking-wider text-[#101828]">
                      Seu Desempenho
                    </p>
                    <span className="rounded-full bg-[#F6F9FC] px-2.5 py-0.5 text-[10.5px] font-bold text-[#475467]">
                      {ativo.prog?.tentativas ?? 0}{" "}
                      {(ativo.prog?.tentativas ?? 0) === 1 ? "tentativa" : "tentativas"}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl border border-[#EDF2F7] bg-[#F8FAFC] p-3">
                      <p className="text-[10px] font-bold uppercase text-[#64748B]">Melhor Nota</p>
                      <p className="mt-0.5 text-lg font-extrabold text-[#101828] tabular-nums">
                        {ativo.prog?.melhorNota !== undefined
                          ? ativo.prog.melhorNota.toFixed(1)
                          : "—"}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#EDF2F7] bg-[#F8FAFC] p-3">
                      <p className="text-[10px] font-bold uppercase text-[#64748B]">Aulas Lidas</p>
                      <p className="mt-0.5 text-lg font-extrabold text-[#101828] tabular-nums">
                        {ativo.lidas.length}/{ativo.aulas.length}
                      </p>
                    </div>
                  </div>

                  <Button
                    asChild
                    variant="outline"
                    className="h-9 w-full rounded-xl border-[#CBEAD9] bg-[#F3FDF8] text-xs font-bold text-[#006F51] hover:bg-[#DDFCF0]"
                  >
                    <Link to={ativo.meta.toolPath}>
                      <span>{ativo.meta.toolLabel}</span>
                      <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                    </Link>
                  </Button>
                </div>

                {/* Caderno de Anotações Pessoais */}
                <div className="rounded-2xl border border-[#E5EBF1] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.03)] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <NotebookPen className="h-4 w-4 text-[#00A86B]" />
                      <h3 className="text-sm font-extrabold text-[#101828]">Minhas anotações</h3>
                    </div>
                    <span className="text-[10px] font-semibold text-[#00A86B]">
                      Salvo automaticamente
                    </span>
                  </div>

                  <Textarea
                    rows={7}
                    value={notas[ativo.id] || ""}
                    onChange={(e) => salvarNota(e.target.value)}
                    placeholder="Registre fórmulas, lembretes da norma ou observações práticas deste módulo..."
                    className="rounded-xl border-[#E5EBF1] bg-[#F8FAFC] text-xs leading-relaxed text-[#101828] focus:bg-white"
                  />
                </div>

                {/* Índice Rápido da Trilha */}
                <div className="rounded-2xl border border-[#E5EBF1] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.03)] space-y-2.5">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-[#101828]">
                    Módulos da Trilha
                  </p>
                  <div className="space-y-1.5">
                    {enrichedModules.map((item) => {
                      const isCurrent = item.id === ativo.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => abrirModulo(item.id)}
                          className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                            isCurrent
                              ? "border-[#031923] bg-[#031923] font-bold text-white"
                              : "border-transparent bg-[#F8FAFC] font-semibold text-[#344054] hover:border-[#E2E8F0] hover:bg-white"
                          }`}
                        >
                          <span className="truncate">
                            {item.index + 1}. {item.titulo}
                          </span>
                          {item.concluido ? (
                            <CheckCircle2
                              className={`h-3.5 w-3.5 shrink-0 ${
                                isCurrent ? "text-[#00F0A0]" : "text-[#00A86B]"
                              }`}
                            />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}
