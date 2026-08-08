export type SkillId =
  | "infant-care"
  | "twin-care"
  | "solid-food"
  | "early-education"
  | "sleep-routine"
  | "household-cooking";

export type ServiceMode = "live-in" | "daytime";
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
  rawText: string;
  profile: DemandProfile | null;
  parseMode: "ai" | "local" | null;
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
    | "demand-parsed"
    | "requirements-confirmed"
    | "relaxation-applied"
    | "proposal-sent"
    | "provider-accepted"
    | "provider-rejected"
    | "family-rejected"
    | "family-selected"
    | "rematched"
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
  mode: "ai" | "local";
}

export interface AppData {
  version: number;
  providers: Provider[];
  activeCase: DemandCase;
  proposals: Proposal[];
  events: CaseEvent[];
}
