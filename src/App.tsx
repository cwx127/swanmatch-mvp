import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BrainCircuit,
  CalendarCheck2,
  Check,
  CheckCircle2,
  ChevronLeft,
  ClipboardCheck,
  Clock3,
  Database,
  FileCheck2,
  History,
  ListFilter,
  MessageSquareText,
  RefreshCcw,
  RotateCcw,
  SearchCheck,
  Send,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
  XCircle,
} from "lucide-react";
import {
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { getAiStatus, parseDemand, type AiStatus } from "./ai";
import { DEFAULT_DEMAND_TEXT, SKILL_LABELS } from "./data";
import {
  buildSupplyFunnel,
  computeRelaxations,
  describeProfile,
  formatRelativeTime,
  rankCandidates,
} from "./domain";
import { StoreProvider, useStore } from "./store";
import type {
  CaseStatus,
  DemandProfile,
  FunnelStage,
  MatchCandidate,
  Proposal,
  RejectionCode,
  RelaxationOption,
} from "./types";

type Route =
  | { kind: "workspace" }
  | { kind: "provider"; providerId: string }
  | { kind: "family" };

type WorkspaceSection = "intake" | "matching" | "confirmations" | "timeline";

const readRoute = (): Route => {
  const parts = window.location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (parts[0] === "provider" && parts[1]) {
    return { kind: "provider", providerId: parts[1] };
  }
  if (parts[0] === "family") return { kind: "family" };
  return { kind: "workspace" };
};

const useRoute = () => {
  const [route, setRoute] = useState<Route>(readRoute);
  useEffect(() => {
    const onHashChange = () => setRoute(readRoute());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);
  return route;
};

const goTo = (path: string) => {
  window.location.hash = path;
};

const statusLabels: Record<CaseStatus, string> = {
  draft: "需求待确认",
  "requirements-confirmed": "需求已确认",
  matching: "供给匹配中",
  "awaiting-provider": "等待服务者确认",
  "awaiting-family": "等待家庭确认",
  "interview-confirmed": "面试已确认",
};

const rejectionLabels: Record<RejectionCode, string> = {
  "schedule-conflict": "档期发生冲突",
  "budget-conflict": "价格条件不合适",
  "family-type": "暂不接此类家庭",
  "service-scope": "服务内容超出范围",
  other: "其他原因",
};

const familyRejectionLabels: Record<RejectionCode, string> = {
  "schedule-conflict": "面试时间不合适",
  "budget-conflict": "预算仍不匹配",
  "family-type": "服务偏好不合适",
  "service-scope": "服务边界未达成一致",
  other: "其他原因",
};

function AppRouter() {
  const route = useRoute();
  if (route.kind === "provider") {
    return <ProviderConfirmation providerId={route.providerId} />;
  }
  if (route.kind === "family") return <FamilyConfirmation />;
  return <Workspace />;
}

function ProductHeader({
  aiStatus,
  onReset,
}: {
  aiStatus: AiStatus;
  onReset: () => void;
}) {
  return (
    <header className="product-header">
      <div className="brand-lockup">
        <div className="brand-mark"><SearchCheck /></div>
        <div>
          <strong>天鹅智配 OS</strong>
          <span>一单到底 · 有效供给匹配工作台</span>
        </div>
      </div>
      <div className="header-actions">
        <span className="data-label"><Database />模拟数据</span>
        <span className={aiStatus.configured ? "ai-label connected" : "ai-label"}>
          <BrainCircuit />
          {aiStatus.configured ? "模型已连接" : "本地解析可用"}
        </span>
        <button className="icon-text-button" onClick={onReset} title="重置全部演示数据">
          <RotateCcw />重置演示
        </button>
      </div>
    </header>
  );
}

const stepIndex = (status: CaseStatus) => {
  if (status === "draft") return 0;
  if (status === "requirements-confirmed" || status === "matching") return 1;
  if (status === "awaiting-provider" || status === "awaiting-family") return 2;
  return 3;
};

function FlowStrip({ status }: { status: CaseStatus }) {
  const current = stepIndex(status);
  const steps = [
    ["理解需求", MessageSquareText],
    ["诊断供给", ListFilter],
    ["双向确认", UserCheck],
    ["确认面试", CalendarCheck2],
  ] as const;
  return (
    <ol className="flow-strip" aria-label="匹配流程">
      {steps.map(([label, Icon], index) => (
        <li className={index < current ? "done" : index === current ? "active" : ""} key={label}>
          <span><Icon /></span>
          <div>
            <small>0{index + 1}</small>
            <strong>{label}</strong>
          </div>
          {index < steps.length - 1 && <ArrowRight className="flow-arrow" />}
        </li>
      ))}
    </ol>
  );
}

function Workspace() {
  const { data, resetDemo } = useStore();
  const [section, setSection] = useState<WorkspaceSection>(
    data.activeCase.profile ? "matching" : "intake",
  );
  const [aiStatus, setAiStatus] = useState<AiStatus>({
    configured: false,
    model: null,
    provider: "local",
  });

  useEffect(() => {
    getAiStatus().then(setAiStatus);
  }, []);

  useEffect(() => {
    if (data.activeCase.status === "awaiting-provider" ||
      data.activeCase.status === "awaiting-family") {
      setSection("confirmations");
    }
    if (data.activeCase.status === "interview-confirmed") setSection("timeline");
  }, [data.activeCase.status]);

  const nav = [
    { id: "intake" as const, label: "需求澄清", icon: MessageSquareText },
    { id: "matching" as const, label: "供给匹配", icon: SearchCheck },
    { id: "confirmations" as const, label: "双向确认", icon: UserCheck },
    { id: "timeline" as const, label: "闭环记录", icon: History },
  ];

  return (
    <div className="app-shell">
      <ProductHeader
        aiStatus={aiStatus}
        onReset={() => {
          resetDemo();
          setSection("intake");
        }}
      />
      <div className="workspace-shell">
        <aside className="workspace-sidebar">
          <section className="case-summary">
            <span className="case-kicker">当前需求单</span>
            <strong>浦东 · 双胞胎育儿嫂</strong>
            <span className="case-id">CASE-2026-001</span>
            <span className="status-chip">{statusLabels[data.activeCase.status]}</span>
          </section>
          <nav aria-label="工作台导航">
            {nav.map(({ id, label, icon: Icon }) => (
              <button
                className={section === id ? "active" : ""}
                key={id}
                onClick={() => setSection(id)}
              >
                <Icon />
                <span>{label}</span>
              </button>
            ))}
          </nav>
          <div className="sidebar-principle">
            <ShieldCheck />
            <div>
              <strong>决策边界</strong>
              <span>AI负责理解和解释，规则保证红线，最终选择由双方确认。</span>
            </div>
          </div>
        </aside>
        <main className="workspace-main">
          <FlowStrip status={data.activeCase.status} />
          {section === "intake" && (
            <DemandIntake aiStatus={aiStatus} onConfirmed={() => setSection("matching")} />
          )}
          {section === "matching" && <MatchingWorkspace onShowConfirmations={() => setSection("confirmations")} />}
          {section === "confirmations" && <ConfirmationHub onShowMatching={() => setSection("matching")} />}
          {section === "timeline" && <TimelineView />}
        </main>
      </div>
    </div>
  );
}

function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <span>{eyebrow}</span>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}

function DemandIntake({
  aiStatus,
  onConfirmed,
}: {
  aiStatus: AiStatus;
  onConfirmed: () => void;
}) {
  const { data, analyzeDemand, confirmRequirements } = useStore();
  const [text, setText] = useState(data.activeCase.rawText || DEFAULT_DEMAND_TEXT);
  const [loading, setLoading] = useState(false);
  const [questions, setQuestions] = useState<string[]>([]);
  const profile = data.activeCase.profile;
  const funnel = profile
    ? buildSupplyFunnel(data.providers, profile, data.activeCase.excludedProviderIds)
    : [];

  const runAnalysis = async () => {
    setLoading(true);
    const result = await parseDemand(text);
    analyzeDemand(text, result);
    setQuestions(result.clarifyingQuestions);
    setLoading(false);
  };

  return (
    <section>
      <PageHeading
        eyebrow="需求侧 · 第一步"
        title="让家庭说人话，系统负责拆条件"
        description="自然语言先转成可确认的需求边界；每个条件都会影响右侧的真实有效供给。"
      />
      <div className="intake-layout">
        <section className="work-panel conversation-panel">
          <div className="panel-header">
            <div>
              <span className="panel-index">01</span>
              <h2>AI需求访谈</h2>
            </div>
            <span className={aiStatus.configured ? "mode-tag ai" : "mode-tag"}>
              <Sparkles />
              {aiStatus.configured ? aiStatus.model : "离线降级"}
            </span>
          </div>
          <div className="assistant-message">
            <div className="assistant-avatar"><Sparkles /></div>
            <p>请直接描述家庭情况、服务时间和必须满足的条件。我会区分红线、硬约束与可协商偏好。</p>
          </div>
          <label className="demand-input">
            <span>家庭原始描述</span>
            <textarea
              value={text}
              onChange={(event) => setText(event.target.value)}
              rows={8}
            />
          </label>
          <button
            className="primary-button full"
            disabled={loading || text.trim().length < 10}
            onClick={runAnalysis}
          >
            {loading ? <RefreshCcw className="spin" /> : <Sparkles />}
            {loading ? "正在生成需求画像" : profile ? "重新分析需求" : "生成需求画像"}
          </button>
          {questions.length > 0 && (
            <div className="question-list">
              <strong>建议人工确认</strong>
              {questions.map((question) => <p key={question}>· {question}</p>)}
            </div>
          )}
        </section>

        <section className="work-panel requirement-panel">
          <div className="panel-header">
            <div>
              <span className="panel-index">02</span>
              <h2>结构化需求卡</h2>
            </div>
            {profile && (
              <span className="mode-tag verified"><CheckCircle2 />待家庭确认</span>
            )}
          </div>
          {!profile ? (
            <EmptyState
              icon={<ClipboardCheck />}
              title="等待需求分析"
              text="分析完成后，这里会出现红线、硬约束、重要偏好和可协商条件。"
            />
          ) : (
            <>
              <RequirementGroups profile={profile} />
              <div className="profile-summary">
                <strong>系统理解</strong>
                <p>{describeProfile(profile)}</p>
                <small>
                  {data.activeCase.parseMode === "ai"
                    ? "由已配置模型提取，仍需家庭确认"
                    : "由本地确定性规则提取，核心流程不依赖网络"}
                </small>
              </div>
              <button
                className="primary-button full"
                onClick={() => {
                  confirmRequirements();
                  onConfirmed();
                }}
                disabled={data.activeCase.status !== "draft"}
              >
                <Check />{data.activeCase.status === "draft" ? "家庭确认，开始匹配" : "需求已确认"}
              </button>
            </>
          )}
        </section>

        <aside className="supply-pulse">
          <div className="pulse-head">
            <Activity />
            <div>
              <span>供给脉搏</span>
              <strong>{profile ? funnel.at(-1)?.count ?? 0 : "--"} 人</strong>
            </div>
          </div>
          <p>满足当前全部条件的有效供给</p>
          {profile ? (
            <div className="mini-funnel">
              {funnel.slice(0, 6).map((stage) => (
                <div key={stage.id}>
                  <span>{stage.label}</span>
                  <strong>{stage.count}</strong>
                </div>
              ))}
            </div>
          ) : (
            <div className="pulse-placeholder">条件确认后实时计算</div>
          )}
          <div className="pulse-note">
            <ShieldCheck />
            只统计合格、档期有效、愿意接且能力可验证的人。
          </div>
        </aside>
      </div>
    </section>
  );
}

function RequirementGroups({ profile }: { profile: DemandProfile }) {
  const requiredSkills = profile.requiredSkills.map((item) => SKILL_LABELS[item]);
  const preferredSkills = profile.preferredSkills.map((item) => SKILL_LABELS[item]);
  const groups = [
    {
      className: "redline",
      title: "安全红线",
      icon: ShieldCheck,
      tags: ["实名认证", "健康核验", "必要能力有证据"],
    },
    {
      className: "hard",
      title: "必须满足",
      icon: CheckCircle2,
      tags: [
        profile.district,
        profile.serviceMode === "live-in" ? "住家服务" : "白班服务",
        ...requiredSkills,
        ...(profile.petPresent ? ["接受宠物"] : []),
      ],
    },
    {
      className: "important",
      title: "重要偏好",
      icon: Sparkles,
      tags: preferredSkills.length ? preferredSkills : ["暂无额外偏好"],
    },
    {
      className: "negotiable",
      title: "可协商",
      icon: ListFilter,
      tags: [
        profile.startWithinDays + "天内到岗",
        "月预算" + profile.budgetMax + "元",
        profile.allowNearbyDistricts ? "接受邻近区域" : "暂不接受邻近区域",
      ],
    },
  ];
  return (
    <div className="requirement-groups">
      {groups.map(({ className, title, icon: Icon, tags }) => (
        <div className={"requirement-group " + className} key={title}>
          <div><Icon /><strong>{title}</strong></div>
          <p>{tags.map((tag) => <span key={tag}>{tag}</span>)}</p>
        </div>
      ))}
    </div>
  );
}

function MatchingWorkspace({ onShowConfirmations }: { onShowConfirmations: () => void }) {
  const { data, applyRelaxation, sendProposals } = useStore();
  const profile = data.activeCase.profile;
  if (!profile) {
    return (
      <EmptyState
        icon={<MessageSquareText />}
        title="请先完成需求澄清"
        text="匹配引擎只处理已经由家庭确认的结构化需求。"
      />
    );
  }
  const funnel = buildSupplyFunnel(
    data.providers,
    profile,
    data.activeCase.excludedProviderIds,
  );
  const candidates = rankCandidates(
    data.providers,
    profile,
    data.activeCase.excludedProviderIds,
  );
  const relaxations = computeRelaxations(
    data.providers,
    profile,
    data.activeCase.excludedProviderIds,
  );
  const activeProposals = data.proposals.filter(
    (item) => item.caseId === data.activeCase.id && item.status !== "superseded",
  );
  const blocker = [...funnel].reverse().find((stage) => stage.count === 0 && stage.dropped > 0);

  return (
    <section>
      <PageHeading
        eyebrow="供给侧 · 核心决策"
        title="不是给人才库排分，而是找到真实有效供给"
        description="先看供给在哪一层断掉，再决定是否调整可协商条件。所有人数均由规则实时重算。"
        action={<span className="score-note">规则适配分 ≠ 成交概率</span>}
      />
      <div className="matching-layout">
        <section className="work-panel funnel-panel">
          <div className="panel-header">
            <div>
              <span className="panel-index">实时</span>
              <h2>有效供给漏斗</h2>
            </div>
            <strong className={candidates.length ? "effective-count good" : "effective-count"}>
              {candidates.length} 人有效
            </strong>
          </div>
          <SupplyFunnel stages={funnel} />
          {blocker && (
            <div className="blocker-callout">
              <AlertTriangle />
              <div>
                <strong>供给在“{blocker.label}”断层</strong>
                <p>这一层淘汰{blocker.dropped}人，当前不能生成合规候选。</p>
              </div>
            </div>
          )}
        </section>

        <section className="work-panel decision-panel">
          <div className="panel-header">
            <div>
              <span className="panel-index">决策</span>
              <h2>{candidates.length ? "差异化候选" : "最小条件调整"}</h2>
            </div>
            <span className="mode-tag verified"><FileCheck2 />可复算</span>
          </div>
          {candidates.length === 0 ? (
            <div className="relaxation-list">
              <div className="zero-result">
                <XCircle />
                <div>
                  <strong>没有同时满足全部条件的人</strong>
                  <p>系统只调整家庭已允许协商的条件，安全与能力红线保持不变。</p>
                </div>
              </div>
              {relaxations.length ? relaxations.map((option) => (
                <RelaxationRow
                  key={option.id}
                  option={option}
                  onApply={() => applyRelaxation(option)}
                />
              )) : (
                <div className="no-relaxation">
                  当前没有合规调整方案，应进入人工供给运营，不生成虚假候选。
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="candidate-grid">
                {candidates.slice(0, 3).map((candidate) => (
                  <CandidateCard key={candidate.provider.id} candidate={candidate} />
                ))}
              </div>
              <div className="decision-actions">
                <div>
                  <strong>下一步：先确认服务者真实意愿</strong>
                  <p>家庭只会看到已经确认档期和愿意接单的候选人。</p>
                </div>
                <button
                  className="primary-button"
                  disabled={activeProposals.length > 0}
                  onClick={() => {
                    sendProposals(candidates.slice(0, 3).map((item) => item.provider.id));
                    onShowConfirmations();
                  }}
                >
                  <Send />
                  {activeProposals.length ? "已发送确认" : "向Top 3发送确认"}
                </button>
              </div>
            </>
          )}
        </section>
      </div>
    </section>
  );
}

function SupplyFunnel({ stages }: { stages: FunnelStage[] }) {
  const max = Math.max(1, stages[0]?.count ?? 1);
  return (
    <div className="supply-funnel">
      {stages.map((stage, index) => (
        <div className="funnel-row" key={stage.id}>
          <div className="funnel-label">
            <span>0{index + 1}</span>
            <div>
              <strong>{stage.label}</strong>
              <small>{stage.description}</small>
            </div>
          </div>
          <div className="funnel-measure">
            <div><span style={{ width: Math.max(4, (stage.count / max) * 100) + "%" }} /></div>
            <strong>{stage.count}</strong>
            {stage.dropped > 0 && <small>-{stage.dropped}</small>}
          </div>
        </div>
      ))}
    </div>
  );
}

function RelaxationRow({
  option,
  onApply,
}: {
  option: RelaxationOption;
  onApply: () => void;
}) {
  return (
    <article className="relaxation-row">
      <div className="relaxation-gain">
        <span>释放供给</span>
        <strong>+{option.addedCount}</strong>
        <small>共{option.resultingCount}人</small>
      </div>
      <div className="relaxation-copy">
        <h3>{option.title}</h3>
        <p>{option.description}</p>
        <small><AlertTriangle />{option.risk}</small>
      </div>
      <button className="outline-button" onClick={onApply}>
        采用并重算<ArrowRight />
      </button>
    </article>
  );
}

function CandidateCard({ candidate }: { candidate: MatchCandidate }) {
  const { provider, score } = candidate;
  return (
    <article className="candidate-card">
      <div className="candidate-top">
        <div className="avatar" style={{ background: provider.portraitTone }}>
          {provider.displayName.slice(0, 1)}
        </div>
        <div>
          <span>{candidate.label}</span>
          <h3>{provider.displayName}阿姨</h3>
          <p>{provider.yearsExperience}年经验 · {provider.monthlyPrice}元/月</p>
        </div>
        <div className="rule-score">
          <strong>{score.total}</strong>
          <span>规则分</span>
        </div>
      </div>
      <div className="score-bars">
        <ScoreBar label="能力适配" value={score.capability} max={35} />
        <ScoreBar label="证据覆盖" value={score.evidence} max={20} />
        <ScoreBar label="双向意愿" value={score.willingness} max={15} />
      </div>
      <div className="candidate-reasons">
        {candidate.reasons.slice(0, 3).map((reason) => (
          <p key={reason}><CheckCircle2 />{reason}</p>
        ))}
      </div>
      <div className="candidate-gap">
        <AlertTriangle />
        <span><strong>待确认：</strong>{candidate.gap}</span>
      </div>
      <div className="evidence-foot">
        <FileCheck2 />
        {candidate.evidence.filter((item) => item.verified).length}条相关证据 ·
        档期{formatRelativeTime(provider.availabilityConfirmedAt)}
      </div>
    </article>
  );
}

function ScoreBar({ label, value, max }: { label: string; value: number; max: number }) {
  return (
    <div>
      <span>{label}</span>
      <div><i style={{ width: Math.round((value / max) * 100) + "%" }} /></div>
      <strong>{value}/{max}</strong>
    </div>
  );
}

function ConfirmationHub({ onShowMatching }: { onShowMatching: () => void }) {
  const { data, rematch } = useStore();
  const active = data.proposals.filter(
    (proposal) => proposal.caseId === data.activeCase.id && proposal.status !== "superseded",
  );
  const accepted = active.filter((proposal) => proposal.status === "provider-accepted");
  const rejected = active.filter(
    (proposal) =>
      proposal.status === "provider-rejected" || proposal.status === "family-rejected",
  );
  const sent = active.filter((proposal) => proposal.status === "sent");

  return (
    <section>
      <PageHeading
        eyebrow="交易侧 · 双向意愿"
        title="只把真正愿意接单的人交给家庭"
        description="服务者档期、价格和家庭类型都需要主动确认；拒绝不是坏数据，而是下一轮匹配的依据。"
      />
      {active.length === 0 ? (
        <EmptyState
          icon={<Send />}
          title="尚未发送候选确认"
          text="先完成有效供给诊断并向差异化候选发送确认。"
          action={<button className="primary-button" onClick={onShowMatching}>返回供给匹配</button>}
        />
      ) : (
        <div className="confirmation-layout">
          <section className="work-panel confirmation-list">
            <div className="panel-header">
              <div>
                <span className="panel-index">双向</span>
                <h2>候选确认状态</h2>
              </div>
              <span className="status-chip">
                {accepted.length}人已确认 · {sent.length}人待回复 · {rejected.length}人拒绝
              </span>
            </div>
            {active.map((proposal) => (
              <ProposalRow
                key={proposal.id}
                proposal={proposal}
                providerName={
                  data.providers.find((item) => item.id === proposal.providerId)?.displayName ?? "未知"
                }
              />
            ))}
            {rejected.length > 0 && (
              <div className="rematch-banner">
                <div>
                  <RefreshCcw />
                  <span>
                    <strong>已收到{rejected.length}条拒绝原因</strong>
                    系统将排除已知冲突并保留家庭需求。
                  </span>
                </div>
                <button
                  className="primary-button"
                  onClick={() => {
                    rematch();
                    onShowMatching();
                  }}
                >
                  一键带原因重配
                </button>
              </div>
            )}
          </section>
          <aside className="work-panel next-action-panel">
            <span className="panel-index">下一步</span>
            {accepted.length > 0 ? (
              <>
                <CalendarCheck2 className="next-icon success" />
                <h2>已有服务者确认</h2>
                <p>
                  至少一名服务者已确认具体可面试时段，家庭可以先做选择。
                  {sent.length > 0 ? " 其余候选仍在等待回复。" : ""}
                </p>
                <button className="primary-button full" onClick={() => goTo("/family")}>
                  打开家庭确认页<ArrowRight />
                </button>
                {sent.length > 0 && (
                  <button className="text-button" onClick={() => goTo("/provider/" + sent[0].providerId)}>
                    继续查看待回复候选<ArrowRight />
                  </button>
                )}
              </>
            ) : sent.length > 0 ? (
              <>
                <UserCheck className="next-icon" />
                <h2>打开服务者确认页</h2>
                <p>本机角色确认页。选择任一候选人，真实回写档期、可用时段和接单意愿。</p>
                <button
                  className="primary-button full"
                  onClick={() => goTo("/provider/" + sent[0].providerId)}
                >
                  切换到{data.providers.find((item) => item.id === sent[0].providerId)?.displayName}阿姨视角
                  <ArrowRight />
                </button>
              </>
            ) : (
              <>
                <RefreshCcw className="next-icon" />
                <h2>当前无人待确认</h2>
                <p>使用拒绝原因重新计算有效供给。</p>
              </>
            )}
          </aside>
        </div>
      )}
    </section>
  );
}

function ProposalRow({
  proposal,
  providerName,
}: {
  proposal: Proposal;
  providerName: string;
}) {
  const status = {
    sent: ["等待确认", "pending"],
    "provider-accepted": ["愿意面试", "accepted"],
    "provider-rejected": ["服务者已拒绝", "rejected"],
    "family-rejected": ["家庭已拒绝", "rejected"],
    "family-selected": ["家庭已选择", "accepted"],
    superseded: ["已结束", "neutral"],
  }[proposal.status];
  return (
    <article className="proposal-row">
      <div className="avatar small">{providerName.slice(0, 1)}</div>
      <div>
        <strong>{providerName}阿姨</strong>
        <p>
          {proposal.status === "provider-rejected"
            ? rejectionLabels[proposal.rejectionCode ?? "other"]
            : proposal.status === "family-rejected"
              ? familyRejectionLabels[proposal.rejectionCode ?? "other"]
            : "档期、预算和家庭类型确认"}
        </p>
      </div>
      <span className={"proposal-status " + status[1]}>{status[0]}</span>
      {proposal.status === "sent" && (
        <button className="text-button" onClick={() => goTo("/provider/" + proposal.providerId)}>
          打开确认页<ArrowRight />
        </button>
      )}
    </article>
  );
}

function ProviderConfirmation({ providerId }: { providerId: string }) {
  const { data, respondAsProvider } = useStore();
  const provider = data.providers.find((item) => item.id === providerId);
  const proposal = data.proposals.find(
    (item) =>
      item.caseId === data.activeCase.id &&
      item.providerId === providerId &&
      item.status !== "superseded",
  );
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState<RejectionCode>("schedule-conflict");
  const [note, setNote] = useState("");
  const [availableSlots, setAvailableSlots] = useState<string[]>(
    proposal?.offeredSlots.slice(0, 1) ?? [],
  );

  if (!provider || !proposal) {
    return (
      <StandaloneShell>
        <EmptyState
          icon={<XCircle />}
          title="确认链接已失效"
          text="这名候选人不在当前匹配轮次中。"
          action={<button className="primary-button" onClick={() => goTo("/workspace")}>返回工作台</button>}
        />
      </StandaloneShell>
    );
  }

  if (proposal.status !== "sent") {
    return (
      <StandaloneShell>
        <ResultState
          success={proposal.status === "provider-accepted" || proposal.status === "family-selected"}
          title={proposal.status === "provider-rejected" ? "已记录本次拒绝" : "接单意愿已确认"}
          text={
            proposal.status === "provider-rejected"
              ? "原因已经回写到匹配系统，下一轮会排除这名候选的已知冲突。"
              : "已回写您确认的可面试时段，家庭将据此选择最终面试时间。"
          }
        />
      </StandaloneShell>
    );
  }

  const profile = data.activeCase.profile;
  return (
    <StandaloneShell>
      <div className="mobile-confirm">
        <div className="confirm-brand">
          <div className="brand-mark"><SearchCheck /></div>
          <span><strong>天鹅智配</strong><small>服务者确认</small></span>
        </div>
        <div className="confirmation-identity">
          <div className="avatar large" style={{ background: provider.portraitTone }}>
            {provider.displayName.slice(0, 1)}
          </div>
          <div>
            <span>本机角色确认页</span>
            <h1>{provider.displayName}阿姨，请确认这笔需求</h1>
            <p>信息只用于本轮双向匹配，不代表已经签约。</p>
          </div>
        </div>
        <section className="confirm-section">
          <h2>家庭需求摘要</h2>
          {profile && <p className="case-description">{describeProfile(profile)}</p>}
          <dl className="confirm-facts">
            <div><dt>服务区域</dt><dd>{profile?.district}</dd></div>
            <div><dt>服务方式</dt><dd>{profile?.serviceMode === "live-in" ? "住家" : "白班"}</dd></div>
            <div><dt>预算上限</dt><dd>{profile?.budgetMax}元/月</dd></div>
            <div><dt>预计到岗</dt><dd>{profile?.startWithinDays}天内</dd></div>
          </dl>
        </section>
        <section className="confirm-section">
          <h2>系统为何找到您</h2>
          {provider.evidence.slice(0, 3).map((item) => (
            <p className="evidence-line" key={item.id}>
              <FileCheck2 />
              <span><strong>{item.label}</strong>{item.sourceText}</span>
            </p>
          ))}
        </section>
        <section className="confirm-section provider-slot-section">
          <h2>请选择您可参加的面试时段</h2>
          <p className="section-hint">至少选择一个，家庭只能从双方都可用的时段中确认。</p>
          <div className="slot-list provider-slot-list">
            {proposal.offeredSlots.map((item) => (
              <button
                className={availableSlots.includes(item) ? "active" : ""}
                key={item}
                aria-pressed={availableSlots.includes(item)}
                onClick={() => {
                  setAvailableSlots((current) =>
                    current.includes(item)
                      ? current.filter((slot) => slot !== item)
                      : [...current, item],
                  );
                }}
              >
                <CalendarCheck2 />{item}
              </button>
            ))}
          </div>
        </section>
        {!rejecting ? (
          <div className="confirm-actions">
            <button
              className="success-button"
              disabled={availableSlots.length === 0}
              onClick={() => respondAsProvider(providerId, true, undefined, undefined, availableSlots)}
            >
              <CheckCircle2 />确认时段并愿意面试
            </button>
            <button className="outline-button danger" onClick={() => setRejecting(true)}>
              <X />暂不合适，说明原因
            </button>
          </div>
        ) : (
          <section className="reject-panel">
            <h2>请选择主要原因</h2>
            <div className="reason-options">
              {(Object.keys(rejectionLabels) as RejectionCode[]).map((code) => (
                <button
                  className={reason === code ? "active" : ""}
                  key={code}
                  onClick={() => setReason(code)}
                >
                  {rejectionLabels[code]}
                </button>
              ))}
            </div>
            <label>
              <span>补充说明（可选）</span>
              <textarea
                rows={3}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="例如：最早需要12天后才能到岗"
              />
            </label>
            <div className="reject-actions">
              <button className="text-button" onClick={() => setRejecting(false)}>返回</button>
              <button
                className="danger-button"
                onClick={() => respondAsProvider(providerId, false, reason, note || rejectionLabels[reason])}
              >
                确认拒绝并回写原因
              </button>
            </div>
          </section>
        )}
      </div>
    </StandaloneShell>
  );
}

function FamilyConfirmation() {
  const { data, selectAsFamily, rejectAsFamily } = useStore();
  const accepted = data.proposals.filter(
    (proposal) =>
      proposal.caseId === data.activeCase.id &&
      (proposal.status === "provider-accepted" || proposal.status === "family-selected"),
  );
  const [selectedId, setSelectedId] = useState(accepted[0]?.providerId ?? "");
  const effectiveSelectedId = accepted.some((item) => item.providerId === selectedId)
    ? selectedId
    : accepted[0]?.providerId ?? "";
  const selectedProposal = accepted.find(
    (item) => item.providerId === effectiveSelectedId,
  );
  const [slot, setSlot] = useState(
    selectedProposal?.providerAvailableSlots?.[0] ?? "",
  );
  const effectiveSlot = selectedProposal?.providerAvailableSlots?.includes(slot)
    ? slot
    : selectedProposal?.providerAvailableSlots?.[0] ?? "";
  const [familyRejecting, setFamilyRejecting] = useState(false);
  const [familyReason, setFamilyReason] = useState<RejectionCode>("service-scope");
  const [familyNote, setFamilyNote] = useState("");

  if (data.activeCase.status === "interview-confirmed") {
    const provider = data.providers.find(
      (item) => item.id === data.activeCase.selectedProviderId,
    );
    return (
      <StandaloneShell>
        <ResultState
          success
          title="双方已确认有效面试"
          text={
            "已与" + (provider?.displayName ?? "候选人") +
            "确认面试时间：" + data.activeCase.interviewAt +
            "。完整结果已写入案件时间线。"
          }
        />
      </StandaloneShell>
    );
  }

  if (accepted.length === 0) {
    return (
      <StandaloneShell>
        <EmptyState
          icon={<Clock3 />}
          title="还没有已确认候选人"
          text="只有服务者先确认档期和接单意愿后，家庭才会看到候选资料。"
          action={<button className="primary-button" onClick={() => goTo("/workspace")}>返回工作台</button>}
        />
      </StandaloneShell>
    );
  }

  return (
    <StandaloneShell wide>
      <div className="family-confirm">
        <div className="standalone-heading">
          <span>家庭确认 · 最后一步</span>
          <h1>这些候选人已经确认愿意面试</h1>
          <p>比较证据与差异，选择一名候选人和面试时间。最终录用仍由双方决定。</p>
        </div>
        <div className="family-choice-grid">
          <div className="accepted-list">
            {accepted.map((proposal) => {
              const provider = data.providers.find((item) => item.id === proposal.providerId);
              if (!provider) return null;
              return (
                <button
                  className={effectiveSelectedId === provider.id ? "accepted-choice active" : "accepted-choice"}
                  key={provider.id}
                  onClick={() => {
                    setSelectedId(provider.id);
                    setSlot(proposal.providerAvailableSlots?.[0] ?? "");
                    setFamilyRejecting(false);
                  }}
                >
                  <span className="avatar" style={{ background: provider.portraitTone }}>
                    {provider.displayName.slice(0, 1)}
                  </span>
                  <span>
                    <strong>{provider.displayName}阿姨</strong>
                    <small>
                      {provider.yearsExperience}年经验 · {provider.monthlyPrice}元/月 ·
                      已确认{proposal.providerAvailableSlots?.length ?? 0}个时段
                    </small>
                  </span>
                  {effectiveSelectedId === provider.id && <CheckCircle2 />}
                </button>
              );
            })}
          </div>
          {selectedProposal && (
            <section className="family-decision">
              <h2>选择面试时间</h2>
              <p className="section-hint">以下时间均已由该服务者确认可参加。</p>
              <div className="slot-list">
                {(selectedProposal.providerAvailableSlots ?? []).map((item) => (
                  <button
                    className={effectiveSlot === item ? "active" : ""}
                    key={item}
                    onClick={() => setSlot(item)}
                  >
                    <CalendarCheck2 />{item}
                  </button>
                ))}
              </div>
              <div className="decision-safety">
                <ShieldCheck />
                <p><strong>面试前仍需确认</strong>职责边界、作息、沟通方式和紧急情况处理。</p>
              </div>
              <div className="family-actions">
                <button
                  className="primary-button full"
                  disabled={!effectiveSelectedId || !effectiveSlot}
                  onClick={() => selectAsFamily(effectiveSelectedId, effectiveSlot)}
                >
                  <Check />确认候选人与面试时间
                </button>
                <button
                  className="outline-button danger full"
                  onClick={() => setFamilyRejecting((current) => !current)}
                >
                  <X />暂不选择这位候选
                </button>
              </div>
              {familyRejecting && (
                <section className="reject-panel family-reject-panel">
                  <h2>记录家庭的主要原因</h2>
                  <div className="reason-options">
                    {(Object.keys(familyRejectionLabels) as RejectionCode[]).map((code) => (
                      <button
                        className={familyReason === code ? "active" : ""}
                        key={code}
                        onClick={() => setFamilyReason(code)}
                      >
                        {familyRejectionLabels[code]}
                      </button>
                    ))}
                  </div>
                  <label>
                    <span>补充说明（可选）</span>
                    <textarea
                      rows={3}
                      value={familyNote}
                      onChange={(event) => setFamilyNote(event.target.value)}
                      placeholder="例如：希望先补充确认夜间照护边界"
                    />
                  </label>
                  <div className="reject-actions">
                    <button className="text-button" onClick={() => setFamilyRejecting(false)}>
                      返回
                    </button>
                    <button
                      className="danger-button"
                      onClick={() => {
                        rejectAsFamily(
                          effectiveSelectedId,
                          familyReason,
                          familyNote || familyRejectionLabels[familyReason],
                        );
                        goTo("/workspace");
                      }}
                    >
                      确认拒绝并回写原因
                    </button>
                  </div>
                </section>
              )}
            </section>
          )}
        </div>
      </div>
    </StandaloneShell>
  );
}

function TimelineView() {
  const { data } = useStore();
  const profile = data.activeCase.profile;
  const funnel = profile
    ? buildSupplyFunnel(data.providers, profile, data.activeCase.excludedProviderIds)
    : [];
  const rejected = data.events.filter(
    (item) =>
      item.caseId === data.activeCase.id &&
      (item.type === "provider-rejected" || item.type === "family-rejected"),
  );
  return (
    <section>
      <PageHeading
        eyebrow="复盘侧 · 每次选择留下证据"
        title="从一次撮合，变成可学习的业务事件"
        description="需求版本、条件调整、双方决定和失败原因全部留痕，为下一次匹配与供给运营提供依据。"
      />
      <div className="timeline-layout">
        <section className="work-panel event-panel">
          <div className="panel-header">
            <div>
              <span className="panel-index">日志</span>
              <h2>案件时间线</h2>
            </div>
            <span className="status-chip">{data.events.length}个事件</span>
          </div>
          <div className="event-list">
            {data.events.map((item) => (
              <article key={item.id}>
                <span className="event-dot" />
                <div>
                  <small>{item.actor} · {new Date(item.occurredAt).toLocaleString("zh-CN", {
                    month: "numeric",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}</small>
                  <strong>{item.title}</strong>
                  <p>{item.detail}</p>
                </div>
              </article>
            ))}
          </div>
        </section>
        <aside className="insight-column">
          <section className="work-panel outcome-panel">
            <span className="panel-index">当前结果</span>
            {data.activeCase.status === "interview-confirmed" ? (
              <>
                <CheckCircle2 className="outcome-icon success" />
                <h2>双方确认面试</h2>
                <p>{data.activeCase.interviewAt}</p>
                <span className="outcome-badge">闭环完成</span>
              </>
            ) : (
              <>
                <Clock3 className="outcome-icon" />
                <h2>{statusLabels[data.activeCase.status]}</h2>
                <p>系统仍保留全部上下文，可以继续推进或重配。</p>
              </>
            )}
          </section>
          <section className="work-panel gap-panel">
            <span className="panel-index">供需缺口</span>
            <h2>本单释放的运营信号</h2>
            <div className="gap-stat">
              <span>过期或未确认档期</span>
              <strong>{funnel.find((item) => item.id === "fresh")?.dropped ?? 0}</strong>
            </div>
            <div className="gap-stat">
              <span>服务者明确拒绝</span>
              <strong>{rejected.length}</strong>
            </div>
            <div className="gap-stat">
              <span>已确认条件调整</span>
              <strong>{data.activeCase.appliedRelaxations.length}</strong>
            </div>
            <p className="gap-advice">
              这些信号可进一步汇总为召回、培训和招募任务；当前仅展示单笔需求的可验证结果。
            </p>
          </section>
        </aside>
      </div>
    </section>
  );
}

function EmptyState({
  icon,
  title,
  text,
  action,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div>{icon}</div>
      <h2>{title}</h2>
      <p>{text}</p>
      {action}
    </div>
  );
}

function StandaloneShell({
  children,
  wide = false,
}: {
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="standalone-shell">
      <button className="back-button" onClick={() => goTo("/workspace")}>
        <ChevronLeft />返回顾问工作台
      </button>
      <main className={wide ? "standalone-main wide" : "standalone-main"}>
        {children}
      </main>
      <footer>演示数据 · 不代表真实服务者或企业业务结果</footer>
    </div>
  );
}

function ResultState({
  success,
  title,
  text,
}: {
  success: boolean;
  title: string;
  text: string;
}) {
  return (
    <div className="result-state">
      <div className={success ? "result-icon success" : "result-icon"}>
        {success ? <CheckCircle2 /> : <ClipboardCheck />}
      </div>
      <span>状态已写回</span>
      <h1>{title}</h1>
      <p>{text}</p>
      <button className="primary-button" onClick={() => goTo("/workspace")}>
        返回顾问工作台<ArrowRight />
      </button>
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <AppRouter />
    </StoreProvider>
  );
}
