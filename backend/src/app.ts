import { registerWorkspaceRoutes } from "./routes/workspace.js";
import path from "node:path";
import Fastify from "fastify";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import multipart from "@fastify/multipart";
import sensible from "@fastify/sensible";
import staticPlugin from "@fastify/static";
import { env, uploadDirPath } from "./config/env.js";
import { authPlugin } from "./plugins/auth.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerUserRoutes } from "./routes/users.js";
import { registerProjectRoutes } from "./routes/projects.js";
import { registerNotificationRoutes } from "./routes/notifications.js";
import { registerUploadRoutes } from "./routes/uploads.js";
import { registerAiRoutes } from "./routes/ai.js";
import { registerSettingsRoutes } from "./routes/settings.js";
import { registerCatalogRoutes } from "./routes/catalog.js";
import { registerAnalysisRoutes } from "./routes/analysis.js";
import { registerSubscriptionRoutes } from "./routes/subscriptions.js";
import { AppError, isAppError } from "./lib/errors.js";
import { ensureUploadDir } from "./lib/uploads.js";

export const buildApp = async () => {
  await ensureUploadDir();

  const allowedOrigins = new Set([
    env.FRONTEND_URL,
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
    "https://nacifenergy.com.br",
    "http://nacifenergy.com.br",
    "https://app.nacifenergy.com.br",
    "http://app.nacifenergy.com.br",
    "https://www.nacifenergy.com.br",
    "http://www.nacifenergy.com.br",
  ].filter(Boolean));

  const isAllowedOrigin = (origin?: string) => {
    if (!origin) {
      return true;
    }

    if (allowedOrigins.has(origin)) {
      return true;
    }

    try {
      const parsedOrigin = new URL(origin);
      if (
        parsedOrigin.hostname === "nacifenergy.com.br" ||
        parsedOrigin.hostname.endsWith(".nacifenergy.com.br") ||
        parsedOrigin.hostname === "localhost" ||
        parsedOrigin.hostname === "127.0.0.1"
      ) {
        return true;
      }
    } catch {
      // url parse fallback
    }

    return false;
  };

  const app = Fastify({
    bodyLimit: 30 * 1024 * 1024,
    logger: { redact: ["req.body.creditCard", "body.creditCard", "req.headers.authorization", "req.headers[\"asaas-access-token\"]"] },
    trustProxy: true, // Essencial para proxies reversos, Cloudflare e Nginx
    ajv: {
      customOptions: {
        removeAdditional: false,
      },
    },
  });

  await app.register(sensible);
  await app.register(cors, {
    origin(origin, callback) {
      if (isAllowedOrigin(origin)) {
        callback(null, true);
        return;
      }

      callback(new AppError("Origem não autorizada.", 403), false);
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"],
    allowedHeaders: [
      "Authorization",
      "Content-Type",
      "x-requested-with",
      "Accept",
      "Origin",
    ],
    credentials: true,
    preflight: true,
    strictPreflight: false,
  });
  await app.register(jwt, {
    secret: env.JWT_SECRET,
  });
  await app.register(multipart, {
    attachFieldsToBody: false,
    limits: {
      fileSize: 20 * 1024 * 1024,
    },
  });
  await app.register(staticPlugin, {
    root: uploadDirPath,
    prefix: "/uploads/",
    // @fastify/static 11 entrega o FastifyReply (não o ServerResponse cru): usar reply.header.
    setHeaders(reply) {
      reply.header("X-Content-Type-Options", "nosniff");
      reply.header(
        "Content-Security-Policy",
        "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
      );
      reply.header("X-Frame-Options", "SAMEORIGIN");
    },
  });
  await app.register(authPlugin);

  // Headers globais de segurança HTTP (Hardening OWASP)
  app.addHook("onSend", async (_request, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "SAMEORIGIN");
    reply.header("Referrer-Policy", "strict-origin-when-cross-origin");
    reply.header("Permissions-Policy", "camera=(), microphone=(), geolocation=(self)");
    if (env.NODE_ENV === "production") {
      reply.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    return payload;
  });

  await registerHealthRoutes(app);
  await registerAuthRoutes(app);
  await registerUserRoutes(app);
  await registerProjectRoutes(app);
  await registerNotificationRoutes(app);
  await registerUploadRoutes(app);
  await registerAiRoutes(app);
  await registerAnalysisRoutes(app);
  await registerSettingsRoutes(app);
  await registerCatalogRoutes(app);
  await registerSubscriptionRoutes(app);
  await registerWorkspaceRoutes(app);

  app.setErrorHandler((error, _request, reply) => {
    const typedError = error as {
      statusCode?: number;
      status?: number;
      code?: string;
      issues?: Array<{ message?: string }>;
      errors?: Array<{ message?: string }>;
    };

    if (isAppError(error)) {
      return reply.status(error.statusCode).send({ ...(error.code ? { code: error.code } : {}), message: error instanceof Error ? error.message : "Requisição inválida." });
    }

    // Zod validation errors
    if (Array.isArray(typedError.issues) && typedError.issues.length > 0) {
      return reply.status(400).send({ message: typedError.issues[0]?.message ?? "Dados inválidos." });
    }
    if (Array.isArray(typedError.errors) && typedError.errors.length > 0) {
      return reply.status(400).send({ message: typedError.errors[0]?.message ?? "Dados inválidos." });
    }

    // Prisma known errors
    if (typedError.code === "P2002") {
      return reply.status(409).send({ message: "Este registro já está cadastrado no sistema." });
    }
    if (typedError.code === "P2025") {
      return reply.status(404).send({ message: "Registro não encontrado." });
    }

    // Fastify or standard HTTP error with statusCode
    const explicitStatus = typedError.statusCode || typedError.status;
    if (typeof explicitStatus === "number" && explicitStatus >= 400 && explicitStatus < 500) {
      return reply.status(explicitStatus).send({
        message: error instanceof Error ? error.message : "Requisição inválida.",
      });
    }

    if (["P2021", "P2022"].includes((error as { code?: string }).code || "")) {
      app.log.error(error);
      return reply.status(503).send({ code: "DATABASE_SCHEMA_OUTDATED", message: "Estrutura do banco de dados desatualizada. Aplique as migrations pendentes no servidor." });
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) return reply.status(status).send({ message: error instanceof Error ? error.message : "Requisição inválida." });
    app.log.error(error);
    const safeServerMessage =
      env.NODE_ENV === "production"
        ? "Erro interno do servidor. Tente novamente em instantes."
        : error instanceof Error
          ? error.message
          : "Erro interno do servidor.";
    return reply.status(typeof explicitStatus === "number" && explicitStatus >= 500 ? explicitStatus : 500).send({
      message: safeServerMessage,
    });
  });

  return app;
};
