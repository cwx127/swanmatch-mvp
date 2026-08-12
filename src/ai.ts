import { SKILL_LABELS } from "./data";
import { describeProfile, parseDemandLocally } from "./domain";
import { assessLeadLocally, LEAD_POLICY_VERSION } from "./triage";
import type {
  AiExecutionMode,
  DemandProfile,
  Lead,
  LeadAssessment,
  LeadGrade,
  LeadRoute,
  ParseResult,
  SkillId,
} from "./types";

export interface AiStatus {
  configured: boolean;
  model: string | null;
  provider: string;
  feishuAilyConfigured: boolean;
  genericLlmConfigured: boolean;
  leadQualificationProvider: AiExecutionMode;
  demandParsingProvider: AiExecutionMode;
}

export const executionModeLabel = (mode: AiExecutionMode) => {
  if (mode === "feishu-aily") return "飞书 Aily 技能";
  if (mode === "ai") return "通用模型";
  return "本地降级引擎";
};

const localAiStatus: AiStatus = {
  configured: false,
  model: null,
  provider: "local",
  feishuAilyConfigured: false,
  genericLlmConfigured: false,
  leadQualificationProvider: "local",
  demandParsingProvider: "local",
};

const isExecutionMode = (value: unknown): value is AiExecutionMode =>
  value === "feishu-aily" || value === "ai" || value === "local";

export const getAiStatus = async (): Promise<AiStatus> => {
  try {
    const response = await fetch("/api/ai/status");
    if (!response.ok) throw new Error("status unavailable");
    const payload = await response.json() as Partial<AiStatus>;
    const feishuAilyConfigured = payload.feishuAilyConfigured === true ||
      payload.provider === "feishu-aily";
    const genericLlmConfigured = payload.genericLlmConfigured === true ||
      (payload.configured === true && !feishuAilyConfigured);
    return {
      configured: feishuAilyConfigured || genericLlmConfigured,
      model: typeof payload.model === "string" ? payload.model : null,
      provider: typeof payload.provider === "string" ? payload.provider : "local",
      feishuAilyConfigured,
      genericLlmConfigured,
      leadQualificationProvider: isExecutionMode(payload.leadQualificationProvider)
        ? payload.leadQualificationProvider
        : feishuAilyConfigured ? "feishu-aily" : genericLlmConfigured ? "ai" : "local",
      demandParsingProvider: isExecutionMode(payload.demandParsingProvider)
        ? payload.demandParsingProvider
        : genericLlmConfigured ? "ai" : "local",
    };
  } catch {
    return localAiStatus;
  }
};

const leadGrades: LeadGrade[] = ["A", "B", "C", "D", "E"];
const leadGradeRoutes: Record<LeadGrade, LeadRoute> = {
  A: "advance",
  B: "clarify",
  C: "human-review",
  D: "nurture",
  E: "reject",
};

const leadRouteActions: Record<LeadGrade, string> = {
  A: "自动生成结构化需求并进入有效供给诊断。",
  B: "由 AI 只追问缺失字段，补齐后再进入匹配。",
  C: "转人工快速核实关键上下文，再决定是否进入匹配。",
  D: "进入低频培育，不占用当前稀缺供给。",
  E: "停止进入匹配，保留原因用于渠道质量统计。",
};

const clampUnit = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.min(1, value))
    : fallback;

const normalizeStringList = (value: unknown, fallback: string[]) => {
  if (!Array.isArray(value)) return fallback;
  const normalized = value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 4);
  return normalized.length > 0 ? normalized : fallback;
};

const normalizeLeadAssessment = (
  input: Partial<LeadAssessment>,
  fallback: LeadAssessment,
): LeadAssessment => {
  const confidence = clampUnit(input.confidence, fallback.confidence);
  const proposedGrade = leadGrades.includes(input.grade as LeadGrade)
    ? input.grade as LeadGrade
    : fallback.grade;
  const missingFields = normalizeStringList(input.missingFields, fallback.missingFields);
  const grade = confidence < 0.75
    ? "C"
    : proposedGrade === "A" && missingFields.length > 0
      ? "B"
      : proposedGrade;
  const proposedRouteIsConsistent = input.route === leadGradeRoutes[grade];

  return {
    grade,
    route: leadGradeRoutes[grade],
    confidence,
    authenticity: clampUnit(input.authenticity, fallback.authenticity),
    urgency: clampUnit(input.urgency, fallback.urgency),
    completeness: clampUnit(input.completeness, fallback.completeness),
    reasons: normalizeStringList(input.reasons, fallback.reasons),
    missingFields,
    nextAction: proposedRouteIsConsistent && typeof input.nextAction === "string" && input.nextAction.trim()
      ? input.nextAction.trim()
      : leadRouteActions[grade],
    policyVersion: LEAD_POLICY_VERSION,
    mode: input.mode === "feishu-aily" ? "feishu-aily" : "ai",
  };
};

