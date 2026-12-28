# note.md 外链分享服务（WorkBuddy 部署 / 微信直访版）可行性评估与产品技术 Spec

- **日期**：2026-12-28
- **目标场景**：将 note.md 现有依赖 Cloudflare Worker（KV + R2 + Durable Objects）的外链分享能力，迁移为一个可通过 **腾讯 WorkBuddy** 生成并部署的独立网站与后端服务，支持**一人部署、多人使用**，并确保生成的分享外链可**在微信内直接打开浏览**，同时**零改造兼容 note.md 桌面端现有「设置 → 分享」协议**。
- **参考现有实现**：
  - 服务端协议：`worker/src/{index,project,project-upload,project-zip,feedback,receipt,kit,audience}.ts`
  - 桌面端客户端：`src/lib/share/*`、`src/lib/project-share/*`、`src/lib/share-guest/*`、`src/lib/plugins/share-baker.ts`

---

## 一、可行性研究结论

### 1.1 总体结论：**完全可行，但必须避开 3 个硬坑**

note.md 桌面端已原生支持自定义分享服务地址（`设置 → 分享` 中的 `share.baseUrl` 与 `share.apiKey`），客户端不绑定 Cloudflare 私有 SDK，全部通过标准 HTTPS REST API 通信。因此只需用 WorkBuddy 部署一个协议兼容的服务端 + 管理后台，即可做到：
- **部署者（你）**：在 WorkBuddy 一键生成并部署 1 套服务，绑定 **1 个已 ICP 备案的独立域名**。
- **其他 note.md 用户**：无需注册 Cloudflare、无需创建 Worker、无需买域名或备案，只需在管理页领取自己的 `API Key`，填入 note.md 的 `share.baseUrl` 与 `share.apiKey`，即可直接一键发布外链并在微信中分享打开。

但要真正做到「微信内直接稳定访问 + 完整兼容 note.md」，有 **3 个决定成败的硬约束**：

#### 硬约束 1：微信内直接访问，**不能**依赖 WorkBuddy / CloudBase / EdgeOne 默认子域名
- WorkBuddy 默认生成的 `*.app.workbuddy.host`、CloudBase 默认的 `*.tcloudbaseapp.com`、EdgeOne Pages 默认/免登录子域名（且免登录链接仅保留 60 分钟），均属于公共托管二级域名，在微信内极易被风控拦截（提示「如需浏览，请长按复制链接使用浏览器访问」或「停止访问该网页」）。
- **必须方案**：为已部署的服务绑定**已完成工信部 ICP 备案的自有域名**（例如 `https://share.yourdomain.com`）并启用 HTTPS。
  - 腾讯云 CloudBase 控制台支持申请免费备案服务码，无需单独买服务器。
  - 若新备案域名首次在微信中触发提示，通过微信拦截页「申请恢复访问」申诉一次即可放行。
- **根目录硬要求**：note.md 的项目分享客户端（`src/lib/project-share/host.ts`、`src-tauri/src/share_guest.rs`）和单文档统计信标（`src/lib/plugins/share-beacon.js` 硬编码 `/a/hit`）均要求服务挂载在**域名根路径**（`https://share.yourdomain.com/`，不可挂载在 `/share/` 子目录），且对公开链接 `GET/HEAD /:slug` **不得返回 301/302 重定向**。

#### 硬约束 2：WorkBuddy 下游部署形态选型（CloudBase 云托管 vs 云函数 vs EdgeOne）

