import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { executionModeLabel } from "./ai";
import { createDemoData } from "./data";
import { rankCandidates } from "./domain";
import type {
  AgentStep,
  AppData,
  CaseEvent,
  CaseOutcomeStatus,
  CaseStatus,
  LeadAssessment,
  ParseResult,
  Proposal,
  RejectionCode,
  RelaxationOption,
} from "./types";

const STORAGE_KEY = "swanmatch-mvp-v3";
const DATA_VERSION = 3;

const uniqueId = (prefix: string) =>
  prefix + "-" + Date.now() + "-" + Math.random().toString(16).slice(2);

const event = (
  data: AppData,
  input: Omit<CaseEvent, "id" | "caseId" | "occurredAt">,
): CaseEvent => ({
  ...input,
  id: uniqueId("event"),
  caseId: data.activeCase.id,
  occurredAt: new Date().toISOString(),
});

const agentStep = (
  data: AppData,
  input: Omit<AgentStep, "id" | "caseId" | "occurredAt">,
): AgentStep => ({
  ...input,
  id: uniqueId("agent-step"),
  caseId: data.activeCase.id,
  occurredAt: new Date().toISOString(),
});

const leadStatusForRoute = (route: LeadAssessment["route"]) => ({
  advance: "qualified",
  clarify: "needs-clarification",
  "human-review": "human-review",
  nurture: "nurture",
  reject: "rejected",
} as const)[route];

const nextInterviewSlots = () =>
  [1, 2, 3].map((days, index) => {
    const date = new Date();
    date.setDate(date.getDate() + days);
    const month = date.getMonth() + 1;
    const day = date.getDate();
    return month + "月" + day + "日 " + ["10:00", "14:30", "19:00"][index];
  });

const deriveCaseStatus = (proposals: Proposal[], caseId: string): CaseStatus => {
  const current = proposals.filter(
    (proposal) => proposal.caseId === caseId && proposal.status !== "superseded",
  );
  if (current.some((proposal) => proposal.status === "family-selected")) {
    return "interview-confirmed";
  }
  if (current.some((proposal) => proposal.status === "provider-accepted")) {
    return "awaiting-family";
  }
  if (current.some((proposal) => proposal.status === "sent")) {
    return "awaiting-provider";
  }
  return "matching";
};

const loadData = (): AppData => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    const parsed = saved ? JSON.parse(saved) as AppData : null;
    return parsed?.version === DATA_VERSION ? parsed : createDemoData();
  } catch {
    return createDemoData();
  }
};

interface AppStore {
  data: AppData;
  selectLead: (leadId: string) => void;
  assessLead: (leadId: string, caseCreatedAt: string, assessment: LeadAssessment) => void;
  convertLeadToDemand: (
    leadId: string,
    caseCreatedAt: string,
    supplement: string,
    assessment: LeadAssessment,
    result: ParseResult,
  ) => void;
  analyzeDemand: (
    caseId: string,
    caseCreatedAt: string,
    text: string,
    result: ParseResult,
  ) => void;
  confirmRequirements: () => void;
  applyRelaxation: (option: RelaxationOption) => void;
  sendProposals: (providerIds: string[]) => void;
  respondAsProvider: (
    providerId: string,
    accepted: boolean,
    rejectionCode?: RejectionCode,
    note?: string,
    availableSlots?: string[],
  ) => void;
  selectAsFamily: (providerId: string, slot: string) => void;
  rejectAsFamily: (
    providerId: string,
    rejectionCode: RejectionCode,
    note?: string,
  ) => void;
  rematch: () => void;
  recordOutcome: (status: CaseOutcomeStatus, reason?: string) => void;
  resetDemo: () => void;
}

