# 飞书 Aily 线索分诊接入手册

> 可选增强说明（2026-08-12）：赛事要求的飞书 AI 能力已改由 `FEISHU_BITABLE_AI.md` 中的飞书多维表格 AI 满足并真实落地。当前账号没有“新建工作流应用”权限，本手册只用于企业管理员后续开通 Aily 时联调，不能作为当前已成功调用 Aily 的证据。

## 1. 当前状态

飞书 Aily 是企业管理员授权后可用于“线索验真与 A-E 分层”的可选增强。代码已经实现自建应用取 `tenant_access_token`、同步调用 Aily Workflow 技能、解析结构化结果、令牌缓存、鉴权失败重试和本地降级。

截至 2026-08-12，企业自建应用已经创建、发布并开通 `aily:skill:write`，但当前账号没有“新建工作流应用”权限，无法取得 Aily 应用 ID 和技能 ID。因此适配器只完成代码和模拟 HTTP 测试，**尚未完成真实租户、真实技能的成功调用**。不能把自建应用已启用或适配器已编码表述为已经接通飞书 Aily。

Aily 当前只负责线索分诊。需求结构化 `/api/ai/parse-demand` 仍使用 OpenAI-compatible 模型或本地降级解析，不应表述为由 Aily 完成。

## 2. 官方入口