| 维度 | 方案 A：CloudBase 云托管（CloudRun 容器）★推荐全功能 | 方案 B：CloudBase 静态托管 + 云函数（SCF）★推荐快速 MVP | 方案 C：EdgeOne Pages + Edge Functions + KV |
|---|---|---|---|
| **WorkBuddy 支持度** | 高（标准 Node.js + Dockerfile，CloudBase 连接器部署） | 极高（WorkBuddy 原生内置 CloudBase 连接器，微信扫码一键部署） | 高，但偏静态/轻动态 |
| **单文档分享（≤25 MiB HTML）** | ✅ 原生支持大请求体 + COS/云存储 | ⚠️ 云函数 HTTP 网关默认单次请求体上限约 **6 MiB**，需前端/客户端控制体积或仅支持中小文档（≤4 MiB） | ❌ KV 空间 1 GB 且最终一致（60s 延迟），不适合大 HTML |
| **媒体上传（≤50 MiB）与 Range** | ✅ 无 6 MiB 网关限制，流式写对象存储 | ❌ 超过 6 MiB 会被网关拒收（413） | ❌ 无原生大对象存储绑定 |
| **项目分享 v2（5 MiB 分片 + 32 MiB ZIP）** | ✅ 完整兼容 5 MiB 原始二进制分片 + 数据库事务 CAS | ❌ 5 MiB 二进制经网关 Base64 膨胀至 ~6.7 MiB，易超 6 MiB 限制 | ❌ 不支持大对象分片 |
| **阅读统计（替代 Durable Objects）** | ✅ 数据库原子自增（MySQL/PostgreSQL/云数据库） | ✅ 云数据库 `$inc` 原子自增 | ❌ KV 写入并发丢数 |
| **自定义备案域名 + HTTPS** | ✅ 支持 | ✅ 支持 | ✅ 支持 |
| **运维与成本** | Serverless 容器按量计费、空闲可缩容至 0 | 纯 Serverless 按量计费 | 边缘按量计费 |

> **选型建议**：
> - 如果希望 **100% 兼容 note.md 全部外链能力**（含大图/短视频、25 MiB 复杂长文、项目分享 HTML/Markdown 与协作回传），优先选 **方案 A（Node.js 服务 + CloudBase 云托管 CloudRun + 对象存储 COS + 数据库）**（或腾讯云 Lighthouse 轻量应用服务器）。
> - 如果希望 **今天立刻在 WorkBuddy 上零配置跑通「单文档外链 + 微信打开 + 多人分发 Key」MVP**，可先用 **方案 B（CloudBase 云函数 + 云数据库 + 云存储）** 跑通 Phase 1（注意单文档与图片控制在 4 MiB 内），后续无缝切到 CloudRun 容器升级支持大文件与项目分享（Phase 2）。

#### 硬约束 3：微信 WebView 内阅读体验的 5 处已知短板（本服务直接兜底）
调研 note.md 现有产物后发现以下 5 处影响微信内访问的问题，**可在服务端直接透明修复，无需等待 note.md 客户端改版**：
1. **默认微信分享卡片图打不开**：note.md 单文档烘焙器将默认 `og:image` 硬编码为 `https://raw.githubusercontent.com/wizlijun/note.md/main/src-tauri/icons/64x64.png`，国内微信服务器抓取基本超时。→ **本服务在 `/publish` 入库时将其自动重写为本服务同源的 `https://<host>/assets/og-default.png`（300×300 PNG）**。
2. **单文档数学公式字体 410 缺失**：note.md 单文档内联了原始 `katex.min.css`（引用相对路径 `fonts/KaTeX_*.woff2`），但旧 CF Worker 未托管 `/fonts/*`。→ **本服务内置静态目录 `/fonts/KaTeX_*.woff2`（`Cache-Control: public, max-age=31536000, immutable`）**，单文档公式在微信内立刻恢复清晰排版。
3. **单文档「永不过期」选项在旧 Worker 中失效**：旧 Worker 在非项目单文档传 `expires_in_seconds: null` 时仍强制回退为 7 天。→ **本服务按策略真正支持永不过期（或按用户配额上限生效）**。
4. **微信内不支持 `notemd://` 唤端与 `<a download>` 下载 ZIP**：项目分享页内的「在 note.md 中打开」深链和附件下载在微信内置 WebView 会被拦截。→ **当请求 UA 包含 `MicroMessenger` 时，服务端可选注入轻量顶部/底部提示条（「如需下载源码包或协作编辑，请点击右上角选择在浏览器中打开」），纯阅读不受任何影响**。
5. **项目分享页缺少 Open Graph Meta**：note.md 项目分享 HTML 未输出 `og:title` / `og:description` / `og:image`。→ **本服务发布项目入口时自动在 `<head>` 补齐标准 `og:*` 标签，提升微信转发卡片展示效果**。

