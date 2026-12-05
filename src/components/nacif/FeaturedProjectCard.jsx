import { Link } from "react-router-dom";
import { ArrowRight, ChevronDown, Plus } from "lucide-react";
import { FEATURED_PROJECT_ASSETS, resolveFeaturedProjectBanner } from "@/lib/dashboardAssets";
import { computeProjectMetricsSafe, isProjectCompleted } from "@/lib/projectAnalytics";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";

const formatBrl = (value) =>
  `R$ ${Number(value || 0).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export default function FeaturedProjectCard({
  featuredItem,
  allProjects = [],
  onSelectProject,
  loading = false,
}) {
  const project = featuredItem?.project || null;
  const computed = featuredItem || (project ? computeProjectMetricsSafe(project) : null);
  const banner = resolveFeaturedProjectBanner(project);

  const statusText = !project
    ? "Nacif Energy"
    : isProjectCompleted(project)
    ? "Projeto concluído"
    : "Projeto atual";

  const isSolar = Boolean(computed?.isSolar);
  const progressPct = computed?.progress?.percent ?? 0;

  // Resolução inteligente da potência e métricas do projeto
  let demandDisplay = "—";
  let demandLabel = "Carga total";
  let circuitsDisplay = 0;
  let circuitsLabel = "Circuitos";

  if (computed) {
    if (isSolar) {
      if (computed.solarKwp > 0) {
        demandDisplay = `${computed.solarKwp.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kWp`;
        demandLabel = "Potência FV";
      } else if (computed.demandKva > 0) {
        demandDisplay = `${computed.demandKva.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kVA`;
        demandLabel = "Carga total";
      } else {
        demandDisplay = "A dimensionar";
        demandLabel = "Potência FV";
      }

      if (computed.circuitsCount > 0) {
        circuitsDisplay = computed.circuitsCount;
        circuitsLabel = computed.circuitsCount === 1 ? "Circuito" : "Circuitos";
      } else if (computed.solarPanelsCount > 0) {
        circuitsDisplay = computed.solarPanelsCount;
        circuitsLabel = computed.solarPanelsCount === 1 ? "Módulo FV" : "Módulos FV";
      } else {
        circuitsDisplay = "Sistema FV";
        circuitsLabel = "Arranjo solar";
      }
    } else {
      if (computed.demandKva > 0) {
        demandDisplay = `${computed.demandKva.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kVA`;
        demandLabel = "Carga total";
      } else if (computed.demandKw > 0) {
        demandDisplay = `${computed.demandKw.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kW`;
        demandLabel = "Demanda estimada";
      } else {
        demandDisplay = "A dimensionar";
        demandLabel = "Carga total";
      }

      circuitsDisplay = computed.circuitsCount;
      circuitsLabel = computed.circuitsCount === 1 ? "Circuito" : "Circuitos";
    }
  }

  const budgetDisplay = computed?.budgetHasRealSource
    ? formatBrl(computed.budgetTotal)
    : "Não calculado";

  const metaLine = project
    ? [computed.installationTypeLabel, computed.voltageLabel, `${circuitsDisplay} ${String(circuitsLabel).toLowerCase()}`]
        .filter((part) => part && !String(part).startsWith("undefined"))
        .join(" · ")
    : "";

  return (
    <div className="relative flex w-full min-h-[232px] overflow-hidden rounded-xl border border-[#E5EBF1] bg-[#031923] text-white">
      <div className="relative z-10 flex w-full flex-col justify-between gap-4 p-5 md:max-w-[52%]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300">
          <span>{statusText}</span>
          {allProjects.length > 1 && onSelectProject && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-md px-1.5 text-xs font-medium text-white underline-offset-4 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00D98A]"
                >
                  Trocar projeto
                  <ChevronDown className="h-3 w-3" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-64 max-h-64 overflow-y-auto rounded-lg border-[#E5EBF1] bg-white p-1">
                {allProjects.map((p) => (
                  <DropdownMenuItem
                    key={p.id}
                    onClick={() => onSelectProject(p.id)}
                    className={`flex items-center justify-between rounded-md px-2.5 py-1.5 text-xs cursor-pointer ${
                      p.id === project?.id ? "font-semibold text-[#006F51]" : "text-[#101828]"
                    }`}
                  >
                    <span className="truncate">{p.name}</span>
                    <span className="ml-2 text-[11px] text-[#64748B] shrink-0">
                      {p.project_type || (p.circuits?.length > 0 ? `${p.circuits.length} ckt` : "Projeto")}
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        {project ? (
          <>
            <div className="min-w-0">
              <h2 className="truncate text-2xl font-semibold tracking-tight text-white">{project.name}</h2>
              {metaLine && <p className="mt-1 text-sm text-slate-300">{metaLine}</p>}
            </div>

            <div className="flex max-w-[320px] items-center gap-3">
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/15">
                <div className="h-full rounded-full bg-[#00D98A]" style={{ width: `${Math.max(2, progressPct)}%` }} />
              </div>
              <span className="shrink-0 text-xs text-slate-300 tabular-nums">{progressPct}% concluído</span>
            </div>

            <dl className="grid grid-cols-2 gap-4 text-sm sm:max-w-[360px]">
              <div className="min-w-0">
                <dt className="text-xs text-slate-400">{demandLabel}</dt>
                <dd className="truncate font-semibold tabular-nums">{demandDisplay}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs text-slate-400">Orçamento</dt>
                <dd className="truncate font-semibold tabular-nums">{budgetDisplay}</dd>
              </div>
            </dl>

            <div>
              <Button asChild className="h-9 rounded-lg bg-[#00D98A] px-4 text-sm font-semibold text-[#031923] hover:bg-[#00c27b]">
                <Link to={`/projects/${project.id}`}>
                  Abrir projeto
                  <ArrowRight className="ml-1.5 h-4 w-4" />
                </Link>
              </Button>
            </div>
          </>
        ) : (
          <div className="space-y-4">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight text-white">Inicie seu primeiro projeto elétrico</h2>
              <p className="mt-1 max-w-md text-sm text-slate-300">
                Dimensione circuitos conforme NBR 5410, monte quadros DIN e acompanhe cargas.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild className="h-9 rounded-lg bg-[#00D98A] px-4 text-sm font-semibold text-[#031923] hover:bg-[#00c27b]">
                <Link to="/projects/new">
                  <Plus className="mr-1.5 h-4 w-4" />
                  Novo projeto
                </Link>
              </Button>
              <Button asChild variant="outline" className="h-9 rounded-lg border-white/25 bg-transparent px-4 text-sm text-white hover:bg-white/10 hover:text-white">
                <Link to="/calculator">Abrir calculadora</Link>
              </Button>
            </div>
          </div>
        )}
      </div>

      <div className="pointer-events-none absolute inset-y-0 right-0 hidden w-[48%] md:block">
        {loading ? (
          <div className="h-full w-full bg-[#0b2a38]" />
        ) : (
          <img
            src={banner.desktopSrc}
            alt={banner.alt}
            style={{ objectPosition: banner.objectPosition || FEATURED_PROJECT_ASSETS.defaultObjectPosition }}
            className="h-full w-full object-cover"
            onError={(e) => {
              if (e.currentTarget.src !== banner.fallbackSrc) {
                e.currentTarget.src = banner.fallbackSrc;
              }
            }}
          />
        )}
      </div>
    </div>
  );
}