const StoreContext = createContext<AppStore | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppData>(loadData);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }, [data]);

  useEffect(() => {
    const syncFromAnotherTab = (storageEvent: StorageEvent) => {
      if (storageEvent.key !== STORAGE_KEY || !storageEvent.newValue) return;
      try {
        const next = JSON.parse(storageEvent.newValue) as AppData;
        if (next.version === DATA_VERSION) setData(next);
      } catch {
        // Ignore malformed local demo state and keep the current in-memory case.
      }
    };
    window.addEventListener("storage", syncFromAnotherTab);
    return () => window.removeEventListener("storage", syncFromAnotherTab);
  }, []);

  const value = useMemo<AppStore>(() => ({
    data,
    selectLead: (leadId) => {
      setData((current) => {
        if (current.activeLeadId === leadId) return current;
        const lead = current.leads.find((item) => item.id === leadId);
        if (!lead) return current;
        const now = new Date().toISOString();
        return {
          ...current,
          leads: current.leads.map((item) =>
            item.id === leadId
              ? { ...item, status: "new", assessment: undefined, supplement: undefined }
              : item,
          ),
          activeLeadId: leadId,
          activeCase: {
            id: "case-" + leadId,
            leadId,
            rawText: lead.rawText,
            profile: null,
            parseMode: null,
            status: "draft",
            appliedRelaxations: [],
            excludedProviderIds: [],
            createdAt: now,
            updatedAt: now,
          },
          proposals: [],
          agentSteps: [],
          outcome: undefined,
          events: [
            {
              id: uniqueId("event"),
              caseId: "case-" + leadId,
              type: "case-created",
              title: "已切换演示线索",
              detail: "等待 AI 根据线索质量决定下一步。",
              actor: "系统",
              occurredAt: now,
            },
          ],
        };
      });
    },
    assessLead: (leadId, caseCreatedAt, assessment) => {
      setData((current) => {
        if (current.activeLeadId !== leadId || current.activeCase.createdAt !== caseCreatedAt) {
          return current;
        }
        const activeLead = current.leads.find((item) => item.id === current.activeLeadId);
        if (!activeLead) return current;
        const next: AppData = {
          ...current,
          leads: current.leads.map((item) =>
            item.id === activeLead.id
              ? { ...item, assessment, status: leadStatusForRoute(assessment.route) }
              : item,
          ),
        };
        const completedStep = agentStep(next, {
          stage: "lead",
          owner: "AI",
          status: "completed",
          title: executionModeLabel(assessment.mode) + "完成线索验真与" +
            assessment.grade + "级分层",
          detail: assessment.nextAction,
          evidence: ["执行来源：" + executionModeLabel(assessment.mode), ...assessment.reasons],
        });
        const routeStep = assessment.route === "advance"
          ? []
          : [agentStep(next, {
              stage: "lead",
          owner: assessment.route === "clarify" || assessment.route === "human-review"
            ? "人工"
            : "规则工具",
              status: assessment.route === "clarify" || assessment.route === "human-review"
                ? "waiting"
                : "blocked",
              title: assessment.route === "clarify"
                ? "等待补充关键交易条件"
                : assessment.route === "human-review"
                  ? "低置信度线索转人工复核"
                  : assessment.route === "nurture"
                    ? "非近期需求进入培育"
                    : "无效线索停止匹配",
              detail: assessment.nextAction,
              evidence: assessment.missingFields,
            })];
        return {
          ...next,
          agentSteps: [...current.agentSteps, completedStep, ...routeStep],
          events: [
            event(next, {
              type: "lead-assessed",
              title: executionModeLabel(assessment.mode) + "将线索判定为" +
                assessment.grade + "级",
              detail: assessment.reasons.join("；") + "。" + assessment.nextAction,
              actor: "AI",
            }),
            ...current.events,
          ],
        };
      });
    },
    convertLeadToDemand: (leadId, caseCreatedAt, supplement, assessment, result) => {
      setData((current) => {
        if (current.activeLeadId !== leadId || current.activeCase.createdAt !== caseCreatedAt) {
          return current;
        }
        const activeLead = current.leads.find((item) => item.id === current.activeLeadId);
        if (!activeLead || assessment.route !== "advance") return current;
        const text = [activeLead.rawText, supplement].filter(Boolean).join(" ");
        const now = new Date().toISOString();
        const next: AppData = {
          ...current,
          leads: current.leads.map((item) =>
            item.id === activeLead.id
              ? { ...item, supplement, assessment, status: "converted" }
              : item,
          ),
          activeCase: {
            ...current.activeCase,
            leadId: activeLead.id,
            rawText: text,
            profile: result.profile,
            parseMode: result.mode,
            status: "draft",
            appliedRelaxations: [],
            excludedProviderIds: [],
            selectedProviderId: undefined,
            interviewAt: undefined,
            updatedAt: now,
          },
          proposals: [],
          outcome: undefined,
        };
        return {
          ...next,
          agentSteps: [
            ...current.agentSteps.map((step) =>
              step.status === "waiting" ? { ...step, status: "completed" as const } : step,
            ),
            agentStep(next, {
              stage: "demand",
              owner: "AI",
              status: "completed",
              title: supplement.trim()
                ? "线索已升级为A并生成需求画像"
                : "A级线索已直接生成需求画像",
              detail: result.summary,
              evidence: [
                "分层策略：" + assessment.policyVersion,
                executionModeLabel(result.mode) + "结构化",
              ],
            }),
          ],
          events: [
            ...(supplement.trim() ? [event(next, {
              type: "lead-clarified",
              title: "关键字段已补齐，线索升级为A",
              detail: "AI 已把有效线索转成可复算的结构化需求。",
              actor: "AI",
            })] : []),
            event(next, {
              type: "demand-parsed",
              title: executionModeLabel(result.mode) + "已生成需求画像",
              detail: result.summary,
              actor: "AI",
            }),
            ...current.events,
          ],
        };
      });
    },
    analyzeDemand: (caseId, caseCreatedAt, text, result) => {
      setData((current) => {
        if (current.activeCase.id !== caseId || current.activeCase.createdAt !== caseCreatedAt) {
          return current;
        }
        if (current.activeCase.status !== "draft") return current;
        const now = new Date().toISOString();
        const next: AppData = {
          ...current,
          activeCase: {
            ...current.activeCase,
            rawText: text,
            profile: result.profile,
            parseMode: result.mode,
            status: "draft",
            appliedRelaxations: [],
            excludedProviderIds: [],
            selectedProviderId: undefined,
            interviewAt: undefined,
            updatedAt: now,
          },
          proposals: [],
          outcome: undefined,
        };
        return {
          ...next,
          agentSteps: [
            ...current.agentSteps.map((step) =>
              step.stage === "outcome" && step.status === "waiting"
                ? {
                    ...step,
                    status: "blocked" as const,
                    detail: "需求已重新分析，本轮结果等待已取消。",
                  }
                : step,
            ),
            agentStep(next, {
              stage: "demand",
              owner: "AI",
              status: "completed",
              title: "重新生成结构化需求",
              detail: result.summary,
              evidence: ["执行来源：" + executionModeLabel(result.mode)],
            }),
          ],
          events: [
            event(next, {
              type: "demand-parsed",
              title: executionModeLabel(result.mode) + "已生成需求画像",
              detail: result.summary,
              actor: "AI",
            }),
            ...current.events,
          ],
        };
      });
    },
    confirmRequirements: () => {
      setData((current) => {
        const activeLead = current.leads.find((item) => item.id === current.activeLeadId);
        if (!current.activeCase.profile || current.activeCase.status !== "draft" ||
          activeLead?.status !== "converted") return current;
        const next: AppData = {
          ...current,
          activeCase: {
            ...current.activeCase,
            status: "matching",
            updatedAt: new Date().toISOString(),
          },
        };
        return {
          ...next,
          agentSteps: [
            ...current.agentSteps,
            agentStep(next, {
              stage: "demand",
              owner: "人工",
              status: "completed",
              title: "家庭确认需求边界",
              detail: "AI 获得授权，自动调用有效供给计算工具。",
              evidence: ["红线未放宽", "结构化需求已确认"],
            }),
            agentStep(next, {
              stage: "supply",
              owner: "AI",
              status: "completed",
              title: "调用有效供给诊断",
              detail: "按资质、档期、意愿、区域、预算和能力证据逐层重算。",
              evidence: ["规则工具输出可复算", "硬约束优先"],
            }),
          ],
          events: [
            event(next, {
              type: "requirements-confirmed",
              title: "家庭已确认需求边界",
              detail: "硬约束、重要偏好和可协商条件已锁定，开始计算有效供给。",
              actor: "家庭",
            }),
            ...current.events,
          ],
        };
      });
    },
    applyRelaxation: (option) => {
      setData((current) => {
        if (!current.activeCase.profile || current.activeCase.status !== "matching") return current;
        const next: AppData = {
          ...current,
          activeCase: {
            ...current.activeCase,
            profile: { ...current.activeCase.profile, ...option.patch },
            status: "matching",
            appliedRelaxations: [
              ...current.activeCase.appliedRelaxations,
              option.id,
            ],
            updatedAt: new Date().toISOString(),
          },
        };
        return {
          ...next,
          agentSteps: [
            ...current.agentSteps,
            agentStep(next, {
              stage: "supply",
              owner: "人工",
              status: "completed",
              title: "家庭批准最小条件调整",
              detail: option.title,
              evidence: [option.risk, "安全与能力红线保持不变"],
            }),
            agentStep(next, {
              stage: "supply",
              owner: "规则工具",
              status: "completed",
              title: "重新计算有效供给",
              detail: "调整后有效供给为" + option.resultingCount + "人。",
              evidence: ["新增供给" + option.addedCount + "人"],
            }),
          ],
          events: [
            event(next, {
              type: "relaxation-applied",
              title: "家庭确认一项条件调整",
              detail: option.title + "，有效供给预计增加" + option.addedCount + "人。",
              actor: "家庭",
            }),
            ...current.events,
          ],
        };
      });
    },
    sendProposals: (providerIds) => {
      setData((current) => {
        if (!current.activeCase.profile || current.activeCase.status !== "matching") return current;
        const now = new Date().toISOString();
        const validProviderIds = new Set(
          rankCandidates(
            current.providers,
            current.activeCase.profile,
            current.activeCase.excludedProviderIds,
          ).map((candidate) => candidate.provider.id),
        );
        const existingActiveIds = new Set(
          current.proposals
            .filter(
              (item) =>
                item.caseId === current.activeCase.id && item.status !== "superseded",
            )
            .map((item) => item.providerId),
        );
        const proposals: Proposal[] = [...new Set(providerIds)]
          .filter(
            (providerId) =>
              validProviderIds.has(providerId) &&
              !existingActiveIds.has(providerId) &&
              !current.activeCase.excludedProviderIds.includes(providerId),
          )
          .map((providerId) => ({
            id: uniqueId("proposal"),
            caseId: current.activeCase.id,
            providerId,
            status: "sent",
            sentAt: now,
            offeredSlots: nextInterviewSlots(),
          }));
        if (proposals.length === 0) return current;
        const next: AppData = {
          ...current,
          activeCase: {
            ...current.activeCase,
            status: "awaiting-provider",
            updatedAt: now,
          },
          proposals: [...proposals, ...current.proposals],
        };
        return {
          ...next,
          agentSteps: [
            ...current.agentSteps,
            agentStep(next, {
              stage: "outreach",
              owner: "AI",
              status: "completed",
              title: "向差异化候选发起双向确认",
              detail: "AI 根据规则工具结果创建" + proposals.length + "个待确认任务。",
              evidence: ["候选均通过硬约束", "服务者必须真实确认意愿"],
            }),
          ],
          events: [
            event(next, {
              type: "proposal-sent",
              title: "候选确认已发送",
              detail: "已向" + proposals.length + "名差异化候选人发起档期与接单意愿确认。",
              actor: "AI",
            }),
            ...current.events,
          ],
        };
      });
    },
    respondAsProvider: (providerId, accepted, rejectionCode, note, availableSlots) => {
      setData((current) => {
        const provider = current.providers.find((item) => item.id === providerId);
        const target = current.proposals.find(
          (proposal) =>
            proposal.caseId === current.activeCase.id &&
            proposal.providerId === providerId &&
            proposal.status === "sent",
        );
        if (!provider || !target) return current;
        const confirmedSlots = accepted
          ? target.offeredSlots.filter((slot) => availableSlots?.includes(slot))
          : [];
        if (accepted && confirmedSlots.length === 0) return current;
        const now = new Date().toISOString();
        const nextProposals = current.proposals.map((proposal) =>
          proposal.id === target.id
            ? {
              ...proposal,
              status: accepted ? "provider-accepted" as const : "provider-rejected" as const,
              respondedAt: now,
              providerAvailableSlots: accepted ? confirmedSlots : undefined,
              rejectionCode: accepted ? undefined : rejectionCode,
              rejectionNote: accepted ? undefined : note,
            }
            : proposal,
        );
        const next: AppData = {
          ...current,
          activeCase: {
            ...current.activeCase,
            status: deriveCaseStatus(nextProposals, current.activeCase.id),
            excludedProviderIds: accepted
              ? current.activeCase.excludedProviderIds
              : [...new Set([...current.activeCase.excludedProviderIds, providerId])],
            updatedAt: now,
          },
          proposals: nextProposals,
        };
        return {
          ...next,
          agentSteps: [
            ...current.agentSteps,
            agentStep(next, {
              stage: "outreach",
              owner: "人工",
              status: "completed",
              title: provider.displayName + (accepted ? "确认面试意愿" : "拒绝本次需求"),
              detail: accepted
                ? "服务者已确认真实档期与可面试时段。"
                : "服务者给出可回写的拒绝原因。",
              evidence: accepted ? confirmedSlots : [note || rejectionCode || "未说明"],
            }),
            ...(!accepted ? [agentStep(next, {
              stage: "rematch",
              owner: "AI",
              status: "completed",
              title: "归一化拒绝原因并更新排除列表",
              detail: "下一轮匹配不会重复推荐已知冲突。",
              evidence: [note || rejectionCode || "未说明"],
            })] : []),
          ],
          events: [
            event(next, {
              type: accepted ? "provider-accepted" : "provider-rejected",
              title: provider.displayName + (accepted ? "确认愿意面试" : "拒绝本次需求"),
              detail: accepted
                ? "已确认可面试时段：" + confirmedSlots.join("、") + "，等待家庭选择。"
                : "拒绝原因已记录：" + (note || rejectionCode || "未说明"),
              actor: "服务者",
            }),
            ...current.events,
          ],
        };
      });
    },
    selectAsFamily: (providerId, slot) => {
      setData((current) => {
        const provider = current.providers.find((item) => item.id === providerId);
        const target = current.proposals.find(
          (proposal) =>
            proposal.caseId === current.activeCase.id &&
            proposal.providerId === providerId &&
            proposal.status === "provider-accepted",
        );
        if (!provider || !target?.providerAvailableSlots?.includes(slot)) return current;
        const now = new Date().toISOString();
        const next: AppData = {
          ...current,
          activeCase: {
            ...current.activeCase,
            status: "interview-confirmed",
            selectedProviderId: providerId,
            interviewAt: slot,
            updatedAt: now,
          },
          proposals: current.proposals.map((proposal) => {
            if (proposal.caseId !== current.activeCase.id) return proposal;
            if (proposal.id === target.id) {
              return {
                ...proposal,
                status: "family-selected",
                selectedSlot: slot,
                familyRespondedAt: now,
              };
            }
            if (proposal.status !== "superseded") {
              return { ...proposal, status: "superseded" };
            }
            return proposal;
          }),
        };
        return {
          ...next,
          agentSteps: [
            ...current.agentSteps,
            agentStep(next, {
              stage: "outreach",
              owner: "人工",
              status: "completed",
              title: "家庭确认候选人与面试时间",
              detail: provider.displayName + "，" + slot,
              evidence: ["服务者已确认该时段", "家庭完成最终选择"],
            }),
            agentStep(next, {
              stage: "outcome",
              owner: "AI",
              status: "waiting",
              title: "等待面试或上户结果回写",
              detail: "结果将用于拒绝分析、供给运营和后续模型评估。",
              evidence: [],
            }),
          ],
          events: [
            event(next, {
              type: "family-selected",
              title: "双方已确认有效面试",
              detail: "家庭选择" + provider.displayName + "，面试时间：" + slot + "。",
              actor: "家庭",
            }),
            ...current.events,
          ],
        };
      });
    },
    rejectAsFamily: (providerId, rejectionCode, note) => {
      setData((current) => {
        const provider = current.providers.find((item) => item.id === providerId);
        const target = current.proposals.find(
          (proposal) =>
            proposal.caseId === current.activeCase.id &&
            proposal.providerId === providerId &&
            proposal.status === "provider-accepted",
        );
        if (!provider || !target) return current;
        const now = new Date().toISOString();
        const nextProposals: Proposal[] = current.proposals.map((proposal) =>
          proposal.id === target.id
            ? {
              ...proposal,
              status: "family-rejected",
              familyRespondedAt: now,
              rejectionCode,
              rejectionNote: note,
            }
            : proposal,
        );
        const next: AppData = {
          ...current,
          activeCase: {
            ...current.activeCase,
            status: deriveCaseStatus(nextProposals, current.activeCase.id),
            excludedProviderIds: [
              ...new Set([...current.activeCase.excludedProviderIds, providerId]),
            ],
            updatedAt: now,
          },
          proposals: nextProposals,
        };
        return {
          ...next,
          agentSteps: [
            ...current.agentSteps,
            agentStep(next, {
              stage: "outreach",
              owner: "人工",
              status: "completed",
              title: "家庭拒绝当前候选",
              detail: note || rejectionCode,
              evidence: ["原因已结构化回写"],
            }),
            agentStep(next, {
              stage: "rematch",
              owner: "AI",
              status: "completed",
              title: "家庭拒绝已转为重配约束",
              detail: "下一轮排除当前候选并保留已确认需求。",
              evidence: [note || rejectionCode],
            }),
          ],
          events: [
            event(next, {
              type: "family-rejected",
              title: "家庭暂不选择" + provider.displayName,
              detail: "家庭拒绝原因已记录：" + (note || rejectionCode),
              actor: "家庭",
            }),
            ...current.events,
          ],
        };
      });
    },
    rematch: () => {
      setData((current) => {
        const activeProposals = current.proposals.filter(
          (proposal) => proposal.caseId === current.activeCase.id &&
            proposal.status !== "superseded" && proposal.status !== "family-selected",
        );
        const rejectedProposals = activeProposals.filter(
          (proposal) => proposal.status === "provider-rejected" ||
            proposal.status === "family-rejected",
        );
        const hasAcceptedProposal = activeProposals.some(
          (proposal) => proposal.status === "provider-accepted",
        );
        if (rejectedProposals.length === 0 || hasAcceptedProposal ||
          current.activeCase.status === "interview-confirmed") {
          return current;
        }
        const now = new Date().toISOString();
        const nextProposals: Proposal[] = current.proposals.map((proposal) =>
          proposal.caseId === current.activeCase.id &&
          (proposal.status === "provider-rejected" || proposal.status === "family-rejected")
            ? { ...proposal, status: "superseded" }
            : proposal,
        );
        const next: AppData = {
          ...current,
          activeCase: {
            ...current.activeCase,
            status: deriveCaseStatus(nextProposals, current.activeCase.id),
            updatedAt: now,
          },
          proposals: nextProposals,
        };
        return {
          ...next,
          agentSteps: [
            ...current.agentSteps,
            agentStep(next, {
              stage: "rematch",
              owner: "AI",
              status: "completed",
              title: activeProposals.some((proposal) => proposal.status === "sent")
                ? "带失败原因重排候选并保留待回复任务"
                : "带失败原因自动重算候选",
              detail: "保留需求版本和已触达状态，排除已拒绝对象与已知冲突。",
              evidence: ["排除列表已更新", "未重复触达候选", "硬约束重新校验"],
            }),
          ],
          events: [
            event(next, {
              type: "rematched",
              title: "已带着失败原因重新匹配",
              detail: "系统保留已确认需求和未完成触达，并排除已拒绝对象与已知冲突。",
              actor: "AI",
            }),
            ...current.events,
          ],
        };
      });
    },
    recordOutcome: (status, reason) => {
      setData((current) => {
        if (current.activeCase.status !== "interview-confirmed") return current;
        const now = new Date().toISOString();
        const labels: Record<CaseOutcomeStatus, string> = {
          "interview-passed": "面试通过，进入上户准备",
          "interview-rejected": "面试未通过",
          onboarded: "已确认上户",
        };
        const next: AppData = {
          ...current,
          outcome: { status, reason, recordedAt: now },
        };
        return {
          ...next,
          agentSteps: [
            ...current.agentSteps.map((step) =>
              step.stage === "outcome" && step.status === "waiting"
                ? { ...step, status: "completed" as const }
                : step,
            ),
            agentStep(next, {
              stage: "outcome",
              owner: "人工",
              status: "completed",
              title: labels[status],
              detail: reason || "结果已写回匹配闭环。",
              evidence: ["仅为本地模拟结果", "可映射企业面试/上户回写接口"],
            }),
          ],
          events: [
            event(next, {
              type: "outcome-recorded",
              title: labels[status],
              detail: reason || "本次演示结果已回写。",
              actor: "系统",
            }),
            ...current.events,
          ],
        };
      });
    },
    resetDemo: () => {
      const reset = createDemoData();
      reset.events.unshift(
        event(reset, {
          type: "demo-reset",
          title: "演示数据已重置",
          detail: "恢复到高要求订单尚未分析的初始状态。",
          actor: "系统",
        }),
      );
      setData(reset);
    },
  }), [data]);

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export const useStore = () => {
  const context = useContext(StoreContext);
  if (!context) throw new Error("useStore must be used inside StoreProvider");
  return context;
};