---

## 二、系统架构与分期范围

### 2.1 系统角色与定位（一人部署，多人共用）
本系统包含两部分，部署在**同一个已备案域名根路径**（如 `https://share.yourdomain.com`）下：
1. **协议兼容 API 层（供 note.md 桌面端直连）**：完全兼容 note.md 的 `share.baseUrl` + `share.apiKey` 接口协议。
2. **Web 管理台（`/console` 或 `/` 首页）**：
   - **管理员**：创建/禁用/重置用户 API Key、设置单用户存储与分享数量配额、查看全站分享清单与违规一键下架、查看全站阅读统计。
   - **普通用户**：使用分配的 API Key（或管理员邀请码注册）登录查看「我的分享列表」、一键复制微信访问链接/生成二维码、查看单篇阅读时长与读者数、延长有效期或撤回外链、复制 note.md 配置参数。

### 2.2 分期交付策略
- **Phase 1（MVP — 立即可用，覆盖 90% 外链刚需）**：
  - 多用户鉴权与管理台（`/`、`/console`、`/api/admin/*`、`/api/me/*`）
  - 单文档 HTML 分享（`POST /publish`、`GET/HEAD/DELETE /:slug`）
  - 图片/媒体外链（`POST /upload`、`GET/HEAD/DELETE /f/:id.:ext`）
  - 受众阅读统计（`POST /a/hit`、`POST /a/session`、`GET /a/stats`、`POST /a/stats-batch`、`GET /a/stats-all`、`GET /a/sessions`）
  - 微信直访专项兜底（`/fonts/KaTeX_*.woff2`、`/assets/og-default.png`、`og:image` 自动重写、安全头与限流）
- **Phase 2（完整对齐 — 需 CloudRun 容器或 Lighthouse）**：
  - 项目分享 v2 分片直传协议（`/project/:slug/upload/begin|part|seal|commit|status`、`/project/:slug/version`、`/project/:slug/download`）
  - 访客协作反馈与主人审阅回执（`POST /feedback/:slug`、`GET /feedback`、`GET /feedback/:projectId/:submissionId`、`GET/PUT/DELETE /feedback/:slug/receipt/:submissionId`）
  - 浏览器增强编辑器资源托管（`PUT/GET/HEAD /_kit/share-editor(-mermaid)?.<sha256>.(js|css)`）
  - 可选：微信 JS-SDK 签名接口（若管理员有已认证服务号，可配置 `WX_APPID` + `WX_APPSECRET` 自定义转发卡片标题/摘要/缩略图）

---

## 三、核心技术规格（供 WorkBuddy 直接实现）

### 3.1 技术栈推荐
- **后端框架**：Node.js 20+ + **Hono**（或 Express / Fastify），TypeScript；所有 HTTP 处理使用标准 Web Fetch / 流式接口，便于部署到 CloudBase 云托管（CloudRun）或轻量服务器。
- **前端管理台**：Vite + React（或 Vue 3）+ Tailwind CSS，打包为静态资源挂载在 `/console/*` 与 `/assets/*`（**严禁占用根路径 `/:slug` 正则空间**，即管理台路径不得匹配 `YYYY-MM-DD-...`）。
- **数据库**：
  - CloudRun / Lighthouse 推荐：**PostgreSQL / MySQL / SQLite（WAL 模式）**（Prisma 或 Drizzle ORM）；
  - CloudBase 一体化方案：**CloudBase 云数据库（Document DB）**。
- **大文件对象存储**：**腾讯云 COS / CloudBase 云存储**（存 HTML 正文、媒体二进制、项目 ZIP 与分片、`_kit/` 资源），支持 `Range` 字节流读取与直删。

