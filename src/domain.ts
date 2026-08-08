import { DEFAULT_PROFILE, SKILL_LABELS } from "./data";
import type {
  DemandProfile,
  FunnelStage,
  MatchCandidate,
  Provider,
  RelaxationOption,
  ScoreBreakdown,
  SkillId,
} from "./types";

const HOUR = 60 * 60 * 1000;

const NEARBY_DISTRICTS: Readonly<Record<string, readonly string[]>> = {
  "浦东新区": ["杨浦区"],
  "杨浦区": ["浦东新区", "宝山区"],
  "宝山区": ["杨浦区"],
  "徐汇区": ["闵行区"],
  "闵行区": ["徐汇区", "松江区"],
  "松江区": ["闵行区"],
};

export const hoursSince = (iso: string, now = Date.now()) => {
  const confirmedAt = Date.parse(iso);
  if (!Number.isFinite(confirmedAt) || confirmedAt > now) {
    return Number.POSITIVE_INFINITY;
  }
  return (now - confirmedAt) / HOUR;
};

export const isAvailabilityFresh = (provider: Provider, now = Date.now()) =>
  hoursSince(provider.availabilityConfirmedAt, now) <= 72;

const hasRequiredEvidence = (provider: Provider, profile: DemandProfile) =>
  profile.requiredSkills.every((skillId) =>
    provider.evidence.some((item) => item.skillId === skillId && item.verified),
  );

const fitsIdentityAndMode = (provider: Provider, profile: DemandProfile) =>
  provider.city === profile.city &&
  provider.isVerified &&
  provider.serviceModes.includes(profile.serviceMode);

const servesRequestedOrNearbyDistrict = (
  provider: Provider,
  profile: DemandProfile,
) => {
  if (provider.serviceDistricts.includes(profile.district)) return true;
  if (!profile.allowNearbyDistricts) return false;
  const nearby = NEARBY_DISTRICTS[profile.district] ?? [];
  return provider.serviceDistricts.some((district) => nearby.includes(district));
};

const fitsLocationAndHousehold = (provider: Provider, profile: DemandProfile) =>
  servesRequestedOrNearbyDistrict(provider, profile) &&
  (!profile.petPresent || provider.acceptsPets);

const fitsWillingFamilyType = (provider: Provider, profile: DemandProfile) =>
  !profile.requiredSkills.includes("twin-care") ||
  provider.willingFamilyTypes.includes("双胞胎家庭");

const fitsWillingness = (provider: Provider, profile: DemandProfile) =>
  provider.willing && fitsWillingFamilyType(provider, profile);

const fitsRequiredSkills = (provider: Provider, profile: DemandProfile) =>
  profile.requiredSkills.every((skillId) => provider.skills.includes(skillId));

const fitsCurrentTerms = (provider: Provider, profile: DemandProfile) =>
  provider.monthlyPrice <= profile.budgetMax &&
  provider.availableInDays <= profile.startWithinDays;

export const getEffectiveProviders = (
  providers: Provider[],
  profile: DemandProfile,
  excludedProviderIds: string[] = [],
) =>
  providers.filter(
    (provider) =>
      !excludedProviderIds.includes(provider.id) &&
      fitsIdentityAndMode(provider, profile) &&
      isAvailabilityFresh(provider) &&
      fitsWillingness(provider, profile) &&
      fitsLocationAndHousehold(provider, profile) &&
      fitsRequiredSkills(provider, profile) &&
      fitsCurrentTerms(provider, profile) &&
      hasRequiredEvidence(provider, profile),
  );

export const buildSupplyFunnel = (
  providers: Provider[],
  profile: DemandProfile,
  excludedProviderIds: string[] = [],
): FunnelStage[] => {
  const total = providers.filter(
    (provider) => provider.city === profile.city && !excludedProviderIds.includes(provider.id),
  );
  const verified = total.filter((provider) => fitsIdentityAndMode(provider, profile));
  const fresh = verified.filter((provider) => isAvailabilityFresh(provider));
  const willing = fresh.filter((provider) => fitsWillingness(provider, profile));
  const hard = willing.filter(
    (provider) =>
      fitsLocationAndHousehold(provider, profile) &&
      fitsRequiredSkills(provider, profile),
  );
  const terms = hard.filter((provider) => fitsCurrentTerms(provider, profile));
  const evidence = terms.filter((provider) => hasRequiredEvidence(provider, profile));

  const rows = [
    ["pool", "人才库", total, "当前城市的育儿嫂模拟档案"],
    ["verified", "资质与服务方式", verified, "实名认证、资质和住家方式通过"],
    ["fresh", "档期仍有效", fresh, "档期在72小时内确认"],
    ["willing", "明确愿意接单", willing, "当前接单且接受该家庭类型"],
    ["hard", "家庭与能力硬条件", hard, "区域、宠物和必要能力通过"],
    ["terms", "预算与到岗时间", terms, "满足本单当前交易条件"],
    ["evidence", "能力证据完整", evidence, "必要能力均有可追溯证据"],
  ] as const;

  return rows.map(([id, label, items, description], index) => ({
    id,
    label,
    count: items.length,
    description,
    dropped: index === 0 ? 0 : rows[index - 1][2].length - items.length,
  }));
};

