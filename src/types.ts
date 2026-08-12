export type SkillId =
  | "infant-care"
  | "twin-care"
  | "solid-food"
  | "early-education"
  | "sleep-routine"
  | "household-cooking";

export type ServiceMode = "live-in" | "daytime";
export type LeadGrade = "A" | "B" | "C" | "D" | "E";
export type LeadRoute = "advance" | "clarify" | "human-review" | "nurture" | "reject";
export type AiExecutionMode = "feishu-aily" | "ai" | "local";
export type LeadStatus =
  | "new"
  | "qualified"
  | "needs-clarification"
  | "human-review"
  | "nurture"
  | "rejected"
  | "converted";

export interface LeadAssessment {
  grade: LeadGrade;
  confidence: number;
  authenticity: number;
  urgency: number;
  completeness: number;
  route: LeadRoute;
  reasons: string[];
  missingFields: string[];
  nextAction: string;
  policyVersion: string;
  mode: AiExecutionMode;
}

export interface Lead {
  id: string;
  source: "抖音" | "小红书" | "搜索投放" | "平台自然流" | "转介绍";
  contactPhone: string;
  phoneReachable: boolean;
  rawText: string;
  supplement?: string;
  duplicateOf?: string;
  receivedAt: string;
  status: LeadStatus;
  assessment?: LeadAssessment;
}

export interface AgentStep {
  id: string;
  caseId: string;
  stage: "lead" | "demand" | "supply" | "outreach" | "rematch" | "outcome";
  owner: "AI" | "规则工具" | "人工";
  status: "completed" | "waiting" | "blocked";
  title: string;
  detail: string;
  evidence: string[];
  occurredAt: string;
}

export type CaseOutcomeStatus = "interview-passed" | "interview-rejected" | "onboarded";

export interface CaseOutcome {
  status: CaseOutcomeStatus;
  reason?: string;
  recordedAt: string;
}

export type CaseStatus =
  | "draft"
  | "requirements-confirmed"
  | "matching"
  | "awaiting-provider"
  | "awaiting-family"
  | "interview-confirmed";

export type EvidenceSource = "履约记录" | "家庭评价" | "培训考核";

export interface SkillEvidence {
  id: string;
  skillId: SkillId;
  label: string;
  sourceType: EvidenceSource;
  sourceText: string;
  occurredAt: string;
  verified: boolean;
}

export interface Provider {
  id: string;
  displayName: string;
  city: string;
  serviceDistricts: string[];
  serviceModes: ServiceMode[];
  monthlyPrice: number;
  availableInDays: number;
  availabilityConfirmedAt: string;
  willing: boolean;
  willingFamilyTypes: string[];
  acceptsPets: boolean;
  isVerified: boolean;
  certifications: string[];
  skills: SkillId[];
  evidence: SkillEvidence[];
  yearsExperience: number;
  completedLongTermOrders: number;
  stableLongTermOrders: number;
  bio: string;
  portraitTone: string;
}

export interface DemandProfile {
  city: string;
  district: string;
  serviceMode: ServiceMode;
  budgetMax: number;
  startWithinDays: number;
  childAgeMonths: number;
  requiredSkills: SkillId[];
  preferredSkills: SkillId[];
  petPresent: boolean;
  allowNearbyDistricts: boolean;
}

export interface DemandCase {
  id: string;
  leadId: string;
  rawText: string;
  profile: DemandProfile | null;
  parseMode: AiExecutionMode | null;
  status: CaseStatus;
  appliedRelaxations: string[];
  excludedProviderIds: string[];
  selectedProviderId?: string;
  interviewAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type ProposalStatus =
  | "sent"
  | "provider-accepted"
  | "provider-rejected"
  | "family-rejected"
  | "family-selected"
  | "superseded";

export interface Proposal {
  id: string;
  caseId: string;
  providerId: string;
  status: ProposalStatus;
  sentAt: string;
  respondedAt?: string;
  rejectionCode?: RejectionCode;
  rejectionNote?: string;
  offeredSlots: string[];
  providerAvailableSlots?: string[];
  selectedSlot?: string;
  familyRespondedAt?: string;
}

export type RejectionCode =
  | "schedule-conflict"
  | "budget-conflict"
  | "family-type"
  | "service-scope"
  | "other";

export interface CaseEvent {
  id: string;
  caseId: string;
  type:
    | "case-created"
    | "lead-assessed"
    | "lead-clarified"
    | "demand-parsed"
    | "requirements-confirmed"
    | "relaxation-applied"
    | "proposal-sent"
    | "provider-accepted"
    | "provider-rejected"
    | "family-rejected"
    | "family-selected"
    | "rematched"
    | "outcome-recorded"
    | "demo-reset";
  title: string;
  detail: string;
  actor: "AI" | "顾问" | "家庭" | "服务者" | "系统";
  occurredAt: string;
}

export interface FunnelStage {
  id: string;
  label: string;
  count: number;
  description: string;
  dropped: number;
}

export interface ScoreBreakdown {
  capability: number;
  preference: number;
  evidence: number;
  willingness: number;
  stability: number;
  riskPenalty: number;
  total: number;
}

export interface MatchCandidate {
  provider: Provider;
  score: ScoreBreakdown;
  label: string;
  reasons: string[];
  gap: string;
  evidence: SkillEvidence[];
}

export interface RelaxationOption {
  id: string;
  title: string;
  description: string;
  risk: string;
  addedCount: number;
  resultingCount: number;
  addedProviderIds: string[];
  patch: Partial<DemandProfile>;
}

export interface ParseResult {
  profile: DemandProfile;
  summary: string;
  clarifyingQuestions: string[];
  mode: AiExecutionMode;
}

export interface AppData {
  version: number;
  leads: Lead[];
  activeLeadId: string;
  providers: Provider[];
  activeCase: DemandCase;
  proposals: Proposal[];
  events: CaseEvent[];
  agentSteps: AgentStep[];
  outcome?: CaseOutcome;
}
