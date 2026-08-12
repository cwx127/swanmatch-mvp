# 天鹅智配 Agent · 从线索到有效面试

这是一个面向长期家政匹配的 AI-first MVP。它用一条可操作的业务闭环展示：渠道原始线索进入、AI 验真和 A-E 分层、关键字段澄清、有效供给诊断、双向确认、拒绝后的带原因重配，以及面试或上户结果回写。

当前演示聚焦上海浦东的育儿型住家保姆场景。主演示终点是“家庭与服务者双方确认一次有效面试”，并提供模拟结果回写；支付、合同和真实履约不在本 MVP 范围内。

本版根据企业会议概要完成纠正：AI 继续推进流程并调用确定性业务工具，规则保证安全与硬约束，人工只处理低置信度、条件调整和双方真实意愿。A-E 分层使用可替换的 `demo-ae-v1` 演示策略，待企业正式标签和测试数据校准。

赛事要求的飞书 AI 能力已经真实落地：飞书多维表格 AI 生成了三张业务表、业务视图和 19 个分析维度的运营仪表盘。MVP 闭环页可按同一字段契约导出脱敏的线索复核和匹配反馈 CSV，并直接打开飞书运营台。详见 `FEISHU_BITABLE_AI.md`。

Aily Workflow 适配器仍保留为企业授权后的可选增强。当前账号没有“新建工作流应用”权限，尚未完成真实 Aily 调用，不能把它计作本次已落地能力。配置和验收见 `FEISHU_AILY_SETUP.md`；企业会议要求、数据映射、接口和试点指标见 `ENTERPRISE_ALIGNMENT.md`。

## 一、第一次启动

最简单的方式：双击项目目录中的 `start-demo.cmd`。首次运行会自动安装依赖，随后打开浏览器；演示期间不要关闭命令窗口。

从 GitHub 获取源码时，可以先执行：

```powershell
git clone https://github.com/cwx127/swanmatch-mvp.git
Set-Location -LiteralPath ".\swanmatch-mvp"
```

下面是需要排错或手动操作时的完整步骤。

### 1. 准备环境

需要 Windows、Node.js `22.12.0` 或更高版本，以及 npm。

打开 PowerShell，依次执行：

```powershell
node -v
npm -v
```

如果第一条命令提示找不到 `node`，先安装 Node.js 22 LTS，再重新打开 PowerShell。

### 2. 进入项目目录

```powershell
Set-Location -LiteralPath "<clone-directory>\swanmatch-mvp"
```

### 3. 安装依赖

首次运行或 `package-lock.json` 更新后执行：

```powershell
npm install
```

### 4. 启动网页和本地 API

```powershell
npm run dev
```

终端会同时显示 `web` 和 `api` 两组日志。看到 Vite 启动成功后，在浏览器打开：

<http://127.0.0.1:5173>

保持 PowerShell 窗口开启。演示结束后，在该窗口按 `Ctrl+C` 停止服务。

### 5. 重置演示

点击网页右上角的“重置演示”。这会把当前浏览器中的案件恢复为初始状态，便于重复演示。

## 二、飞书多维表格 AI 运营闭环

已创建的飞书业务系统：

