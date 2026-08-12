import { afterEach, describe, expect, it, vi } from "vitest";
import { parseDemand, qualifyLead } from "./ai";
import { createDemoLeads, DEFAULT_DEMAND_TEXT } from "./data";

const validLead = () =>
  createDemoLeads().find((lead) => lead.id === "lead-natural-a")!;

const mockAssessment = (payload: Record<string, unknown>) => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
    ok: true,
    json: async () => payload,
  }));
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("AI lead assessment guardrails", () => {
  it("routes every low-confidence model result to human review", async () => {
    mockAssessment({
      grade: "A",
      route: "advance",
      confidence: 0.42,
      authenticity: 0.8,
      urgency: 0.8,
      completeness: 0.9,
      reasons: ["模型不确定"],
      missingFields: [],
      nextAction: "自动推进",
    });

    const result = await qualifyLead(validLead());
    expect(result.grade).toBe("C");
    expect(result.route).toBe("human-review");
    expect(result.nextAction).toContain("人工");
  });

  it("does not allow a model route to contradict its A-E grade", async () => {
    mockAssessment({
      grade: "E",
      route: "advance",
      confidence: 0.97,
      authenticity: 0.1,
      urgency: 0.3,
      completeness: 0.2,
      reasons: ["非目标服务"],
      missingFields: [],
      nextAction: "自动推进",
    });

    const result = await qualifyLead(validLead());
    expect(result.grade).toBe("E");
    expect(result.route).toBe("reject");
  });

  it("downgrades an incomplete A result to clarification", async () => {
    mockAssessment({
      grade: "A",
      route: "advance",
      confidence: 0.96,
      authenticity: 0.95,
      urgency: 0.9,
      completeness: 0.7,
      reasons: ["需求真实"],
      missingFields: ["预算范围"],
      nextAction: "自动推进",
    });

    const result = await qualifyLead(validLead());
    expect(result.grade).toBe("B");
    expect(result.route).toBe("clarify");
    expect(result.missingFields).toEqual(["预算范围"]);
  });

  it("preserves Feishu Aily as the assessment execution source", async () => {
    mockAssessment({
      grade: "A",
      route: "advance",
      confidence: 0.96,
      authenticity: 0.95,
      urgency: 0.9,
      completeness: 0.95,
      reasons: ["需求真实且字段完整"],
      missingFields: [],
      nextAction: "自动生成结构化需求并进入有效供给诊断。",
      mode: "feishu-aily",
    });

    const result = await qualifyLead(validLead());
    expect(result.mode).toBe("feishu-aily");
  });

  it("does not let model output silently loosen hard demand constraints", async () => {
    mockAssessment({
      profile: {
        city: "北京",
        district: "朝阳区",
        serviceMode: "daytime",
        budgetMax: 99999,
        startWithinDays: 999,
        childAgeMonths: 36,
        requiredSkills: [],
        preferredSkills: [],
        petPresent: false,
      },
      summary: "模型摘要",
      clarifyingQuestions: [],
    });

    const result = await parseDemand(DEFAULT_DEMAND_TEXT);
    expect(result.profile.city).toBe("上海");
    expect(result.profile.district).toBe("浦东新区");
    expect(result.profile.serviceMode).toBe("live-in");
    expect(result.profile.childAgeMonths).toBe(10);
    expect(result.profile.budgetMax).toBe(9000);
    expect(result.profile.startWithinDays).toBe(7);
    expect(result.profile.requiredSkills).toEqual(["infant-care", "twin-care"]);
    expect(result.profile.petPresent).toBe(true);
  });
});
