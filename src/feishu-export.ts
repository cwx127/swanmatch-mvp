import { rankCandidates } from "./domain";
import type { AppData, LeadStatus, Proposal, RejectionCode } from "./types";

const leadStatusLabels: Record<LeadStatus, string> = {
  new: "待分诊",
  qualified: "待转需求",
  "needs-clarification": "待补充",
  "human-review": "待人工复核",
  nurture: "培育中",
  rejected: "已拒绝",
  converted: "已进入匹配",
};

const rejectionLabels: Record<RejectionCode, string> = {
  "schedule-conflict": "档期冲突",
  "budget-conflict": "预算不匹配",
  "family-type": "家庭类型不匹配",
  "service-scope": "服务范围不匹配",
  other: "其他原因",
};

const csvCell = (value: unknown) => {
  const normalized = value == null ? "" : String(value);
  return /[",\r\n]/.test(normalized)
    ? `"${normalized.replaceAll('"', '""')}"`
    : normalized;
};

const toCsv = (headers: string[], rows: unknown[][]) =>
  "\uFEFF" + [headers, ...rows]
    .map((row) => row.map(csvCell).join(","))
    .join("\r\n");

const yesNoPending = (value: boolean | undefined) =>
  value === true ? "是" : value === false ? "否" : "待确认";

const proposalFeedbackAt = (proposal: Proposal) =>
  proposal.familyRespondedAt ?? proposal.respondedAt ?? proposal.sentAt;

export const buildLeadReviewCsv = (data: AppData) => {
  const headers = [
    "线索ID",
    "来源渠道",
    "城市",
    "服务品类",
    "原始需求",
    "联系方式状态",
    "是否重复",
    "AI等级(A-E)",
    "AI置信度",
    "缺失字段",
    "下一步动作",
    "处理状态",
    "人工复核结论",
    "创建时间",
  ];
  const rows = data.leads.map((lead) => {
    const isActive = lead.id === data.activeLeadId;
    const profile = isActive ? data.activeCase.profile : null;
    return [
      lead.id,
      lead.source,
      profile?.city ?? "上海",
      /月嫂/.test(lead.rawText) ? "月嫂" : "育儿型住家保姆",
      lead.rawText,
      lead.phoneReachable ? "可触达（号码未导出）" : "不可触达（号码未导出）",
      lead.duplicateOf ? "是" : "否",
      lead.assessment?.grade ?? "",
      lead.assessment ? lead.assessment.confidence.toFixed(2) : "",
      lead.assessment?.missingFields.join("；") ?? "",
      lead.assessment?.nextAction ?? "等待 AI 分诊",
      leadStatusLabels[lead.status],
      lead.assessment?.route === "human-review" ? "待复核" : "",
      lead.receivedAt,
    ];
  });
  return toCsv(headers, rows);
};

export const buildMatchFeedbackCsv = (data: AppData) => {
  const headers = [
    "匹配ID",
    "线索ID",
    "候选服务者ID",
    "硬约束是否通过",
    "匹配分",
    "推荐理由",
    "风险提示",
    "用户是否接受",
    "服务者是否接受",
    "是否上户",
    "失败原因",
    "反馈时间",
  ];
  const ranked = data.activeCase.profile
    ? rankCandidates(
      data.providers,
      data.activeCase.profile,
      data.activeCase.excludedProviderIds,
    )
    : [];
  const candidates = new Map(ranked.map((item) => [item.provider.id, item]));
  const rows = data.proposals
    .filter((proposal) => proposal.caseId === data.activeCase.id)
    .map((proposal) => {
      const candidate = candidates.get(proposal.providerId);
      const providerAccepted = proposal.status === "provider-accepted" ||
        proposal.status === "family-selected";
      const providerRejected = proposal.status === "provider-rejected";
      const familyAccepted = proposal.status === "family-selected";
      const familyRejected = proposal.status === "family-rejected";
      const failure = proposal.rejectionCode
        ? rejectionLabels[proposal.rejectionCode]
        : proposal.status === "superseded" ? "已由新一轮匹配替代" : "";
      return [
        proposal.id,
        data.activeLeadId,
        proposal.providerId,
        "是",
        candidate?.score.total ?? "",
        candidate?.reasons.join("；") ?? "候选已通过本地硬约束筛选",
        candidate?.gap ?? "仍需双方确认真实意愿",
        yesNoPending(familyAccepted ? true : familyRejected ? false : undefined),
        yesNoPending(providerAccepted ? true : providerRejected ? false : undefined),
        yesNoPending(data.outcome?.status === "onboarded" ? true : undefined),
        proposal.rejectionNote || failure,
        proposalFeedbackAt(proposal),
      ];
    });
  return toCsv(headers, rows);
};

export const downloadCsv = (filename: string, content: string) => {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
};
