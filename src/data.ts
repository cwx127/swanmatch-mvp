import type {
  AppData,
  DemandProfile,
  Lead,
  Provider,
  SkillEvidence,
  SkillId,
} from "./types";

export const DEFAULT_DEMAND_TEXT =
  "我家在上海浦东，想找一位住家育儿嫂照顾10个月双胞胎，需要有双胞胎和0到1岁照护经验，会做辅食，最好懂早教，下周到岗，预算9000元以内，家里有一只猫。";

export const DEFAULT_LEAD_ID = "lead-douyin-golden";

export const createDemoLeads = (): Lead[] => {
  const receivedAt = new Date().toISOString();
  return [
    {
      id: DEFAULT_LEAD_ID,
      source: "抖音",
      contactPhone: "13800000527",
      phoneReachable: true,
      rawText: "上海浦东想找住家育儿嫂，照顾10个月双胞胎，家里有猫，希望尽快联系。",
      receivedAt,
      status: "new",
    },
    {
      id: "lead-natural-a",
      source: "平台自然流",
      contactPhone: "13900000816",
      phoneReachable: true,
      rawText: DEFAULT_DEMAND_TEXT,
      receivedAt,
      status: "new",
    },
    {
      id: "lead-xhs-c",
      source: "小红书",
      contactPhone: "13700000349",
      phoneReachable: true,
      rawText: "想找一位阿姨，具体怎么收费？",
      receivedAt,
      status: "new",
    },
    {
      id: "lead-search-d",
      source: "搜索投放",
      contactPhone: "13600000773",
      phoneReachable: true,
      rawText: "先了解一下住家保姆，明年再说，暂时不需要联系。",
      receivedAt,
      status: "new",
    },
    {
      id: "lead-invalid-e",
      source: "抖音",
      contactPhone: "12345",
      phoneReachable: false,
      rawText: "急找保姆，请联系。",
      receivedAt,
      status: "new",
    },
  ];
};

export const DEFAULT_PROFILE: DemandProfile = {
  city: "上海",
  district: "浦东新区",
  serviceMode: "live-in",
  budgetMax: 9000,
  startWithinDays: 7,
  childAgeMonths: 10,
  requiredSkills: ["infant-care", "twin-care"],
  preferredSkills: ["solid-food", "early-education"],
  petPresent: true,
  allowNearbyDistricts: false,
};

export const SKILL_LABELS: Record<SkillId, string> = {
  "infant-care": "0-1岁照护",
  "twin-care": "双胞胎照护",
  "solid-food": "婴幼儿辅食",
  "early-education": "早教互动",
  "sleep-routine": "睡眠规律培养",
  "household-cooking": "家庭餐制作",
};

const hoursAgo = (hours: number) =>
  new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();

const daysAgo = (days: number) =>
  new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

const evidence = (
  providerId: string,
  skillId: SkillId,
  sourceText: string,
  days: number,
  sourceType: SkillEvidence["sourceType"] = "履约记录",
): SkillEvidence => ({
  id: providerId + "-" + skillId + "-" + days,
  skillId,
  label: SKILL_LABELS[skillId],
  sourceType,
  sourceText,
  occurredAt: daysAgo(days),
  verified: sourceType !== "家庭评价" || days < 360,
});

