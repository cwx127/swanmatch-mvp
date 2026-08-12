import { describe, expect, it } from "vitest";
import { createDemoLeads } from "./data";
import { assessLeadLocally, LEAD_POLICY_VERSION, maskPhone } from "./triage";

describe("lead triage", () => {
  const leads = createDemoLeads();
  const byId = (id: string) => leads.find((lead) => lead.id === id)!;

  it("routes a complete high-value lead directly to matching", () => {
    const result = assessLeadLocally(byId("lead-natural-a"));
    expect(result.grade).toBe("A");
    expect(result.route).toBe("advance");
    expect(result.missingFields).toHaveLength(0);
  });

  it("asks only for missing transaction terms on the golden lead", () => {
    const lead = byId("lead-douyin-golden");
    const before = assessLeadLocally(lead);
    const after = assessLeadLocally({
      ...lead,
      supplement: "预算9000元以内，下周到岗，需要双胞胎照护和辅食经验，最好懂早教。",
    });

    expect(before.grade).toBe("B");
    expect(before.route).toBe("clarify");
    expect(before.missingFields).toEqual(["预算范围"]);
    expect(after.grade).toBe("A");
    expect(after.route).toBe("advance");
  });

  it("sends ambiguous service intent to human review", () => {
    const result = assessLeadLocally(byId("lead-xhs-c"));
    expect(result.grade).toBe("C");
    expect(result.route).toBe("human-review");
  });

  it("keeps non-urgent demand out of scarce supply", () => {
    const result = assessLeadLocally(byId("lead-search-d"));
    expect(result.grade).toBe("D");
    expect(result.route).toBe("nurture");
  });

  it("never sends an unreachable lead into matching", () => {
    const result = assessLeadLocally(byId("lead-invalid-e"));
    expect(result.grade).toBe("E");
    expect(result.route).toBe("reject");
    expect(result.confidence).toBeGreaterThan(0.95);
  });

  it("merges duplicate contact instead of consuming supply again", () => {
    const result = assessLeadLocally({
      ...byId("lead-natural-a"),
      id: "lead-duplicate",
      duplicateOf: "lead-natural-a",
    });
    expect(result.grade).toBe("E");
    expect(result.route).toBe("reject");
    expect(result.nextAction).toContain("合并");
  });

  it("keeps the provisional policy explicit and masks contact details", () => {
    const result = assessLeadLocally(byId("lead-natural-a"));
    expect(result.policyVersion).toBe(LEAD_POLICY_VERSION);
    expect(maskPhone("13800000527")).toBe("138****0527");
    expect(maskPhone("12345")).toBe("无效号码");
  });

  it("does not send elderly-care demand into the childcare matcher", () => {
    const result = assessLeadLocally({
      ...byId("lead-natural-a"),
      rawText: "上海找住家保姆照顾老人，预算9000元，下周到岗。",
    });
    expect(result.grade).toBe("E");
    expect(result.route).toBe("reject");
    expect(result.nextAction).toContain("对应品类");
  });

  it("does not claim to support maternity nanny matching", () => {
    const result = assessLeadLocally({
      ...byId("lead-natural-a"),
      rawText: "上海找月嫂照顾产妇，预算15000元，下周上户。",
    });
    expect(result.grade).toBe("E");
    expect(result.route).toBe("reject");
  });
});
