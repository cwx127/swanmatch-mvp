import dotenv from "dotenv";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
dotenv.config({ path: path.join(rootDir, ".env.local") });
dotenv.config({ path: path.join(rootDir, ".env") });

const app = express();
const port = Number(process.env.PORT || 8787);
const apiKey = process.env.LLM_API_KEY || "";
const baseUrl = (process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
const model = process.env.LLM_MODEL || "";
const configured = Boolean(apiKey && model);

app.use(express.json({ limit: "64kb" }));

app.get("/api/health", (_request, response) => {
  response.json({ ok: true });
});

app.get("/api/ai/status", (_request, response) => {
  let provider = "OpenAI-compatible";
  try {
    provider = new URL(baseUrl).hostname;
  } catch {
    provider = "OpenAI-compatible";
  }
  response.json({
    configured,
    model: configured ? model : null,
    provider,
  });
});

const extractJson = (content) => {
  if (typeof content !== "string") throw new Error("模型未返回文本");
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("模型未返回JSON");
  return JSON.parse(content.slice(start, end + 1));
};

app.post("/api/ai/parse-demand", async (request, response) => {
  if (!configured) {
    response.status(503).json({
      error: "AI_NOT_CONFIGURED",
      message: "请在.env.local中配置LLM_API_KEY和LLM_MODEL。",
    });
    return;
  }
  const text = typeof request.body?.text === "string" ? request.body.text.trim() : "";
  if (!text || text.length > 2000) {
    response.status(400).json({ error: "INVALID_TEXT" });
    return;
  }

  const systemPrompt = [
    "你是长期家政需求分析助手。只提取用户明确表达的信息，不推测敏感属性。",
    "只返回一个JSON对象，不要Markdown。",
    "profile字段必须包含：city, district, serviceMode, budgetMax, startWithinDays, childAgeMonths, requiredSkills, preferredSkills, petPresent。",
    "serviceMode只能是live-in或daytime。",
    "技能只能来自：infant-care, twin-care, solid-food, early-education, sleep-routine, household-cooking。",
    "安全、证照和必要照护能力不得标成可放宽。",
    "同时返回summary和clarifyingQuestions，追问最多3条。",
  ].join("\n");

  try {
    const upstream = await fetch(baseUrl + "/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + apiKey,
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: text },
        ],
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!upstream.ok) {
      const detail = await upstream.text();
      response.status(502).json({
        error: "UPSTREAM_ERROR",
        message: detail.slice(0, 500),
      });
      return;
    }
    const payload = await upstream.json();
    const content = payload?.choices?.[0]?.message?.content;
    response.json(extractJson(content));
  } catch (error) {
    response.status(502).json({
      error: "AI_REQUEST_FAILED",
      message: error instanceof Error ? error.message : "unknown error",
    });
  }
});

const distDir = path.join(rootDir, "dist");
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.use((request, response, next) => {
    if (request.method !== "GET" || request.path.startsWith("/api/")) {
      next();
      return;
    }
    response.sendFile(path.join(distDir, "index.html"));
  });
}

app.listen(port, "127.0.0.1", () => {
  console.log("SwanMatch API listening on http://127.0.0.1:" + port);
  console.log(configured ? "AI adapter configured: " + model : "AI adapter not configured; local fallback remains available.");
});