### 3.2 鉴权与多用户隔离设计（零改 note.md 兼容）
note.md 客户端发送的鉴权头固定为：
```http
Authorization: Bearer <api_key>
```
本服务将原有的单全局 `SHARE_API_KEY` 升级为**多用户 API Key 表**：
- 管理员保留 1 个初始 `ADMIN_BOOTSTRAP_TOKEN`（环境变量注入），登录后可创建多个用户 Key（格式 `nmd_<32位随机字符>`），数据库仅存 `key_hash = sha256(api_key)` 与 `key_prefix`（如 `nmd_ab12...`）。
- 请求携带 `Authorization: Bearer <key>` 时，按 `sha256(key)` 查 `api_keys` 表：
  - 不存在或 `disabled = true` → 返回 `401 Unauthorized`。
  - 命中后得到 `owner_id` 与配额（`max_shares`, `max_storage_bytes`, `max_ttl_seconds`）。
- **跨用户隔离与兼容**：
  - `slug` 全局唯一（或按 `edit_token` 校验归属）：用户 A 发布的 `slug`，用户 B 即使猜中 `slug` 也无法覆盖（`409 slug_conflict`）或删除（`403`）。
  - 保留原有 `edit_token`（正则 `^[a-zA-Z0-9]{16,128}$`）二道校验，确保 note.md 客户端的本地 `share_db.json` 覆盖更新、撤回与冲突提示行为与 CF Worker **100% 一致**。
  - `/a/stats*` 仅返回当前 `owner_id` 名下的分享统计（管理员 Key 可查全站）。

### 3.3 全局 CORS 与通用规则
所有非静态页面接口（及全局 `OPTIONS` 预检）必须返回：
```http
Access-Control-Allow-Origin: *
Access-Control-Allow-Methods: GET, HEAD, POST, PUT, DELETE, OPTIONS
Access-Control-Allow-Headers: authorization, content-type, x-feedback-token, x-edit-token, x-publication-id, x-snapshot-id, x-upload-session, x-artifact, x-part-number
Access-Control-Max-Age: 86400
```
- `OPTIONS *` 统一返回 `204 No Content`。
- `Slug` 合法正则（须与 note.md 完全一致）：
  `^\d{4}-\d{2}-\d{2}-[a-z0-9-]{1,50}(?:-[a-zA-Z0-9]{2,4})?$`
- `edit_token` 合法正则：`^[a-zA-Z0-9]{16,128}$`
- 公开访问页 `GET/HEAD /:slug` 与 `/f/:id.:ext` **严禁 301/302 重定向**，必须直接返回 `200`（或 `206` / `410`）。
- 所有公开分享响应头附加 `X-Robots-Tag: noindex`。

### 3.4 Phase 1 HTTP API 精确契约

#### 1) 单文档 HTML 分享
- **`POST /publish`**（鉴权：`Bearer <api_key>`）
  - Request Body (`application/json`, 上限 25 MiB；若用 SCF 云函数 MVP 则设 4 MiB 并明确返回 `413`)：
    ```json
    {
      "slug": "2026-12-28-my-note-a1b",
      "edit_token": "<16-128 alnum>",
      "html": "<!doctype html>...",
      "expires_in_seconds": 604800,
      "metadata": {
        "original_filename": "my-note.md",
        "source_ext": "md",
        "src": "notes/my-note.md"
      }
    }
    ```
    - `expires_in_seconds` 为 `null` 或省略且用户配额允许永久时 → 永不过期（`expires_at: null`）；若为正整数须 `>= 60`（默认 7 天 `604800`）。
    - **微信优化处理**：发布入库前，将 HTML 中默认的 `https://raw.githubusercontent.com/wizlijun/note.md/main/src-tauri/icons/64x64.png` 替换为 `https://<host>/assets/og-default.png`；若 `<meta property="og:title">` 缺失则从 `<title>` 补齐。
    - 校验：若 `slug` 已存在且 `owner_id` 或 `edit_token_hash` 不一致，返回 `409 {"error":"slug_conflict"}`；一致则覆盖更新并保留原 `created_at`。
  - Response `200 OK`：
    ```json
    {
      "slug": "2026-12-28-my-note-a1b",
      "edit_token": "<same edit_token>",
      "url": "https://<host>/2026-12-28-my-note-a1b",
      "expires_at": "2027-01-04T05:00:00.000Z"
    }
    ```

