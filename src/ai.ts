import { DEFAULT_PROFILE, SKILL_LABELS } from "./data";
import { describeProfile, parseDemandLocally } from "./domain";
import type { DemandProfile, ParseResult, SkillId } from "./types";

export interface AiStatus {
  configured: boolean;
  model: string | null;
  provider: string;
}

export const getAiStatus = async (): Promise<AiStatus> => {
  try {
    const response = await fetch("/api/ai/status");
    if (!response.ok) throw new Error("status unavailable");
    return await response.json() as AiStatus;
  } catch {
    return { configured: false, model: null, provider: "local" };
  }
};

const isSkillId = (value: unknown): value is SkillId =>
  typeof value === "string" && Object.hasOwn(SKILL_LABELS, value);

const normalizeProfile = (input: Partial<DemandProfile>): DemandProfile => ({
  city: typeof input.city === "string" ? input.city : DEFAULT_PROFILE.city,
  district: typeof input.district === "string" ? input.district : DEFAULT_PROFILE.district,
  serviceMode: input.serviceMode === "daytime" ? "daytime" : "live-in",
  budgetMax:
    typeof input.budgetMax === "number" && Number.isFinite(input.budgetMax)
      ? input.budgetMax
      : DEFAULT_PROFILE.budgetMax,
  startWithinDays:
    typeof input.startWithinDays === "number" && Number.isFinite(input.startWithinDays)
      ? input.startWithinDays
      : DEFAULT_PROFILE.startWithinDays,
  childAgeMonths:
    typeof input.childAgeMonths === "number" && Number.isFinite(input.childAgeMonths)
      ? input.childAgeMonths
      : DEFAULT_PROFILE.childAgeMonths,
  requiredSkills: Array.isArray(input.requiredSkills)
    ? input.requiredSkills.filter(isSkillId)
    : DEFAULT_PROFILE.requiredSkills,
  preferredSkills: Array.isArray(input.preferredSkills)
    ? input.preferredSkills.filter(isSkillId)
    : DEFAULT_PROFILE.preferredSkills,
  petPresent: Boolean(input.petPresent),
  allowNearbyDistricts: false,
});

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
    const profile = normalizeProfile(payload.profile ?? {});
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