export const qualifyLead = async (lead: Lead): Promise<LeadAssessment> => {
  const fallback = assessLeadLocally(lead);
  if (fallback.grade === "E" || !lead.phoneReachable || lead.duplicateOf ||
    !/^1[3-9]\d{9}$/.test(lead.contactPhone)) {
    return fallback;
  }
  try {
    const response = await fetch("/api/ai/qualify-lead", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: lead.source,
        phoneValid: /^1[3-9]\d{9}$/.test(lead.contactPhone),
        phoneReachable: lead.phoneReachable,
        rawText: lead.rawText,
        supplement: lead.supplement,
        duplicate: Boolean(lead.duplicateOf),
      }),
    });
    if (!response.ok) return fallback;
    return normalizeLeadAssessment(
      await response.json() as Partial<LeadAssessment>,
      fallback,
    );
  } catch {
    return fallback;
  }
};

const isSkillId = (value: unknown): value is SkillId =>
  typeof value === "string" && Object.hasOwn(SKILL_LABELS, value);

const validNumber = (
  value: unknown,
  minimum: number,
  maximum: number,
  fallback: number,
) => typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= maximum
  ? value
  : fallback;

const normalizeProfile = (
  input: Partial<DemandProfile>,
  localGuardrail: DemandProfile,
): DemandProfile => {
  const modelBudget = validNumber(input.budgetMax, 3000, 30000, localGuardrail.budgetMax);
  const modelStartDays = validNumber(
    input.startWithinDays,
    0,
    180,
    localGuardrail.startWithinDays,
  );
  const modelRequired = Array.isArray(input.requiredSkills)
    ? input.requiredSkills.filter(isSkillId)
    : [];
  const modelPreferred = Array.isArray(input.preferredSkills)
    ? input.preferredSkills.filter(isSkillId)
    : [];

  return {
    city: localGuardrail.city,
    district: localGuardrail.district,
    serviceMode: localGuardrail.serviceMode,
    budgetMax: Math.min(modelBudget, localGuardrail.budgetMax),
    startWithinDays: Math.min(modelStartDays, localGuardrail.startWithinDays),
    childAgeMonths: localGuardrail.childAgeMonths,
    requiredSkills: [...new Set([...localGuardrail.requiredSkills, ...modelRequired])],
    preferredSkills: [...new Set([...localGuardrail.preferredSkills, ...modelPreferred])],
    petPresent: localGuardrail.petPresent || input.petPresent === true,
    allowNearbyDistricts: false,
  };
};

const localResult = (text: string): ParseResult => {
  const profile = parseDemandLocally(text);
  return {
    profile,
    summary: describeProfile(profile),
    clarifyingQuestions: [
      "双胞胎照护经验是否为必须条件？",
      "到岗时间和预算中，哪一项更可协商？",
    ],
    mode: "local",
  };
};

export const parseDemand = async (text: string): Promise<ParseResult> => {
  const localGuardrail = parseDemandLocally(text);
  try {
    const response = await fetch("/api/ai/parse-demand", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!response.ok) return localResult(text);
    const payload = await response.json() as {
      profile?: Partial<DemandProfile>;
      summary?: string;
      clarifyingQuestions?: unknown[];
    };
    const profile = normalizeProfile(payload.profile ?? {}, localGuardrail);
    return {
      profile,
      summary: typeof payload.summary === "string"
        ? payload.summary
        : describeProfile(profile),
      clarifyingQuestions: Array.isArray(payload.clarifyingQuestions)
        ? payload.clarifyingQuestions.filter(
          (item): item is string => typeof item === "string",
        ).slice(0, 3)
        : [],
      mode: "ai",
    };
  } catch {
    return localResult(text);
  }
};
