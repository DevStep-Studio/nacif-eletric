import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Eye, Sparkles, ArrowRight } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { canAccessModule, resolveEffectiveSubscription } from "@/lib/subscriptionPlans";
import { ModulePreviewContext, getPreviewModuleConfig } from "@/hooks/useModuleAccess";
import ModuleUpgradeModal from "./ModuleUpgradeModal";

const PASSIVE_VIEW_LABEL_PATTERNS = [
  /^voltar/i,
  /^modo foco$/i,
  /^sair do modo foco/i,
  /^sat[eé]lite$/i,
  /^irradia[cç][aã]o$/i,
  /^layout$/i,
  /^el[eé]trica$/i,
  /^or[cç]amento$/i,
  /^editor$/i,
  /^unifilar$/i,
  /^quadro atual/i,
  /^qgbt/i,
  /^1:1$/i,
  /^enquadrar$/i,
  /^foco$/i,
  /^focar$/i,
  /^centralizar/i,
  /^recolher/i,
  /^expandir/i,
  /^painel t[eé]cnico$/i,
  /^detalhes/i,
  /^como demarcar/i,
  /^todos\s*\(/i,
  /^el[eé]tricos\s*\(/i,
  /^solares\s*\(/i,
  /^fechar$/i,
  /^cancelar$/i,
];

const BLOCKED_ACTION_PATTERNS = [
  /salvar/i,
  /exportar/i,
  /baixar/i,
  /imprimir/i,
  /relat[oó]rio/i,
  /prancha/i,
  /pdf/i,
  /svg/i,
  /csv/i,
  /excel/i,
  /novo\b/i,
  /nova\b/i,
  /criar/i,
  /adicionar/i,
  /inserir/i,
  /remover/i,
  /excluir/i,
  /limpar/i,
  /duplicar/i,
  /otimizar/i,
  /auto\s*fv/i,
  /auto-alinhar/i,
  /sincronizar/i,
  /confirmar arranjo/i,
  /redesenhar/i,
  /v[eé]rtices/i,
  /obst[aá]culo/i,
  /importar/i,
  /trocar planta/i,
  /desenhar do zero/i,
  /modelo casa/i,
  /dados do projeto/i,
  /par[aâ]metros/i,
  /desfazer/i,
  /refazer/i,
  /girar/i,
  /aplicar/i,
  /gerar/i,
  /ia\b/i,
  /scanner/i,
];

function cleanLabelText(raw = "") {
  return String(raw || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 72);
}

function extractElementActionLabel(el) {
  if (!el || typeof el.getAttribute !== "function") return "";
  const explicit =
    el.getAttribute("data-preview-action") ||
    el.getAttribute("aria-label") ||
    el.getAttribute("title") ||
    el.getAttribute("placeholder");
  if (explicit && cleanLabelText(explicit)) return cleanLabelText(explicit);
  return cleanLabelText(el.textContent || "");
}

function isNavigationAnchorAllowed(anchor) {
  if (!anchor) return false;
  if (anchor.getAttribute("download") !== null) return false;
  const href = anchor.getAttribute("href") || "";
  if (!href) return false;
  if (href.startsWith("blob:") || href.startsWith("data:")) return false;
  return true;
}

function shouldAllowInteractiveElement(interactiveEl) {
  if (!interactiveEl) return true;

  if (interactiveEl.closest("[data-preview-allow='true']")) return true;
  if (interactiveEl.closest("[data-preview-block='true']")) return false;

  // Permitir controles nativos de zoom/atribuição do Leaflet
  if (
    interactiveEl.closest(".leaflet-control-zoom") ||
    interactiveEl.closest(".leaflet-control-attribution")
  ) {
    return true;
  }

  // Links de navegação entre páginas (Voltar para Home, Projetos, Planos, etc.) são permitidos
  if (interactiveEl.tagName === "A") {
    return isNavigationAnchorAllowed(interactiveEl);
  }

  // Inputs, selects, textareas, switches, sliders e uploads de arquivo são sempre mutações bloqueadas
  const tag = interactiveEl.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return false;
  }

  const role = (interactiveEl.getAttribute("role") || "").toLowerCase();
  if (
    role === "switch" ||
    role === "slider" ||
    role === "checkbox" ||
    role === "spinbutton" ||
    role === "combobox" ||
    role === "menuitem"
  ) {
    // Permitir apenas abrir seletor de projetos se marcado com data-preview-allow, caso contrário bloquear edição
    return false;
  }

  if (tag === "LABEL" && interactiveEl.querySelector("input")) {
    return false;
  }

  const label = extractElementActionLabel(interactiveEl);
  const titleAttr = cleanLabelText(interactiveEl.getAttribute("title") || "");

  // Verificar primeiro se bate em ação explicitamente bloqueada
  if (BLOCKED_ACTION_PATTERNS.some((rx) => rx.test(label) || rx.test(titleAttr))) {
    return false;
  }

  // Verificar se é controle passivo de visualização/zoom/abas
  if (PASSIVE_VIEW_LABEL_PATTERNS.some((rx) => rx.test(label) || rx.test(titleAttr))) {
    return true;
  }

  // Botões de zoom +/- puros ou abas de visualização (role="tab")
  if (role === "tab") {
    return true;
  }

  if (
    /zoom/i.test(titleAttr) ||
    /navegar/i.test(titleAttr) ||
    /visualiza/i.test(titleAttr) ||
    /selecionar e navegar/i.test(titleAttr) ||
    label === "+" ||
    label === "-" ||
    /^\d+%$/.test(label)
  ) {
    return true;
  }

  // Por segurança em modo somente leitura, qualquer outro botão não marcado dispara o modal persuasivo
  if (tag === "BUTTON") {
    return false;
  }

  return true;
}

export default function PreviewModeWrapper({
  moduleKey,
  moduleTitle,
  immersive = false,
  children,
}) {
  const { user } = useAuth();
  const access = useMemo(() => canAccessModule(user, moduleKey), [user, moduleKey]);
  const subscription = useMemo(() => resolveEffectiveSubscription(user), [user]);
  const moduleConfig = useMemo(() => getPreviewModuleConfig(moduleKey), [moduleKey]);

  const canEdit = Boolean(access.allowed);
  const isPreviewMode = !canEdit;

  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const [attemptedAction, setAttemptedAction] = useState("");

  const triggerUpgrade = useCallback((actionLabel = "") => {
    setAttemptedAction(cleanLabelText(actionLabel));
    setUpgradeModalOpen(true);
  }, []);

  const contextValue = useMemo(
    () => ({
      moduleKey,
      moduleTitle: moduleTitle || moduleConfig.title,
      canEdit,
      isPreviewMode,
      access,
      subscription,
      upgradeModalOpen,
      setUpgradeModalOpen,
      attemptedAction,
      triggerUpgrade,
    }),
    [
      moduleKey,
      moduleTitle,
      moduleConfig.title,
      canEdit,
      isPreviewMode,
      access,
      subscription,
      upgradeModalOpen,
      attemptedAction,
      triggerUpgrade,
    ]
  );

  // REGRA DE OURO: Assinantes ativos com cobertura do módulo têm comportamento 100% inalterado!
  if (canEdit) {
    return (
      <ModulePreviewContext.Provider value={contextValue}>
        {children}
      </ModulePreviewContext.Provider>
    );
  }

  const interceptMutationEvent = (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    // Ignorar interações dentro do próprio banner ou modal de upgrade
    if (target.closest("[data-preview-allow='true']")) return;

    const interactive = target.closest(
      "button, a, input, select, textarea, label, [contenteditable='true'], [role='button'], [role='switch'], [role='slider'], [role='checkbox'], [role='combobox'], [role='menuitem'], [role='tab'], [data-preview-block='true']"
    );

    if (!interactive) return;
    if (shouldAllowInteractiveElement(interactive)) return;

    event.preventDefault();
    event.stopPropagation();

    const label = extractElementActionLabel(interactive) || `Editar em ${moduleTitle || moduleConfig.title}`;
    triggerUpgrade(label);
  };

  const handleKeyDownCapture = (event) => {
    const target = event.target;
    if (target instanceof Element && target.closest("[data-preview-allow='true']")) return;

    // Bloquear atalhos de deleção, salvamento ou edição por teclado
    const key = (event.key || "").toLowerCase();
    const isSaveOrUndo = (event.ctrlKey || event.metaKey) && ["s", "z", "y", "d", "v", "x"].includes(key);
    const isDeleteKey = key === "delete" || key === "backspace";
    const isEditableField =
      target instanceof Element &&
      Boolean(target.closest("input, textarea, select, [contenteditable='true']"));

    if (isEditableField || isSaveOrUndo || isDeleteKey) {
      if (key === "escape" || key === "tab") return;
      event.preventDefault();
      event.stopPropagation();
      triggerUpgrade(
        isSaveOrUndo && key === "s"
          ? "Salvar projeto"
          : isDeleteKey
            ? "Remover elemento"
            : `Editar em ${moduleTitle || moduleConfig.title}`
      );
    }
  };

  const handleDropCapture = (event) => {
    event.preventDefault();
    event.stopPropagation();
    triggerUpgrade(`Importar ou soltar item em ${moduleTitle || moduleConfig.title}`);
  };

  return (
    <ModulePreviewContext.Provider value={contextValue}>
      <div
        className={
          immersive
            ? "flex h-screen w-screen min-h-screen flex-col overflow-hidden bg-[#F6F9FC]"
            : "flex min-w-0 flex-col space-y-3"
        }
      >
        {/* Banner Superior Fixo (Não Invasivo — Identidade NACIF Energy Esmeralda/Verde-Água) */}
        <div
          data-preview-allow="true"
          data-html2canvas-ignore="true"
          role="region"
          aria-label="Aviso de Modo Visualização"
          className={`z-[600] flex shrink-0 flex-col gap-2 border-b border-[#9CE5CB] bg-gradient-to-r from-[#E6FBF3] via-[#F2FDF9] to-[#E6FBF3] px-3.5 py-2 text-[#064E3B] shadow-[0_1px_3px_rgba(0,111,81,0.08)] sm:flex-row sm:items-center sm:justify-between ${
            immersive ? "" : "sticky top-0 rounded-xl border"
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-[#9CE5CB] bg-white text-[#006F51] shadow-2xs">
              <Eye className="h-3.5 w-3.5" />
            </span>
            <p className="text-xs leading-snug font-semibold text-[#064E3B]">
              <strong className="font-extrabold text-[#04392A]">Modo Visualização</strong> — Explore a ferramenta. Ative um plano para criar, editar e exportar projetos.
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Link
              to="/subscription?trial=1&highlight=completo"
              data-preview-allow="true"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#006F51] px-3 text-xs font-extrabold text-white shadow-2xs transition hover:bg-[#005A42] whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#6EE7B7]" />
              <span>Testar Completo por 7 dias</span>
              <ArrowRight className="h-3 w-3" />
            </Link>

            <Link
              to="/subscription#compare-plans"
              data-preview-allow="true"
              className="inline-flex h-8 items-center rounded-lg border border-[#8CDDC0] bg-white px-3 text-xs font-extrabold text-[#006F51] transition hover:border-[#006F51] hover:bg-[#DDFCF0] whitespace-nowrap"
            >
              Ver planos
            </Link>
          </div>
        </div>

        {/* Container do Módulo em Modo Somente Leitura Interativo */}
        <div
          onClickCapture={interceptMutationEvent}
          onChangeCapture={interceptMutationEvent}
          onInputCapture={interceptMutationEvent}
          onSubmitCapture={interceptMutationEvent}
          onKeyDownCapture={handleKeyDownCapture}
          onDropCapture={handleDropCapture}
          className={
            immersive
              ? "relative flex min-h-0 flex-1 flex-col overflow-hidden [&>div]:!h-full [&>div]:!min-h-0"
              : "min-w-0 flex-1"
          }
        >
          {children}
        </div>

        <ModuleUpgradeModal
          open={upgradeModalOpen}
          onOpenChange={setUpgradeModalOpen}
          moduleKey={moduleKey}
          moduleTitle={moduleTitle || moduleConfig.title}
          attemptedAction={attemptedAction}
        />
      </div>
    </ModulePreviewContext.Provider>
  );
}
