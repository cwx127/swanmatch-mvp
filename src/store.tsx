import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { createDemoData } from "./data";
import type {
  AppData,
  CaseEvent,
  CaseStatus,
  ParseResult,
  Proposal,
  RejectionCode,
  RelaxationOption,
} from "./types";

const STORAGE_KEY = "swanmatch-mvp-v2";
const DATA_VERSION = 2;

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
  analyzeDemand: (text: string, result: ParseResult) => void;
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
    analyzeDemand: (text, result) => {
      setData((current) => {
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
        };
        return {
          ...next,
          events: [
            event(next, {
              type: "demand-parsed",
              title: result.mode === "ai" ? "AI 已生成需求画像" : "本地解析已生成需求画像",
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
        if (!current.activeCase.profile) return current;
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
        if (!current.activeCase.profile) return current;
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
        const now = new Date().toISOString();
        const validProviderIds = new Set(current.providers.map((provider) => provider.id));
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
          events: [
            event(next, {
              type: "proposal-sent",
              title: "候选确认已发送",
              detail: "已向" + proposals.length + "名差异化候选人发起档期与接单意愿确认。",
              actor: "顾问",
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
        const hasOpenProposal = current.proposals.some(
          (proposal) =>
            proposal.caseId === current.activeCase.id &&
            proposal.status !== "superseded" &&
            proposal.status !== "family-selected",
        );
        if (!hasOpenProposal || current.activeCase.status === "interview-confirmed") {
          return current;
        }
        const now = new Date().toISOString();
        const next: AppData = {
          ...current,
          activeCase: {
            ...current.activeCase,
            status: "matching",
            updatedAt: now,
          },
          proposals: current.proposals.map((proposal) =>
            proposal.caseId === current.activeCase.id &&
            proposal.status !== "superseded" &&
            proposal.status !== "family-selected"
              ? { ...proposal, status: "superseded" }
              : proposal,
          ),
        };
        return {
          ...next,
          events: [
            event(next, {
              type: "rematched",
              title: "已带着失败原因重新匹配",
              detail: "系统保留已确认需求，并排除已拒绝对象与已知冲突。",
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