- [天鹅智配 AI 运营闭环](https://larkcommunity.feishu.cn/base/SXDSb6VhSar0lZsm2zWcX1LenZg?table=blkRhPHNJxdosR41)
- 3 张业务表：线索复核、匹配反馈、规则与指标；
- C 级待复核等业务视图；
- 19 个分析维度的运营仪表盘。

进入 MVP 的“闭环记录”后，可以导出与飞书表结构一致的 CSV。当前采用人工导入，适合本机演示；企业试点可替换为 OpenAPI 同步。飞书中的现有记录是 AI 生成的合成示例，不是企业真实数据。

## 三、不配置 Aily 或通用模型也能完整演示

飞书 Aily 和通用模型接口都是可选项。未配置时，页面如实显示每次分诊的本地执行来源，系统使用可复现的本地策略完成线索分层、需求解析、供给漏斗、硬约束过滤、条件调整、候选排序、双向确认、拒绝回写和重配。

这保证网络或上游接口异常不会中断演示，但必须如实表述为“本地降级引擎”。环境变量完整只表示适配器已启用；只有实际分诊响应的 `mode` 为 `feishu-aily` 且 Aily 侧有执行记录，才可说该次分诊由 Aily 执行。

## 四、可选增强：连接飞书 Aily 线索分诊

项目通过飞书自建应用调用 Aily Workflow 技能。需要准备自建应用的 `App ID`、`App Secret`，以及 Aily 应用 ID 和技能 ID，并为自建应用开通 `aily:skill:write` 权限。

完整的自建应用、Workflow 输入/输出契约、环境变量、安全边界、降级和真实联调步骤见 `FEISHU_AILY_SETUP.md`。官方入口：

- [飞书 Aily 控制台](https://aily.feishu.cn/)
- [飞书开放平台开发者后台](https://open.feishu.cn/app)
- [调用 Aily 技能 API](https://open.feishu.cn/document/aily-v1/app-skill/start)
- [自建应用获取 tenant_access_token](https://open.feishu.cn/document/server-docs/authentication-management/access-token/tenant_access_token_internal)

线索分诊优先级为“飞书 Aily → OpenAI-compatible → 本地策略”。需求结构化目前不调用 Aily，仍为“OpenAI-compatible → 本地解析”。

## 五、可选：连接 OpenAI-compatible 模型

通用模型用于 Aily 不可用时的线索分诊回退，并负责自然语言需求结构化和澄清问题生成。AI 编排器调用本地业务工具完成硬约束过滤、精确供给计数和状态流转；模型不能绕过证照、安全、档期等确定性护栏。

### 1. 创建本地环境变量文件

在项目目录中执行：

```powershell
Copy-Item -LiteralPath ".env.example" -Destination ".env.local"
notepad .env.local
```

填写以下变量。示例故意不包含任何真实密钥：

```dotenv
LLM_API_KEY=在本机填写你的密钥
LLM_BASE_URL=https://api.openai.com/v1
LLM_MODEL=填写支持聊天补全接口的模型名
PORT=8787
```

- `LLM_API_KEY`：模型服务密钥，只放在 `.env.local`，不要发给他人、截图或提交到 Git。
- `LLM_BASE_URL`：兼容 OpenAI `/chat/completions` 协议的 API 根地址。
- `LLM_MODEL`：该服务实际提供的模型标识。
- `PORT`：本地 API 端口。开发模式下保持 `8787`，因为网页代理固定指向该端口。

保存后按 `Ctrl+C` 停止旧服务，再执行 `npm run dev`。页面状态只说明配置是否被读取，不等于真实请求成功。若 Aily 或通用模型请求失败，前端会自动回退到下一可用路径。

安全说明：浏览器不会直接读取密钥；密钥仅由本机 `server/index.mjs` 使用。`.env.local` 已被忽略，不应进入版本库。

## 五、默认演示数据声明

项目内置 5 条合成渠道线索和 36 条合成服务者档案，其中 4 条为重点候选档案，32 条用于形成供给漏斗。以下内容全部为产品验证数据：

- 服务者姓名、技能、档期、价格、证照和履约记录；
- 家庭需求、拒绝原因、面试时间和事件日志；
- A-E 线索等级、置信度、路由和 AI 执行轨迹；
- 供给人数、规则分和条件调整后释放的人数；
- 页面展示的所有业务结果。

这些数据不来自天鹅到家，不代表真实服务者，也不代表企业当前业务水平。规则分只用于解释候选排序，不是成交概率。项目中的指标目标属于待企业校准的试点假设，不可表述为已经实现的效果。

演示状态保存在当前浏览器的 `localStorage` 中；同源标签页会同步状态，但不会同步到其他浏览器、设备或企业系统。

## 六、系统做什么

当前版本已覆盖一条单城、单品类、单案件闭环：

1. 对渠道线索先执行本地联系方式和重复校验，再由 Aily、通用模型或本地策略完成 A-E 分层和明确路由；
2. 只追问影响供给计算的关键字段，并将有效线索转换为结构化需求；
3. 将需求拆为红线、必须条件、重要偏好和可协商条件；
4. 按实名认证/服务方式、档期新鲜度、接单意愿、区域、预算、到岗时间、必要技能及证据逐层计算供给；
5. 零供给时只调整白名单内的可协商条件，并展示新增供给和风险；
6. 对有效候选给出可追溯的规则分、证据和待确认缺口；
7. AI 发起服务者确认，服务者可确认时段或用标准原因拒绝；
8. 只向家庭展示已经确认意愿的人，家庭只能选择双方都可用的时段；
9. AI 将拒绝原因转成排除约束并重新匹配；
10. 时间线展示 AI、规则工具和人工动作，并支持模拟面试/上户结果回写。

## 七、系统边界

当前版本是可交互业务原型，不是生产系统。它不包含：

- 真实账号、身份认证、权限控制和多租户隔离；
- 企业数据库、飞书多维表格、飞书消息、CRM、短信、电话或真实一次性链接；
- 支付、电子合同、保险、投诉、安全审核和正式签约；
- 真实档期同步、真实服务者触达或企业数据回写；
- 自训练推荐模型、真实成交概率或经 A/B 验证的业务提升；
- 多城市、多品类、多案件并发和生产级审计。

当前 A-E 标准不是天鹅到家的正式业务规则；企业标签下发后应同步校准 Aily Workflow 和 `src/triage.ts` 中的演示策略，并重新执行标注数据评估。当前“AI 自动步骤数”等指标只反映单次本地流程，不代表企业真实转化率或降本效果。

代码已包含飞书 Aily 线索分诊适配器，但没有真实凭据和真实调用记录；这不等于已接企业飞书数据、消息或业务系统。

安全、证照和必要照护能力不会由大模型自动放宽。模型输出必须经过结构化归一化，最终需求、条件调整、推荐发送和面试选择均需要人工或双方确认。

## 八、验证和构建

运行单元测试并检查生产构建：

```powershell
npm run check
```

单独执行：

```powershell
npm run test
npm run build
```

构建完成后，如需用本地 API 同时托管生产文件：

```powershell
npm start
```

然后打开 <http://127.0.0.1:8787>。执行 `npm start` 前必须先成功执行 `npm run build`。

测试结果请记录到 `TEST_RECORD.md`，主演示流程见 `DEMO_SCRIPT.md`。

## 九、常见问题

### 端口被占用

开发网页固定使用 `5173`，API 固定使用 `8787`。先关闭之前启动的项目或对应终端，再重新运行 `npm run dev`。

### 页面不是初始状态

点击右上角“重置演示”。如果仍未恢复，可清除该网站的浏览器本地存储后刷新。

### 页面显示“飞书 Aily 待配置”或本地执行来源

这是当前无真实凭据时的正常状态，不影响核心演示。需要真实联调时按 `FEISHU_AILY_SETUP.md` 配置 `.env.local`；配置完成后仍需发起一次真实分诊并核对 Aily 执行记录。

### 配置 Aily 后仍未连接

确认 `FEISHU_APP_ID`、`FEISHU_APP_SECRET`、`FEISHU_AILY_APP_ID` 和 `FEISHU_AILY_SKILL_ID` 都不为空，应用具备 `aily:skill:write` 权限，技能已发布，并重启 `npm run dev`。状态显示已配置但请求失败时，按 `FEISHU_AILY_SETUP.md` 检查真实接口响应。

### 配置通用模型后仍未连接

确认文件名是 `.env.local`，`LLM_API_KEY` 和 `LLM_MODEL` 都不为空，并重启 `npm run dev`。模型服务还必须兼容 `/chat/completions` 请求格式。

### 终端报执行策略错误

可在 PowerShell 中改用：

```powershell
npm.cmd run dev
```