const coreProviders = (): Provider[] => [
  {
    id: "provider-wang-mei",
    displayName: "王梅",
    city: "上海",
    serviceDistricts: ["浦东新区", "杨浦区"],
    serviceModes: ["live-in"],
    monthlyPrice: 8800,
    availableInDays: 10,
    availabilityConfirmedAt: hoursAgo(5),
    willing: true,
    willingFamilyTypes: ["婴幼儿家庭", "双胞胎家庭"],
    acceptsPets: true,
    isVerified: true,
    certifications: ["母婴护理证", "健康核验", "平台实名认证"],
    skills: ["infant-care", "twin-care", "solid-food", "early-education"],
    evidence: [
      evidence("provider-wang-mei", "infant-care", "近三年连续完成6段0到1岁婴儿长期照护订单。", 42),
      evidence("provider-wang-mei", "twin-care", "连续完成两段双胞胎家庭长期服务，最近一单稳定履约8个月。", 42),
      evidence("provider-wang-mei", "solid-food", "家庭评价提及按月龄制定辅食计划，沟通清楚。", 36, "家庭评价"),
      evidence("provider-wang-mei", "early-education", "通过平台婴幼儿互动课程考核。", 120, "培训考核"),
    ],
    yearsExperience: 7,
    completedLongTermOrders: 12,
    stableLongTermOrders: 10,
    bio: "擅长双胞胎日常照护和作息协同，重视与家庭共同确认边界。",
    portraitTone: "#d95f4f",
  },
  {
    id: "provider-li-fang",
    displayName: "李芳",
    city: "上海",
    serviceDistricts: ["浦东新区"],
    serviceModes: ["live-in", "daytime"],
    monthlyPrice: 8900,
    availableInDays: 12,
    availabilityConfirmedAt: hoursAgo(9),
    willing: true,
    willingFamilyTypes: ["婴幼儿家庭", "双胞胎家庭", "有宠家庭"],
    acceptsPets: true,
    isVerified: true,
    certifications: ["高级育婴师", "健康核验", "平台实名认证"],
    skills: ["infant-care", "twin-care", "solid-food", "sleep-routine"],
    evidence: [
      evidence("provider-li-fang", "infant-care", "高级育婴师考核与近期婴儿照护订单均已由平台核验。", 58),
      evidence("provider-li-fang", "twin-care", "服务记录显示独立照护一对11个月双胞胎6个月。", 58),
      evidence("provider-li-fang", "sleep-routine", "家庭评价提及帮助两名宝宝建立一致的午睡节奏。", 51, "家庭评价"),
      evidence("provider-li-fang", "solid-food", "高级育婴师考核包含月龄辅食制作。", 180, "培训考核"),
    ],
    yearsExperience: 6,
    completedLongTermOrders: 9,
    stableLongTermOrders: 8,
    bio: "执行力强，档期与服务范围确认及时，擅长作息和辅食。",
    portraitTone: "#2d7d73",
  },
  {
    id: "provider-chen-jing",
    displayName: "陈静",
    city: "上海",
    serviceDistricts: ["浦东新区", "徐汇区"],
    serviceModes: ["live-in"],
    monthlyPrice: 8600,
    availableInDays: 14,
    availabilityConfirmedAt: hoursAgo(16),
    willing: true,
    willingFamilyTypes: ["婴幼儿家庭", "双胞胎家庭"],
    acceptsPets: true,
    isVerified: true,
    certifications: ["育婴师", "健康核验", "平台实名认证"],
    skills: ["infant-care", "twin-care", "solid-food", "early-education"],
    evidence: [
      evidence("provider-chen-jing", "infant-care", "近两年完成3段0到1岁婴儿照护订单。", 28),
      evidence("provider-chen-jing", "twin-care", "历史订单记录包含双胞胎家庭协同照护。", 240),
      evidence("provider-chen-jing", "early-education", "家庭评价认可每日亲子阅读和感统互动。", 23, "家庭评价"),
    ],
    yearsExperience: 5,
    completedLongTermOrders: 8,
    stableLongTermOrders: 7,
    bio: "沟通温和，早教互动证据充分，到岗时间稍晚。",
    portraitTone: "#d49a3a",
  },
  {
    id: "provider-zhao-min",
    displayName: "赵敏",
    city: "上海",
    serviceDistricts: ["浦东新区"],
    serviceModes: ["live-in"],
    monthlyPrice: 9800,
    availableInDays: 5,
    availabilityConfirmedAt: hoursAgo(4),
    willing: true,
    willingFamilyTypes: ["婴幼儿家庭", "双胞胎家庭"],
    acceptsPets: true,
    isVerified: true,
    certifications: ["高级育婴师", "急救培训", "平台实名认证"],
    skills: ["infant-care", "twin-care", "solid-food", "early-education", "sleep-routine"],
    evidence: [
      evidence("provider-zhao-min", "twin-care", "最近两单均为双胞胎家庭，平均履约超过10个月。", 31),
      evidence("provider-zhao-min", "infant-care", "高级育婴师及婴幼儿急救培训记录有效。", 90, "培训考核"),
    ],
    yearsExperience: 9,
    completedLongTermOrders: 15,
    stableLongTermOrders: 14,
    bio: "经验和到岗速度突出，当前报价高于本单预算。",
    portraitTone: "#4f6fae",
  },
];