- **`GET / HEAD /:slug`**（公开，匹配 `SLUG_RE`）
  - 不存在、已撤回或 `expires_at < now` → 返回 `410 Gone` + 友好的中文/英文双语过期提示 HTML 页。
  - 正常返回 `200 OK`：
    - `Content-Type: text/html; charset=utf-8`
    - `Cache-Control: public, max-age=300`（项目分享返回 `no-store`）
    - `X-Robots-Tag: noindex`
    - `HEAD` 请求仅返回头与 `Content-Length`，不返回 Body（供微信/聊天工具探活）。

- **`DELETE /:slug`**（鉴权：`Bearer <api_key>`）
  - Request Body：`{ "edit_token": "..." }`
  - 不存在返回 `404`（note.md 客户端将 `404` 视为撤回成功）；`owner_id` 或 `edit_token` 不匹配返回 `403`；成功删除记录与对象存储文件并返回 `204 No Content`。

#### 2) 图片与媒体外链
- **`POST /upload`**（鉴权：`Bearer <api_key>`）
  - Headers：`Content-Type`（白名单：`image/jpeg`, `image/png`, `image/gif`, `image/webp`, `image/svg+xml`, `image/avif`, `image/heic`, `image/heif`, `video/mp4`, `video/webm`, `video/quicktime`）、`X-Edit-Token`（必填）、`X-Filename`（可选）、`X-Expires-In`（可选，≥60 或 `never`）。
  - Body：原始二进制字节流（上限 50 MiB），服务端**必须校验文件头 Magic Bytes** 与声明的 `Content-Type` 一致（不符返回 `415`）。
  - 生成 12 位 `[a-z0-9]` 随机 ID，存入对象存储 `f/<id>.<ext>`。
  - Response `200 OK`：
    ```json
    {
      "id": "a1b2c3d4e5f6",
      "ext": "png",
      "url": "https://<host>/f/a1b2c3d4e5f6.png",
      "edit_token": "<same>",
      "expires_at": "2027-01-04T05:00:00.000Z",
      "size_bytes": 123456
    }
    ```

- **`GET / HEAD /f/:id.:ext`**（公开）
  - 过期时惰性删除并返回 `410`。
  - 支持 `Range: bytes=...` 分段读取（返回 `206 Partial Content` + `Content-Range` + `Accept-Ranges: bytes`，保证微信内视频播放正常）。
  - 响应头：`Cache-Control: public, max-age=31536000, immutable`、`X-Content-Type-Options: nosniff`、`X-Robots-Tag: noindex`；若为 `svg` 额外强制 `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; img-src data:` 与 `Content-Disposition: inline`（防 XSS）。

- **`DELETE /f/:id.:ext`**（鉴权：`Bearer <api_key>`）
  - Request Body：`{ "edit_token": "..." }` → 成功返回 `204`，不匹配 `403`，不存在 `404`。

#### 3) 静态兜底资源（微信阅读体验修复）
- **`GET /fonts/KaTeX_*.woff2`**（公开，`immutable` 强缓存）：内置 KaTeX 0.16.x 全套 `.woff2` 字体文件，彻底修复单文档公式字体 410。
- **`GET /assets/og-default.png`**（公开，`immutable` 强缓存）：300×300 note.md 品牌分享卡片默认缩略图。

#### 4) 阅读受众统计（兼容 `share-beacon.js` 与 note.md Insights）
- **`POST /a/hit`**（公开，不鉴权；兼容 `navigator.sendBeacon` 的 `text/plain` 或 `application/json`）
  - Body：`{ "slug": "...", "visitor_id": "...", "delta_ms": 5000, "ts": 1735360000000 }`（`delta_ms` 限 `0..60000`）。
  - 仅在 `slug` 存在时累加总阅读时长、按天/小时统计及 `visitor_id` 去重读者数；返回 `204`。
