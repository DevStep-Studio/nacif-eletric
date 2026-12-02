import {
  checkServerModuleAccess,
  checkServerProjectCreation,
  projectModule,
  projectPayloadAccess,
} from "../lib/planGovernance.js";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { Prisma, type ProjectRevision } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../lib/errors.js";
import { serializeProject } from "../lib/serializers.js";
import { assertStorageQuota } from "../lib/planStorage.js";
import { assertAccountAvailable } from "../lib/accountAccess.js";
import { createNotification } from "../lib/notifications.js";

const lockActor = async (tx: Prisma.TransactionClient, id: string) => {
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${id} FOR UPDATE`;
  const user = await tx.user.findUnique({ where: { id } });
  assertAccountAvailable(user);
  return user;
};
const assertPayload = (user: Parameters<typeof projectPayloadAccess>[0], data: Record<string, any>, existingType?: string | null) => {
  const access = projectPayloadAccess(user, data, existingType);
  if (!access.allowed) throw new AppError(access.message || "Módulo não incluído no plano.", 403);
};
const assertCreation = async (tx: Prisma.TransactionClient, user: Awaited<ReturnType<typeof lockActor>>, type?: string | null) => {
  const count = await tx.project.count({ where: { createdById: user.id } });
  const access = checkServerProjectCreation(user, count, type);
  if (!access.allowed) throw new AppError(access.reason || "Limite de projetos atingido.", 403);
};

const normalizeProjectStatusInput = (val: unknown) => {
  if (!val || typeof val !== "string") return undefined;
  const norm = val.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  if (!norm) return undefined;
  if (norm === "rascunho") return "Rascunho";
  if (norm === "em andamento" || norm === "em_andamento") return "Em Andamento";
  if (norm === "concluido" || norm === "finalizado") return "Concluído";
  if (norm === "aprovado") return "Aprovado";
  if (norm === "arquivado") return "Rascunho";
  return val;
};

const projectPayloadSchema = z.object({
  name: z.string().trim().min(1, "Nome do projeto é obrigatório."),
  client_name: z.string().trim().optional(),
  address: z.string().trim().optional(),
  city: z.string().trim().optional(),
  project_type: z.string().trim().optional(),
  solar_config: z.unknown().optional(),
  voltage: z.coerce.number().int().nullable().optional(),
  supply_type: z.string().trim().optional(),
  circuits: z.array(z.unknown()).optional(),
  total_demand_w: z.coerce.number().optional(),
  panel_size: z.coerce.number().int().nullable().optional(),
  panel_boards: z.array(z.unknown()).optional(),
  panel_layout: z.unknown().optional(),
  diagram_layout: z.unknown().optional(),
  plant_design: z.unknown().optional(),
  plant_points_count: z.coerce.number().int().optional(),
  plant_routes_count: z.coerce.number().int().optional(),
  plant_infra_type: z.string().trim().optional(),
  status: z.preprocess(normalizeProjectStatusInput, z.enum(["Rascunho", "Em Andamento", "Concluído", "Aprovado"]).optional()),
  notes: z.string().optional(),
  materials: z.array(z.unknown()).optional(),
  manual_budget_items: z.array(z.unknown()).optional(),
}).passthrough();

const projectUpdateSchema = projectPayloadSchema.partial();

const listQuerySchema = z.object({
  sortBy: z.string().optional(),
  limit: z.coerce.number().int().positive().optional(),
});

const sortMap: Record<string, Record<string, "asc" | "desc">> = {
  created_date: { createdAt: "asc" },
  "-created_date": { createdAt: "desc" },
  updated_date: { updatedAt: "asc" },
  "-updated_date": { updatedAt: "desc" },
  name: { name: "asc" },
  "-name": { name: "desc" },
};

const mapStatus = (
  value?: "Rascunho" | "Em Andamento" | "Concluído" | "Aprovado",
) => {
  if (!value) return undefined;

  const map = {
    Rascunho: "Rascunho",
    "Em Andamento": "Em_Andamento",
    Concluído: "Concluido",
    Aprovado: "Aprovado",
  } as const;

  return map[value];
};

const ensureProjectAccess = async (
  projectId: string,
  userId: string,
) => {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: { createdBy: { select: { email: true } } },
  });

  if (!project) {
    throw new AppError("Projeto não encontrado.", 404);
  }

  if (project.createdById !== userId) {
    throw new AppError("Você não tem acesso a este projeto.", 403);
  }

  return project;
};

const buildRevisionSnapshot = (project: {
  id: string;
  name: string;
  clientName: string | null;
  address: string | null;
  projectType: string | null;
  solarConfig: unknown;
  voltage: number | null;
  supplyType: string | null;
  circuits: unknown;
  totalDemandW: number;
  panelSize: number | null;
  panelBoards: unknown;
  panelLayout: unknown;
  diagramLayout: unknown;
  plantDesign: unknown;
  plantPointsCount: number | null;
  plantRoutesCount: number | null;
  plantInfraType: string | null;
  status: string;
  notes: string | null;
  materials: unknown;
  manualBudgetItems: unknown;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
  createdBy?: { email: string } | null;
}) => ({
  id: project.id,
  name: project.name,
  client_name: project.clientName ?? "",
  address: project.address ?? "",
  city: (project as any).city ?? "",
  project_type: project.projectType ?? "Instalações Elétricas",
  solar_config: project.solarConfig ?? null,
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
  status: project.status,
  notes: project.notes ?? "",
  materials: Array.isArray(project.materials) ? project.materials : [],
  manual_budget_items: Array.isArray(project.manualBudgetItems)
    ? project.manualBudgetItems
    : [],
  created_by: project.createdBy?.email ?? "",
  created_by_id: project.createdById,
  created_date: project.createdAt.toISOString(),
  updated_date: project.updatedAt.toISOString(),
});

const createProjectRevision = async ({
  project,
  client = prisma,
  actorUserId,
  actorEmail,
  action,
  summary,
}: {
  project: Awaited<ReturnType<typeof ensureProjectAccess>>;
  client?: Prisma.TransactionClient | typeof prisma;
  actorUserId: string;
  actorEmail: string;
  action: "create" | "update" | "delete";
  summary?: string;
}) => {
  const currentMax = await client.projectRevision.aggregate({
    where: { projectId: project.id },
    _max: { version: true },
  });

  return client.projectRevision.create({
    data: {
      projectId: project.id,
      version: (currentMax._max.version ?? 0) + 1,
      action,
      actorUserId,
      actorEmail,
      snapshot: buildRevisionSnapshot(project) as Prisma.InputJsonValue,
      summary,
    },
  });
};

const notifyProjectState = async ({
  userId,
  projectId,
  projectName,
  circuits,
}: {
  userId: string;
  projectId: string;
  projectName: string;
  circuits: unknown;
}) => {
  const projectCircuits = Array.isArray(circuits) ? circuits : [];

  if (projectCircuits.length === 0) {
    await createNotification({
      userId,
      title: `Projeto "${projectName}" sem circuitos`,
      description:
        "Cadastre os primeiros circuitos para liberar análises, quadro e documentação.",
      category: "Projeto",
      tone: "warning",
      href: `/projects/${projectId}`,
    });
  }
};

export const registerProjectRoutes = async (app: FastifyInstance) => {
  app.addHook("onSend", async (request, reply, payload) => {
    if (request.url.split("?")[0].startsWith("/api/projects")) {
      reply.header("Cache-Control", "private, no-store");
      reply.header("X-Project-Isolation", "owner-v2");
      reply.header("Vary", "Authorization, Cookie");
    }
    return payload;
  });
  app.get(
    "/api/projects",
    { preHandler: [app.authenticate] },
    async (request) => {
      const query = listQuerySchema.parse(request.query);
      const projects = await prisma.project.findMany({
        where: { createdById: request.authUser.id },
        include: { createdBy: { select: { email: true } } },
        orderBy: query.sortBy
          ? (sortMap[query.sortBy] ?? { createdAt: "desc" })
          : { createdAt: "desc" },
        take: query.limit,
      });

      return projects.map(serializeProject);
    },
  );

  app.get(
    "/api/projects/:id",
    { preHandler: [app.authenticate] },
    async (request) => {
      const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
      const project = await ensureProjectAccess(
        id,
        request.authUser.id,
      );
      return serializeProject(project);
    },
  );

  app.get(
    "/api/projects/:id/revisions",
    { preHandler: [app.authenticate] },
    async (request) => {
      const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
      await ensureProjectAccess(
        id,
        request.authUser.id,
      );

      const revisions = await prisma.projectRevision.findMany({
        where: { projectId: id },
        orderBy: { version: "desc" },
      });

      return revisions.map((revision: ProjectRevision) => ({
        id: revision.id,
        project_id: revision.projectId,
        version: revision.version,
        action: revision.action,
        actor_user_id: revision.actorUserId,
        actor_email: revision.actorEmail,
        snapshot: revision.snapshot,
        summary: revision.summary ?? "",
        created_date: revision.createdAt.toISOString(),
      }));
    },
  );

  app.post(
    "/api/projects",
    { preHandler: [app.authenticate] },
    async (request) => {
      const data = projectPayloadSchema.parse(request.body);

      const project = await prisma.$transaction(async (tx) => {
        const actor = await lockActor(tx, request.authUser.id);
        await assertCreation(tx, actor, data.project_type);
        assertPayload(actor, data);
        const incomingSolar = (data.solar_config ?? {}) as Record<string, unknown>;
        const incomingConsumption = ((data as any).consumption ?? (incomingSolar as any)?.consumption) as Record<string, unknown> | undefined;
        const resolvedSolarConfig = (data.solar_config !== undefined || (data as any).consumption !== undefined || (data as any).monthly_consumption_kwh !== undefined)
          ? {
              ...(typeof incomingSolar === "object" && incomingSolar !== null ? incomingSolar : {}),
              ...(incomingConsumption ? { consumption: incomingConsumption } : {}),
              ...((data as any).monthly_consumption_kwh != null ? { monthly_consumption_kwh: Number((data as any).monthly_consumption_kwh) } : {}),
              ...((data as any).tariff_brl_kwh != null ? { tariff_brl_kwh: Number((data as any).tariff_brl_kwh) } : {}),
            }
          : (data.solar_config ?? null);

        const created = await tx.project.create({
          data: {
            name: data.name,
            clientName: data.client_name ?? "",
            address: data.address ?? "",
            city: data.city ?? "",
            projectType: data.project_type ?? "Instalações Elétricas",
            solarConfig: resolvedSolarConfig as
              | Prisma.InputJsonValue
              | Prisma.NullableJsonNullValueInput,
            voltage: data.voltage ?? null,
            supplyType: data.supply_type ?? "",
            circuits: (data.circuits ?? []) as Prisma.InputJsonValue,
            totalDemandW: data.total_demand_w ?? 0,
            panelSize: data.panel_size ?? null,
            panelBoards: (data.panel_boards ?? []) as Prisma.InputJsonValue,
            panelLayout: (data.panel_layout ?? null) as
              | Prisma.InputJsonValue
              | Prisma.NullableJsonNullValueInput,
            diagramLayout: (data.diagram_layout ?? null) as
              | Prisma.InputJsonValue
              | Prisma.NullableJsonNullValueInput,
            plantDesign: (data.plant_design ?? null) as
              | Prisma.InputJsonValue
              | Prisma.NullableJsonNullValueInput,
            plantPointsCount: data.plant_points_count ?? 0,
            plantRoutesCount: data.plant_routes_count ?? 0,
            plantInfraType: data.plant_infra_type ?? "",
            status: mapStatus(data.status) ?? "Rascunho",
            notes: data.notes ?? "",
            materials: (data.materials ?? []) as Prisma.InputJsonValue,
            manualBudgetItems: (data.manual_budget_items ??
              []) as Prisma.InputJsonValue,
            createdById: request.authUser.id,
          },
          include: { createdBy: { select: { email: true } } },
        });
      await createProjectRevision({
        project: created,
        client: tx,
        actorUserId: request.authUser.id,
        actorEmail: request.authUser.email,
        action: "create",
        summary: "Projeto criado",
      });
        await assertStorageQuota(tx, actor);
        return created;
      });



      await createNotification({
        userId: request.authUser.id,
        title: "Projeto criado com sucesso",
        description: `"${project.name}" foi cadastrado e já pode receber circuitos, quadro e documentação.`,
        category: "Projeto",
        tone: "success",
        href: `/projects/${project.id}`,
      });

      await notifyProjectState({
        userId: request.authUser.id,
        projectId: project.id,
        projectName: project.name,
        circuits: project.circuits,
      });

      return serializeProject(project);
    },
  );

  app.patch(
    "/api/projects/:id",
    { preHandler: [app.authenticate] },
    async (request) => {
      const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
      const existingProject = await ensureProjectAccess(
        id,
        request.authUser.id,
      );
      const data = projectUpdateSchema.parse(request.body);

      const project = await prisma.$transaction(async tx => {
        const actor = await lockActor(tx, request.authUser.id);
        await tx.$queryRaw`SELECT id FROM projects WHERE id = ${id} FOR UPDATE`;
        const current = await tx.project.findUniqueOrThrow({ where: { id } });
        if (current.createdById !== actor.id) throw new AppError("Projeto não pertence à conta.", 403);
        assertPayload(actor, data, current.projectType);
      const incomingSolar = data.solar_config as Record<string, unknown> | undefined;
      const incomingConsumption = ((data as any).consumption ?? (incomingSolar as any)?.consumption) as Record<string, unknown> | undefined;
      let nextSolarConfig = incomingSolar;
      if (incomingSolar !== undefined || incomingConsumption !== undefined || (data as any).monthly_consumption_kwh !== undefined) {
        nextSolarConfig = {
          ...(typeof current.solarConfig === "object" && current.solarConfig !== null ? (current.solarConfig as any) : {}),
          ...(typeof incomingSolar === "object" && incomingSolar !== null ? incomingSolar : {}),
          ...(incomingConsumption ? { consumption: incomingConsumption } : {}),
          ...((data as any).monthly_consumption_kwh != null ? { monthly_consumption_kwh: Number((data as any).monthly_consumption_kwh) } : {}),
          ...((data as any).tariff_brl_kwh != null ? { tariff_brl_kwh: Number((data as any).tariff_brl_kwh) } : {}),
        };
      }

        const updated = await tx.project.update({
        where: { id },
        data: {
          name: data.name,
          clientName: data.client_name,
          address: data.address,
          city: data.city,
          projectType: data.project_type,
          solarConfig: nextSolarConfig as Prisma.InputJsonValue | undefined,
          voltage: data.voltage,
          supplyType: data.supply_type,
          circuits: data.circuits as Prisma.InputJsonValue | undefined,
          totalDemandW: data.total_demand_w,
          panelSize: data.panel_size,
          panelBoards: data.panel_boards as Prisma.InputJsonValue | undefined,
          panelLayout: data.panel_layout as Prisma.InputJsonValue | undefined,
          diagramLayout: data.diagram_layout as
            | Prisma.InputJsonValue
            | undefined,
          plantDesign: data.plant_design as Prisma.InputJsonValue | undefined,
          plantPointsCount: data.plant_points_count,
          plantRoutesCount: data.plant_routes_count,
          plantInfraType: data.plant_infra_type,
          status: mapStatus(data.status),
          notes: data.notes,
          materials: data.materials as Prisma.InputJsonValue | undefined,
          manualBudgetItems: data.manual_budget_items as
            | Prisma.InputJsonValue
            | undefined,
        },
        include: { createdBy: { select: { email: true } } },
      });
      await createProjectRevision({
        project: updated,
        client: tx,
        actorUserId: request.authUser.id,
        actorEmail: request.authUser.email,
        action: "update",
        summary: "Projeto atualizado",
      });
        await assertStorageQuota(tx, actor);
        return updated;
      });



      await notifyProjectState({
        userId: request.authUser.id,
        projectId: project.id,
        projectName: project.name,
        circuits: project.circuits,
      });

      return serializeProject(project);
    },
  );

  app.post(
    "/api/projects/:id/duplicate",
    { preHandler: [app.authenticate] },
    async (request) => {
      const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
      const original = await ensureProjectAccess(
        id,
        request.authUser.id,
      );

      const duplicated = await prisma.$transaction(async (tx) => {
        const actor = await lockActor(tx, request.authUser.id);
        await assertCreation(tx, actor, original.projectType);
        assertPayload(actor, original);
        const created = await tx.project.create({
          data: {
            name: `${original.name} (Cópia)`,
            clientName: original.clientName,
            address: original.address,
            projectType: original.projectType,
            solarConfig: (original.solarConfig ?? null) as
              | Prisma.InputJsonValue
              | Prisma.NullableJsonNullValueInput,
            voltage: original.voltage,
            supplyType: original.supplyType,
            circuits: (original.circuits ?? []) as Prisma.InputJsonValue,
            totalDemandW: original.totalDemandW,
            panelSize: original.panelSize,
            panelBoards: (original.panelBoards ?? []) as Prisma.InputJsonValue,
            panelLayout: (original.panelLayout ?? null) as
              | Prisma.InputJsonValue
              | Prisma.NullableJsonNullValueInput,
            diagramLayout: (original.diagramLayout ?? null) as
              | Prisma.InputJsonValue
              | Prisma.NullableJsonNullValueInput,
            plantDesign: (original.plantDesign ?? null) as
              | Prisma.InputJsonValue
              | Prisma.NullableJsonNullValueInput,
            plantPointsCount: original.plantPointsCount,
            plantRoutesCount: original.plantRoutesCount,
            plantInfraType: original.plantInfraType,
            status: "Rascunho",
            notes: original.notes,
            materials: (original.materials ?? []) as Prisma.InputJsonValue,
            manualBudgetItems: (original.manualBudgetItems ??
              []) as Prisma.InputJsonValue,
            createdById: request.authUser.id,
          },
          include: { createdBy: { select: { email: true } } },
        });
      await createProjectRevision({
        project: created,
        client: tx,
        actorUserId: request.authUser.id,
        actorEmail: request.authUser.email,
        action: "create",
        summary: "Projeto duplicado",
      });
        await assertStorageQuota(tx, actor);
        return created;
      });



      return serializeProject(duplicated);
    },
  );

  app.delete(
    "/api/projects/:id",
    { preHandler: [app.authenticate] },
    async (request) => {
      const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
      const project = await ensureProjectAccess(
        id,
        request.authUser.id,
      );
      const access = checkServerModuleAccess(
        request.authUser,
        projectModule(project.projectType),
      );
      if (!access.allowed) {
        throw new AppError(access.message || "Módulo não incluído no plano.", 403);
      }
      await createProjectRevision({
        project,
        actorUserId: request.authUser.id,
        actorEmail: request.authUser.email,
        action: "delete",
        summary: "Projeto removido",
      });
      await prisma.project.delete({ where: { id } });

      await createNotification({
        userId: request.authUser.id,
        title: "Projeto removido",
        description: `"${project.name}" foi excluído da base do sistema.`,
        category: "Projeto",
        tone: "info",
        href: "/projects",
      });

      return { ok: true };
    },
  );
};
