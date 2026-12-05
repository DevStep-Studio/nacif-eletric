import { normalizeAccountStatus } from "./accountAccess.js";
import { paidEntitlement, trialEntitlement } from "./planGovernance.js";
import type { Project, ProjectStatus, User, UserPlan, UserRole } from "@prisma/client";

const projectStatusLabelMap: Record<ProjectStatus, "Rascunho" | "Em Andamento" | "Concluído" | "Aprovado"> = {
  Rascunho: "Rascunho",
  Em_Andamento: "Em Andamento",
  Concluido: "Concluído",
  Aprovado: "Aprovado",
};

type SafeUser = {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  plan: UserPlan;
  profession: string;
  profissao?: string;
  is_super_admin: boolean;
  status: string;
  company: string;
  crea: string;
  phone: string;
  avatar_url: string;
  profile_photo_url?: string;
  photo_url?: string;
  created_date: string;
  updated_date: string;
  last_access?: string | null;
  theme?: string;
  preferences?: Record<string, unknown>;
  onboarding_completed?: boolean;
  guided_tour_completed?: boolean;
  onboarding_profile?: string;
  onboarding_goal?: string;
  onboarding_project_type?: string;
  onboarding_mode?: string;
  guided_mode?: boolean;
  custom_permissions?: Record<string, unknown>;
  subscription_start_date?: string | null;
  subscription_valid_until?: string | null;
  subscription_auto_renew?: boolean;
  billing_provider?: string;
  billing_type?: string | null;
  subscription_price?: number;
  asaas_customer_id?: string | null;
  asaas_subscription_id?: string | null;
  team_members_count?: number;
  academic_document_url?: string;
  academic_document_name?: string;
  academic_valid_until?: string | null;
  subscription_status?: string;
  subscription_cycle?: string | null;
  subscription_plan?: string | null;
  has_paid_subscription?: boolean;
  has_active_trial?: boolean;
  trial_eligible?: boolean;
  trial_start_date?: string | null;
  trial_end_date?: string | null;
  first_charge_date?: string | null;
  academic_status?: string;
  academic_institution?: string;
  academic_course?: string;
  monthly_exports_count?: number;
  monthly_ai_scans_count?: number;
  usage_period?: string;
  storage_used_mb?: number;
};

type SafeProject = {
  id: string;
  name: string;
  client_name: string;
  address: string;
  city: string;
  project_type: string;
  solar_config: unknown;
  consumption?: unknown;
  monthly_consumption_kwh?: number | null;
  tariff_brl_kwh?: number | null;
  voltage: number | null;
  supply_type: string;
  circuits: unknown[];
  total_demand_w: number;
  panel_size: number | null;
  panel_boards: unknown[];
  panel_layout: unknown;
  diagram_layout: unknown;
  plant_design: unknown;
  plant_points_count: number;
  plant_routes_count: number;
  plant_infra_type: string;
  status: "Rascunho" | "Em Andamento" | "Concluído" | "Aprovado";
  notes: string;
  materials: unknown[];
  manual_budget_items: unknown[];
  owner_id: string;
  user_id: string;
  created_by: string;
  created_date: string;
  updated_date: string;
};

export const SUPER_ADMIN_EMAILS = [
  "admin@nacif.com",
  "nacifadm@admin.com",
  "grc22.09@hotmail.com",
  "ian.mellofla@gmail.com",
  "wellingtonalfredo550@gmail.com",
  "comercial@nacifsolutions.com.br",
  "gabrielderezende13@gmail.com",
  "testegabriel@gmail.com",
];

