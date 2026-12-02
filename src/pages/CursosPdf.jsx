import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Award,
  BookOpen,
  Cable,
  CheckCircle2,
  Clock,
  Eye,
  FileDown,
  FileText,
  GitBranch,
  GraduationCap,
  Layers,
  ListChecks,
  ShieldCheck,
  Sparkles,
  Sun,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TooltipProvider } from "@/components/ui/tooltip";
import PageHeader from "@/components/PageHeader";
import FilterBar from "@/components/nacif/FilterBar";
import MetricCard from "@/components/nacif/MetricCard";
import EmptyState from "@/components/nacif/EmptyState";
import { MODULOS } from "@/lib/treinamentosConteudo";
import { baixarApostila, baixarCadernoCompleto } from "@/lib/cursosPdf";

const PROGRESS_STORAGE_KEY = "nacif.treinamentos.progresso";

function readTrainingProgress() {
  try {
    const raw = window.localStorage.getItem(PROGRESS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

const MODULE_META = {
  condutores: {
    code: "MÓDULO 01",
    norm: "ABNT NBR 5410",
    track: "instalacoes",
    trackLabel: "Dimensionamento",
    readingMinutes: 12,
    level: "Essencial",
    icon: Cable,
    iconBox: "bg-[#E1FCEF] text-[#007A52] border-[#BCEFE0]",
    normBadge: "bg-[#F0FDF7] text-[#006F51] border-[#C6F1DE]",
    toolLabel: "Abrir Calculadora",
    toolPath: "/calculator",
  },
  dr: {
    code: "MÓDULO 02",
    norm: "ABNT NBR 5410",
    track: "protecao",
    trackLabel: "Proteção & Segurança",
    readingMinutes: 10,
    level: "Essencial",
    icon: ShieldCheck,
    iconBox: "bg-[#EDF5FF] text-[#1D4ED8] border-[#CFE3FE]",
    normBadge: "bg-[#EFF6FF] text-[#1E40AF] border-[#DBEAFE]",
    toolLabel: "Abrir Quadro Elétrico",
    toolPath: "/panel-generator",
  },
  dps: {
    code: "MÓDULO 03",
    norm: "ABNT NBR 5410",
    track: "protecao",
    trackLabel: "Surtos & Circuitos",
    readingMinutes: 12,
    level: "Intermediário",
    icon: Zap,
    iconBox: "bg-[#FFF8E6] text-[#B45309] border-[#FDE4B4]",
    normBadge: "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]",
    toolLabel: "Abrir Quadro Elétrico",
    toolPath: "/panel-generator",
  },
  aterramento: {
    code: "MÓDULO 04",
    norm: "ABNT NBR 5410",
    track: "instalacoes",
    trackLabel: "Infraestrutura TN-S",
    readingMinutes: 11,
    level: "Intermediário",
    icon: GitBranch,
    iconBox: "bg-[#F4F0FF] text-[#5B4AE8] border-[#E1D8FE]",
    normBadge: "bg-[#F5F3FF] text-[#5B21B6] border-[#DDD6FE]",
    toolLabel: "Abrir Diagrama Unifilar",
    toolPath: "/unifilar",
  },
  fotovoltaico: {
    code: "MÓDULO 05",
    norm: "ABNT NBR 16690",
    track: "solar",
    trackLabel: "Energia Solar",
    readingMinutes: 14,
    level: "Aplicado",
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
    track: "instalacoes",
    trackLabel: "Engenharia Elétrica",
    readingMinutes: 10,
    level: "Técnico",
    icon: BookOpen,
    iconBox: "bg-[#E1FCEF] text-[#007A52] border-[#BCEFE0]",
    normBadge: "bg-[#F0FDF7] text-[#006F51] border-[#C6F1DE]",
    toolLabel: "Consultar Biblioteca NBR",
    toolPath: "/nbr-library",
  };

export default function CursosPdf() {
  const [search, setSearch] = useState("");
  const [activeTrack, setActiveTrack] = useState("todos");
  const [previewEntry, setPreviewEntry] = useState(null);
  const [downloadedIds, setDownloadedIds] = useState([]);

  const progressMap = useMemo(() => readTrainingProgress(), []);

  const enrichedModules = useMemo(
    () =>
      MODULOS.map((modulo, index) => {
        const meta = getModuleMeta(modulo, index);
        const progress = progressMap[modulo.id] || null;
        return {
          ...modulo,
          index,
          meta,
          progress,
          isCompleted: Boolean(progress?.concluido),
        };
      }),
    [progressMap]
  );

  const stats = useMemo(() => {
    const totalModules = enrichedModules.length;
    const totalLessons = enrichedModules.reduce((acc, m) => acc + m.aulas.length, 0);
    const totalQuestions = enrichedModules.reduce((acc, m) => acc + m.questoes.length, 0);
    const completedCount = enrichedModules.filter((m) => m.isCompleted).length;
    return { totalModules, totalLessons, totalQuestions, completedCount };
  }, [enrichedModules]);

  const filterTabs = useMemo(
    () => [
      { id: "todos", label: "Todos os módulos", count: enrichedModules.length },
      {
        id: "instalacoes",
        label: "Instalações NBR 5410",
        count: enrichedModules.filter((m) => m.meta.track === "instalacoes").length,
      },
      {
        id: "protecao",
        label: "Proteção & Quadros",
        count: enrichedModules.filter((m) => m.meta.track === "protecao").length,
      },
      {
        id: "solar",
        label: "Energia Solar",
        count: enrichedModules.filter((m) => m.meta.track === "solar").length,
      },
      {
        id: "concluidos",
        label: "Já avaliados",
        count: stats.completedCount,
      },
    ],
    [enrichedModules, stats.completedCount]
  );

  const filteredModules = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedModules.filter((item) => {
      if (activeTrack === "concluidos" && !item.isCompleted) return false;
      if (activeTrack !== "todos" && activeTrack !== "concluidos" && item.meta.track !== activeTrack) {
        return false;
      }
      if (q) {
        const lessonsText = item.aulas.map((a) => `${a.titulo} ${a.texto}`).join(" ");
        const haystack = `${item.titulo} ${item.resumo} ${item.meta.norm} ${item.meta.trackLabel} ${lessonsText}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedModules, activeTrack, search]);

  const handleDownloadModule = (item) => {
    baixarApostila(item, item.index + 1);
    setDownloadedIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
  };

  const handleDownloadCompletePack = () => {
    baixarCadernoCompleto(MODULOS);
    setDownloadedIds(MODULOS.map((m) => m.id));
  };

  return (
    <TooltipProvider>
      <div className="mx-auto w-full max-w-[1440px] space-y-5 pb-12">
        <PageHeader
          icon={FileText}
          badge="CAPACITAÇÃO TÉCNICA"
          title="Cursos em PDF"
          subtitle="Apostilas técnicas diagramadas com critérios das normas ABNT, exercícios de fixação e gabarito comentado."
          actionsPlacement="right"
          actions={
            <>
              <Button
                asChild
                variant="outline"
                className="border-[#E5EBF1] bg-white text-[#101828] shadow-2xs hover:bg-[#F6F9FC]"
              >
                <Link to="/treinamentos">
                  <GraduationCap className="mr-1.5 text-[#00A86B]" />
                  Praticar nos Treinamentos
                </Link>
              </Button>
              <Button
                type="button"
                onClick={handleDownloadCompletePack}
                className="bg-gradient-to-r from-[#00D98A] to-[#00C87F] font-extrabold text-[#031923] shadow-[0_4px_14px_rgba(0,217,138,0.26)] hover:brightness-105"
              >
                <Layers className="mr-1.5" />
                Baixar Caderno Completo
              </Button>
            </>
          }
        />

        {/* Resumo Executivo do Acervo */}
        <section className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          <MetricCard
            icon={FileText}
            value={`${stats.totalModules} apostilas`}
            label="Material em PDF A4"
            hint="Apostilas individuais ou caderno consolidado prontos para leitura digital ou impressão."
          />
          <MetricCard
            icon={BookOpen}
            value={`${stats.totalLessons} aulas`}
            label="Tópicos estruturados"
            hint="Fundamentação direta ao ponto baseada nos critérios usados nos motores da plataforma."
          />
          <MetricCard
            icon={ListChecks}
            value={`${stats.totalQuestions} questões`}
            label="Exercícios com gabarito"
            hint="Questões objetivas acompanhadas de justificativa normativa detalhada no final de cada PDF."
          />
          <MetricCard
            icon={Award}
            value={`${stats.completedCount}/${stats.totalModules} avaliados`}
            label="Progresso nos quizzes"
            hint="Sincronizado com o seu desempenho nos questionários interativos da aba Treinamentos."
          />
        </section>

        {/* Barra de Filtros por Trilha + Busca Instantânea */}
        <FilterBar
          tabs={filterTabs}
          activeTab={activeTrack}
          onTabChange={setActiveTrack}
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Buscar tema, aula ou norma..."
        />

        {/* Grade de Apostilas */}
        {filteredModules.length === 0 ? (
          <div className="rounded-2xl border border-[#E5EBF1] bg-white p-8">
            <EmptyState
              icon={FileText}
              title="Nenhuma apostila encontrada"
              description="Ajuste o termo pesquisado ou selecione outra trilha de conhecimento acima."
              action={
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setSearch("");
                    setActiveTrack("todos");
                  }}
                  className="mt-2 h-9 rounded-xl border-[#E5EBF1] text-xs font-bold"
                >
                  Limpar filtros
                </Button>
              }
            />
          </div>
        ) : (
          <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredModules.map((item) => {
              const Icon = item.meta.icon;
              const wasDownloaded = downloadedIds.includes(item.id);

              return (
                <article
                  key={item.id}
                  className="group flex flex-col justify-between rounded-2xl border border-[#E5EBF1] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.03)] transition-all duration-200 hover:border-[#CBEAD9] hover:shadow-[0_8px_24px_rgba(3,25,35,0.06)]"
                >
                  <div className="space-y-4">
                    {/* Topo do Card: Ícone + Código/Norma + Status */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div
                          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-transform duration-200 group-hover:scale-105 ${item.meta.iconBox}`}
                        >
                          <Icon className="h-5 w-5" />
                        </div>
                        <div>
                          <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#64748B]">
                            {item.meta.code} · {item.meta.trackLabel}
                          </span>
                          <span
                            className={`mt-1 inline-flex items-center rounded-md border px-2 py-0.5 text-[10.5px] font-bold ${item.meta.normBadge}`}
                          >
                            {item.meta.norm}
                          </span>
                        </div>
                      </div>

                      {item.isCompleted ? (
                        <span
                          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#BCEFE0] bg-[#DDFCF0] px-2.5 py-0.5 text-[10.5px] font-bold text-[#006F51]"
                          title="Questionário concluído na aba Treinamentos"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          Nota {Number(item.progress?.melhorNota || 0).toFixed(1)}
                        </span>
                      ) : (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#F6F9FC] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#64748B]">
                          <Clock className="h-3 w-3" />
                          ~{item.meta.readingMinutes} min
                        </span>
                      )}
                    </div>

                    {/* Título & Resumo */}
                    <div>
                      <h2 className="text-[16px] font-extrabold leading-snug tracking-tight text-[#101828] group-hover:text-[#006F51] transition-colors">
                        {item.titulo}
                      </h2>
                      <p className="mt-1.5 text-xs font-medium leading-relaxed text-[#64748B]">
                        {item.resumo}
                      </p>
                    </div>

                    {/* Sumário das Aulas Inclusas no PDF */}
                    <div className="rounded-xl border border-[#EDF2F7] bg-[#F8FAFC] p-3">
                      <p className="mb-2 text-[10px] font-extrabold uppercase tracking-wider text-[#64748B]">
                        Sumário da apostila
                      </p>
                      <ul className="space-y-1.5">
                        {item.aulas.map((aula, idx) => (
                          <li
                            key={aula.titulo}
                            className="flex items-start gap-2 text-xs font-medium text-[#344054]"
                          >
                            <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-white text-[10px] font-extrabold text-[#007A52] shadow-2xs border border-[#E2E8F0]">
                              {idx + 1}
                            </span>
                            <span className="line-clamp-1 leading-snug">{aula.titulo}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {/* Rodapé de Metadados & Ações */}
                  <div className="mt-4 space-y-3 pt-3 border-t border-[#F1F5F9]">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-[#64748B]">
                      <div className="flex items-center gap-3">
                        <span className="inline-flex items-center gap-1">
                          <BookOpen className="h-3.5 w-3.5 text-[#00A86B]" />
                          {item.aulas.length} aulas
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <ListChecks className="h-3.5 w-3.5 text-[#00A86B]" />
                          {item.questoes.length} questões + gabarito
                        </span>
                      </div>
                      <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-bold text-[#475467]">
                        PDF A4
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        onClick={() => handleDownloadModule(item)}
                        className="h-9 flex-1 rounded-xl bg-[#006F51] text-xs font-bold text-white shadow-2xs transition hover:bg-[#005A42]"
                      >
                        {wasDownloaded ? (
                          <>
                            <CheckCircle2 className="mr-1.5 h-3.5 w-3.5 text-white" />
                            Baixar novamente (PDF)
                          </>
                        ) : (
                          <>
                            <FileDown className="mr-1.5 h-3.5 w-3.5 text-white" />
                            Baixar apostila (PDF)
                          </>
                        )}
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setPreviewEntry(item)}
                        className="h-9 rounded-xl border-[#E5EBF1] bg-white px-3 text-xs font-bold text-[#101828] hover:border-[#CBEAD9] hover:bg-[#F6F9FC]"
                        title="Visualizar ementa e prévia do conteúdo"
                      >
                        <Eye className="mr-1 h-3.5 w-3.5 text-[#64748B]" />
                        Prévia
                      </Button>
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        )}

        {/* Faixa Inferior Integrada: Estudo + Prática na Plataforma */}
        <section className="flex flex-col justify-between gap-4 rounded-2xl border border-[#BCEAD1] bg-gradient-to-r from-[#F3FDF8] via-[#ECFBF3] to-white p-5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#00A86B] shadow-2xs border border-[#CBEAD9]">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-[#101828]">
                Estude no PDF e valide na prática dentro do Nacif Energy
              </h3>
              <p className="mt-0.5 text-xs font-medium leading-relaxed text-[#476E5A]">
                Após revisar a apostila, teste seu domínio nos simulados com correção imediata ou consulte os resumos normativos da ABNT.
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
              <Link to="/treinamentos">
                <span>Abrir Simulados</span>
                <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        </section>
      </div>

      {/* Modal de Prévia Rápida da Apostila */}
      <Dialog open={Boolean(previewEntry)} onOpenChange={(open) => !open && setPreviewEntry(null)}>
        <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto rounded-2xl border-[#E5EBF1] bg-white p-6 shadow-2xl">
          {previewEntry && (
            <>
              <DialogHeader className="space-y-2 text-left">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md border border-[#BCEFE0] bg-[#DDFCF0] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#006F51]">
                    {previewEntry.meta.code}
                  </span>
                  <span
                    className={`rounded-md border px-2 py-0.5 text-[10.5px] font-bold ${previewEntry.meta.normBadge}`}
                  >
                    {previewEntry.meta.norm}
                  </span>
                  <span className="text-xs font-semibold text-[#64748B]">
                    · {previewEntry.aulas.length} aulas · {previewEntry.questoes.length} questões comentadas
                  </span>
                </div>
                <DialogTitle className="text-xl font-extrabold text-[#101828]">
                  {previewEntry.titulo}
                </DialogTitle>
                <DialogDescription className="text-xs font-medium leading-relaxed text-[#64748B]">
                  {previewEntry.resumo}
                </DialogDescription>
              </DialogHeader>

              <div className="mt-2 space-y-4">
                <div className="space-y-2.5">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#101828]">
                    Resumo das aulas incluídas no PDF
                  </h4>
                  {previewEntry.aulas.map((aula, idx) => (
                    <div
                      key={aula.titulo}
                      className="rounded-xl border border-[#E5EBF1] bg-[#F8FAFC] p-3.5"
                    >
                      <p className="text-xs font-extrabold text-[#006F51]">
                        Aula {idx + 1} — {aula.titulo}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-[#344054]">{aula.texto}</p>
                    </div>
                  ))}
                </div>

                <div className="rounded-xl border border-[#E5EBF1] bg-white p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-extrabold uppercase tracking-wider text-[#101828]">
                      Banco de exercícios ({previewEntry.questoes.length} questões com gabarito)
                    </p>
                    <Link
                      to={previewEntry.meta.toolPath}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#007A52] hover:underline"
                    >
                      <span>{previewEntry.meta.toolLabel}</span>
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>
                  <ul className="mt-2 space-y-1.5 text-xs text-[#475467]">
                    {previewEntry.questoes.slice(0, 3).map((q, qIdx) => (
                      <li key={q.pergunta} className="truncate">
                        <strong className="text-[#101828]">Q{qIdx + 1}:</strong> {q.pergunta}
                      </li>
                    ))}
                    {previewEntry.questoes.length > 3 && (
                      <li className="text-[11px] font-semibold text-[#64748B]">
                        + {previewEntry.questoes.length - 3} questões adicionais e justificativas completas no PDF.
                      </li>
                    )}
                  </ul>
                </div>
              </div>

              <DialogFooter className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
                <Button
                  asChild
                  variant="outline"
                  className="h-9 rounded-xl border-[#E5EBF1] bg-white text-xs font-bold text-[#101828] hover:bg-[#F6F9FC]"
                >
                  <Link to={`/treinamentos?modulo=${previewEntry.id}`}>
                    <GraduationCap className="mr-1.5 h-4 w-4 text-[#00A86B]" />
                    Resolver Quiz Interativo
                  </Link>
                </Button>

                <Button
                  type="button"
                  onClick={() => handleDownloadModule(previewEntry)}
                  className="h-9 rounded-xl bg-[#006F51] px-4 text-xs font-bold text-white hover:bg-[#005A42]"
                >
                  <FileDown className="mr-1.5 h-4 w-4 text-white" />
                  Baixar Apostila Completa (PDF)
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </TooltipProvider>
  );
}
