import fs from "node:fs/promises";
import path from "node:path";
import OpenAI from "openai";
import { env, uploadDirPath } from "../config/env.js";
import { AppError } from "./errors.js";

const client = env.OPENAI_API_KEY ? new OpenAI({ apiKey: env.OPENAI_API_KEY }) : null;

const EXT_TO_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
};

const resolveUploadedFileAsDataUrl = async (rawUrl: string): Promise<{ kind: "image" | "pdf"; dataUrl: string; filename?: string } | null> => {
  try {
    let pathname = "";
    if (rawUrl.startsWith("/uploads/")) {
      pathname = rawUrl;
    } else if (rawUrl.startsWith("http://") || rawUrl.startsWith("https://")) {
      pathname = new URL(rawUrl).pathname;
    }
    if (!pathname.startsWith("/uploads/")) return null;

    const safeFileName = path.basename(decodeURIComponent(pathname));
    if (!safeFileName || safeFileName === "." || safeFileName === "..") return null;

    const ext = path.extname(safeFileName).toLowerCase();
    const mime = EXT_TO_MIME[ext];
    if (!mime) return null;

    const fullPath = path.join(uploadDirPath, safeFileName);
    const buffer = await fs.readFile(fullPath);
    const dataUrl = `data:${mime};base64,${buffer.toString("base64")}`;
    return {
      kind: mime === "application/pdf" ? "pdf" : "image",
      dataUrl,
      filename: safeFileName,
    };
  } catch {
    return null;
  }
};

type InvokePayload = {
  prompt: string;
  file_urls?: string[];
  response_json_schema?: Record<string, unknown>;
};

const normalizeJsonSchema = (value: unknown): unknown => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return value;
  }

  const schema = { ...(value as Record<string, unknown>) };

  if (schema.type === "object") {
    const properties = schema.properties && typeof schema.properties === "object" && !Array.isArray(schema.properties)
      ? Object.fromEntries(
          Object.entries(schema.properties as Record<string, unknown>).map(([key, childValue]) => [
            key,
            normalizeJsonSchema(childValue),
          ]),
        )
      : undefined;
    const required = properties ? Object.keys(properties) : [];

    return {
      ...schema,
      properties,
      required,
      additionalProperties: false,
    };
  }

  if (schema.type === "array" && schema.items) {
    return {
      ...schema,
      items: normalizeJsonSchema(schema.items),
    };
  }

  if (schema.properties && typeof schema.properties === "object" && !Array.isArray(schema.properties)) {
    return {
      ...schema,
      properties: Object.fromEntries(
        Object.entries(schema.properties as Record<string, unknown>).map(([key, childValue]) => [
          key,
          normalizeJsonSchema(childValue),
        ]),
      ),
    };
  }

  return schema;
};

const buildInput = async (payload: InvokePayload) => {
  const parts = [
    {
      type: "input_text",
      text: payload.prompt,
    },
  ] as Array<
    | { type: "input_text"; text: string }
    | { type: "input_image"; image_url: string }
    | { type: "input_file"; filename: string; file_data: string }
  >;

  for (const url of payload.file_urls ?? []) {
    const localResolved = await resolveUploadedFileAsDataUrl(url);
    if (localResolved?.kind === "pdf") {
      parts.push({
        type: "input_file",
        filename: localResolved.filename || "documento.pdf",
        file_data: localResolved.dataUrl,
      });
    } else {
      parts.push({
        type: "input_image",
        image_url: localResolved ? localResolved.dataUrl : url,
      });
    }
  }

  return [
    {
      role: "user" as const,
      content: parts,
    },
  ] as const;
};

export const invokeAI = async (payload: InvokePayload) => {
  if (!client) {
    throw new AppError("OPENAI_API_KEY não configurada no backend.", 501);
  }

  try {
    const baseRequest = {
      model: env.OPENAI_MODEL,
      input: await buildInput(payload),
    };

    if (payload.response_json_schema) {
      const response = await client.responses.create({
        ...baseRequest,
        text: {
          format: {
            type: "json_schema",
            name: "volta_ia_response",
            schema: normalizeJsonSchema(payload.response_json_schema),
          },
        },
      } as any);

      const content = response.output_text?.trim();
      if (!content) {
        throw new AppError("A IA não retornou conteúdo.", 502);
      }

      return JSON.parse(content);
    }

    const response = await client.responses.create(baseRequest as any);
    return response.output_text?.trim() ?? "";
  } catch (error) {
    const apiError = error as { status?: number; message?: string };

    if (apiError?.status === 429) {
      throw new AppError("A cota da OpenAI foi excedida. Verifique faturamento, limites e saldo da chave configurada.", 429);
    }

    if (apiError?.status === 401) {
      throw new AppError("A chave da OpenAI configurada no backend é inválida ou expirou.", 401);
    }

    if (apiError?.status === 403) {
      throw new AppError("A chave da OpenAI não tem permissão para usar este recurso.", 403);
    }

    throw error;
  }
};
