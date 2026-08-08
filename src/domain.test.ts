import { describe, expect, it } from "vitest";
import { createProviders, DEFAULT_PROFILE } from "./data";
import {
  buildSupplyFunnel,
  computeRelaxations,
  getEffectiveProviders,
  isAvailabilityFresh,
  parseDemandLocally,
  rankCandidates,
} from "./domain";

describe("SwanMatch domain", () => {
  it("parses the golden demand into auditable fields", () => {
    const profile = parseDemandLocally(
      "上海浦东住家育儿嫂，照顾10个月双胞胎，下周到岗，预算9000元，会做辅食，家里有猫",
    );
    expect(profile.district).toBe("浦东新区");
    expect(profile.serviceMode).toBe("live-in");
    expect(profile.startWithinDays).toBe(7);
    expect(profile.budgetMax).toBe(9000);
    expect(profile.requiredSkills).toContain("twin-care");
    expect(profile.petPresent).toBe(true);
  });

  it("has zero effective providers before a compliant relaxation", () => {
    const providers = createProviders();
    expect(getEffectiveProviders(providers, DEFAULT_PROFILE)).toHaveLength(0);
    const funnel = buildSupplyFunnel(providers, DEFAULT_PROFILE);
    expect(funnel.at(-1)?.count).toBe(0);
  });

  it("recomputes the exact provider set after changing one condition", () => {
    const providers = createProviders();
    const options = computeRelaxations(providers, DEFAULT_PROFILE);
    const startOption = options.find((item) => item.id === "start-window");
    expect(startOption).toBeDefined();
    expect(startOption?.resultingCount).toBe(3);
    expect(startOption?.addedCount).toBe(startOption?.resultingCount);
    expect([...startOption!.addedProviderIds].sort()).toEqual([
      "provider-chen-jing",
      "provider-li-fang",
      "provider-wang-mei",
    ]);

    const candidates = rankCandidates(providers, {
      ...DEFAULT_PROFILE,
      startWithinDays: 14,
    });
    expect(candidates.map((item) => item.provider.id).sort()).toEqual([
      "provider-chen-jing",
      "provider-li-fang",
      "provider-wang-mei",
    ]);
  });

  it("adds only Zhao Min when the golden budget increases by 1000", () => {
    const providers = createProviders();
    const options = computeRelaxations(providers, DEFAULT_PROFILE);
    const budgetOption = options.find((item) => item.id === "budget-plus-1000");
    expect(budgetOption).toBeDefined();
    expect(budgetOption?.resultingCount).toBe(1);
    expect(budgetOption?.addedCount).toBe(1);
    expect(budgetOption?.addedProviderIds).toEqual(["provider-zhao-min"]);

    const candidates = rankCandidates(providers, {
      ...DEFAULT_PROFILE,
      ...budgetOption!.patch,
    });
    expect(candidates.map((item) => item.provider.id)).toEqual([
      "provider-zhao-min",
    ]);
  });

  it("never returns a candidate that violates the current hard terms", () => {
    const providers = createProviders();
    const relaxed = { ...DEFAULT_PROFILE, startWithinDays: 14 };
    const candidates = rankCandidates(providers, relaxed);
    expect(candidates).toHaveLength(3);
    candidates.forEach(({ provider }) => {
      expect(provider.city).toBe(relaxed.city);
      expect(provider.isVerified).toBe(true);
      expect(provider.willing).toBe(true);
      expect(provider.willingFamilyTypes).toContain("双胞胎家庭");
      expect(isAvailabilityFresh(provider)).toBe(true);
      expect(provider.serviceModes).toContain(relaxed.serviceMode);
      expect(provider.monthlyPrice).toBeLessThanOrEqual(relaxed.budgetMax);
      expect(provider.availableInDays).toBeLessThanOrEqual(relaxed.startWithinDays);
      expect(provider.serviceDistricts).toContain(relaxed.district);
      expect(provider.acceptsPets).toBe(true);
      relaxed.requiredSkills.forEach((skill) => {
        expect(provider.skills).toContain(skill);
      });
    });
  });

  it("allows only explicitly adjacent districts when nearby supply is enabled", () => {
    const providers = createProviders();
    const chen = providers.find((item) => item.id === "provider-chen-jing")!;
    const relaxed = { ...DEFAULT_PROFILE, startWithinDays: 14 };
    const neighbor = {
      ...chen,
      id: "provider-neighbor-yangpu",
      serviceDistricts: ["杨浦区"],
    };
    const distant = {
      ...chen,
      id: "provider-distant-songjiang",
      serviceDistricts: ["松江区"],
    };

    expect(getEffectiveProviders([neighbor, distant], relaxed)).toHaveLength(0);
    expect(
      getEffectiveProviders([neighbor, distant], {
        ...relaxed,
        allowNearbyDistricts: true,
      }).map((item) => item.id),
    ).toEqual(["provider-neighbor-yangpu"]);
  });

  it("requires twin-family willingness for the golden demand", () => {
    const providers = createProviders();
    const chen = providers.find((item) => item.id === "provider-chen-jing")!;
    const incompatible = {
      ...chen,
      id: "provider-no-twin-willingness",
      willingFamilyTypes: ["普通婴幼儿家庭"],
    };

    expect(
      getEffectiveProviders(
        [incompatible],
        { ...DEFAULT_PROFILE, startWithinDays: 14 },
      ),
    ).toHaveLength(0);
  });

  it("treats exactly 72 hours as fresh and rejects stale or invalid times", () => {
    const provider = createProviders()[0];
    const now = Date.UTC(2026, 7, 7, 12, 0, 0);
    const at = (offsetMs: number) => new Date(now + offsetMs).toISOString();

    expect(
      isAvailabilityFresh(
        { ...provider, availabilityConfirmedAt: at(-72 * 60 * 60 * 1000) },
        now,
      ),
    ).toBe(true);
    expect(
      isAvailabilityFresh(
        { ...provider, availabilityConfirmedAt: at(-72 * 60 * 60 * 1000 - 1) },
        now,
      ),
    ).toBe(false);
    expect(
      isAvailabilityFresh(
        { ...provider, availabilityConfirmedAt: "invalid-date" },
        now,
      ),
    ).toBe(false);
    expect(
      isAvailabilityFresh(
        { ...provider, availabilityConfirmedAt: at(60 * 60 * 1000) },
        now,
      ),
    ).toBe(false);
  });

  it("excludes a rejected provider from candidates, funnel and relaxations", () => {
    const providers = createProviders();
    const rejectedId = "provider-wang-mei";
    const relaxed = { ...DEFAULT_PROFILE, startWithinDays: 14 };

    const candidates = rankCandidates(providers, relaxed, [rejectedId]);
    expect(candidates.map((item) => item.provider.id).sort()).toEqual([
      "provider-chen-jing",
      "provider-li-fang",
    ]);

    const funnel = buildSupplyFunnel(providers, relaxed, [rejectedId]);
    expect(funnel.at(-1)?.count).toBe(2);

    const startOption = computeRelaxations(
      providers,
      DEFAULT_PROFILE,
      [rejectedId],
    ).find((item) => item.id === "start-window");
    expect(startOption?.resultingCount).toBe(2);
    expect([...startOption!.addedProviderIds].sort()).toEqual([
      "provider-chen-jing",
      "provider-li-fang",
    ]);
    expect(startOption?.addedProviderIds).not.toContain(rejectedId);
  });
});
