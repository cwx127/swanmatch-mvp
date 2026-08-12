import { describe, expect, it, vi } from "vitest";
import { createFeishuAilyClient, redactPhoneNumbers } from "./feishu-aily.mjs";

const jsonResponse = (payload, ok = true) => ({
  ok,
  json: async () => payload,
});

describe("Feishu Aily client", () => {
  it("redacts phone numbers before sending free text to Aily", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        code: 0,
        tenant_access_token: "tenant-token",
        expire: 7200,
      }))
      .mockResolvedValueOnce(jsonResponse({
        code: 0,
        data: { output: JSON.stringify({ grade: "B", route: "clarify" }) },
      }));
    const client = createFeishuAilyClient({
      appId: "cli_demo",
      appSecret: "secret",
      ailyAppId: "spring_demo__c",
      skillId: "skill_demo",
      fetchImpl,
    });

    await client.qualifyLead({
      rawText: "请联系13800000527，找育儿嫂",
      supplement: "备用号码 139-0000-0528",
    });

    const skillBody = JSON.parse(fetchImpl.mock.calls[1][1].body);
    const skillInput = JSON.parse(skillBody.input);
    expect(skillInput.lead.rawText).toBe("请联系[手机号已脱敏]，找育儿嫂");
    expect(skillInput.lead.supplement).toBe("备用号码 [手机号已脱敏]");
    expect(JSON.stringify(skillInput)).not.toContain("13800000527");
    expect(redactPhoneNumbers("编号138000005270不应误判")).toBe("编号138000005270不应误判");
  });

  it("stays disabled until every required identifier is configured", () => {
    expect(createFeishuAilyClient({ appId: "cli_demo" }).configured).toBe(false);
  });

  it("gets a tenant token, calls the Aily skill and reuses the cached token", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        code: 0,
        tenant_access_token: "tenant-token",
        expire: 7200,
      }))
      .mockResolvedValueOnce(jsonResponse({
        code: 0,
        data: { output: JSON.stringify({ assessment: { grade: "B", route: "clarify" } }) },
      }))
      .mockResolvedValueOnce(jsonResponse({
        code: 0,
        data: { output: JSON.stringify({ grade: "A", route: "advance" }) },
      }));
    const client = createFeishuAilyClient({
      appId: "cli_demo",
      appSecret: "secret",
      ailyAppId: "spring_demo__c",
      skillId: "skill_demo",
      fetchImpl,
      now: () => 1_000,
    });

    await expect(client.qualifyLead({ rawText: "找育儿嫂" })).resolves.toMatchObject({ grade: "B" });
    await expect(client.qualifyLead({ rawText: "下周到岗" })).resolves.toMatchObject({ grade: "A" });

    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toEqual({
      app_id: "cli_demo",
      app_secret: "secret",
    });
    expect(fetchImpl.mock.calls[1][1].headers.Authorization).toBe("Bearer tenant-token");
    const skillBody = JSON.parse(fetchImpl.mock.calls[1][1].body);
    expect(JSON.parse(skillBody.input)).toMatchObject({
      lead: { rawText: "找育儿嫂" },
      policyVersion: "demo-ae-v1",
    });
  });

  it("rejects a non-JSON skill output", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        code: 0,
        tenant_access_token: "tenant-token",
        expire: 7200,
      }))
      .mockResolvedValueOnce(jsonResponse({
        code: 0,
        data: { output: "not-json" },
      }));
    const client = createFeishuAilyClient({
      appId: "cli_demo",
      appSecret: "secret",
      ailyAppId: "spring_demo__c",
      skillId: "skill_demo",
      fetchImpl,
    });

    await expect(client.qualifyLead({ rawText: "test" })).rejects.toThrow();
  });

  it("refreshes short-lived tenant tokens before they expire", async () => {
    let currentTime = 1_000;
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        code: 0,
        tenant_access_token: "short-token",
        expire: 120,
      }))
      .mockResolvedValueOnce(jsonResponse({
        code: 0,
        data: { output: JSON.stringify({ grade: "B", route: "clarify" }) },
      }))
      .mockResolvedValueOnce(jsonResponse({
        code: 0,
        tenant_access_token: "refreshed-token",
        expire: 7200,
      }))
      .mockResolvedValueOnce(jsonResponse({
        code: 0,
        data: { output: JSON.stringify({ grade: "A", route: "advance" }) },
      }));
    const client = createFeishuAilyClient({
      appId: "cli_demo",
      appSecret: "secret",
      ailyAppId: "spring_demo__c",
      skillId: "skill_demo",
      fetchImpl,
      now: () => currentTime,
    });

    await client.qualifyLead({ rawText: "找育儿嫂" });
    currentTime += 61_000;
    await client.qualifyLead({ rawText: "下周到岗" });

    expect(fetchImpl).toHaveBeenCalledTimes(4);
    expect(fetchImpl.mock.calls[3][1].headers.Authorization).toBe("Bearer refreshed-token");
  });
});
