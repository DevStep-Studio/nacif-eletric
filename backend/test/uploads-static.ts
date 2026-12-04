import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { buildApp } from "../src/app.js";
import { uploadDirPath } from "../src/config/env.js";

// Regressão: @fastify/static 11 passa o FastifyReply ao setHeaders; usar res.setHeader quebrava /uploads/ com 500.
test("arquivo enviado é servido em /uploads/ com headers de segurança", async (t) => {
  const app = await buildApp();
  const fileName = `regressao-static-${Date.now()}.txt`;
  const filePath = path.join(uploadDirPath, fileName);
  await fs.mkdir(uploadDirPath, { recursive: true });
  await fs.writeFile(filePath, "ok");
  t.after(async () => {
    await fs.rm(filePath, { force: true });
    await app.close();
  });

  const res = await app.inject({ method: "GET", url: `/uploads/${fileName}` });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.body, "ok");
  assert.equal(res.headers["x-content-type-options"], "nosniff");
  assert.match(String(res.headers["content-security-policy"]), /sandbox/);
});
