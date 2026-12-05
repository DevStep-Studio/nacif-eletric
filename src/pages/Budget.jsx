import { authorizePlanExport } from "@/lib/planEnforcement";
import { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { backend } from "@/api/backendClient";
import { useAuth } from "@/lib/AuthContext";
import { useModuleAccess } from "@/hooks/useModuleAccess";
import { useTrialRestrictions } from "@/hooks/useTrialRestrictions";
import MaskedValue from "@/components/trial/MaskedValue";
import { getDemoElectricalProject, getDemoSolarProject, isDemoPreviewProjectId } from "@/lib/previewDemoProjects";
import {
  FileText,
  Printer,
  Upload,
  ChevronDown,
  FolderOpen,
  Plus,
  Sparkles,
  Trash2,
  Sun,
  Zap,
  Download,
  FileSpreadsheet,
  Copy,
  Save,
  RefreshCw,
  CheckCircle2,
  Wrench,
  Percent,
  Calendar,
  PlusCircle,
  Package,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { openHTMLPrint, PAPER_SIZES } from "@/lib/printUtils";
import { downloadBudgetPDF, downloadBudgetCSV } from "@/lib/budgetExportUtils";
import { buildDetailedSolarBudget } from "@/lib/solarBudgetMath";
import {
  calculateBudgetFinancials,
  classificarEscopoMaterial,
  formatCurrencyBR,
  BUDGET_STATUS_CONFIG,
  calcItemSubtotal,
  normalizeMaterialsWithScope,
} from "@/lib/budgetFinancialMath";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import BrandLoadingScreen from "@/components/system/BrandLoadingScreen";
import { DEFAULT_LOGO_URL } from "@/lib/brandingDefaults";
import MaterialProductThumb from "@/components/MaterialProductThumb";
import { getMaterialDataUriForPrint } from "@/lib/materialProductCatalog";
import {
  buildProjectBudgetMaterials,
  estimateLocalMaterialPrice,
} from "@/lib/projectBudgetMaterials";
import brandLogoEnergy from "@/assets/brand-logo-principal.png";

const PDF_BRANDING_KEY = "nacif_budget_pdf_branding";
const MAX_STORED_LOGO_CHARS = 1_500_000;

function getPdfBrandingKey(userId) {
  return userId ? `${PDF_BRANDING_KEY}:${userId}` : PDF_BRANDING_KEY;
}

function readPdfBranding(userId = null) {
  if (typeof window === "undefined") return {};
  try {
    const scoped = userId ? window.localStorage.getItem(getPdfBrandingKey(userId)) : null;
    const raw = scoped ?? window.localStorage.getItem(PDF_BRANDING_KEY) ?? "{}";
    const parsed = JSON.parse(raw);
    return {
      brandColor: /^#[0-9a-f]{6}$/i.test(parsed?.brandColor || "") ? parsed.brandColor.toUpperCase() : null,
      logoUrl: /^data:image\/(png|jpe?g);/i.test(parsed?.logoUrl || "") ? parsed.logoUrl : null,
    };
  } catch {
    return {};
  }
}

function writePdfBranding({ brandColor, logoUrl }, userId = null) {
  if (typeof window === "undefined") return;
  try {
    const safeLogo = logoUrl && logoUrl.length <= MAX_STORED_LOGO_CHARS ? logoUrl : null;
    window.localStorage.setItem(getPdfBrandingKey(userId), JSON.stringify({ brandColor, logoUrl: safeLogo }));
  } catch {
    /* armazenamento indisponível ou cheio: segue só na sessão */
  }
}

function BrandLogoUploaderDisplay({ logoUrl }) {
  const [hasError, setHasError] = useState(false);
  const isCustom = logoUrl && typeof logoUrl === "string" && logoUrl.startsWith("data:");

  useEffect(() => {
    setHasError(false);
  }, [logoUrl]);

  if (isCustom && !hasError) {
    return (
      <img
        src={logoUrl}
        className="h-5 max-w-[120px] object-contain"
        alt="Logo personalizada"
        onError={() => setHasError(true)}
      />
    );
  }

  return (
    <img
      src={brandLogoEnergy}
      className="h-5 max-w-[130px] object-contain"
      alt="NACIF Energy"
    />
  );
}

const isSolarProjectType = (proj) =>
  String(proj?.project_type || "").toLowerCase().includes("solar") || Boolean(proj?.solar_config);

const getDistinctClientName = (proj) => {
  const client = String(proj?.client_name || "").trim();
  const name = String(proj?.name || "").trim();
  if (!client || client.toLowerCase() === name.toLowerCase()) return "";
  return client;
};

function ProjectThumbBadge({ project, size = "md", customLogo = null }) {
  const [hasError, setHasError] = useState(false);
  const rawLogo = customLogo || project?.logo_url || project?.logoUrl || project?.project_logo || project?.logo;
  const isSolar = isSolarProjectType(project);

  useEffect(() => {
    setHasError(false);
  }, [rawLogo]);

  const sizeClasses = size === "lg" ? "h-14 w-14" : "h-10 w-10";
  const iconSize = size === "lg" ? "h-7 w-7" : "h-5 w-5";

  if (rawLogo && typeof rawLogo === "string" && !hasError) {
    return (
      <span className={`flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#CDEFE8] bg-white p-1.5 ${sizeClasses}`}>
        <img
          src={rawLogo}
          alt={project?.name || "Logo"}
          className="h-full w-full object-contain"
          onError={() => setHasError(true)}
        />
      </span>
    );
  }

  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-xl border ${isSolar
          ? "border-amber-200 bg-amber-50 text-amber-600"
          : "border-blue-200 bg-blue-50 text-blue-600"
        } ${sizeClasses}`}
    >
      {isSolar ? (
        <Sun className={`${iconSize} text-amber-500`} />
      ) : (
        <Zap className={`${iconSize} text-blue-600`} />
      )}
    </span>
  );
}

const formatUnit = (unit = "un") => {
  if (!unit || unit === "un") return "un.";
  if (unit === "m") return "m";
  return unit;
};

// Exemplos de serviços elétricos rápidos
const QUICK_ELECTRICAL_SERVICE_TEMPLATES = [
  { name: "Montagem e estruturação de QDC (Quadro de Distribuição)", unit: "vb.", price: 650 },
  { name: "Passagem de condutores e fiação de circuitos", unit: "m", price: 6.5 },
  { name: "Instalação e ligação de tomadas e interruptores", unit: "pt.", price: 25 },
  { name: "Sistema de aterramento e instalação de DPS", unit: "vb.", price: 450 },
  { name: "Emissão de ART / Laudo Técnico de Conformidade NBR 5410", unit: "un.", price: 350 },
  { name: "Instalação de luminárias e pontos de luz", unit: "pt.", price: 30 },
];

// Exemplos de serviços solares rápidos
const QUICK_SOLAR_SERVICE_TEMPLATES = [
  { name: "Instalação de estrutura de fixação e módulos fotovoltaicos", unit: "vb.", price: 1800 },
  { name: "Montagem de inversor, String Box CC/CA e proteções", unit: "vb.", price: 950 },
  { name: "Projeto executivo e homologação junto à concessionária", unit: "vb.", price: 1200 },
  { name: "Cabeamento solar CC/CA e aterramento equipotencial", unit: "vb.", price: 650 },
  { name: "Comissionamento, testes de geração e configuração de monitoramento", unit: "vb.", price: 450 },
  { name: "Emissão de ART de Geração Distribuída Fotovoltaica", unit: "un.", price: 350 },
];

export default function BudgetPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const brandingOwnerId = user?.id || user?.email || null;
  const projectId = searchParams.get("project");
  const { isPreviewMode, requireEditAccess } = useModuleAccess("budget");
  const { isTrialLimited } = useTrialRestrictions();
  // Trial: valores monetários mascarados; clicar abre o modal de conversão.
  const getTrialValueContext = () => ({ projectName: project?.name || budgetName, itemCount: materials.length + services.length });
  const money = (value) => (isTrialLimited ? <MaskedValue context={getTrialValueContext()} /> : formatCurrencyBR(value));

  const [projects, setProjects] = useState([]);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [project, setProject] = useState(null);
  const [loadingProject, setLoadingProject] = useState(false);

  // Lista de orçamentos do projeto ativo
  const [projectBudgets, setProjectBudgets] = useState([]);
  const [activeBudgetId, setActiveBudgetId] = useState(null);
  const [loadingBudgets, setLoadingBudgets] = useState(false);
  const [saveStatus, setSaveStatus] = useState("idle"); // 'idle' | 'saving' | 'saved' | 'error'

  // Dados do orçamento ativo em edição
  const [budgetName, setBudgetName] = useState("");
  const [budgetStatus, setBudgetStatus] = useState("rascunho");
  const [materials, setMaterials] = useState([]);
  const [services, setServices] = useState([]);
  const [margin, setMargin] = useState(30);
  const [productAdjustment, setProductAdjustment] = useState(0);
  const [discountType, setDiscountType] = useState("fixed");
  const [discountValue, setDiscountValue] = useState(0);
  const [surchargeType, setSurchargeType] = useState("fixed");
  const [surchargeValue, setSurchargeValue] = useState(0);

  // Termos comerciais
  const [validityDays, setValidityDays] = useState("15 dias");
  const [paymentTerms, setPaymentTerms] = useState("50% entrada + 50% na conclusão");
  const [executionTime, setExecutionTime] = useState("5 a 10 dias úteis");
  const [notes, setNotes] = useState("");

  // Logo da empresa (isolada por conta autenticada)
  const [logoUrl, setLogoUrl] = useState(() => readPdfBranding(brandingOwnerId).logoUrl || DEFAULT_LOGO_URL);
  // Cor de destaque do PDF escolhida pelo cliente (padrão: turquesa Nacif)
  const [pdfBrandColor, setPdfBrandColor] = useState(() => readPdfBranding(brandingOwnerId).brandColor || "#2ECEAE");

  useEffect(() => {
    const loaded = readPdfBranding(brandingOwnerId);
    setLogoUrl(loaded.logoUrl || DEFAULT_LOGO_URL);
    setPdfBrandColor(loaded.brandColor || "#2ECEAE");
  }, [brandingOwnerId]);

  // Persiste cor e logo escolhidas por conta para que sobrevivam a recarregamentos sem vazar entre clientes.
  useEffect(() => {
    writePdfBranding(
      {
        brandColor: pdfBrandColor,
        logoUrl: logoUrl && logoUrl.startsWith("data:") ? logoUrl : null,
      },
      brandingOwnerId
    );
  }, [pdfBrandColor, logoUrl, brandingOwnerId]);

  // Adição de material manual com IA e classificação Solar / Elétrico
  const [manualName, setManualName] = useState("");
  const [manualQty, setManualQty] = useState(1);
  const [manualPriceInput, setManualPriceInput] = useState("");
  const [manualScope, setManualScope] = useState("eletrico");
  const [manualScopeTouched, setManualScopeTouched] = useState(false);
  const [manualEstimating, setManualEstimating] = useState(false);
  const [printScope, setPrintScope] = useState("all");

  // Adição de novo serviço
  const [newServiceName, setNewServiceName] = useState("");
  const [newServiceQty, setNewServiceQty] = useState(1);
  const [newServiceUnit, setNewServiceUnit] = useState("vb.");
  const [newServicePrice, setNewServicePrice] = useState(350);

  // Filtro de busca e categoria na lista de projetos
  const [projectSearch, setProjectSearch] = useState("");
  const [budgetCategoryFilter, setBudgetCategoryFilter] = useState("split"); // "split" | "electrical" | "solar"

  // Referência para controlar se o orçamento foi modificado
  const hasUnsavedChanges = useRef(false);

  // Cálculos financeiros com alta precisão
  const financials = useMemo(() => {
    return calculateBudgetFinancials({
      materials,
      services,
      productAdjustmentPercent: productAdjustment,
      marginPercent: margin,
      discountType,
      discountValue,
      surchargeType,
      surchargeValue,
    });
  }, [materials, services, productAdjustment, margin, discountType, discountValue, surchargeType, surchargeValue]);

  const handleLogoUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => setLogoUrl(ev.target.result);
    reader.readAsDataURL(file);
  };

  // Carregar lista de projetos ao montar
  useEffect(() => {
    setLoadingProjects(true);
    backend.entities.Project.list("-updated_date", 100)
      .then((list) => {
        let safeList = Array.isArray(list) ? list : [];
        if (isPreviewMode && safeList.length === 0) {
          safeList = [getDemoElectricalProject(), getDemoSolarProject()];
        }
        setProjects(safeList);
        if (!projectId && safeList.length > 0) {
          const storedId = typeof window !== "undefined" ? window.localStorage.getItem("voltai_active_project_id") : null;
          const target = safeList.find((p) => p.id === storedId) || safeList[0];
          if (target?.id) {
            if (!isDemoPreviewProjectId(target.id)) {
              try { window.localStorage.setItem("voltai_active_project_id", target.id); } catch { }
            }
            navigate(`/budget?project=${target.id}`, { replace: true });
          }
        }
      })
      .finally(() => setLoadingProjects(false));
  }, [isPreviewMode]);

  // Carregar projeto ativo
  useEffect(() => {
    if (!projectId) {
      setProject(null);
      return;
    }
    if (!isDemoPreviewProjectId(projectId)) {
      try { window.localStorage.setItem("voltai_active_project_id", projectId); } catch { }
    }
    setLoadingProject(true);
    const projectFetch = isDemoPreviewProjectId(projectId)
      ? Promise.resolve(projectId === getDemoSolarProject().id ? getDemoSolarProject() : getDemoElectricalProject())
      : backend.entities.Project.get(projectId);
    projectFetch
      .then(setProject)
      .catch((err) => {
        console.error("Erro ao carregar projeto no orçamento:", err);
        setProject(null);
      })
      .finally(() => setLoadingProject(false));
  }, [projectId]);

  // Carregar ou inicializar orçamentos do projeto (com fallback resiliente em memória caso a API restrinja criação no plano gratuito)
  useEffect(() => {
    if (!project || !project.id) return;

    let isMounted = true;
    setLoadingBudgets(true);

    const buildLocalDraftBudget = () => ({
      id: `draft-${project.id}`,
      ...createInitialBudgetFromProject(project),
    });

    if (isPreviewMode || isDemoPreviewProjectId(project.id)) {
      const demoBudget = buildLocalDraftBudget();
      setProjectBudgets([demoBudget]);
      loadBudgetDataIntoForm(demoBudget);
      setLoadingBudgets(false);
      return () => { isMounted = false; };
    }

    backend.entities.Budget.filter({ project_id: project.id })
      .then(async (budgets) => {
        if (!isMounted) return;
        const list = Array.isArray(budgets) ? budgets : [];

        if (list.length > 0) {
          setProjectBudgets(list);
          const chosen = list.find((b) => b.id === activeBudgetId) || list[0];
          const isEmptyShell =
            (!Array.isArray(chosen.materials) || chosen.materials.length === 0) &&
            (!Array.isArray(chosen.services) || chosen.services.length === 0);
          if (isEmptyShell) {
            const initialFromProj = createInitialBudgetFromProject(project);
            const hydrated = {
              ...initialFromProj,
              ...chosen,
              name: chosen.name || initialFromProj.name,
              materials: initialFromProj.materials,
              services: initialFromProj.services,
            };
            loadBudgetDataIntoForm(hydrated);
          } else {
            loadBudgetDataIntoForm(chosen);
          }
        } else {
          const initial = createInitialBudgetFromProject(project);
          try {
            const created = await backend.entities.Budget.create(initial);
            if (isMounted) {
              setProjectBudgets([created]);
              loadBudgetDataIntoForm(created);
            }
          } catch {
            if (isMounted) {
              const draft = { id: `draft-${project.id}`, ...initial };
              setProjectBudgets([draft]);
              loadBudgetDataIntoForm(draft);
            }
          }
        }
      })
      .catch(() => {
        if (!isMounted) return;
        const draft = buildLocalDraftBudget();
        setProjectBudgets([draft]);
        loadBudgetDataIntoForm(draft);
      })
      .finally(() => {
        if (isMounted) setLoadingBudgets(false);
      });

    return () => { isMounted = false; };
  }, [project?.id]);

  // Função para criar o payload do primeiro orçamento do projeto
  const createInitialBudgetFromProject = (proj) => {
    const isSolarProj = String(proj?.project_type || "").toLowerCase() === "solar" || Boolean(proj?.solar_config);
    const solarBudget = isSolarProj ? buildDetailedSolarBudget({ project: proj, config: proj.solar_config || {} }) : null;

    const { materials: rawProjMaterials } = isSolarProj
      ? {
        materials: [...solarBudget.equipmentItems, ...solarBudget.caItems].map((item) => ({
          name: item.name,
          qty: item.quantity,
          unit: item.unit,
          price: item.unitPrice,
          basePrice: item.unitPrice,
          category: item.category,
          brand: "NACIF Solar",
        })),
      }
      : buildProjectBudgetMaterials(proj, { productAdjustment: 0 });
    const projMaterials = normalizeMaterialsWithScope(rawProjMaterials);

    const initialServices = isSolarProj
      ? solarBudget.serviceItems.map((srv, idx) => ({
        id: `srv-${Date.now()}-${idx + 1}`,
        name: srv.name,
        qty: srv.quantity,
        unit: srv.unit,
        price: srv.unitPrice,
      }))
      : [
        {
          id: `srv-${Date.now()}-1`,
          name: "Mão de obra e execução técnica especializada",
          qty: 1,
          unit: "vb.",
          price: 800,
        },
      ];

    const initialMargin = isSolarProj ? Number(solarBudget.marginPercent ?? 20) : 30;
    const initialDiscount = isSolarProj ? Number(solarBudget.discountBrl ?? 0) : 0;

    const initialFinancials = calculateBudgetFinancials({
      materials: projMaterials,
      services: initialServices,
      productAdjustmentPercent: 0,
      marginPercent: initialMargin,
      discountType: "fixed",
      discountValue: initialDiscount,
      surchargeType: "fixed",
      surchargeValue: 0,
    });

    return {
      name: `Proposta Comercial — ${proj.name || "Projeto"}`,
      project_id: proj.id,
      project_name: proj.name,
      client_name: proj.client_name,
      status: "rascunho",
      margin_percent: initialMargin,
      product_adjustment_percent: 0,
      discount_type: "fixed",
      discount_value: initialDiscount,
      surcharge_type: "fixed",
      surcharge_value: 0,
      validity_days: isSolarProj ? `${solarBudget.validityDays} dias` : "15 dias",
      payment_terms: isSolarProj ? "À vista ou financiamento solar em até 60x" : "50% de entrada + 50% na conclusão da obra",
      execution_time: "5 a 10 dias úteis",
      notes: isSolarProj
        ? "Proposta técnica e comercial solar conforme normas vigentes ABNT NBR 16690, NBR 5410 e Lei 14.300."
        : "Proposta técnica conforme normas vigentes ABNT NBR 5410:2004 e padrões de segurança.",
      materials: projMaterials,
      services: initialServices,
      ...initialFinancials,
    };
  };

  // Carregar dados de um orçamento para os states
  const loadBudgetDataIntoForm = (b) => {
    if (!b) return;
    setActiveBudgetId(b.id);
    setBudgetName(b.name || "Orçamento sem nome");
    setBudgetStatus(b.status || "rascunho");
    setMaterials(normalizeMaterialsWithScope(Array.isArray(b.materials) ? b.materials : []));
    setServices(Array.isArray(b.services) ? b.services : []);
    setMargin(b.margin_percent ?? 30);
    setProductAdjustment(b.product_adjustment_percent ?? 0);
    setDiscountType(b.discount_type || "fixed");
    setDiscountValue(b.discount_value ?? 0);
    setSurchargeType(b.surcharge_type || "fixed");
    setSurchargeValue(b.surcharge_value ?? 0);
    setValidityDays(b.validity_days || "15 dias");
    setPaymentTerms(b.payment_terms || "50% entrada + 50% na conclusão");
    setExecutionTime(b.execution_time || "5 a 10 dias úteis");
    setNotes(b.notes || "");
    hasUnsavedChanges.current = false;
  };

  // Salvar o orçamento ativo
  const handleSaveBudget = async () => {
    if (!requireEditAccess("Salvar orçamento")) return;
    if (!activeBudgetId || !project) return;
    setSaveStatus("saving");

    try {
      const payload = {
        name: budgetName,
        status: budgetStatus,
        materials: normalizeMaterialsWithScope(materials),
        services,
        margin_percent: margin,
        product_adjustment_percent: productAdjustment,
        discount_type: discountType,
        discount_value: discountValue,
        surcharge_type: surchargeType,
        surcharge_value: surchargeValue,
        validity_days: validityDays,
        payment_terms: paymentTerms,
        execution_time: executionTime,
        notes,
        ...financials,
      };

      const isDraftId = String(activeBudgetId).startsWith("draft-");
      let savedRecord = null;
      if (isDraftId) {
        try {
          savedRecord = await backend.entities.Budget.create({
            project_id: project.id,
            project_name: project.name,
            client_name: project.client_name,
            ...payload,
          });
          setActiveBudgetId(savedRecord.id);
        } catch {
          savedRecord = { id: activeBudgetId, project_id: project.id, ...payload };
        }
      } else {
        savedRecord = await backend.entities.Budget.update(activeBudgetId, payload);
      }
      setProjectBudgets((prev) =>
        prev.map((b) => (b.id === activeBudgetId ? savedRecord : b))
      );

      // Sincronizar total do orçamento no projeto se aprovado ou orçamento principal
      await backend.entities.Project.update(project.id, {
        budget_total: financials.total,
        total_budget: financials.total,
      });

      setSaveStatus("saved");
      hasUnsavedChanges.current = false;
      setTimeout(() => setSaveStatus("idle"), 3000);
    } catch (err) {
      console.error("Erro ao salvar orçamento:", err);
      setSaveStatus("error");
      setTimeout(() => setSaveStatus("idle"), 4000);
    }
  };

  // Criar novo orçamento para o projeto
  const handleCreateNewBudget = async () => {
    if (!project) return;
    const count = projectBudgets.length + 1;
    const newName = `Orçamento #${count} — Opção ${String.fromCharCode(64 + count)}`;

    const newBudgetData = {
      ...createInitialBudgetFromProject(project),
      name: newName,
    };

    try {
      const created = await backend.entities.Budget.create(newBudgetData);
      setProjectBudgets((prev) => [created, ...prev]);
      loadBudgetDataIntoForm(created);
    } catch {
      const draft = { id: `draft-${project.id}-${Date.now()}`, ...newBudgetData };
      setProjectBudgets((prev) => [draft, ...prev]);
      loadBudgetDataIntoForm(draft);
    }
  };

  // Duplicar o orçamento ativo
  const handleDuplicateBudget = async () => {
    if (!activeBudgetId) return;
    try {
      const duplicated = await backend.entities.Budget.duplicate(activeBudgetId);
      setProjectBudgets((prev) => [duplicated, ...prev]);
      loadBudgetDataIntoForm(duplicated);
    } catch (err) {
      console.error("Erro ao duplicar orçamento:", err);
      alert("Não foi possível duplicar este orçamento.");
    }
  };

  // Excluir o orçamento ativo
  const handleDeleteBudget = async () => {
    if (!activeBudgetId) return;
    const confirmDelete = window.confirm(`Tem certeza que deseja excluir o orçamento "${budgetName}"?`);
    if (!confirmDelete) return;

    try {
      await backend.entities.Budget.delete(activeBudgetId);
      const remaining = projectBudgets.filter((b) => b.id !== activeBudgetId);
      setProjectBudgets(remaining);

      if (remaining.length > 0) {
        loadBudgetDataIntoForm(remaining[0]);
      } else {
        // Se excluiu o último, cria um novo padrão
        const fresh = createInitialBudgetFromProject(project);
        const created = await backend.entities.Budget.create(fresh);
        setProjectBudgets([created]);
        loadBudgetDataIntoForm(created);
      }
    } catch (err) {
      console.error("Erro ao excluir orçamento:", err);
      alert("Não foi possível excluir o orçamento.");
    }
  };

  // Sincronizar itens de materiais a partir dos circuitos atuais do projeto
  const handleSyncWithProject = () => {
    if (!project) return;
    const confirmSync = window.confirm(
      "Deseja resincronizar os materiais a partir dos circuitos técnicos do projeto? Itens manuais e serviços existentes serão preservados."
    );
    if (!confirmSync) return;

    const isSolarProj = String(project?.project_type || "").toLowerCase() === "solar" || Boolean(project?.solar_config);
    if (isSolarProj) {
      const solarBudget = buildDetailedSolarBudget({ project, config: project.solar_config || {} });
      const solarMaterials = normalizeMaterialsWithScope(
        [...solarBudget.equipmentItems, ...solarBudget.caItems].map((item) => ({
          name: item.name,
          qty: item.quantity,
          unit: item.unit,
          price: Math.round(item.unitPrice * Math.max(0, 1 + (Number(productAdjustment) || 0) / 100) * 100) / 100,
          basePrice: item.unitPrice,
          category: item.category,
          brand: "NACIF Solar",
        }))
      );
      const manualOnly = normalizeMaterialsWithScope(
        materials.filter((m) => m.manual || m.source === "ia-estimado" || m.source === "manual")
      );
      setMaterials([...solarMaterials, ...manualOnly]);
      setServices(
        solarBudget.serviceItems.map((srv, idx) => ({
          id: `srv-${Date.now()}-${idx + 1}`,
          name: srv.name,
          qty: srv.quantity,
          unit: srv.unit,
          price: srv.unitPrice,
        }))
      );
      setMargin(Number(solarBudget.marginPercent ?? margin));
      hasUnsavedChanges.current = true;
      return;
    }

    const { materials: syncedMaterials } = buildProjectBudgetMaterials(project, { productAdjustment });
    // Preservar itens manuais existentes no orçamento atual
    const manualOnly = materials.filter((m) => m.manual || m.source === "ia-estimado" || m.source === "manual");
    const merged = normalizeMaterialsWithScope([...syncedMaterials, ...manualOnly]);
    setMaterials(merged);
    hasUnsavedChanges.current = true;
  };

  // Modificar quantidade ou preço de um material
  const handleMaterialChange = (index, field, value) => {
    setMaterials((prev) => {
      const next = [...prev];
      const item = { ...next[index] };
      const numeric = Number(value);
      if (field === "qty") {
        item.qty = Math.max(0, isNaN(numeric) ? 0 : numeric);
      } else if (field === "price") {
        item.price = Math.max(0, isNaN(numeric) ? 0 : numeric);
      }
      next[index] = item;
      return next;
    });
    hasUnsavedChanges.current = true;
  };

  // Reclassificar escopo de um material manualmente (Solar CC <-> Elétrico CA)
  const handleToggleMaterialScope = (index) => {
    setMaterials((prev) => {
      const next = [...prev];
      const current = next[index];
      if (!current) return prev;
      const currentScope = classificarEscopoMaterial(current);
      next[index] = {
        ...current,
        escopo: currentScope === "solar" ? "eletrico" : "solar",
      };
      return next;
    });
    hasUnsavedChanges.current = true;
  };

  // Remover um material da lista
  const handleRemoveMaterial = (index) => {
    setMaterials((prev) => prev.filter((_, i) => i !== index));
    hasUnsavedChanges.current = true;
  };

  // Adicionar item manual de material
  const estimateManualPrice = async (name) => {
    const fallback = estimateLocalMaterialPrice(name);
    try {
      const response = await backend.integrations.Core.InvokeLLM({
        prompt: `Estime o preço unitário médio em reais no Brasil para este material elétrico: "${name}". Responda somente JSON com name, unit_price e note. Use preço realista de varejo/fornecedor elétrico, sem pesquisar em tempo real.`,
        response_json_schema: {
          type: "object",
          properties: {
            name: { type: "string" },
            unit_price: { type: "number" },
            note: { type: "string" },
          },
        },
      });
      const value = Number(response?.unit_price);
      return Number.isFinite(value) && value > 0 ? value : fallback;
    } catch {
      return fallback;
    }
  };

  const addManualMaterialItem = async () => {
    const name = manualName.trim();
    if (!name) return;
    setManualEstimating(true);
    try {
      let price = manualPriceInput ? Number(manualPriceInput) : null;
      if (!price || isNaN(price)) {
        price = await estimateManualPrice(name);
      }
      const resolvedScope = manualScope === "solar" || manualScope === "eletrico"
        ? manualScope
        : classificarEscopoMaterial({ name });
      const newItem = {
        name,
        qty: Math.max(1, Number(manualQty) || 1),
        unit: "un.",
        price: Math.round(price * 100) / 100,
        category: resolvedScope === "solar" ? "solar" : "manual",
        escopo: resolvedScope,
        manual: true,
        source: "manual",
      };
      setMaterials((prev) => [...prev, newItem]);
      setManualName("");
      setManualQty(1);
      setManualPriceInput("");
      setManualScope(isCurrentProjectSolar ? "solar" : "eletrico");
      setManualScopeTouched(false);
      hasUnsavedChanges.current = true;
    } finally {
      setManualEstimating(false);
    }
  };

  // Manipulação de serviços
  const handleAddService = (itemToAdd = null) => {
    const name = itemToAdd ? itemToAdd.name : newServiceName.trim();
    if (!name) return;

    const newService = {
      id: `srv-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      name,
      qty: itemToAdd ? 1 : Math.max(1, Number(newServiceQty) || 1),
      unit: itemToAdd ? itemToAdd.unit : newServiceUnit,
      price: itemToAdd ? itemToAdd.price : Math.max(0, Number(newServicePrice) || 0),
    };

    setServices((prev) => [...prev, newService]);
    if (!itemToAdd) {
      setNewServiceName("");
      setNewServiceQty(1);
      setNewServicePrice(350);
    }
    hasUnsavedChanges.current = true;
  };

  const handleServiceChange = (id, field, value) => {
    setServices((prev) =>
      prev.map((s) => {
        if (s.id !== id) return s;
        const numeric = Number(value);
        if (field === "qty") {
          return { ...s, qty: Math.max(0, isNaN(numeric) ? 0 : numeric) };
        }
        if (field === "price") {
          return { ...s, price: Math.max(0, isNaN(numeric) ? 0 : numeric) };
        }
        if (field === "name") {
          return { ...s, name: value };
        }
        if (field === "unit") {
          return { ...s, unit: value };
        }
        return s;
      })
    );
    hasUnsavedChanges.current = true;
  };

  const handleRemoveService = (id) => {
    setServices((prev) => prev.filter((s) => s.id !== id));
    hasUnsavedChanges.current = true;
  };

  // Ações de Impressão e Exportação
  const handlePrint = async (size, exportScope = printScope) => {
    try {
      const auth = await authorizePlanExport({ projectId: project?.id, moduleKey: "budget", format: "PRINT", label: "Orçamento" });
      if (!auth.allowed) return;
      const normalized = normalizeMaterialsWithScope(materials);
      const scopedItems = exportScope === "all"
        ? normalized
        : normalized.filter((m) => m.escopo === exportScope);
      const docSubtitle = exportScope === "eletrico"
        ? "Orçamento de Materiais Elétricos (Repasse Integrador) · ABNT NBR 5410"
        : exportScope === "solar"
          ? "Orçamento Kit Fotovoltaico · ABNT NBR 16690"
          : `Proposta Comercial · NACIF Solutions Eletric · NBR 5410:2004 · Status: ${BUDGET_STATUS_CONFIG[budgetStatus]?.label || "Rascunho"}`;
      openHTMLPrint({
        watermark: auth.watermark,
        paperSize: size,
        exportScope,
        projectName: project?.name,
        documentTitle: budgetName || `Orçamento — ${project?.name || "Projeto"}`,
        subtitle: docSubtitle,
        logoUrl: logoUrl && logoUrl.startsWith("data:") ? logoUrl : DEFAULT_LOGO_URL,
        brandColor: pdfBrandColor,
        items: scopedItems.map((m) => ({
          name: m.name,
          qty: m.qty,
          unit: m.unit,
          price: m.price,
          category: m.category,
          escopo: m.escopo,
          manual: m.manual,
          imageUrl: getMaterialDataUriForPrint(m),
        })),
        services: exportScope === "all" ? services.map((s) => ({
          name: s.name,
          qty: s.qty,
          unit: s.unit,
          price: s.price,
        })) : [],
        totals: {
          baseMaterialTotal: financials.baseMaterialTotal,
          solarMaterialTotal: financials.solarMaterialTotal,
          electricalMaterialTotal: financials.electricalMaterialTotal,
          productAdjustment,
          productAdjustmentValue: financials.productAdjustmentValue,
          materialTotal: financials.materialTotal,
          servicesTotal: financials.servicesTotal,
          laborCost: financials.servicesTotal,
          subtotal: financials.subtotal,
          discountAmount: financials.discountAmount,
          surchargeAmount: financials.surchargeAmount,
          marginBrl: financials.marginBrl,
          margin,
          total: financials.total,
        },
        commercialTerms: {
          validityDays,
          paymentTerms,
          executionTime,
          notes,
        },
        projectInfo: {
          clientName: project?.client_name,
          address: project?.address,
        },
      });
    } catch (err) {
      console.error("Erro ao imprimir orçamento:", err);
      alert("Não foi possível abrir o diálogo de impressão. Tente a opção 'Baixar PDF'.");
    }
  };

  const handleDownloadPDF = async (exportScope = "all") => {
    if (!project) return;
    try {
      const exportAuth = await authorizePlanExport({
        projectId: project.id,
        format: "PDF",
        label: exportScope === "eletrico"
          ? "Orçamento Elétrico (Integrador)"
          : exportScope === "solar"
            ? "Orçamento Kit Solar"
            : "Orçamento Executivo",
      });
      if (!exportAuth.allowed) return;

      downloadBudgetPDF({
        project,
        budgetName,
        budgetStatus,
        materials: normalizeMaterialsWithScope(materials),
        services,
        totals: financials,
        commercialTerms: {
          validityDays,
          paymentTerms,
          executionTime,
          notes,
        },
        logoUrl: logoUrl && logoUrl.startsWith("data:") ? logoUrl : DEFAULT_LOGO_URL,
        brandColor: pdfBrandColor,
        exportAuth,
        exportScope,
      });
    } catch (err) {
      console.error("Erro ao gerar PDF do orçamento:", err);
      alert("Erro ao gerar PDF do orçamento. Por favor, tente novamente.");
    }
  };

  const handleDownloadCSV = async (exportScope = "all") => {
    if (!project) return;
    try {
      const exportAuth = await authorizePlanExport({
        projectId: project.id,
        format: "CSV",
        label: "Orçamento CSV",
      });
      if (!exportAuth.allowed) return;

      downloadBudgetCSV({
        exportAuth,
        project,
        budgetName,
        materials: normalizeMaterialsWithScope(materials),
        services,
        totals: financials,
        commercialTerms: {
          validityDays,
          paymentTerms,
          executionTime,
        },
        exportScope,
      });
    } catch (err) {
      console.error("Erro ao exportar CSV do orçamento:", err);
      alert("Erro ao exportar CSV do orçamento.");
    }
  };

  const selectProject = (id) => {
    if (id) {
      try { window.localStorage.setItem("voltai_active_project_id", id); } catch { }
      navigate(`/budget?project=${id}`, { replace: true });
    }
  };

  // Filtragem de projetos na barra lateral e separação Elétrico vs Solar
  const filteredProjects = useMemo(() => {
    if (!projectSearch.trim()) return projects;
    const q = projectSearch.toLowerCase();
    return projects.filter(
      (p) =>
        (p.name && p.name.toLowerCase().includes(q)) ||
        (p.client_name && p.client_name.toLowerCase().includes(q))
    );
  }, [projects, projectSearch]);

  const electricalProjects = useMemo(
    () => filteredProjects.filter((p) => !isSolarProjectType(p)),
    [filteredProjects]
  );

  const solarProjects = useMemo(
    () => filteredProjects.filter((p) => isSolarProjectType(p)),
    [filteredProjects]
  );

  const isCurrentProjectSolar = isSolarProjectType(project);
  const activeQuickServiceTemplates = isCurrentProjectSolar
    ? QUICK_SOLAR_SERVICE_TEMPLATES
    : QUICK_ELECTRICAL_SERVICE_TEMPLATES;

  const activeStatusConfig = BUDGET_STATUS_CONFIG[budgetStatus] || BUDGET_STATUS_CONFIG.rascunho;

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-4 pb-16">
      <header className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-[22px] font-extrabold tracking-tight text-[#101828] leading-tight">
            Orçamentos e Propostas
          </h1>
          <p className="mt-0.5 text-xs font-medium text-[#64748B]">
            {project?.name
              ? `Composição de materiais, serviços, BDI e proposta comercial para ${project.name}.`
              : "Gerencie orçamentos detalhados com materiais, serviços e condições comerciais."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label
            className="flex h-9 items-center gap-2 cursor-pointer px-3 rounded-xl border border-dashed border-[#BCEEE5] bg-white hover:bg-[#F2FFFC] text-xs font-bold text-[#5f6877] transition shadow-2xs"
            title="Carregar logotipo personalizado para a proposta/orçamento"
          >
            <Upload className="w-3.5 h-3.5 text-primary shrink-0" />
            <BrandLogoUploaderDisplay logoUrl={logoUrl} />
            <input type="file" accept="image/png,image/jpeg" className="hidden" onChange={handleLogoUpload} />
          </label>

          <label
            className="flex h-9 items-center gap-2 cursor-pointer px-3 rounded-xl border border-[#E5EBF1] bg-white text-xs font-bold text-[#5f6877] shadow-2xs"
            title="Cor de destaque do PDF do orçamento"
          >
            <span>Cor do PDF</span>
            <input
              type="color"
              value={pdfBrandColor}
              onChange={(e) => setPdfBrandColor(e.target.value.toUpperCase())}
              aria-label="Escolher cor de destaque do PDF do orçamento"
              className="h-5 w-7 cursor-pointer rounded border border-[#E5EBF1] bg-white p-0"
            />
          </label>

          {project && (
            <>
              <button
                type="button"
                onClick={handleSaveBudget}
                disabled={saveStatus === "saving"}
                className={`flex h-9 items-center gap-1.5 px-3.5 rounded-xl text-xs font-extrabold shadow-2xs transition ${
                  saveStatus === "saved"
                    ? "bg-[#00D98A] text-[#031923]"
                    : saveStatus === "error"
                    ? "bg-[#EF4444] text-white"
                    : "bg-[#031923] text-white hover:bg-[#082732]"
                }`}
                title="Salvar alterações no orçamento ativo"
              >
                {saveStatus === "saving" ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : saveStatus === "saved" ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>
                  {saveStatus === "saving"
                    ? "Salvando..."
                    : saveStatus === "saved"
                    ? "Salvo!"
                    : "Salvar Orçamento"}
                </span>
              </button>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="flex h-9 items-center gap-1.5 px-3 rounded-xl border border-[#E5EBF1] bg-white text-xs font-bold text-[#101828] hover:bg-[#F6F9FC] shadow-2xs transition">
                    <Download className="w-3.5 h-3.5 text-[#00A86B]" />
                    <span>Exportar</span>
                    <ChevronDown className="w-3 h-3 ml-0.5 text-[#64748B]" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-72 rounded-xl border-[#E5EBF1] p-1.5">
                  <div className="px-2 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#64748B]">
                    Proposta Completa (Solar + Elétrico)
                  </div>
                  <DropdownMenuItem onClick={() => handleDownloadPDF("all")} className="cursor-pointer rounded-lg font-semibold text-xs">
                    <FileText className="w-4 h-4 mr-2 text-[#00A86B]" />
                    <span>Baixar Proposta Completa (PDF)</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleDownloadCSV("all")} className="cursor-pointer rounded-lg font-semibold text-xs">
                    <FileSpreadsheet className="w-4 h-4 mr-2 text-emerald-600" />
                    <span>Baixar Planilha Completa (CSV)</span>
                  </DropdownMenuItem>

                  <div className="my-1 border-t border-[#F1F5F9]" />
                  <div className="px-2 py-1 text-[10px] font-extrabold uppercase tracking-wider text-sky-700">
                    Somente Orçamento Elétrico (Integrador)
                  </div>
                  <DropdownMenuItem onClick={() => handleDownloadPDF("eletrico")} className="cursor-pointer rounded-lg font-semibold text-xs">
                    <Zap className="w-4 h-4 mr-2 text-sky-600" />
                    <span>PDF Elétrico (Repasse Integrador)</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleDownloadCSV("eletrico")} className="cursor-pointer rounded-lg font-semibold text-xs">
                    <FileSpreadsheet className="w-4 h-4 mr-2 text-sky-600" />
                    <span>Planilha Elétrica (CSV)</span>
                  </DropdownMenuItem>

                  {(isCurrentProjectSolar || financials.solarItemsCount > 0) && (
                    <>
                      <div className="my-1 border-t border-[#F1F5F9]" />
                      <div className="px-2 py-1 text-[10px] font-extrabold uppercase tracking-wider text-amber-700">
                        Somente Kit Solar (NBR 16690)
                      </div>
                      <DropdownMenuItem onClick={() => handleDownloadPDF("solar")} className="cursor-pointer rounded-lg font-semibold text-xs">
                        <Sun className="w-4 h-4 mr-2 text-amber-500" />
                        <span>PDF Somente Kit Solar</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => handleDownloadCSV("solar")} className="cursor-pointer rounded-lg font-semibold text-xs">
                        <FileSpreadsheet className="w-4 h-4 mr-2 text-amber-500" />
                        <span>Planilha Kit Solar (CSV)</span>
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="flex h-9 items-center gap-1.5 px-3 rounded-xl border border-[#E5EBF1] bg-white text-xs font-semibold text-[#101828] hover:bg-[#F6F9FC] shadow-2xs transition">
                    <Printer className="w-3.5 h-3.5 text-[#64748B]" />
                    <span>Imprimir</span>
                    <ChevronDown className="w-3 h-3 text-[#64748B]" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64 rounded-xl border-[#E5EBF1] p-1.5">
                  <div className="px-2 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#64748B]">
                    Escopo da Impressão
                  </div>
                  <div className="grid grid-cols-3 gap-1 px-1.5 pb-2">
                    {[
                      { id: "all", label: "Completa" },
                      { id: "eletrico", label: "Elétrico" },
                      { id: "solar", label: "Solar" },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setPrintScope(opt.id);
                        }}
                        className={`h-7 rounded-lg text-[10.5px] font-extrabold transition ${
                          printScope === opt.id
                            ? "bg-[#006F51] text-white shadow-2xs"
                            : "bg-[#F6F9FC] text-[#475467] hover:bg-slate-200"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div className="my-1 border-t border-[#F1F5F9]" />
                  {Object.keys(PAPER_SIZES).map((size) => (
                    <DropdownMenuItem key={size} onClick={() => handlePrint(size, printScope)} className="cursor-pointer rounded-lg text-xs font-semibold">
                      <Printer className="w-4 h-4 mr-2" />
                      Formato {size}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </div>
      </header>

      <div className="grid w-full gap-4 lg:grid-cols-[290px_minmax(0,1fr)] lg:items-start">
        {/* Painel lateral: Projetos separados entre Elétricos e Solares */}
        <aside className="space-y-4">
          <div className="rounded-2xl border border-[#E5EBF1] bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 className="text-sm font-extrabold text-[#101828]">Projetos</h3>
              <FolderOpen className="h-4 w-4 text-[#006F51]" />
            </div>

            <div className="mb-2.5">
              <Input
                placeholder="Buscar projeto ou cliente..."
                value={projectSearch}
                onChange={(e) => setProjectSearch(e.target.value)}
                className="h-8.5 rounded-xl text-xs bg-[#F6F9FC] border-[#E5EBF1] focus:bg-white"
              />
            </div>

            {/* Abas rápidas de filtro na barra lateral */}
            <div data-preview-allow="true" className="mb-3 grid grid-cols-3 gap-1 rounded-xl border border-[#E5EBF1] bg-[#F6F9FC] p-1">
              <button
                type="button"
                data-preview-allow="true"
                onClick={() => setBudgetCategoryFilter("split")}
                className={`flex h-7 items-center justify-center rounded-lg px-1 text-[10.5px] font-extrabold whitespace-nowrap transition ${
                  budgetCategoryFilter === "split"
                    ? "bg-white text-[#006F51] shadow-2xs"
                    : "text-[#64748B] hover:text-[#101828]"
                }`}
              >
                Todos ({filteredProjects.length})
              </button>
              <button
                type="button"
                data-preview-allow="true"
                onClick={() => setBudgetCategoryFilter("electrical")}
                className={`flex h-7 items-center justify-center gap-1 rounded-lg px-1 text-[10.5px] font-extrabold whitespace-nowrap transition ${
                  budgetCategoryFilter === "electrical"
                    ? "bg-white text-blue-700 shadow-2xs"
                    : "text-[#64748B] hover:text-[#101828]"
                }`}
              >
                <Zap className="h-3 w-3 shrink-0 text-blue-600" />
                <span>Elétricos ({electricalProjects.length})</span>
              </button>
              <button
                type="button"
                data-preview-allow="true"
                onClick={() => setBudgetCategoryFilter("solar")}
                className={`flex h-7 items-center justify-center gap-1 rounded-lg px-1 text-[10.5px] font-extrabold whitespace-nowrap transition ${
                  budgetCategoryFilter === "solar"
                    ? "bg-white text-amber-700 shadow-2xs"
                    : "text-[#64748B] hover:text-[#101828]"
                }`}
              >
                <Sun className="h-3 w-3 shrink-0 text-amber-500" />
                <span>Solares ({solarProjects.length})</span>
              </button>
            </div>

            {loadingProjects ? (
              <BrandLoadingScreen compact className="py-8" />
            ) : filteredProjects.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-4 text-center text-xs font-semibold text-muted-foreground">
                Nenhum projeto encontrado.
              </div>
            ) : (
              <div className="max-h-[620px] space-y-3.5 overflow-y-auto pr-1">
                {/* Grupo 1: Orçamentos Elétricos */}
                {(budgetCategoryFilter === "split" || budgetCategoryFilter === "electrical") && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between px-1 py-0.5">
                      <span className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-blue-800">
                        <Zap className="h-3.5 w-3.5 text-blue-600" />
                        Elétricos
                      </span>
                      <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-black text-blue-700">
                        {electricalProjects.length}
                      </span>
                    </div>

                    {electricalProjects.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-200 p-3 text-center text-[11px] font-semibold text-slate-400">
                        Nenhum projeto elétrico.
                      </div>
                    ) : (
                      electricalProjects.map((item) => {
                        const active = item.id === projectId;
                        const savedTotal = Number(item.budget_total ?? item.total_budget ?? 0);
                        const distinctClient = getDistinctClientName(item);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => selectProject(item.id)}
                            className={`flex w-full items-center gap-2.5 rounded-xl border p-2.5 text-left transition ${
                              active
                                ? "border-blue-500 bg-blue-50/60 shadow-2xs"
                                : "border-[#E5EBF1] bg-white hover:border-blue-200 hover:bg-slate-50/70"
                            }`}
                          >
                            <ProjectThumbBadge project={item} size="md" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs font-extrabold text-[#101828]">
                                {item.name || "Projeto sem nome"}
                              </span>
                              <span className="mt-0.5 block truncate text-[11px] font-medium text-[#64748B]">
                                {distinctClient || item.supply_type || "Instalação elétrica"}
                                {savedTotal > 0 ? <> · {money(savedTotal)}</> : ""}
                              </span>
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}

                {/* Grupo 2: Orçamentos Solares */}
                {(budgetCategoryFilter === "split" || budgetCategoryFilter === "solar") && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between px-1 py-0.5">
                      <span className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-amber-800">
                        <Sun className="h-3.5 w-3.5 text-amber-500" />
                        Solares
                      </span>
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-black text-amber-700">
                        {solarProjects.length}
                      </span>
                    </div>

                    {solarProjects.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-200 p-3 text-center text-[11px] font-semibold text-slate-400">
                        Nenhum projeto solar.
                      </div>
                    ) : (
                      solarProjects.map((item) => {
                        const active = item.id === projectId;
                        const savedTotal = Number(item.budget_total ?? item.total_budget ?? 0);
                        const distinctClient = getDistinctClientName(item);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => selectProject(item.id)}
                            className={`flex w-full items-center gap-2.5 rounded-xl border p-2.5 text-left transition ${
                              active
                                ? "border-amber-500 bg-amber-50/70 shadow-2xs"
                                : "border-[#E5EBF1] bg-white hover:border-amber-200 hover:bg-slate-50/70"
                            }`}
                          >
                            <ProjectThumbBadge project={item} size="md" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs font-extrabold text-[#101828]">
                                {item.name || "Projeto sem nome"}
                              </span>
                              <span className="mt-0.5 block truncate text-[11px] font-medium text-[#64748B]">
                                {distinctClient || "Sistema fotovoltaico"}
                                {savedTotal > 0 ? <> · {money(savedTotal)}</> : ""}
                              </span>
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>

        {/* Conteúdo Principal do Orçamento */}
        <main className="min-w-0 space-y-6">
          {!project ? (
            <div className="rounded-2xl border border-border/50 bg-card p-12 text-center text-muted-foreground">
              {loadingProject ? (
                <BrandLoadingScreen compact className="py-4" />
              ) : (
                "Selecione um projeto na lista lateral para gerenciar os orçamentos."
              )}
            </div>
          ) : (
            <>
              {/* Cabeçalho Unificado do Projeto e Proposta Ativa */}
              <div className="rounded-2xl border border-border/50 bg-card p-4 shadow-xs space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3 min-w-0">
                    <ProjectThumbBadge
                      project={project}
                      size="md"
                      customLogo={logoUrl && logoUrl.startsWith("data:") ? logoUrl : null}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h2 className="truncate text-base font-black text-[#0f172a]">{project.name}</h2>
                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-extrabold uppercase ${isCurrentProjectSolar
                              ? "border-amber-200 bg-amber-50 text-amber-800"
                              : "border-blue-200 bg-blue-50 text-blue-800"
                            }`}
                        >
                          {isCurrentProjectSolar ? "Solar" : "Elétrico"}
                        </span>
                      </div>
                      <p className="truncate text-xs font-medium text-[#64748B]">
                        {getDistinctClientName(project) || "Cliente não informado"}
                        {project.voltage ? ` · ${project.voltage}V` : ""}
                        {project.supply_type ? ` · ${project.supply_type}` : ""}
                      </p>
                    </div>
                  </div>

                  {/* Ações de Orçamento: Novo, Duplicar, Sincronizar, Excluir */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleCreateNewBudget}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-primary/30 bg-primary/5 hover:bg-primary/15 text-xs font-bold text-primary transition"
                      title="Criar nova proposta para este projeto"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Nova Proposta</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleDuplicateBudget}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border bg-white hover:bg-slate-50 text-xs font-semibold text-[#334155] transition"
                      title="Duplicar orçamento ativo"
                    >
                      <Copy className="w-3.5 h-3.5 text-muted-foreground" />
                      <span>Duplicar</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleSyncWithProject}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border bg-white hover:bg-slate-50 text-xs font-semibold text-[#334155] transition"
                      title="Atualizar materiais a partir do projeto"
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-primary" />
                      <span>Sincronizar</span>
                    </button>

                    {projectBudgets.length > 1 && (
                      <button
                        type="button"
                        onClick={handleDeleteBudget}
                        className="inline-flex items-center justify-center p-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-600 transition"
                        title="Excluir esta proposta"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Abas de Propostas (exibidas quando houver mais de 1 proposta no projeto) */}
                {projectBudgets.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-border/50 pt-3">
                    {projectBudgets.map((b) => {
                      const isActive = b.id === activeBudgetId;
                      const statusConf = BUDGET_STATUS_CONFIG[b.status] || BUDGET_STATUS_CONFIG.rascunho;
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => loadBudgetDataIntoForm(b)}
                          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold transition ${isActive
                              ? "bg-slate-900 text-white shadow-xs"
                              : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                            }`}
                        >
                          <span className="truncate max-w-[180px]">{b.name}</span>
                          <span className={`px-1.5 py-0.2 rounded text-[9px] uppercase tracking-wider ${statusConf.badgeClass}`}>
                            {statusConf.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Título e Status integrados no mesmo card */}
                <div className="grid gap-3 border-t border-border/50 pt-3 sm:grid-cols-[1fr_180px]">
                  <div className="space-y-1">
                    <Label className="text-[11px] font-bold text-muted-foreground">Título da Proposta</Label>
                    <Input
                      value={budgetName}
                      onChange={(e) => {
                        setBudgetName(e.target.value);
                        hasUnsavedChanges.current = true;
                      }}
                      className="h-9 font-black text-sm text-[#0f172a]"
                      placeholder="Ex: Proposta Comercial Inicial"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[11px] font-bold text-muted-foreground">Status</Label>
                    <select
                      value={budgetStatus}
                      onChange={(e) => {
                        setBudgetStatus(e.target.value);
                        hasUnsavedChanges.current = true;
                      }}
                      className={`w-full h-9 px-3 rounded-lg border text-xs font-black appearance-none cursor-pointer ${activeStatusConfig.badgeClass}`}
                    >
                      {Object.entries(BUDGET_STATUS_CONFIG).map(([key, cfg]) => (
                        <option key={key} value={key} className="bg-white text-slate-900">
                          {cfg.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Seção 1: Lista de Materiais */}
              <div className="overflow-hidden rounded-2xl border border-border/50 bg-card shadow-xs">
                <div className="flex items-center justify-between gap-3 border-b border-border/50 px-5 py-3.5">
                  <h3 className="font-extrabold text-[#0f172a] flex items-center gap-2 text-sm">
                    <Package className="w-4 h-4 text-primary" />
                    <span>1. Materiais & Componentes</span>
                  </h3>
                  <span className="rounded-lg bg-primary/10 px-2.5 py-1 text-xs font-black text-primary">
                    {materials.length} itens · {money(financials.materialTotal)}
                  </span>
                </div>

                {/* Formulário de inclusão rápida de material manual com seletor Solar / Elétrico */}
                <div className="border-b border-border/40 bg-slate-50/70 p-4">
                  <div className="grid gap-3 sm:grid-cols-[1fr_148px_76px_124px_122px]">
                    <div className="space-y-1">
                      <Label className="text-[11px] font-bold text-muted-foreground">Nome do material</Label>
                      <Input
                        value={manualName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setManualName(val);
                          if (!manualScopeTouched) {
                            setManualScope(
                              val.trim()
                                ? classificarEscopoMaterial({ name: val })
                                : (isCurrentProjectSolar ? "solar" : "eletrico")
                            );
                          }
                        }}
                        placeholder={
                          isCurrentProjectSolar
                            ? "Ex: Módulo Fotovoltaico 550W, Inversor 5kW, String Box CC..."
                            : "Ex: Disjuntor bipolar 32A DIN, Eletroduto 3/4..."
                        }
                        className="h-9 text-xs"
                        onKeyDown={(e) => { if (e.key === "Enter") addManualMaterialItem(); }}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] font-bold text-muted-foreground">Escopo</Label>
                      <div className="grid h-9 grid-cols-2 gap-1 rounded-lg border border-input bg-white p-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setManualScope("solar");
                            setManualScopeTouched(true);
                          }}
                          className={`flex items-center justify-center gap-1 rounded-md text-[11px] font-extrabold transition ${
                            manualScope === "solar"
                              ? "bg-amber-100 text-amber-900 shadow-2xs"
                              : "text-slate-500 hover:text-slate-800"
                          }`}
                        >
                          <Sun className="h-3 w-3 text-amber-500" />
                          <span>Solar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setManualScope("eletrico");
                            setManualScopeTouched(true);
                          }}
                          className={`flex items-center justify-center gap-1 rounded-md text-[11px] font-extrabold transition ${
                            manualScope === "eletrico"
                              ? "bg-sky-100 text-sky-900 shadow-2xs"
                              : "text-slate-500 hover:text-slate-800"
                          }`}
                        >
                          <Zap className="h-3 w-3 text-sky-600" />
                          <span>Elétrico</span>
                        </button>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] font-bold text-muted-foreground">Qtd.</Label>
                      <Input
                        type="number"
                        min="1"
                        value={manualQty}
                        onChange={(e) => setManualQty(Number(e.target.value))}
                        className="h-9 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] font-bold text-muted-foreground">Preço Unit. (R$)</Label>
                      <Input
                        type="number"
                        step="0.01"
                        placeholder="Auto (IA)"
                        value={manualPriceInput}
                        onChange={(e) => setManualPriceInput(e.target.value)}
                        className="h-9 text-xs"
                      />
                    </div>
                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={addManualMaterialItem}
                        disabled={!manualName.trim() || manualEstimating}
                        className="w-full h-9 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#006F51] px-3 text-xs font-black text-white hover:bg-[#005A42] disabled:opacity-50 transition"
                      >
                        {manualEstimating ? <Sparkles className="h-3.5 w-3.5 animate-pulse" /> : <Plus className="h-3.5 w-3.5" />}
                        <span>{manualEstimating ? "Estimando..." : "Adicionar"}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Listagem Separada: Solar (CC - NBR 16690) vs Elétrico (CA - NBR 5410) */}
                {(() => {
                  const solarEntries = [];
                  const electricalEntries = [];
                  materials.forEach((m, index) => {
                    const scope = classificarEscopoMaterial(m);
                    if (scope === "solar") solarEntries.push({ m, index, scope });
                    else electricalEntries.push({ m, index, scope });
                  });

                  const showSolarSection = isCurrentProjectSolar || solarEntries.length > 0;

                  const renderTableHeader = () => (
                    <div className="hidden grid-cols-[minmax(220px,1fr)_80px_70px_120px_110px_45px] gap-2 border-b border-border/50 bg-[#F8FAFC] px-5 py-2 text-[10px] font-black uppercase tracking-[0.12em] text-muted-foreground md:grid">
                      <span>Material / Descrição</span>
                      <span className="text-center">Qtd.</span>
                      <span className="text-center">Unid.</span>
                      <span className="text-right">Unitário (R$)</span>
                      <span className="text-right">Subtotal</span>
                      <span className="text-center">Ação</span>
                    </div>
                  );

                  const renderMaterialRow = ({ m, index, scope }) => {
                    const lineSubtotal = calcItemSubtotal(m.qty, m.price);
                    const isSolarScope = scope === "solar";
                    return (
                      <div
                        key={`${m.name}-${index}`}
                        className="grid gap-2 px-4 py-2.5 text-xs md:grid-cols-[minmax(220px,1fr)_80px_70px_120px_110px_45px] md:items-center md:px-5 hover:bg-slate-50/60 transition"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <MaterialProductThumb material={m} size="compact" />
                          <div className="min-w-0 flex-1">
                            <span className="block break-words font-extrabold leading-snug text-[#0f172a]">{m.name || "Material sem nome"}</span>
                            <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                              <button
                                type="button"
                                onClick={() => handleToggleMaterialScope(index)}
                                title={isSolarScope ? "Clique para mover para Material Elétrico (CA)" : "Clique para mover para Kit Solar (CC)"}
                                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.2 text-[8.5px] font-black uppercase transition cursor-pointer ${
                                  isSolarScope
                                    ? "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                                    : "border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100"
                                }`}
                              >
                                {isSolarScope ? <Sun className="h-2.5 w-2.5 text-amber-500" /> : <Zap className="h-2.5 w-2.5 text-sky-600" />}
                                <span>{isSolarScope ? "SOLAR" : "ELÉTRICO"}</span>
                              </button>
                              {m.manual && (
                                <span className="inline-flex rounded border border-primary/20 bg-primary/10 px-1 py-0.2 text-[8px] font-black uppercase text-primary">
                                  Manual
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-center">
                          <Input
                            type="number"
                            min="0"
                            step="any"
                            value={m.qty}
                            onChange={(e) => handleMaterialChange(index, "qty", e.target.value)}
                            className="h-7 text-xs text-center font-bold"
                          />
                        </div>

                        <div className="text-center font-bold text-muted-foreground text-xs">
                          {formatUnit(m.unit)}
                        </div>

                        <div className="flex items-center justify-end">
                          {isTrialLimited ? (<MaskedValue context={getTrialValueContext()} className="text-xs font-bold" />) : (<Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={m.price}
                            onChange={(e) => handleMaterialChange(index, "price", e.target.value)}
                            className="h-7 text-xs text-right font-bold"
                          />)}
                        </div>

                        <div className="text-right font-black text-slate-800 text-xs">
                          {money(lineSubtotal)}
                        </div>

                        <div className="flex items-center justify-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveMaterial(index)}
                            className="p-1 rounded text-muted-foreground hover:text-red-600 hover:bg-red-50 transition"
                            title="Remover material"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  };

                  if (materials.length === 0) {
                    return (
                      <div className="p-8 text-center text-xs font-semibold text-muted-foreground">
                        Nenhum material incluído neste orçamento. Adicione manualmente acima ou clique em "Sincronizar".
                      </div>
                    );
                  }

                  return (
                    <div className="divide-y divide-border/50">
                      {showSolarSection && (
                        <div>
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/70 bg-amber-50/55 px-5 py-2.5">
                            <div className="flex items-center gap-2">
                              <Sun className="h-4 w-4 text-amber-500" />
                              <span className="text-xs font-extrabold text-amber-950">
                                Equipamentos & Kit Solar (CC — NBR 16690)
                              </span>
                            </div>
                            <span className="rounded-lg border border-amber-200 bg-white px-2.5 py-0.5 text-[11px] font-black text-amber-800 tabular-nums">
                              {solarEntries.length} {solarEntries.length === 1 ? "item" : "itens"} · Subtotal Solar: {money(financials.solarBaseMaterialTotal)}
                            </span>
                          </div>
                          {renderTableHeader()}
                          {solarEntries.length === 0 ? (
                            <div className="px-5 py-4 text-xs font-medium text-slate-500">
                              Nenhum item no Kit Solar. Adicione acima ou clique na badge de um item elétrico para movê-lo.
                            </div>
                          ) : (
                            <div className="divide-y divide-border/40 max-h-[380px] overflow-y-auto">
                              {solarEntries.map(renderMaterialRow)}
                            </div>
                          )}
                        </div>
                      )}

                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-200/70 bg-sky-50/55 px-5 py-2.5">
                          <div className="flex items-center gap-2">
                            <Zap className="h-4 w-4 text-sky-600" />
                            <span className="text-xs font-extrabold text-sky-950">
                              Materiais Elétricos & Infraestrutura (CA — NBR 5410)
                            </span>
                          </div>
                          <span className="rounded-lg border border-sky-200 bg-white px-2.5 py-0.5 text-[11px] font-black text-sky-800 tabular-nums">
                            {electricalEntries.length} {electricalEntries.length === 1 ? "item" : "itens"} · Subtotal Elétrico: {money(financials.electricalBaseMaterialTotal)}
                          </span>
                        </div>
                        {renderTableHeader()}
                        {electricalEntries.length === 0 ? (
                          <div className="px-5 py-4 text-xs font-medium text-slate-500">
                            Nenhum material elétrico CA listado. Adicione acima ou clique na badge SOLAR de um item para reclassificar.
                          </div>
                        ) : (
                          <div className="divide-y divide-border/40 max-h-[380px] overflow-y-auto">
                            {electricalEntries.map(renderMaterialRow)}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Subtotais Discriminados de Materiais */}
                <div className="border-t border-border/50 bg-[#FCFEFF] px-5 py-3 text-xs flex flex-wrap justify-between items-center gap-3">
                  <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
                    {(isCurrentProjectSolar || financials.solarItemsCount > 0) && (
                      <>
                        <span>
                          Subtotal Solar (Kit FV):{" "}
                          <span className="font-black text-amber-800">{money(financials.solarMaterialTotal)}</span>
                        </span>
                        <span className="text-slate-300">·</span>
                        <span>
                          Subtotal Elétrico (Integrador):{" "}
                          <span className="font-black text-sky-800">{money(financials.electricalMaterialTotal)}</span>
                        </span>
                      </>
                    )}
                    {productAdjustment !== 0 && (
                      <span>
                        Variação ({productAdjustment}%):{" "}
                        <span className={`font-bold ${productAdjustment > 0 ? "text-amber-600" : "text-emerald-600"}`}>
                          {money(financials.productAdjustmentValue)}
                        </span>
                      </span>
                    )}
                  </div>
                  <div>
                    Total Geral de Materiais:{" "}
                    <span className="text-sm font-black text-slate-900">{money(financials.materialTotal)}</span>
                  </div>
                </div>
              </div>

              {/* Seção 2: Serviços & Mão de Obra Especializada */}
              <div className="overflow-hidden rounded-2xl border border-border/50 bg-card shadow-xs">
                <div className="flex items-center justify-between gap-3 border-b border-border/50 px-5 py-3.5">
                  <h3 className="font-extrabold text-[#0f172a] flex items-center gap-2 text-sm">
                    <Wrench className="w-4 h-4 text-primary" />
                    <span>2. Serviços & Mão de Obra</span>
                  </h3>
                  <span className="rounded-lg bg-primary/10 px-2.5 py-1 text-xs font-black text-primary">
                    {services.length} serviços · {money(financials.servicesTotal)}
                  </span>
                </div>

                {/* Templates Rápidos de Serviços */}
                <div className="border-b border-border/40 bg-slate-50/70 p-3">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-[11px] font-bold text-muted-foreground mr-1">
                      Sugestões rápidas:
                    </span>
                    {activeQuickServiceTemplates.map((tmpl, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleAddService(tmpl)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:border-primary/50 hover:bg-primary/5 text-[11px] font-medium text-slate-700 transition"
                      >
                        <PlusCircle className="w-3 h-3 text-primary" />
                        <span>{tmpl.name}</span>
                        <span className="text-muted-foreground">({money(tmpl.price)})</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Formulário de Novo Serviço Customizado */}
                <div className="border-b border-border/40 bg-white p-4">
                  <div className="grid gap-3 sm:grid-cols-[1fr_80px_90px_130px_120px]">
                    <div className="space-y-1">
                      <Label className="text-[11px] font-bold text-muted-foreground">Descrição do Serviço</Label>
                      <Input
                        value={newServiceName}
                        onChange={(e) => setNewServiceName(e.target.value)}
                        placeholder="Ex: Instalação e passagem de fiação..."
                        className="h-9 text-xs"
                        onKeyDown={(e) => { if (e.key === "Enter") handleAddService(); }}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] font-bold text-muted-foreground">Qtd.</Label>
                      <Input
                        type="number"
                        min="1"
                        value={newServiceQty}
                        onChange={(e) => setNewServiceQty(Number(e.target.value))}
                        className="h-9 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] font-bold text-muted-foreground">Unidade</Label>
                      <select
                        value={newServiceUnit}
                        onChange={(e) => setNewServiceUnit(e.target.value)}
                        className="w-full h-9 px-2 rounded-md border border-input text-xs bg-white font-medium"
                      >
                        <option value="vb.">vb. (Verba)</option>
                        <option value="h">h (Hora)</option>
                        <option value="un.">un. (Item)</option>
                        <option value="pt.">pt. (Ponto)</option>
                        <option value="m">m (Metro)</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] font-bold text-muted-foreground">Valor Unit. (R$)</Label>
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        value={newServicePrice}
                        onChange={(e) => setNewServicePrice(Number(e.target.value))}
                        className="h-9 text-xs font-bold"
                      />
                    </div>
                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={() => handleAddService()}
                        disabled={!newServiceName.trim()}
                        className="w-full h-9 inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-black text-white hover:bg-slate-800 disabled:opacity-50 transition"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Adicionar</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Tabela de Serviços */}
                <div className="hidden grid-cols-[minmax(240px,1fr)_80px_70px_120px_110px_45px] gap-2 border-b border-border/50 bg-[#F8FAFC] px-5 py-2.5 text-[10px] font-black uppercase tracking-[0.12em] text-muted-foreground md:grid">
                  <span>Serviço / Descrição Técnica</span>
                  <span className="text-center">Qtd.</span>
                  <span className="text-center">Unid.</span>
                  <span className="text-right">Unitário (R$)</span>
                  <span className="text-right">Subtotal</span>
                  <span className="text-center">Ação</span>
                </div>

                <div className="divide-y divide-border/40">
                  {services.length === 0 ? (
                    <div className="p-6 text-center text-xs font-semibold text-muted-foreground">
                      Nenhum serviço cadastrado. Adicione acima ou utilize as sugestões rápidas.
                    </div>
                  ) : (
                    services.map((s) => {
                      const lineSubtotal = calcItemSubtotal(s.qty, s.price);
                      return (
                        <div
                          key={s.id}
                          className="grid gap-2 px-4 py-2.5 text-xs md:grid-cols-[minmax(240px,1fr)_80px_70px_120px_110px_45px] md:items-center md:px-5 hover:bg-slate-50/60 transition"
                        >
                          <div className="min-w-0">
                            <Input
                              value={s.name}
                              onChange={(e) => handleServiceChange(s.id, "name", e.target.value)}
                              className="h-7 text-xs font-bold"
                            />
                          </div>

                          <div className="flex items-center justify-center">
                            <Input
                              type="number"
                              min="0"
                              step="any"
                              value={s.qty}
                              onChange={(e) => handleServiceChange(s.id, "qty", e.target.value)}
                              className="h-7 text-xs text-center font-bold"
                            />
                          </div>

                          <div className="text-center font-bold text-muted-foreground text-xs">
                            <select
                              value={s.unit}
                              onChange={(e) => handleServiceChange(s.id, "unit", e.target.value)}
                              className="h-7 px-1 rounded border border-input text-xs bg-white font-medium"
                            >
                              <option value="vb.">vb.</option>
                              <option value="h">h</option>
                              <option value="un.">un.</option>
                              <option value="pt.">pt.</option>
                              <option value="m">m</option>
                            </select>
                          </div>

                          <div className="flex items-center justify-end">
                            {isTrialLimited ? (<MaskedValue context={getTrialValueContext()} className="text-xs font-bold" />) : (<Input
                              type="number"
                              min="0"
                              step="0.01"
                              value={s.price}
                              onChange={(e) => handleServiceChange(s.id, "price", e.target.value)}
                              className="h-7 text-xs text-right font-bold"
                            />)}
                          </div>

                          <div className="text-right font-black text-slate-800 text-xs">
                            {money(lineSubtotal)}
                          </div>

                          <div className="flex items-center justify-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveService(s.id)}
                              className="p-1 rounded text-muted-foreground hover:text-red-600 hover:bg-red-50 transition"
                              title="Remover serviço"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="border-t border-border/50 bg-[#FCFEFF] px-5 py-3 text-xs flex justify-between items-center">
                  <span className="text-muted-foreground font-semibold">Total de Mão de Obra e Serviços:</span>
                  <span className="text-sm font-black text-slate-900">{money(financials.servicesTotal)}</span>
                </div>
              </div>

              {/* Seção 3: Condições Comerciais & Prazos */}
              <div className="rounded-2xl border border-border/50 bg-card p-5 shadow-xs">
                <h3 className="font-extrabold text-[#0f172a] flex items-center gap-2 mb-4">
                  <Calendar className="w-4 h-4 text-primary" />
                  3. Condições Comerciais & Prazos
                </h3>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label className="text-xs font-bold text-muted-foreground">Validade da Proposta</Label>
                    <Input
                      value={validityDays}
                      onChange={(e) => {
                        setValidityDays(e.target.value);
                        hasUnsavedChanges.current = true;
                      }}
                      placeholder="Ex: 15 dias"
                      className="text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs font-bold text-muted-foreground">Condições de Pagamento</Label>
                    <Input
                      value={paymentTerms}
                      onChange={(e) => {
                        setPaymentTerms(e.target.value);
                        hasUnsavedChanges.current = true;
                      }}
                      placeholder="Ex: 50% entrada + 50% na conclusão"
                      className="text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs font-bold text-muted-foreground">Prazo de Execução</Label>
                    <Input
                      value={executionTime}
                      onChange={(e) => {
                        setExecutionTime(e.target.value);
                        hasUnsavedChanges.current = true;
                      }}
                      placeholder="Ex: 5 a 10 dias úteis"
                      className="text-xs"
                    />
                  </div>
                </div>

                <div className="mt-3 space-y-1">
                  <Label className="text-xs font-bold text-muted-foreground">Observações / Escopo da Proposta</Label>
                  <Input
                    value={notes}
                    onChange={(e) => {
                      setNotes(e.target.value);
                      hasUnsavedChanges.current = true;
                    }}
                    placeholder="Instruções adicionais, restrições de garantia ou detalhamento do escopo comercial..."
                    className="text-xs"
                  />
                </div>
              </div>

              {/* Seção 4: Ajustes Financeiros, Descontos, Acréscimos e Margem BDI */}
              <div className="rounded-2xl border border-border/50 bg-card p-5 shadow-xs">
                <h3 className="font-extrabold text-[#0f172a] flex items-center gap-2 mb-4 text-sm">
                  <Percent className="w-4 h-4 text-primary" />
                  4. Ajustes Financeiros, BDI e Descontos
                </h3>

                <div className="grid gap-4 sm:grid-cols-4">
                  {/* Variação Produtos (%) */}
                  <div className="space-y-1">
                    <Label className="text-xs font-bold text-muted-foreground">Variação Produtos (%)</Label>
                    <Input
                      type="number"
                      step="0.1"
                      value={productAdjustment}
                      onChange={(e) => {
                        setProductAdjustment(Number(e.target.value));
                        hasUnsavedChanges.current = true;
                      }}
                      className="text-xs font-bold"
                    />
                  </div>

                  {/* Margem / BDI (%) */}
                  <div className="space-y-1">
                    <Label className="text-xs font-bold text-muted-foreground">Margem BDI (%)</Label>
                    <Input
                      type="number"
                      step="0.5"
                      value={margin}
                      onChange={(e) => {
                        setMargin(Number(e.target.value));
                        hasUnsavedChanges.current = true;
                      }}
                      className="text-xs font-bold text-primary"
                    />
                  </div>

                  {/* Desconto */}
                  <div className="space-y-1">
                    <div className="flex justify-between items-center">
                      <Label className="text-xs font-bold text-muted-foreground">Desconto</Label>
                      <button
                        type="button"
                        onClick={() => {
                          setDiscountType((t) => (t === "fixed" ? "percent" : "fixed"));
                          hasUnsavedChanges.current = true;
                        }}
                        className="text-[10px] font-extrabold text-primary hover:underline"
                      >
                        {discountType === "fixed" ? "Mudar para %" : "Mudar para R$"}
                      </button>
                    </div>
                    <div className="relative">
                      <Input
                        type="number"
                        min="0"
                        step={discountType === "fixed" ? "1" : "0.5"}
                        value={discountValue}
                        onChange={(e) => {
                          setDiscountValue(Number(e.target.value));
                          hasUnsavedChanges.current = true;
                        }}
                        className="text-xs font-bold pr-8"
                      />
                      <span className="absolute right-2.5 top-2.5 text-xs font-bold text-muted-foreground">
                        {discountType === "fixed" ? "R$" : "%"}
                      </span>
                    </div>
                    <p className="text-[10px] text-emerald-600 font-bold">
                      - {money(financials.discountAmount)}
                    </p>
                  </div>

                  {/* Acréscimos / Taxas */}
                  <div className="space-y-1">
                    <div className="flex justify-between items-center">
                      <Label className="text-xs font-bold text-muted-foreground">Acréscimos / Taxas</Label>
                      <button
                        type="button"
                        onClick={() => {
                          setSurchargeType((t) => (t === "fixed" ? "percent" : "fixed"));
                          hasUnsavedChanges.current = true;
                        }}
                        className="text-[10px] font-extrabold text-primary hover:underline"
                      >
                        {surchargeType === "fixed" ? "Mudar para %" : "Mudar para R$"}
                      </button>
                    </div>
                    <div className="relative">
                      <Input
                        type="number"
                        min="0"
                        step={surchargeType === "fixed" ? "1" : "0.5"}
                        value={surchargeValue}
                        onChange={(e) => {
                          setSurchargeValue(Number(e.target.value));
                          hasUnsavedChanges.current = true;
                        }}
                        className="text-xs font-bold pr-8"
                      />
                      <span className="absolute right-2.5 top-2.5 text-xs font-bold text-muted-foreground">
                        {surchargeType === "fixed" ? "R$" : "%"}
                      </span>
                    </div>
                    <p className="text-[10px] text-amber-600 font-bold">
                      + {money(financials.surchargeAmount)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Quadro Resumo Financeiro & Consolidação */}
              <div className="p-5 rounded-2xl bg-slate-50 border-2 border-[#009b84]/40 space-y-4 shadow-sm">
                <div className="flex items-center justify-between border-b border-primary/20 pb-3">
                  <h3 className="font-black text-slate-900 text-sm sm:text-base">Consolidação Financeira da Proposta</h3>
                  <span className={`px-2.5 py-1 rounded-lg text-xs font-black uppercase ${activeStatusConfig.badgeClass}`}>
                    {activeStatusConfig.label}
                  </span>
                </div>

                <div className="grid gap-2 text-sm sm:grid-cols-2">
                  <div className="space-y-1.5">
                    {(isCurrentProjectSolar || financials.solarItemsCount > 0) && (
                      <>
                        <div className="flex justify-between text-xs">
                          <span className="font-bold text-amber-800">Subtotal Solar (Kit FV):</span>
                          <span className="font-black text-amber-900">{money(financials.solarMaterialTotal)}</span>
                        </div>
                        <div className="flex justify-between text-xs">
                          <span className="font-bold text-sky-800">Subtotal Elétrico (Infraestrutura / Integrador):</span>
                          <span className="font-black text-sky-900">{money(financials.electricalMaterialTotal)}</span>
                        </div>
                      </>
                    )}
                    <div className="flex justify-between text-muted-foreground text-xs">
                      <span>Materiais Base:</span>
                      <span className="font-semibold text-slate-800">{money(financials.baseMaterialTotal)}</span>
                    </div>
                    {productAdjustment !== 0 && (
                      <div className="flex justify-between text-muted-foreground text-xs">
                        <span>Variação de Produtos ({productAdjustment}%):</span>
                        <span className="font-semibold text-slate-800">{money(financials.productAdjustmentValue)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-xs font-bold">
                      <span>Total Geral de Materiais:</span>
                      <span className="text-slate-900">{money(financials.materialTotal)}</span>
                    </div>
                    <div className="flex justify-between text-xs font-bold">
                      <span>Serviços & Mão de Obra:</span>
                      <span className="text-slate-900">{money(financials.servicesTotal)}</span>
                    </div>
                  </div>

                  <div className="space-y-1.5 border-t border-primary/20 pt-2 sm:border-t-0 sm:border-l sm:pl-4 sm:pt-0">
                    <div className="flex justify-between text-xs font-bold text-slate-700">
                      <span>Subtotal Bruto:</span>
                      <span>{money(financials.subtotal)}</span>
                    </div>
                    {financials.discountAmount > 0 && (
                      <div className="flex justify-between text-xs font-bold text-emerald-600">
                        <span>Desconto ({discountType === "percent" ? `${discountValue}%` : "Fixo"}):</span>
                        <span>- {money(financials.discountAmount)}</span>
                      </div>
                    )}
                    {financials.surchargeAmount > 0 && (
                      <div className="flex justify-between text-xs font-bold text-amber-600">
                        <span>Acréscimos / Taxas ({surchargeType === "percent" ? `${surchargeValue}%` : "Fixo"}):</span>
                        <span>+ {money(financials.surchargeAmount)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>Margem BDI ({margin}%):</span>
                      <span className="font-semibold text-slate-800">{money(financials.marginBrl)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-4 border-t-2 border-primary/20">
                  <div>
                    <span className="text-xs uppercase tracking-wider font-extrabold text-muted-foreground block">
                      Valor Total da Proposta
                    </span>
                    <span className="text-2xl font-black text-primary">
                      {money(financials.total)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSaveBudget}
                      disabled={saveStatus === "saving"}
                      className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black shadow-sm transition"
                    >
                      <Save className="w-3.5 h-3.5 text-primary" />
                      <span>{saveStatus === "saving" ? "Salvando..." : "Salvar Alterações"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleDownloadPDF}
                      className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-black hover:bg-primary/90 shadow-sm transition"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Baixar Proposta em PDF</span>
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
