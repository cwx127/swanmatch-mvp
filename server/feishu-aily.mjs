const DEFAULT_BASE_URL = "https://open.feishu.cn";
const TOKEN_REFRESH_BUFFER_SECONDS = 300;

export const redactPhoneNumbers = (value) => typeof value === "string"
  ? value.replace(/(?<!\d)1[3-9](?:[\s-]?\d){9}(?!\d)/g, "[手机号已脱敏]")
  : "";

const sanitizeLeadInput = (input) => ({
  ...input,
  rawText: redactPhoneNumbers(input?.rawText),
  supplement: redactPhoneNumbers(input?.supplement),
});

class FeishuApiError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "FeishuApiError";
    this.code = code;
  }
}

const parseOutput = (value) => {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error("Aily skill returned an empty output");
  }
  const parsed = JSON.parse(value);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Aily skill output must be a JSON object");
  }
  const assessment = parsed.assessment ?? parsed;
  if (!assessment || typeof assessment !== "object" || Array.isArray(assessment)) {
    throw new Error("Aily skill output is missing assessment data");
  }
  return assessment;
};

const readResponse = async (response, action) => {
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || payload.code !== 0) {
    const code = payload?.code;
    throw new FeishuApiError(
      action + " failed" + (code ? " (" + code + ")" : ""),
      code,
    );
  }
  return payload;
};

export const createFeishuAilyClient = ({
  appId = "",
  appSecret = "",
  ailyAppId = "",
  skillId = "",
  baseUrl = DEFAULT_BASE_URL,
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
} = {}) => {
  const normalizedBaseUrl = baseUrl.replace(/\/$/, "");
  const configured = Boolean(appId && appSecret && ailyAppId && skillId);
  let cachedToken = null;
  let tokenExpiresAt = 0;

  const getTenantToken = async () => {
    if (cachedToken && now() < tokenExpiresAt) return cachedToken;
    const response = await fetchImpl(
      normalizedBaseUrl + "/open-apis/auth/v3/tenant_access_token/internal",
      {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
        signal: AbortSignal.timeout(20000),
      },
    );
    const payload = await readResponse(response, "Feishu tenant token request");
    if (typeof payload.tenant_access_token !== "string" || !payload.tenant_access_token) {
      throw new Error("Feishu tenant token response is invalid");
    }
    const reportedExpiresIn = Number(payload.expire);
    const expiresIn = Number.isFinite(reportedExpiresIn) && reportedExpiresIn > 0
      ? reportedExpiresIn
      : 7200;
    const refreshAfterSeconds = expiresIn > TOKEN_REFRESH_BUFFER_SECONDS
      ? expiresIn - TOKEN_REFRESH_BUFFER_SECONDS
      : Math.max(1, expiresIn / 2);
    cachedToken = payload.tenant_access_token;
    tokenExpiresAt = now() + refreshAfterSeconds * 1000;
    return cachedToken;
  };

  const startSkill = async (input, retryAfterAuthFailure = true) => {
    const token = await getTenantToken();
    const response = await fetchImpl(
      normalizedBaseUrl + "/open-apis/aily/v1/apps/" +
        encodeURIComponent(ailyAppId) + "/skills/" + encodeURIComponent(skillId) + "/start",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json; charset=utf-8",
        },
        body: JSON.stringify({
          input: JSON.stringify({
            lead: sanitizeLeadInput(input),
            policyVersion: "demo-ae-v1",
          }),
        }),
        signal: AbortSignal.timeout(20000),
      },
    );
    try {
      const payload = await readResponse(response, "Feishu Aily skill request");
      return parseOutput(payload.data?.output);
    } catch (error) {
      if (retryAfterAuthFailure && error instanceof FeishuApiError && error.code === 99991663) {
        cachedToken = null;
        tokenExpiresAt = 0;
        return startSkill(input, false);
      }
      throw error;
    }
  };

  return {
    configured,
    async qualifyLead(input) {
      if (!configured) throw new Error("Feishu Aily is not configured");
      return startSkill(input);
    },
  };
};