- **`POST /a/session`**（公开）
  - Body：`{ "slug": "...", "session_id": "...", "start_ts": ..., "end_ts": ..., "active_ms": ... }`（`active_ms` 限 ≤ 30 min，单 slug 每天保留 ≤500 条、滚动保留 30 天）→ `204`。
- **`GET /a/stats?slug=&from=&to=`**（`Bearer`）→ `{ total_ms, unique_readers, days, src }`
- **`POST /a/stats-batch`**（`Bearer`，Body `{ slugs: string[], from?, to? }`，≤500 个）→ `{ stats: Record<slug, ...> }`
- **`GET /a/stats-all?from=&to=`**（`Bearer`，默认最近 30 天，≤400 天）→ 全量按天聚合结果
- **`GET /a/sessions?slug=&from=&to=`**（`Bearer`）→ `{ sessions: [{ start, end, ms }] }`

### 3.5 Phase 2 HTTP API（项目分享 + 协作回传，CloudRun / Lighthouse 启用）
与 `worker/src/{project,project-upload,feedback,receipt,kit}.ts` 保持 100% 路由与字段一致：
- **项目发布 v2 分片直传**（`Bearer` + `edit_token`）：
  - `POST /project/:slug/upload/begin`（控制 JSON ≤16 KiB，校验 5 MiB 分片计划 + MD5 + SHA-256，数据库事务 CAS 注册会话）
  - `POST /project/:slug/upload/part`（原始二进制分片 + `X-Edit-Token`, `X-Publication-Id`, `X-Upload-Session`, `X-Artifact`, `X-Part-Number`，写入 COS 分片上传或临时对象）
  - `POST /project/:slug/upload/seal`（完成分片合并并校验总字节数与 ETag/SHA-256）
  - `POST /project/:slug/upload/commit`（原子切换 `active` 快照指针并异步清理旧对象）
  - `POST /project/:slug/upload/status`（查询状态并执行惰性清理）
- **项目公开读取**（公开）：
  - `GET/HEAD /:slug`（优先返回 R2/COS 活跃项目 HTML，带 `Cache-Control: no-store`；若缺 `og:*` 则自动补齐）
  - `GET/HEAD /project/:slug/version` → `{ schemaVersion: 1, project_id, snapshotId, archiveReady, expires_at }`
  - `GET/HEAD /project/:slug/download` → `application/zip`（`Content-Disposition: attachment`）
- **访客协作反馈与审阅回执**：
  - `POST /feedback/:slug`（`X-Feedback-Token` 与 `feedback_token_hash` 比对，≤5 MiB，按 `submissionId` 幂等落库）
  - `GET /feedback?project_id=&cursor=`（`Bearer`，分页返回 `submissionId` 列表）
  - `GET /feedback/:projectId/:submissionId`（`Bearer`，返回完整反馈 JSON）
  - `GET /feedback/:slug/receipt/:submissionId`（`X-Feedback-Token`）
  - `PUT / DELETE /feedback/:slug/receipt/:submissionId`（`Bearer`，≤64 KiB）
- **增强编辑器 Kit**：
  - `PUT /_kit/share-editor(-mermaid)?.<sha256>.(js|css)`（`Bearer`，≤8 MiB，校验 SHA-256）
  - `GET / HEAD /_kit/...`（公开，`immutable` 缓存）

---

## 四、数据模型设计

### 核心表结构（SQL / 文档数据库通用）
1. **`users_api_keys`**
   - `id` (PK), `name` (用户昵称/备注), `role` (`'admin' | 'user'`), `key_hash` (UNIQUE, SHA-256), `key_prefix` (展示用前 8 位), `disabled` (bool), `max_shares` (默认 200), `max_storage_bytes` (默认 500 MiB), `default_ttl_days` (默认 30，可设 `null` 永久), `created_at`, `last_used_at`
