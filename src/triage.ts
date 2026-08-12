import type { Lead, LeadAssessment, LeadGrade, LeadRoute } from "./types";

export const LEAD_POLICY_VERSION = "demo-ae-v1";

const includesAny = (text: string, terms: string[]) =>
  terms.some((term) => text.includes(term));

const hasValidPhone = (phone: string) => /^1[3-9]\d{9}$/.test(phone);

const assessment = (
  grade: LeadGrade,
  route: LeadRoute,
  input: Omit<LeadAssessment, "grade" | "route" | "policyVersion" | "mode">,
): LeadAssessment => ({
  grade,
  route,
  policyVersion: LEAD_POLICY_VERSION,
  mode: "local",
  ...input,
});

export const assessLeadLocally = (lead: Lead): LeadAssessment => {
  const text = (lead.rawText + " " + (lead.supplement ?? "")).trim();
  const targetService = includesAny(text, ["保姆", "育儿嫂", "阿姨", "家政", "照护"]);
  const hasCity = includesAny(text, ["上海", "北京", "广州", "深圳", "杭州", "成都", "南京"]);
  const hasBudget = /(?:预算|月薪|价格|费用).*?\d{3,5}|\d{3,5}\s*元/.test(text);
  const hasTiming = includesAny(text, ["马上", "尽快", "本周", "下周", "天内", "到岗", "上户"]);
  const hasCareTarget = includesAny(text, ["宝宝", "婴儿", "孩子", "双胞胎", "育儿"]);
  const unsupportedScenario = includesAny(text, [
    "月嫂", "产妇", "产后", "老人", "护工", "养老", "保洁", "钟点工", "小时工",
  ]);
  const lowIntent = includesAny(text, ["先了解", "随便问问", "明年再说", "暂时不需要"]);
  const urgent = includesAny(text, ["马上", "尽快", "本周", "下周", "急"]);

  if (!hasValidPhone(lead.contactPhone) || !lead.phoneReachable) {
    return assessment("E", "reject", {
      confidence: 0.99,
      authenticity: 0.05,
      urgency: 0.1,
      completeness: 0.15,
      reasons: ["联系方式无法形成有效触达", "无可继续核实的交易信息"],
      missingFields: ["有效联系方式"],
      nextAction: "停止进入匹配，保留无效原因用于渠道质量统计。",
    });
  }

  if (lead.duplicateOf) {
    return assessment("E", "reject", {
      confidence: 0.98,
      authenticity: 0.2,
      urgency: urgent ? 0.8 : 0.35,
      completeness: 0.5,
      reasons: ["联系方式与既有线索重复", "应合并到原线索，避免重复跟进"],
      missingFields: [],
      nextAction: "合并到原线索，不重复占用销售和服务者资源。",
    });
  }

  if (unsupportedScenario) {
    return assessment("E", "reject", {
      confidence: 0.96,
      authenticity: 0.9,
      urgency: urgent ? 0.82 : 0.45,
      completeness: 0.65,
      reasons: ["需求可能真实，但不属于当前育儿型住家保姆试点场景"],
      missingFields: [],
      nextAction: "停止进入当前匹配模块，转交对应品类流程。",
    });
  }

  if (!targetService) {
    return assessment("E", "reject", {
      confidence: 0.94,
      authenticity: 0.35,
      urgency: 0.2,
      completeness: 0.2,
      reasons: ["未识别到保姆、月嫂或长期家政服务意图"],
      missingFields: ["目标服务品类"],
      nextAction: "不进入本课题匹配流程。",
    });
  }

  if (lowIntent) {
    return assessment("D", "nurture", {
      confidence: 0.9,
      authenticity: 0.65,
      urgency: 0.15,
      completeness: 0.45,
      reasons: ["存在真实咨询意图，但没有近期交易计划"],
      missingFields: ["明确服务时间"],
      nextAction: "进入低频培育，不占用当前稀缺供给。",
    });
  }

  if (!hasCity || !hasCareTarget) {
    const missingFields = [
      ...(!hasCity ? ["服务城市"] : []),
      ...(!hasCareTarget ? ["照护对象或服务内容"] : []),
    ];
    return assessment("C", "human-review", {
      confidence: 0.7,
      authenticity: 0.68,
      urgency: urgent ? 0.75 : 0.4,
      completeness: 0.4,
      reasons: ["能够识别家政意向，但关键上下文不足", "自动推进可能造成错误派单"],
      missingFields,
      nextAction: "转人工快速核实关键上下文，再决定是否进入匹配。",
    });
  }

  if (!hasBudget || !hasTiming) {
    const missingFields = [
      ...(!hasBudget ? ["预算范围"] : []),
      ...(!hasTiming ? ["期望到岗时间"] : []),
    ];
    return assessment("B", "clarify", {
      confidence: 0.88,
      authenticity: 0.9,
      urgency: urgent ? 0.86 : 0.58,
      completeness: 0.72,
      reasons: ["服务意图、城市和照护对象明确", "缺少少量影响供给计算的交易条件"],
      missingFields,
      nextAction: "由 AI 只追问缺失字段，补齐后自动进入匹配。",
    });
  }

  return assessment("A", "advance", {
    confidence: 0.95,
    authenticity: 0.96,
    urgency: urgent ? 0.92 : 0.7,
    completeness: 0.94,
    reasons: ["服务意图真实明确", "城市、照护对象、预算和时间条件足以形成需求单"],
    missingFields: [],
    nextAction: "自动生成结构化需求并进入有效供给诊断。",
  });
};

export const maskPhone = (phone: string) =>
  hasValidPhone(phone) ? phone.slice(0, 3) + "****" + phone.slice(-4) : "无效号码";