const evidenceCoverage = (provider: Provider, profile: DemandProfile) => {
  const relevant = [...new Set([...profile.requiredSkills, ...profile.preferredSkills])];
  const verifiedCount = relevant.filter((skillId) =>
    provider.evidence.some((item) => item.skillId === skillId && item.verified),
  ).length;
  return relevant.length === 0 ? 1 : verifiedCount / relevant.length;
};

export const scoreProvider = (
  provider: Provider,
  profile: DemandProfile,
): ScoreBreakdown => {
  const preferredMatches = profile.preferredSkills.filter((skill) =>
    provider.skills.includes(skill),
  ).length;
  const preferredRatio = profile.preferredSkills.length
    ? preferredMatches / profile.preferredSkills.length
    : 1;
  const capability = Math.round(25 + preferredRatio * 10);
  const preference =
    (provider.serviceDistricts.includes(profile.district) ? 8 : 3) +
    (provider.monthlyPrice <= profile.budgetMax * 0.92 ? 6 : 3) +
    (provider.availableInDays <= profile.startWithinDays * 0.8 ? 6 : 3);
  const evidence = Math.round(evidenceCoverage(provider, profile) * 20);
  const willingness = provider.willing && isAvailabilityFresh(provider) ? 15 : 0;
  const stability = provider.completedLongTermOrders
    ? Math.round(
      Math.min(1, provider.stableLongTermOrders / provider.completedLongTermOrders) * 10,
    )
    : 0;
  const riskPenalty =
    (hoursSince(provider.availabilityConfirmedAt) > 48 ? 2 : 0) +
    (provider.monthlyPrice > profile.budgetMax * 0.98 ? 1 : 0);
  const total = Math.max(
    0,
    Math.min(100, capability + preference + evidence + willingness + stability - riskPenalty),
  );

  return {
    capability,
    preference,
    evidence,
    willingness,
    stability,
    riskPenalty,
    total,
  };
};

const candidateReasons = (provider: Provider, profile: DemandProfile) => {
  const reasons: string[] = [];
  const requiredEvidence = provider.evidence.find(
    (item) => profile.requiredSkills.includes(item.skillId) && item.verified,
  );
  if (requiredEvidence) {
    reasons.push(requiredEvidence.sourceText);
  }
  reasons.push(
    provider.availableInDays === 0
      ? "可立即到岗，档期已确认"
      : provider.availableInDays + "天内可到岗，档期已确认",
  );
  reasons.push(
    "报价" + provider.monthlyPrice + "元/月，在当前预算内",
  );
  return reasons;
};

const candidateGap = (provider: Provider, profile: DemandProfile) => {
  const missingPreferred = profile.preferredSkills.find(
    (skillId) => !provider.skills.includes(skillId),
  );
  if (missingPreferred) {
    return "缺少“" + SKILL_LABELS[missingPreferred] + "”的有效记录";
  }
  if (provider.availableInDays > 7) {
    return "到岗需要等待" + provider.availableInDays + "天";
  }
  return "未发现已知硬冲突，仍需面试确认相处方式";
};

export const rankCandidates = (
  providers: Provider[],
  profile: DemandProfile,
  excludedProviderIds: string[] = [],
): MatchCandidate[] => {
  const effective = getEffectiveProviders(providers, profile, excludedProviderIds);
  const scored = effective
    .map((provider) => ({
      provider,
      score: scoreProvider(provider, profile),
      reasons: candidateReasons(provider, profile),
      gap: candidateGap(provider, profile),
      evidence: provider.evidence.filter((item) =>
        [...profile.requiredSkills, ...profile.preferredSkills].includes(item.skillId),
      ),
    }))
    .sort((a, b) => b.score.total - a.score.total);

  if (scored.length === 0) return [];

  const strongestId = [...scored].sort(
    (a, b) => b.evidence.filter((item) => item.verified).length -
      a.evidence.filter((item) => item.verified).length,
  )[0].provider.id;
  const fastestId = [...scored].sort(
    (a, b) => a.provider.availableInDays - b.provider.availableInDays,
  )[0].provider.id;
  const budgetId = [...scored].sort(
    (a, b) => a.provider.monthlyPrice - b.provider.monthlyPrice,
  )[0].provider.id;

  const used = new Set<string>();
  return scored.map((item) => {
    let label = "综合适配";
    if (item.provider.id === strongestId && !used.has("证据最强")) {
      label = "证据最强";
    } else if (item.provider.id === fastestId && !used.has("最快到岗")) {
      label = "最快到岗";
    } else if (item.provider.id === budgetId && !used.has("预算友好")) {
      label = "预算友好";
    }
    used.add(label);
    return { ...item, label };
  });
};

const withPatch = (profile: DemandProfile, patch: Partial<DemandProfile>) => ({
  ...profile,
  ...patch,
});

