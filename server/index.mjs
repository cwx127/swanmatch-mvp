import dotenv from "dotenv";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createFeishuAilyClient, redactPhoneNumbers } from "./feishu-aily.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
dotenv.config({ path: path.join(rootDir, ".env.local") });
dotenv.config({ path: path.join(rootDir, ".env") });

const app = express();
const port = Number(process.env.PORT || 8787);
const apiKey = process.env.LLM_API_KEY || "";
const baseUrl = (process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
const model = process.env.LLM_MODEL || "";
const llmConfigured = Boolean(apiKey && model);
const feishuAily = createFeishuAilyClient({
  appId: process.env.FEISHU_APP_ID || "",
  appSecret: process.env.FEISHU_APP_SECRET || "",
  ailyAppId: process.env.FEISHU_AILY_APP_ID || "",
  skillId: process.env.FEISHU_AILY_SKILL_ID || "",
  baseUrl: process.env.FEISHU_API_BASE_URL || "https://open.feishu.cn",
});
const configured = feishuAily.configured || llmConfigured;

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
    model: llmConfigured ? model : null,
    provider: feishuAily.configured ? "feishu-aily" : llmConfigured ? provider : "local",
    feishuAilyConfigured: feishuAily.configured,
    genericLlmConfigured: llmConfigured,
    leadQualificationProvider: feishuAily.configured
      ? "feishu-aily"
      : llmConfigured ? "ai" : "local",
    demandParsingProvider: llmConfigured ? "ai" : "local",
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
  if (!llmConfigured) {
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
  const sanitizedText = redactPhoneNumbers(text);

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
          { role: "user", content: sanitizedText },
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

app.post("/api/ai/qualify-lead", async (request, response) => {
  const rawText = typeof request.body?.rawText === "string"
    ? request.body.rawText.trim()
    : "";
  const supplement = typeof request.body?.supplement === "string"
    ? request.body.supplement.trim()
    : "";
  const input = {
    source: typeof request.body?.source === "string" ? request.body.source : "未知",
    phoneValid: request.body?.phoneValid === true,
    phoneReachable: request.body?.phoneReachable === true,
    duplicate: request.body?.duplicate === true,
    rawText: redactPhoneNumbers(rawText),
    supplement: redactPhoneNumbers(supplement),
  };
  if (!rawText || rawText.length > 2000 || supplement.length > 1000) {
    response.status(400).json({ error: "INVALID_LEAD" });
    return;
  }

  if (feishuAily.configured) {
    try {
      const assessment = await feishuAily.qualifyLead(input);
      response.json({ ...assessment, mode: "feishu-aily" });
      return;
    } catch (error) {
      if (!llmConfigured) {
        response.status(502).json({
          error: "FEISHU_AILY_REQUEST_FAILED",
          message: error instanceof Error ? error.message : "unknown error",
        });
        return;
      }
    }
  }

  if (!llmConfigured) {
    response.status(503).json({
      error: "AI_NOT_CONFIGURED",
      message: "请配置飞书 Aily 技能或 OpenAI-compatible 模型。",
    });
    return;
  }

  const systemPrompt = [
    "你是长期家政线索分诊智能体，当前试点仅覆盖育儿型住家保姆和育儿嫂。",
    "只返回一个JSON对象，不要Markdown。",
    "A-E是演示策略，不代表企业正式标准。",
    "A表示信息完整且可直接推进；B表示真实但缺少少量关键字段；C表示上下文不足需人工核实；D表示真实但非近期需求；E表示无效、重复或非目标需求。",
    "route只能是advance、clarify、human-review、nurture、reject之一。",
    "必须返回grade, confidence, authenticity, urgency, completeness, route, reasons, missingFields, nextAction。",
    "confidence、authenticity、urgency、completeness必须是0到1之间的数字。",
    "联系方式有效性、可触达和重复标记属于硬规则，不得被语义判断覆盖。",
    "月嫂、老人照护、护工、保洁、钟点工和小时工不属于当前匹配模块，必须判为E并停止进入匹配。",
    "不要推测年龄、收入、健康等敏感属性，不要在输出中复述联系方式。",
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
          { role: "user", content: JSON.stringify(input) },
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
    response.json({
      ...extractJson(payload?.choices?.[0]?.message?.content),
      mode: "ai",
    });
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
  if (feishuAily.configured) {
    console.log("Feishu Aily lead qualification configured.");
  } else if (llmConfigured) {
    console.log("OpenAI-compatible adapter configured: " + model);
  } else {
    console.log("AI adapter not configured; local fallback remains available.");
  }
});
