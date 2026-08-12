import { describe, expect, it } from "vitest";
import { createDemoData } from "./data";
import { buildLeadReviewCsv, buildMatchFeedbackCsv } from "./feishu-export";

describe("Feishu Bitable handoff exports", () => {
  it("exports the lead-review contract without raw phone numbers", () => {
    const data = createDemoData();
    const csv = buildLeadReviewCsv(data);

    expect(csv).toContain("线索ID,来源渠道,城市,服务品类");
    expect(csv).toContain("号码未导出");
    expect(csv).not.toContain(data.leads[0].contactPhone);
  });

  it("exports matching feedback with the expected table contract", () => {
    const data = createDemoData();
    const csv = buildMatchFeedbackCsv(data);

    expect(csv).toContain("匹配ID,线索ID,候选服务者ID,硬约束是否通过");
    expect(csv).toContain("是否上户,失败原因,反馈时间");
  });

  it("quotes commas and line breaks in free text", () => {
    const data = createDemoData();
    data.leads[0].rawText = "上海，找住家保姆\n预算 9000 元";

    const csv = buildLeadReviewCsv(data);

    expect(csv).toContain('"上海，找住家保姆\n预算 9000 元"');
  });
});
