import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BrainCircuit,
  Bot,
  CalendarCheck2,
  Check,
  CheckCircle2,
  ChevronLeft,
  ClipboardCheck,
  Clock3,
  Database,
  Download,
  ExternalLink,
  FileCheck2,
  History,
  ListFilter,
  MessageSquareText,
  PhoneCall,
  RefreshCcw,
  RotateCcw,
  SearchCheck,
  Send,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Workflow,
  X,
  XCircle,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  executionModeLabel,
  getAiStatus,
  parseDemand,
  qualifyLead,
  type AiStatus,
} from "./ai";
import { DEFAULT_DEMAND_TEXT, SKILL_LABELS } from "./data";
import {
  buildSupplyFunnel,
  computeRelaxations,
  describeProfile,
  formatRelativeTime,
  rankCandidates,
} from "./domain";
import { StoreProvider, useStore } from "./store";
import {
  buildLeadReviewCsv,
  buildMatchFeedbackCsv,
  downloadCsv,
} from "./feishu-export";
import { maskPhone } from "./triage";
import type {
  AppData,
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

type WorkspaceSection = "lead" | "intake" | "matching" | "confirmations" | "timeline";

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

const outcomeStatusLabels = {
  "interview-passed": "面试通过",
  "interview-rejected": "面试未通过",
  onboarded: "已确认上户",
} as const;

const FEISHU_OPERATIONS_URL =
  "https://larkcommunity.feishu.cn/base/SXDSb6VhSar0lZsm2zWcX1LenZg?table=blkRhPHNJxdosR41";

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
          <strong>天鹅智配 Agent</strong>
          <span>从原始线索到有效面试</span>
        </div>
      </div>
      <div className="header-actions">
        <span className="data-label"><Database />模拟数据</span>
        <a
          className="ai-label connected"
          href={FEISHU_OPERATIONS_URL}
          target="_blank"
          rel="noreferrer"
          title="打开由飞书多维表格 AI 生成的运营闭环"
        >
          <BrainCircuit />
          飞书多维表格 AI 已落地
          <ExternalLink />
        </a>
        {aiStatus.feishuAilyConfigured && (
          <span className="mode-tag verified">Aily 增强已配置</span>
        )}
        <button className="icon-text-button" onClick={onReset} title="重置全部演示数据">
          <RotateCcw />重置演示
        </button>
      </div>
    </header>
  );
}

const stepIndex = (data: AppData) => {
  const lead = data.leads.find((item) => item.id === data.activeLeadId);
  if (!lead?.assessment || lead.status !== "converted") return 0;
  if (!data.activeCase.profile || data.activeCase.status === "draft") return 1;
  if (data.activeCase.status === "requirements-confirmed" || data.activeCase.status === "matching") return 2;
  if (data.activeCase.status === "awaiting-provider" || data.activeCase.status === "awaiting-family") return 3;
  return data.outcome ? 5 : 4;
};