const generatedNames = [
  "周兰", "孙琴", "吴霞", "郑洁", "冯丽", "褚芳", "卫红", "蒋敏",
  "沈燕", "韩英", "杨莉", "朱静", "秦芳", "尤梅", "许娟", "何丽",
  "吕红", "施琴", "张燕", "孔梅", "曹洁", "严芳", "华英", "金霞",
  "魏莉", "陶红", "姜琴", "戚燕", "谢梅", "邹洁", "喻芳", "柏英",
];

const districts = ["浦东新区", "徐汇区", "闵行区", "杨浦区", "宝山区", "松江区"];

const generatedProviders = (): Provider[] =>
  generatedNames.map((displayName, index) => {
    const id = "provider-generated-" + String(index + 1).padStart(2, "0");
    const hasTwin = index % 7 === 0;
    const hasInfant = index % 3 !== 1;
    const skills: SkillId[] = [
      ...(hasInfant ? (["infant-care"] as SkillId[]) : []),
      ...(hasTwin ? (["twin-care"] as SkillId[]) : []),
      ...(index % 2 === 0 ? (["solid-food"] as SkillId[]) : []),
      ...(index % 4 === 0 ? (["early-education"] as SkillId[]) : []),
      ...(index % 5 === 0 ? (["sleep-routine"] as SkillId[]) : []),
      ...(index % 3 === 0 ? (["household-cooking"] as SkillId[]) : []),
    ];
    const primarySkill = skills[0] ?? "household-cooking";
    const isStale = index % 5 === 0;
    return {
      id,
      displayName,
      city: "上海",
      serviceDistricts: [districts[index % districts.length]],
      serviceModes: index % 3 === 0 ? ["daytime"] : ["live-in"],
      monthlyPrice: 7200 + (index % 7) * 450,
      availableInDays: 1 + (index % 18),
      availabilityConfirmedAt: hoursAgo(isStale ? 96 + index : 3 + index),
      willing: index % 6 !== 0,
      willingFamilyTypes: hasTwin ? ["双胞胎家庭"] : ["普通婴幼儿家庭"],
      acceptsPets: index % 4 !== 1,
      isVerified: index % 13 !== 0,
      certifications: index % 13 === 0
        ? ["材料待复核"]
        : ["育婴师", "健康核验", "平台实名认证"],
      skills,
      evidence: [
        evidence(id, primarySkill, "历史服务记录中存在" + SKILL_LABELS[primarySkill] + "相关任务。", 40 + index),
        ...(skills[1]
          ? [evidence(id, skills[1], "家庭评价明确提及" + SKILL_LABELS[skills[1]] + "。", 70 + index, "家庭评价")]
          : []),
      ],
      yearsExperience: 2 + (index % 8),
      completedLongTermOrders: 3 + (index % 10),
      stableLongTermOrders: 2 + (index % 8),
      bio: "模拟服务者档案，用于验证供给过滤、证据追溯和双向确认流程。",
      portraitTone: ["#497b76", "#b75c4a", "#6279a8", "#a67a33"][index % 4],
    };
  });

export const createProviders = () => [...coreProviders(), ...generatedProviders()];

export const createDemoData = (): AppData => {
  const now = new Date().toISOString();
  const leads = createDemoLeads();
  return {
    version: 3,
    leads,
    activeLeadId: DEFAULT_LEAD_ID,
    providers: createProviders(),
    activeCase: {
      id: "case-demo-001",
      leadId: DEFAULT_LEAD_ID,
      rawText: leads[0].rawText,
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
    events: [
      {
        id: "event-case-created",
        caseId: "case-demo-001",
        type: "case-created",
        title: "演示需求已创建",
        detail: "等待 AI 验真、分层并澄清家庭需求。当前页面使用模拟数据。",
        actor: "系统",
        occurredAt: now,
      },
    ],
  };
};