export const computeRelaxations = (
  providers: Provider[],
  profile: DemandProfile,
  excludedProviderIds: string[] = [],
): RelaxationOption[] => {
  const current = getEffectiveProviders(providers, profile, excludedProviderIds);
  const options: Array<Omit<RelaxationOption, "addedCount" | "resultingCount" | "addedProviderIds">> = [
    {
      id: "start-window",
      title: "到岗时间调整为14天",
      description: "保留双胞胎照护、住家和预算要求，仅增加等待时间。",
      risk: "需要家庭提前安排短期过渡照护。",
      patch: { startWithinDays: Math.max(14, profile.startWithinDays) },
    },
    {
      id: "budget-plus-1000",
      title: "月预算增加1000元",
      description: "保留到岗时间与能力要求，扩大高经验服务者范围。",
      risk: "月度服务成本提高，需要再次确认预算。",
      patch: { budgetMax: profile.budgetMax + 1000 },
    },
    {
      id: "nearby-districts",
      title: "接受邻近区域服务者",
      description: "不改变服务地点，仅允许常驻邻区的服务者参与确认。",
      risk: "通勤和临时到场稳定性需要面试确认。",
      patch: { allowNearbyDistricts: true },
    },
  ];

  const currentIds = new Set(current.map((item) => item.id));
  return options
    .filter((option) => {
      if (option.id === "start-window" && profile.startWithinDays >= 14) return false;
      if (option.id === "nearby-districts" && profile.allowNearbyDistricts) return false;
      return true;
    })
    .map((option) => {
      const resulting = getEffectiveProviders(
        providers,
        withPatch(profile, option.patch),
        excludedProviderIds,
      );
      const addedProviderIds = resulting
        .filter((provider) => !currentIds.has(provider.id))
        .map((provider) => provider.id);
      return {
        ...option,
        addedCount: addedProviderIds.length,
        resultingCount: resulting.length,
        addedProviderIds,
      };
    })
    .filter((option) => option.addedCount > 0)
    .sort((a, b) => b.addedCount - a.addedCount);
};

export const parseDemandLocally = (text: string): DemandProfile => {
  const districtMap: Array<[RegExp, string]> = [
    [/浦东/, "浦东新区"],
    [/徐汇/, "徐汇区"],
    [/闵行/, "闵行区"],
    [/杨浦/, "杨浦区"],
    [/宝山/, "宝山区"],
    [/松江/, "松江区"],
  ];
  const district =
    districtMap.find(([pattern]) => pattern.test(text))?.[1] ?? DEFAULT_PROFILE.district;
  const budgetMatch = text.match(/预算[^\d]{0,6}(\d{4,5})/) ?? text.match(/(\d{4,5})元以内/);
  const ageMatch = text.match(/(\d{1,2})\s*个月/);
  const startWithinDays = /两周|14天/.test(text)
    ? 14
    : /下周|一周|7天/.test(text)
      ? 7
      : DEFAULT_PROFILE.startWithinDays;
  const childAgeMonths = ageMatch ? Number(ageMatch[1]) : DEFAULT_PROFILE.childAgeMonths;
  const requiredSkills: SkillId[] = [];
  if (childAgeMonths <= 12 || /0.?1岁|婴儿|宝宝/.test(text)) {
    requiredSkills.push("infant-care");
  }
  if (/双胞胎|双胎/.test(text)) requiredSkills.push("twin-care");
  const preferredSkills: SkillId[] = [];
  if (/辅食/.test(text)) preferredSkills.push("solid-food");
  if (/早教|互动/.test(text)) preferredSkills.push("early-education");
  if (/睡眠|作息/.test(text)) preferredSkills.push("sleep-routine");

  return {
    city: "上海",
    district,
    serviceMode: /不住家|白班/.test(text) ? "daytime" : "live-in",
    budgetMax: budgetMatch ? Number(budgetMatch[1]) : DEFAULT_PROFILE.budgetMax,
    startWithinDays,
    childAgeMonths,
    requiredSkills: requiredSkills.length ? requiredSkills : DEFAULT_PROFILE.requiredSkills,
    preferredSkills,
    petPresent: /猫|狗|宠物/.test(text),
    allowNearbyDistricts: false,
  };
};

export const describeProfile = (profile: DemandProfile) => {
  const required = profile.requiredSkills.map((item) => SKILL_LABELS[item]).join("、");
  return (
    profile.district +
    " · " +
    (profile.serviceMode === "live-in" ? "住家" : "白班") +
    " · " +
    profile.startWithinDays +
    "天内到岗 · 预算" +
    profile.budgetMax +
    "元 · 必须能力：" +
    required
  );
};

export const formatRelativeTime = (iso: string) => {
  const hours = Math.round(hoursSince(iso));
  if (!Number.isFinite(hours)) return "档期时间异常";
  if (hours < 1) return "刚刚确认";
  if (hours < 24) return hours + "小时前确认";
  return Math.round(hours / 24) + "天前确认";
};