2. **`shares`**（单文档分享）
   - `slug` (PK), `owner_id` (FK), `edit_token_hash`, `object_key` (COS 路径 `shares/<slug>.html`), `title` (从 HTML 提取), `original_filename`, `source_ext`, `src`, `size_bytes`, `created_at`, `updated_at`, `expires_at` (nullable, indexed), `revoked_at` (nullable)
3. **`media_files`**（图片/视频）
   - `id` (PK, 12位), `ext`, `owner_id` (FK), `edit_token_hash`, `object_key` (`f/<id>.<ext>`), `mime_type`, `original_filename`, `size_bytes`, `created_at`, `expires_at` (nullable, indexed)
4. **`audience_daily`**（按日聚合统计）
   - `(slug, day_utc)` (复合 PK), `total_ms`, `hits`, `unique_visitors`（辅表 `audience_visitors(slug, day_utc, visitor_hash)` 去重）
5. **`audience_sessions`**（离散阅读段，定时清理 30 天前记录）
   - `id`, `slug`, `session_id`, `day_utc`, `start_ts`, `end_ts`, `active_ms`
6. **`project_shares` / `project_feedback` / `project_receipts`**（Phase 2）
   - 分别保存项目状态 JSON（带 `version` 乐观锁字段实现 CAS）、反馈信封与审阅回执。

---

## 五、管理后台网站页面设计（WorkBuddy 一并生成）

所有页面挂载在 `/console`（访问根路径 `/` 时自动跳转 `/console`，注意 `/` 不匹配 `SLUG_RE`，不会与 `/:slug` 冲突）：
1. **登录页（`/console/login`）**：输入管理员口令或个人 API Key 登录（浏览器存 HttpOnly Cookie 或 Session）。
2. **我的分享（`/console/shares`）**：
   - 展示本人已发布的全部外链：标题、Slug、大小、创建时间、过期时间、累计阅读人数与阅读时长。
   - 操作按钮：**复制链接**、**生成微信扫码二维码**、**新窗口预览**、**续期/改有效期**、**一键撤回（删除）**。
3. **接入 note.md 指引页（`/console/setup`）**：
   - 一键复制 `Base URL`（当前站点根域名 `https://<host>`）与当前用户的 `API Key`。
   - 图文 3 步指引：打开 note.md → `设置 → 分享` → 填入 `分享服务地址` 与 `API Key` → 在任意笔记点击「分享」即可生成微信可直访外链。
4. **管理员面板（`/console/admin`，仅 `admin` 角色可见）**：
   - 用户 API Key 管理：新建用户（生成一次性明文 Key 弹窗复制）、设置配额、启用/吊销 Key。
   - 全站内容审核与风控：按最新/访问量/体积排序查看所有分享，支持违规内容**一键紧急下架（立即返回 410）**，避免单篇违规连累整个已备案域名在微信被封。
   - 定时清理任务状态（清理已过期的 `shares` 与 `media_files` 对象释放 COS 空间）。

---

## 六、微信内直接访问合规、安全与上线 Checklist

### 6.1 微信内直访必备条件（上线前逐项核对）
- [ ] **独立已备案域名**：绑定至 CloudRun / CloudBase，**不使用** `*.app.workbuddy.host` / `*.tcloudbaseapp.com` / `*.edgeone.app` 作为正式分享域名。
- [ ] **全站 HTTPS**：配置有效 SSL 证书（CloudBase/腾讯云免费自动续期证书），TLS 1.2+，无混合内容（HTTP 图片告警）。
- [ ] **无重定向**：`curl -I https://share.yourdomain.com/<slug>` 直接返回 `HTTP/2 200`，禁止 301/302。
- [ ] **微信卡片实测**：在微信聊天窗口发送 `https://share.yourdomain.com/<slug>`，验证：
  - 点击后直接在微信内置 WebView 打开，无「请复制到浏览器打开」拦截；
  - 标题、正文、图片、KaTeX 数学公式、Mermaid 图表（预渲染 SVG）、深浅色模式渲染正常；
  - 转发为卡片时标题、摘要与默认缩略图（`/assets/og-default.png`）正常显示。