function FlowStrip({ data }: { data: AppData }) {
  const current = stepIndex(data);
  const steps = [
    ["线索分诊", PhoneCall],
    ["需求澄清", MessageSquareText],
    ["有效供给", ListFilter],
    ["双向确认", UserCheck],
    ["结果回写", CalendarCheck2],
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
  const activeLead = data.leads.find((item) => item.id === data.activeLeadId);
  const [section, setSection] = useState<WorkspaceSection>(
    activeLead?.status === "converted"
      ? data.activeCase.status === "draft" ? "intake" : "matching"
      : "lead",
  );
  const [aiStatus, setAiStatus] = useState<AiStatus>({
    configured: false,
    model: null,
    provider: "local",
    feishuAilyConfigured: false,
    genericLlmConfigured: false,
    leadQualificationProvider: "local",
    demandParsingProvider: "local",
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
    { id: "lead" as const, label: "线索分诊", icon: PhoneCall },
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
          setSection("lead");
        }}
      />
      <div className="workspace-shell">
        <aside className="workspace-sidebar">
          <section className="case-summary">
            <span className="case-kicker">当前业务线索</span>
            <strong>{activeLead?.source ?? "未知渠道"} · 育儿型住家保姆</strong>
            <span className="case-id">{data.activeCase.id.toUpperCase()}</span>
            <span className="status-chip">
              {data.outcome
                ? outcomeStatusLabels[data.outcome.status]
                : activeLead?.assessment
                ? activeLead.assessment.grade + "级 · " + statusLabels[data.activeCase.status]
                : "等待AI分诊"}
            </span>
          </section>
          <nav aria-label="工作台导航">
            {nav.map(({ id, label, icon: Icon }) => {
              const converted = activeLead?.status === "converted";
              const confirmationReady = data.activeCase.status === "awaiting-provider" ||
                data.activeCase.status === "awaiting-family" ||
                data.activeCase.status === "interview-confirmed";
              const locked = id === "lead"
                ? false
                : id === "matching"
                  ? !converted || data.activeCase.status === "draft"
                  : id === "confirmations"
                    ? !confirmationReady
                    : !converted;
              const lockedTitle = id === "matching" && converted
                ? "先由家庭确认需求边界"
                : id === "confirmations" && converted
                  ? "先生成并发送合规候选"
                  : "先完成线索分诊";
              return (
                <button
                  className={section === id ? "active" : ""}
                  key={id}
                  disabled={locked}
                  title={locked ? lockedTitle : undefined}
                  onClick={() => setSection(id)}
                >
                  <Icon />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
          <div className="sidebar-principle">
            <ShieldCheck />
            <div>
              <strong>决策边界</strong>
              <span>AI负责推进全链路，规则守住红线，人工只处理例外与真实意愿。</span>
            </div>
          </div>
        </aside>
        <main className="workspace-main">
          <FlowStrip data={data} />
          {section === "lead" && (
            <LeadTriage
              aiStatus={aiStatus}
              onConverted={() => setSection("intake")}
            />
          )}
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

const GOLDEN_LEAD_SUPPLEMENT =
  "预算9000元以内，下周到岗，需要双胞胎和0到1岁照护经验，会做辅食，最好懂早教。";
const HUMAN_REVIEW_SUPPLEMENT =
  "服务城市上海，照护10个月宝宝，预算8500元，下周到岗，需要住家育儿嫂。";

const initialLeadSupplement = (leadId: string) => {
  if (leadId === "lead-douyin-golden") return GOLDEN_LEAD_SUPPLEMENT;
  if (leadId === "lead-xhs-c") return HUMAN_REVIEW_SUPPLEMENT;
  return "";
};

const leadRouteLabels = {
  advance: "自动推进",
  clarify: "AI继续澄清",
  "human-review": "转人工复核",
  nurture: "进入培育",
  reject: "停止匹配",
} as const;

function LeadTriage({
  aiStatus,
  onConverted,
}: {
  aiStatus: AiStatus;
  onConverted: () => void;
}) {
  const { data, selectLead, assessLead, convertLeadToDemand } = useStore();
  const lead = data.leads.find((item) => item.id === data.activeLeadId);
  const [loading, setLoading] = useState(false);
  const [supplement, setSupplement] = useState(initialLeadSupplement(data.activeLeadId));
  const requestGeneration = useRef(0);

  useEffect(() => {
    requestGeneration.current += 1;
    setLoading(false);
    setSupplement(initialLeadSupplement(data.activeLeadId));
  }, [data.activeLeadId, data.activeCase.createdAt]);

  if (!lead) return null;
  const result = lead.assessment;

  const runAssessment = async () => {
    const generation = ++requestGeneration.current;
    const leadId = lead.id;
    const caseCreatedAt = data.activeCase.createdAt;
    setLoading(true);
    const assessment = await qualifyLead(lead);
    if (generation !== requestGeneration.current) return;
    assessLead(leadId, caseCreatedAt, assessment);
    setLoading(false);
  };

  const continueToDemand = async () => {
    const generation = ++requestGeneration.current;
    const leadId = lead.id;
    const caseCreatedAt = data.activeCase.createdAt;
    setLoading(true);
    const enrichedLead = { ...lead, supplement: supplement.trim() || undefined };
    const nextAssessment = result?.route === "advance" && !supplement.trim()
      ? result
      : await qualifyLead(enrichedLead);
    if (generation !== requestGeneration.current) return;
    if (nextAssessment !== result) assessLead(leadId, caseCreatedAt, nextAssessment);
    if (nextAssessment.route !== "advance") {
      setLoading(false);
      return;
    }
    const combinedText = [lead.rawText, supplement.trim()].filter(Boolean).join(" ");
    const demandResult = await parseDemand(combinedText);
    if (generation !== requestGeneration.current) return;
    convertLeadToDemand(
      leadId,
      caseCreatedAt,
      supplement.trim(),
      nextAssessment,
      demandResult,
    );
    setLoading(false);
    onConverted();
  };

  return (
    <section>
      <PageHeading
        eyebrow="需求入口 · AI第一道闸门"
        title="先判断这条线索值不值得占用稀缺供给"
        description="AI核验真实性、紧急度和完整度；无效线索停止流转，信息不足只追问关键缺口。A-E为可替换演示策略，待企业标签校准。"
        action={(
          <span className={aiStatus.leadQualificationProvider !== "local" ? "mode-tag ai" : "mode-tag"}>
            <BrainCircuit />
            {executionModeLabel(aiStatus.leadQualificationProvider)}
          </span>
        )}
      />

      <div className="lead-sample-strip" aria-label="演示线索">
        {data.leads.map((item) => (
          <button
            key={item.id}
            className={item.id === lead.id ? "active" : ""}
            aria-pressed={item.id === lead.id}
            disabled={loading}
            onClick={() => selectLead(item.id)}
          >
            <span>{item.source}</span>
            <strong>{item.assessment?.grade ?? "待评估"}</strong>
          </button>
        ))}
      </div>

      <div className="lead-layout">
        <section className="work-panel lead-source-panel">
          <div className="panel-header">
            <div>
              <span className="panel-index">入口</span>
              <h2>原始渠道线索</h2>
            </div>
            <span className="data-label"><Database />模拟数据</span>
          </div>
          <dl className="lead-facts">
            <div><dt>来源</dt><dd>{lead.source}</dd></div>
            <div><dt>联系方式</dt><dd>{maskPhone(lead.contactPhone)}</dd></div>
            <div><dt>可触达</dt><dd>{lead.phoneReachable ? "规则校验通过" : "无法触达"}</dd></div>
          </dl>
          <div className="lead-raw-text">
            <span>用户原始留言</span>
            <p>{lead.rawText}</p>
          </div>
          {!result && (
            <button className="primary-button full" disabled={loading} onClick={runAssessment}>
              {loading ? <RefreshCcw className="spin" /> : <Bot />}
              {loading ? "正在评估线索" : "让AI评估并决定下一步"}
            </button>
          )}
          {(result?.route === "clarify" || result?.route === "human-review") && (
            <label className="lead-supplement">
              <span>
                {result.route === "human-review"
                  ? "人工核实后补充关键上下文"
                  : "补充AI所需的关键字段"}
              </span>
              <textarea
                rows={5}
                value={supplement}
                onChange={(event) => setSupplement(event.target.value)}
              />
            </label>
          )}
          {result && (
            result.route === "clarify" ||
            result.route === "human-review" ||
            result.route === "advance"
          ) && (
            <button
              className="primary-button full"
              disabled={loading || (result.route !== "advance" && supplement.trim().length < 8)}
              onClick={continueToDemand}
            >
              {loading ? <RefreshCcw className="spin" /> : <Workflow />}
              {loading
                ? "AI正在生成需求单"
                : result.route === "advance"
                  ? "AI生成需求单并继续"
                  : result.route === "human-review"
                    ? "人工补充后交给AI复核"
                    : "补齐信息，交给AI继续"}
            </button>
          )}
        </section>

        <section className="work-panel lead-assessment-panel">
          <div className="panel-header">
            <div>
              <span className="panel-index">判断</span>
              <h2>AI线索分层</h2>
            </div>
            {result && <span className={"lead-grade grade-" + result.grade.toLowerCase()}>{result.grade}</span>}
          </div>
          {!result ? (
            <EmptyState
              icon={<SearchCheck />}
              title="等待AI分诊"
              text="系统会同时给出等级、置信度、业务依据和明确路由。"
            />
          ) : (
            <>
              <div className="assessment-route">
                <span>业务路由</span>
                <strong>{leadRouteLabels[result.route]}</strong>
                <p>{result.nextAction}</p>
              </div>
              <div className="assessment-scores">
                <AssessmentScore label="置信度" value={result.confidence} />
                <AssessmentScore label="真实性" value={result.authenticity} />
                <AssessmentScore label="紧急度" value={result.urgency} />
                <AssessmentScore label="完整度" value={result.completeness} />
              </div>
              <div className="assessment-reasons">
                <strong>判断依据</strong>
                {result.reasons.map((reason) => <p key={reason}><CheckCircle2 />{reason}</p>)}
              </div>
              {result.missingFields.length > 0 && (
                <div className="missing-fields">
                  <strong>仍缺少</strong>
                  <p>{result.missingFields.map((field) => <span key={field}>{field}</span>)}</p>
                </div>
              )}
              <small className="policy-note">
                {executionModeLabel(result.mode)}输出 · {result.policyVersion} · 待企业标准校准
              </small>
            </>
          )}
        </section>

        <aside className="work-panel agent-trace-panel">
          <div className="panel-header">
            <div>
              <span className="panel-index">轨迹</span>
              <h2>AI执行记录</h2>
            </div>
            <Workflow />
          </div>
          <AgentTrace limit={6} />
        </aside>
      </div>
    </section>
  );
}

function AssessmentScore({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <span>{label}</span>
      <strong>{Math.round(value * 100)}</strong>
      <i><b style={{ width: Math.round(value * 100) + "%" }} /></i>
    </div>
  );
}

function AgentTrace({ limit = 6 }: { limit?: number }) {
  const { data } = useStore();
  const steps = data.agentSteps.slice(-limit).reverse();
  if (steps.length === 0) {
    return <p className="trace-empty">运行线索分诊后，这里会记录AI、规则工具和人工闸门。</p>;
  }
  return (
    <div className="agent-trace-list">
      {steps.map((step) => (
        <article key={step.id} className={"trace-step " + step.status}>
          <span>{step.owner}</span>
          <div>
            <strong>{step.title}</strong>
            <p>{step.detail}</p>
            {step.evidence.length > 0 && <small>{step.evidence.join(" · ")}</small>}
          </div>
        </article>
      ))}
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
    const caseId = data.activeCase.id;
    const caseCreatedAt = data.activeCase.createdAt;
    setLoading(true);
    const result = await parseDemand(text);
    analyzeDemand(caseId, caseCreatedAt, text, result);
    setQuestions(result.clarifyingQuestions);
    setLoading(false);
  };

  return (
    <section>
      <PageHeading
        eyebrow="AI编排 · 第二步"
        title="把有效线索转成可执行的需求单"
        description="AI只追问影响匹配的关键缺口，再把自然语言转成可确认、可复算的业务字段。"
      />
      <div className="intake-layout">
        <section className="work-panel conversation-panel">
          <div className="panel-header">
            <div>
              <span className="panel-index">01</span>
              <h2>AI需求澄清</h2>
            </div>
            <span className={aiStatus.genericLlmConfigured ? "mode-tag ai" : "mode-tag"}>
              <Sparkles />
              {aiStatus.genericLlmConfigured ? aiStatus.model : "本地需求解析"}
            </span>
          </div>
          <div className="assistant-message">
            <div className="assistant-avatar"><Sparkles /></div>
            <p>线索已通过分诊。我会区分安全红线、硬约束、重要偏好和可协商条件，并说明仍需谁确认。</p>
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
            disabled={
              loading ||
              text.trim().length < 10 ||
              data.activeCase.status !== "draft"
            }
            title={
              data.activeCase.status !== "draft"
                ? "需求边界已确认；如需改动请重置演示，生产系统应创建新版本"
                : undefined
            }
            onClick={runAnalysis}
          >
            {loading ? <RefreshCcw className="spin" /> : <Sparkles />}
            {loading
              ? "正在生成需求画像"
              : data.activeCase.status !== "draft"
                ? "需求已确认并锁定"
                : profile
                  ? "重新分析需求"
                  : "生成需求画像"}
          </button>
          {questions.length > 0 && (
            <div className="question-list">
              <strong>AI识别的待确认点</strong>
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
              <span className="mode-tag verified"><CheckCircle2 />必要人工闸门</span>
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
                    : data.activeCase.parseMode === "feishu-aily"
                      ? "由飞书 Aily 技能提取，仍需家庭确认"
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
                <Check />{data.activeCase.status === "draft" ? "家庭确认边界，AI继续匹配" : "需求已确认"}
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
        eyebrow="AI编排 · 供给决策"
        title="不是给人才库排分，而是找到真实有效供给"
        description="AI调用规则工具定位供给断层并给出下一动作；所有人数实时重算，安全与能力红线不可绕过。"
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
                  <strong>AI下一步：发起服务者真实意愿确认</strong>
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
                  {activeProposals.length ? "已发送确认" : "AI向Top 3发起确认"}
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
        家庭批准并重算<ArrowRight />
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
  const canRematch = rejected.length > 0 && accepted.length === 0;

  return (
    <section>
      <PageHeading
        eyebrow="AI编排 · 双向意愿"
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
                    {canRematch
                      ? sent.length > 0
                        ? "系统将排除冲突，同时保留其余候选的待回复状态。"
                        : "系统将排除已知冲突并保留家庭需求。"
                      : "已有服务者确认意愿，先交给家庭决定。"}
                  </span>
                </div>
                <button
                  className="primary-button"
                  disabled={!canRematch}
                  onClick={() => {
                    rematch();
                    onShowMatching();
                  }}
                >
                  {sent.length > 0 ? "AI带原因重排候选" : "AI带原因自动重配"}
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
  const { data, recordOutcome } = useStore();
  const profile = data.activeCase.profile;
  const funnel = profile
    ? buildSupplyFunnel(data.providers, profile, data.activeCase.excludedProviderIds)
    : [];
  const rejected = data.events.filter(
    (item) =>
      item.caseId === data.activeCase.id &&
      (item.type === "provider-rejected" || item.type === "family-rejected"),
  );
  const aiCompleted = data.agentSteps.filter(
    (step) => step.owner === "AI" && step.status === "completed",
  ).length;
  const humanCompleted = data.agentSteps.filter(
    (step) => step.owner === "人工" && step.status === "completed",
  ).length;
  const ruleCompleted = data.agentSteps.filter(
    (step) => step.owner === "规则工具" && step.status === "completed",
  ).length;
  return (
    <section>
      <PageHeading
        eyebrow="执行复盘 · 端到端结果"
        title="AI做过什么、为何停下、结果如何都能追溯"
        description="线索分层、工具调用、人工闸门、双方决定和失败原因全部留痕，并可按飞书多维表格 AI 生成的数据契约导出运营闭环。"
        action={(
          <div className="handoff-actions">
            <a
              className="outline-button"
              href={FEISHU_OPERATIONS_URL}
              target="_blank"
              rel="noreferrer"
            >
              <ExternalLink />打开飞书运营台
            </a>
            <button
              className="outline-button"
              onClick={() => downloadCsv("天鹅智配-线索复核队列.csv", buildLeadReviewCsv(data))}
            >
              <Download />导出线索复核
            </button>
            <button
              className="outline-button"
              onClick={() => downloadCsv("天鹅智配-匹配反馈.csv", buildMatchFeedbackCsv(data))}
            >
              <Download />导出匹配反馈
            </button>
          </div>
        )}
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
          <section className="work-panel agent-metrics-panel">
            <span className="panel-index">自动化</span>
            <h2>本单执行指标</h2>
            <div className="agent-metric-grid">
              <div><span>AI自动步骤</span><strong>{aiCompleted}</strong></div>
              <div><span>规则工具调用</span><strong>{ruleCompleted}</strong></div>
              <div><span>人工确认</span><strong>{humanCompleted}</strong></div>
              <div><span>硬约束违规</span><strong>0</strong></div>
            </div>
            <small>仅统计本次本地演示流程，不代表企业真实提效结果。</small>
          </section>
          <section className="work-panel trace-summary-panel">
            <span className="panel-index">决策轨迹</span>
            <h2>最近执行步骤</h2>
            <AgentTrace limit={5} />
          </section>
          <section className="work-panel outcome-panel">
            <span className="panel-index">当前结果</span>
            {data.activeCase.status === "interview-confirmed" ? (
              <>
                <CheckCircle2 className="outcome-icon success" />
                <h2>{data.outcome ? outcomeStatusLabels[data.outcome.status] : "双方确认有效面试"}</h2>
                <p>{data.outcome?.reason || data.activeCase.interviewAt}</p>
                <span className="outcome-badge">
                  {data.outcome ? "结果已回写" : "等待结果回写"}
                </span>
                {!data.outcome && (
                  <div className="outcome-actions">
                    <span>模拟企业结果回写</span>
                    <button onClick={() => recordOutcome("interview-passed")}>面试通过</button>
                    <button onClick={() => recordOutcome("interview-rejected", "双方适配度未达成一致")}>未通过</button>
                    <button onClick={() => recordOutcome("onboarded")}>已上户</button>
                  </div>
                )}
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
        <ChevronLeft />返回AI工作台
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
        返回AI工作台<ArrowRight />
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