- [飞书 Aily 控制台](https://aily.feishu.cn/)
- [飞书开放平台开发者后台](https://open.feishu.cn/app)
- [调用 Aily 技能 API](https://open.feishu.cn/document/aily-v1/app-skill/start)
- [自建应用获取 tenant_access_token](https://open.feishu.cn/document/server-docs/authentication-management/access-token/tenant_access_token_internal)

飞书官方接口文档明确要求：调用技能的应用类型为自建应用，权限为 `aily:skill:write`，请求使用 `tenant_access_token` 或 `user_access_token`。本项目使用自建应用的 `tenant_access_token`。

## 3. 准备自建应用

1. 登录飞书开放平台开发者后台，创建一个企业自建应用。
2. 在应用凭证页取得 `App ID` 和 `App Secret`。
3. 为应用申请“运行技能”权限，即 `aily:skill:write`。
4. 按企业管理员流程完成权限审批、版本发布和应用安装，使该应用能在目标租户调用技能。
5. 不要把 `App Secret` 粘贴到前端、聊天、截图、文档或 Git 提交中。

应用权限、发布状态或租户安装状态不正确时，即使环境变量完整，真实请求仍可能失败。

## 4. 创建 Aily Workflow 技能

1. 在飞书 Aily 控制台创建或打开一个 Aily 应用。
2. 新建一个 Workflow 技能，建议命名为“长期家政线索分诊”。
3. 让开始节点接收本文第 5 节的 JSON 输入，让中间节点执行分类，让结束节点返回本文第 6 节的 JSON 输出。
4. 发布或启用该技能，并确保前述自建应用有权运行它。
5. 从 Aily 应用开发页地址取得应用 ID，格式通常为 `spring_xxx__c`；从技能编辑页地址取得技能 ID，格式通常为 `skill_xxx`。

界面名称可能随 Aily 版本调整，应以 Aily 控制台和官方“调用技能”文档为准。代码调用路径固定为：

```text
POST /open-apis/aily/v1/apps/{Aily应用ID}/skills/{技能ID}/start
```

## 5. 输入契约

服务端向 Aily 的请求体只有一个 `input` 字段。它本身是 JSON 字符串，不是嵌套 JSON 对象：

```json
{
  "input": "{\"lead\":{\"source\":\"抖音\",\"phoneValid\":true,\"phoneReachable\":true,\"duplicate\":false,\"rawText\":\"上海浦东找住家育儿嫂，照顾双胞胎，希望两周内到岗\",\"supplement\":\"预算 9000 元/月\"},\"policyVersion\":\"demo-ae-v1\"}"
}
```

Aily Workflow 解析后的业务输入为：

| 字段 | 类型 | 含义 |
|---|---|---|
| `lead.source` | string | 渠道，如抖音、小红书、搜索投放、平台自然流 |
| `lead.phoneValid` | boolean | 联系方式格式是否通过本地规则 |
| `lead.phoneReachable` | boolean | 联系方式是否可触达 |
| `lead.duplicate` | boolean | 是否命中重复线索 |
| `lead.rawText` | string | 原始咨询文本，当前上限 2000 字符 |
| `lead.supplement` | string | 后续补充文本，当前上限 1000 字符 |
| `policyVersion` | string | 当前固定为 `demo-ae-v1` |

`contactPhone` 不在请求中，代码只发送有效性和可触达性的布尔值。服务端还会在 `rawText`、`supplement` 或需求澄清文本发往 Aily 或通用模型前，将连续、空格分隔或短横线分隔的 11 位手机号替换为 `[手机号已脱敏]`。姓名、详细住址等其他个人信息尚未自动脱敏，真实数据接入前仍需按企业数据治理要求补齐识别、授权和脱敏策略。

## 6. 输出契约

Aily Workflow 结束节点应输出 JSON。飞书 API 会把该结果放在 `data.output` 字符串中。本项目推荐返回带 `assessment` 包装的对象：

```json
{
  "assessment": {
    "grade": "B",
    "confidence": 0.91,
    "authenticity": 0.94,
    "urgency": 0.86,
    "completeness": 0.72,
    "route": "clarify",
    "reasons": ["城市、品类和照护对象明确", "缺少预算范围"],
    "missingFields": ["预算范围"],
    "nextAction": "只追问预算范围，补齐后继续匹配"
  }
}
```

代码也兼容不带 `assessment` 包装的同结构对象。字段约束如下：

| 字段 | 约束 |
|---|---|
| `grade` | 只能为 `A`、`B`、`C`、`D`、`E` |
| `confidence` | `0-1`；低于 `0.75` 时本地护栏强制改为 C 级人工复核 |
| `authenticity` | `0-1`，线索真实性判断 |
| `urgency` | `0-1`，近期成交紧急度判断 |
| `completeness` | `0-1`，关键交易字段完整度 |
| `route` | 只能为 `advance`、`clarify`、`human-review`、`nurture`、`reject` |
| `reasons` | 字符串数组；前端归一化后最多保留 4 项 |
| `missingFields` | 字符串数组；前端归一化后最多保留 4 项 |
| `nextAction` | 下一步业务动作，简短、可执行 |

等级与路由必须一致：

| 等级 | 路由 | 业务含义 |
|---|---|---|
| A | `advance` | 字段完整，生成需求并继续 |
| B | `clarify` | 只追问少量关键缺口 |
| C | `human-review` | 上下文不足或低置信度，人工复核 |
| D | `nurture` | 非近期真实需求，进入培育 |
| E | `reject` | 无效、重复或非试点品类，停止匹配 |

即使技能返回矛盾的等级和路由，前端也会按等级重建路由；A 级仍有缺失字段时会降为 B；置信度低于 `0.75` 时会转 C；无效号码、不可触达、重复线索和本地识别出的非试点品类不会被 Aily 放行。

## 7. Workflow 规则建议

技能提示词或工作流节点至少应实现以下规则：

1. 当前试点只覆盖上海浦东育儿型住家保姆/育儿嫂。
2. 月嫂、老人照护、护工、保洁、钟点工和小时工判为 E，不进入当前匹配模块。
3. 不可触达、重复或联系方式无效时判为 E。
4. A 表示真实、近期且字段完整；B 表示真实但缺少少量关键交易字段；C 表示上下文不足；D 表示非近期需求；E 表示无效、重复或非试点。
5. 不推测年龄、收入、健康、籍贯等敏感属性，不在结果中复述联系方式。
6. 只返回符合第 6 节契约的 JSON，不返回 Markdown、解释前缀或代码围栏。

Aily 输出是语义判断，不是最终业务权限。硬约束过滤、供给计数、条件放宽、候选发送和双方确认仍由本地确定性工具及人工闸门控制。

## 8. 配置环境变量

在项目目录执行：

```powershell
Copy-Item -LiteralPath ".env.example" -Destination ".env.local"
notepad .env.local
```

填写：

```dotenv
FEISHU_APP_ID=cli_xxx
FEISHU_APP_SECRET=只保存在本机的真实密钥
FEISHU_AILY_APP_ID=spring_xxx__c
FEISHU_AILY_SKILL_ID=skill_xxx
FEISHU_API_BASE_URL=https://open.feishu.cn
PORT=8787
```

| 变量 | 来源 | 是否必需 |
|---|---|---|
| `FEISHU_APP_ID` | 飞书自建应用凭证页 | 是 |
| `FEISHU_APP_SECRET` | 飞书自建应用凭证页 | 是 |
| `FEISHU_AILY_APP_ID` | Aily 应用开发页地址 | 是 |
| `FEISHU_AILY_SKILL_ID` | Aily 技能编辑页地址 | 是 |
| `FEISHU_API_BASE_URL` | 飞书开放平台域名，国内版保持默认值 | 否 |
| `PORT` | 本地 API 端口，开发模式保持 `8787` | 否 |

`.env.local` 已在 `.gitignore` 中忽略。不要改为前端 `VITE_` 变量，也不要把真实密钥写入 `.env.example`。生产环境应使用企业密钥管理服务并定期轮换凭据。

## 9. 调用优先级和降级

线索分诊的执行顺序为：

```text
飞书 Aily
→ Aily 失败且已配置通用模型：OpenAI-compatible 适配器
→ 上游不可用或未配置：浏览器端本地分诊策略
```

需求结构化的执行顺序为：

```text
OpenAI-compatible 适配器
→ 浏览器端本地解析
```

四个飞书环境变量都非空时，`/api/ai/status` 会显示 Aily 已配置；这只是静态配置检查，不验证权限、技能发布状态或真实网络调用。Aily 请求失败且没有通用模型时，服务端返回 502，前端仍会自动使用本地分诊，演示不会中断。

服务端将 `tenant_access_token` 缓存在内存中，并在过期前刷新；遇到飞书鉴权失效码 `99991663` 时清空缓存并重试一次。取令牌和技能调用的单次超时均为 20 秒。

## 10. 验证步骤

### 10.1 无凭据基线

启动项目：

```powershell
npm run dev
```

请求状态接口：

```powershell
Invoke-RestMethod -Uri "http://127.0.0.1:8787/api/ai/status"
```

在未配置凭据的当前环境，预期：

```json
{
  "configured": false,
  "provider": "local",
  "feishuAilyConfigured": false,
  "leadQualificationProvider": "local"
}
```

### 10.2 配置检测

填写 `.env.local` 后重启服务。状态接口应出现：

```json
{
  "configured": true,
  "provider": "feishu-aily",
  "feishuAilyConfigured": true,
  "leadQualificationProvider": "feishu-aily"
}
```

这一步只证明四个变量被读取，不能证明真实调用成功。

### 10.3 真实调用

```powershell
$requestBody = @{
  source = "抖音"
  phoneValid = $true
  phoneReachable = $true
  duplicate = $false
  rawText = "上海浦东找住家育儿嫂，照顾双胞胎，希望两周内到岗"
  supplement = "预算 9000 元/月"
} | ConvertTo-Json

Invoke-RestMethod `
  -Method Post `
  -Uri "http://127.0.0.1:8787/api/ai/qualify-lead" `
  -ContentType "application/json" `
  -Body $requestBody
```

只有同时满足以下条件，才可以记录“真实 Aily 联调成功”：

1. HTTP 返回成功，业务字段符合第 6 节契约；
2. 返回对象的 `mode` 为 `feishu-aily`；
3. Aily 控制台能找到同一时段的技能执行记录；
4. 页面执行轨迹显示“飞书 Aily 技能”，且没有退回通用模型或本地引擎；
5. 用低置信度、矛盾路由和非试点品类复测时，本地护栏仍生效。

### 10.4 自动化回归

```powershell
npm run check
```

当前自动化测试使用模拟 HTTP 响应，覆盖配置完整性、取令牌、技能路径、令牌复用/刷新、非法输出和前端来源保留。它证明适配器代码行为，不证明真实飞书租户已授权或真实技能可运行。

## 11. 交付前安全检查

- `git status` 和压缩包中不得出现 `.env.local`、`.env` 或真实密钥。
- 日志、截图和演示页面不得展示 `App Secret`、访问令牌或完整手机号。
- 文本手机号脱敏已经实现；真实线索进入 Aily 前仍需补齐姓名、详细住址等个人信息治理，以及数据授权、保留期限和删除机制。
- 企业提供正式 A-E 标签后，重新校准技能规则和本地护栏并执行标注集评估。
- 未完成第 10.3 节前，所有材料统一表述为“已完成 Aily 代码接入，待真实凭据联调”。