- [ ] **新域名首次拦截申诉**：若刚备案的新域名首次在微信打开出现安全提示，点击页面底部「申请恢复访问」提交备案号与站点说明，通常 1–2 个工作日内放行。

### 6.2 内容安全与防滥用（共享服务必须具备！）
多人共用同一个已备案域名时，**只要有一篇违规页面被举报，整站域名都可能被微信封禁**。因此本服务比单人 CF Worker 必须多做 4 道防线：
1. **严格白名单发 Key**：禁止开放匿名公开注册，仅由管理员签发实名备注的 API Key，每篇分享可追溯到具体 `owner_id`。
2. **上传频控与配额**：单 Key 限流（例如每分钟 ≤ 20 次发布/上传）、单用户总容量与总篇数封顶。
3. **管理员一键熔断下架**：后台一键下架任意 `slug`，立即生效返回 `410`（静态 CDN 缓存 `max-age=300`，撤回/下架时可触发缓存刷新或改用 `max-age=60`）。
4. **可选内容安全初检**：接入腾讯云文本/图片内容安全（TMS/IMS）或敏感词黑名单拦截（在 `/publish` 与 `/upload` 入库前异步或同步检测），保护域名信誉。

---

## 七、可直接发给 WorkBuddy 的构建 Prompt 模板

> 你可以直接把下面这段提示词连同本 Spec 文档一起交给 WorkBuddy，让它分两步生成并部署：

```text
请严格按照附件 Spec《note.md 外链分享服务（WorkBuddy 部署 / 微信直访版）》构建并部署一个全栈 Web 应用（Phase 1 完整版，并预留 Phase 2 项目分享模块结构）：

1. 部署目标：优先使用腾讯云 CloudBase 云托管（CloudRun，Node.js 20 + Dockerfile）+ 腾讯云对象存储（COS / CloudBase 云存储）+ 数据库（SQLite/PostgreSQL/云数据库），支持后续绑定已 ICP 备案的自有域名根路径。
2. 后端服务（Hono + TypeScript）：
   - 100% 严格实现 Spec 第 3.3–3.4 节的 note.md 兼容 API：
     * POST /publish、GET/HEAD/DELETE /:slug（严格匹配 SLUG_RE，无重定向，支持永不过期与自定义 TTL，409/403/404/410/413 状态码与 JSON 结构完全一致）
     * POST /upload、GET/HEAD/DELETE /f/:id.:ext（严格 Magic Bytes 校验、Range 206 支持、SVG CSP 隔离、过期惰性清理）
     * POST /a/hit、POST /a/session、GET /a/stats、POST /a/stats-batch、GET /a/stats-all、GET /a/sessions
     * 全局 CORS（含所有 x-edit-token / x-feedback-token 等自定义头）与 OPTIONS 204
   - 微信直访专项兜底：
     * 静态托管 /fonts/KaTeX_*.woff2（取自 katex@0.16.x）与 /assets/og-default.png（300x300）
     * POST /publish 入库时自动将默认 GitHub Raw og:image 重写为同源 /assets/og-default.png
   - 多用户 API Key 鉴权与配额限流：用 sha256 哈希存储多用户 API Key（兼容 Authorization: Bearer <key>），支持 ADMIN_BOOTSTRAP_TOKEN 初始化管理员。
3. 前端管理台（挂载在 /console，根路径 / 自动跳转 /console，严禁干扰 /:slug 路由）：
   - 登录页（管理员口令 / 个人 API Key 登录）
   - 「我的分享」页（列表、二维码、复制链接、阅读统计、延期、撤回）
   - 「接入 note.md」配置引导页（一键复制 Base URL 与 API Key）
   - 「管理员后台」（签发/吊销用户 Key、配额管理、全站分享审核与一键下架）
4. 提供完整的单元测试（覆盖 /publish、/:slug、/upload、/f/:id.:ext Range、/a/hit 与多用户隔离），并在本地验证通过后生成一键部署配置（Dockerfile + 环境变量说明 + 绑定自定义已备案域名步骤）。
```