export const serializeUser = (user: User): SafeUser => {
  const normalizedEmail = (user.email || "").toLowerCase().trim();
  const isSuper = user.role === "super_admin" || Boolean(user.isSuperAdmin) || SUPER_ADMIN_EMAILS.includes(normalizedEmail);
  const stored = (user.customPermissions as Record<string, any>) || {};
  const entitlement = paidEntitlement(user);
  const trial = trialEntitlement(user);
  const hasBilling = Boolean(stored.billingProvider === "asaas" || stored.asaasSubscriptionId);
  const subscriptionStatus = entitlement
    ? stored.autoRenew ? "active" : "cancelled"
    : trial ? "trialing" : hasBilling ? ["active", "trialing"].includes(stored.subscriptionStatus) ? "expired" : stored.subscriptionStatus || "pending" : "none";
  const permissions: Record<string, any> = {
    ...stored,
    subscriptionStartDate: entitlement?.start || null,
    subscriptionRenewalDate: entitlement?.end || null,
    subscriptionCycle: entitlement?.cycle || (hasBilling ? stored.subscriptionCycle || null : null),
    subscriptionPrice: entitlement?.price || 0,
    subscriptionStatus,
    autoRenew: hasBilling ? stored.autoRenew ?? false : false,
  };

  return {
    id: user.id,
    email: user.email,
    full_name: user.fullName,
    role: isSuper ? ("super_admin" as UserRole) : user.role,
    plan: (entitlement?.planCode || trial?.planCode || "gratuito") as UserPlan,
    subscription_plan: entitlement?.planCode || null,
    has_paid_subscription: Boolean(entitlement),
    has_active_trial: Boolean(trial && !entitlement),
    trial_eligible: !stored.trialUsed && !stored.billingPaidBefore && !(stored.billingEntitlements || []).length && !entitlement,
    trial_start_date: stored.billingTrial?.start || null,
    trial_end_date: stored.billingTrial?.end || null,
    first_charge_date: stored.billingTrial?.firstChargeDate || null,
    profession: user.profession ?? "",
    profissao: user.profession ?? "",
    is_super_admin: isSuper,
    status: normalizeAccountStatus(user.status),
    company: user.company ?? "",
    crea: user.crea ?? "",
    phone: user.phone ?? "",
    avatar_url: user.avatarUrl ?? "",
    profile_photo_url: user.avatarUrl ?? "",
    photo_url: user.avatarUrl ?? "",
    created_date: user.createdAt.toISOString(),
    updated_date: user.updatedAt.toISOString(),
    last_access: user.lastAccess ? user.lastAccess.toISOString() : user.updatedAt.toISOString(),
    theme: permissions.theme || "light",
    preferences: permissions.preferences || {},
    onboarding_completed: Boolean(permissions.onboarding_completed ?? permissions.onboardingCompleted ?? false),
    guided_tour_completed: Boolean(permissions.guided_tour_completed ?? false),
    onboarding_profile: permissions.onboarding_profile ?? permissions.onboardingProfile ?? "",
    onboarding_goal: permissions.onboarding_goal ?? permissions.onboardingGoal ?? "",
    onboarding_project_type: permissions.onboarding_project_type ?? permissions.onboardingProjectType ?? "",
    onboarding_mode: permissions.onboarding_mode ?? permissions.onboardingMode ?? "",
    guided_mode: Boolean(permissions.guided_mode ?? permissions.guidedMode ?? false),
    custom_permissions: permissions,
    subscription_status: permissions.subscriptionStatus,
    subscription_cycle: permissions.subscriptionCycle,
    subscription_start_date: permissions.subscriptionStartDate || null,
    subscription_valid_until: permissions.subscriptionRenewalDate || null,
    subscription_auto_renew: permissions.autoRenew ?? false,
    billing_provider: hasBilling ? "asaas" : "none",
    billing_type: permissions.billingType || null,
    subscription_price: permissions.subscriptionPrice || 0,
    asaas_customer_id: permissions.asaasCustomerId || null,
    asaas_subscription_id: permissions.asaasSubscriptionId || null,
    academic_status: permissions.academicStatus || (user.plan === "estudante" ? "approved" : "not_submitted"),
    academic_institution: permissions.academicInstitution || "",
    academic_course: permissions.academicCourse || "",
    academic_valid_until: permissions.academicValidUntil || null,
    academic_document_name: permissions.academicDocumentName || "",
    academic_document_url: permissions.academicDocumentUrl || "",
    monthly_exports_count: typeof permissions.monthlyExports === "number" ? permissions.monthlyExports : (typeof permissions.monthlyExportsCount === "number" ? permissions.monthlyExportsCount : 0),
    monthly_ai_scans_count: typeof permissions.monthlyAiScans === "number" ? permissions.monthlyAiScans : (typeof permissions.monthlyAiScansCount === "number" ? permissions.monthlyAiScansCount : 0),
    usage_period: permissions.usagePeriod || new Date().toISOString().slice(0, 7),
    storage_used_mb: typeof permissions.storageUsedMb === "number" ? permissions.storageUsedMb : 0,
    team_members_count: (Array.isArray(permissions.teamMembers) ? permissions.teamMembers.length : 0) + 1,
  };
};

export const serializeProject = (
  project: Project & { createdBy?: { email: string } | null },
): SafeProject => {
  const solarConfig = (project.solarConfig as Record<string, any> | null) ?? null;
  const consumption =
    (solarConfig?.consumption as Record<string, any> | undefined) ??
    (solarConfig?.monthly_consumption_kwh
      ? {
          monthly_consumption_kwh: solarConfig.monthly_consumption_kwh,
          tariff_brl_kwh: solarConfig?.tariff_brl_kwh ?? null,
          distributor: solarConfig?.distributor ?? "",
          consumer_unit: solarConfig?.consumer_unit ?? "",
          tariff_class: solarConfig?.tariff_class ?? "B1 - Residencial",
        }
      : null);
  const monthlyConsumptionKwh =
    (solarConfig?.monthly_consumption_kwh as number | undefined) ??
    (consumption?.monthly_consumption_kwh as number | undefined) ??
    null;
  const tariffBrlKwh =
    (solarConfig?.tariff_brl_kwh as number | undefined) ??
    (consumption?.tariff_brl_kwh as number | undefined) ??
    null;

  return {
    id: project.id,
    name: project.name,
    client_name: project.clientName ?? "",
    address: project.address ?? "",
    city: (project as any).city ?? "",
    project_type: project.projectType ?? "Instalações Elétricas",
    solar_config: solarConfig,
    consumption,
    monthly_consumption_kwh: monthlyConsumptionKwh,
    tariff_brl_kwh: tariffBrlKwh,
    voltage: project.voltage,
    supply_type: project.supplyType ?? "",
    circuits: Array.isArray(project.circuits) ? project.circuits : [],
    total_demand_w: project.totalDemandW,
    panel_size: project.panelSize,
    panel_boards: Array.isArray(project.panelBoards) ? project.panelBoards : [],
    panel_layout: project.panelLayout ?? null,
    diagram_layout: project.diagramLayout ?? null,
    plant_design: project.plantDesign ?? null,
    plant_points_count: project.plantPointsCount ?? 0,
    plant_routes_count: project.plantRoutesCount ?? 0,
    plant_infra_type: project.plantInfraType ?? "",
    status: projectStatusLabelMap[project.status],
    notes: project.notes ?? "",
    materials: Array.isArray(project.materials) ? project.materials : [],
    manual_budget_items: Array.isArray(project.manualBudgetItems) ? project.manualBudgetItems : [],
    owner_id: project.createdById,
    user_id: project.createdById,
    created_by: project.createdBy?.email ?? "",
    created_date: project.createdAt.toISOString(),
    updated_date: project.updatedAt.toISOString(),
  };
};
