# FamilyBudget Web 开发与维护

> 本文档面向开发者与维护者，说明架构、本地运行、Supabase 配置、部署发布和工程约定。
> 数据库迁移、分类体系和 SQL 细节见 [DATABASE.md](DATABASE.md)；
> 测试细节见 [TESTING.md](TESTING.md)；备份恢复见 [BACKUP.md](BACKUP.md)。

---

## 1. 技术架构

```text
手机 Safari / 桌面浏览器 / 主屏幕 PWA
                │
                ▼
FamilyBudget Web（React + TypeScript + Vite + vite-plugin-pwa）
                │
        ┌───────┼─────────┐
        ▼       ▼         ▼
 Supabase Auth  PostgREST  Realtime
（邮箱登录）    （RLS 数据） （家庭实时同步）
        │
        ▼
 Supabase PostgreSQL（RLS / RPC / 触发器）
                │
        ▼
 GitHub Pages（静态资源 + 404 回落）
 GitHub Actions（CI / 部署 / 每日提醒 / 自动备份）
```

- **前端**：React 19 + TypeScript + Vite 8 + `vite-plugin-pwa`
- **后端**：Supabase Auth、PostgrES（RLS、RPC、触发器）、PostgREST、Realtime
- **部署**：GitHub Pages（`main` 分支 push 自动部署）
- **提醒**：GitHub Actions 定时任务 + Web Push（VAPID）
- **备份**：GitHub Actions 加密备份 + `scripts/restore-backup.mjs`

---

## 2. 目录结构（主要部分）

```text
FamilyBudgetWeb/
├── src/
│   ├── App.tsx                 # 应用状态、路由栈、详情/统计/离线队列调度
│   ├── main.tsx                # React 入口 + ErrorBoundary
│   ├── components/             # 页面与共享组件
│   │   ├── Icons.tsx           # 统一暖色圆角线稿功能图标
│   │   ├── CategoryGlyph.tsx   # 分类图标渲染 + emoji 回退
│   │   ├── categoryGlyphData.ts# 62 个模板分类线稿数据
│   │   ├── Home.tsx / Stats.tsx / MonthTransactions.tsx
│   │   ├── TransactionForm.tsx / AddTransaction.tsx / EditTransaction.tsx
│   │   ├── BudgetSettings.tsx / CategorySettings.tsx / TagSettings.tsx
│   │   ├── RecurringPage.tsx / ActivityPage.tsx / ReminderSettings.tsx
│   │   ├── AccountMenu.tsx / ChangeEmailPage.tsx / ChangePasswordPage.tsx
│   │   └── DataPage.tsx / FamilyPage.tsx / OutboxPanel.tsx
│   ├── lib/
│   │   ├── supabase.ts         # Supabase 客户端（PKCE；恢复密码用隐式客户端）
│   │   ├── data.ts             # 查询、写入、导入导出、离线同步 RPC 封装
│   │   ├── budget.ts           # 预算/周期/结转/投影领域逻辑
│   │   ├── categoryTree.ts     # 分类树、归档、选择器
│   │   ├── categoryTemplate.ts # v3 分类模板与默认值
│   │   ├── tags.ts             # 标签校验、颜色、统计
│   │   ├── activityBudget.ts   # 活动预算进度与独立模式
│   │   ├── recurring.ts        # 周期规则与到期计算
│   │   ├── outbox.ts           # 离线队列、冲突检测
│   │   ├── cache.ts            # 本地用户缓存 + 时间范围缓存
│   │   ├── timeRange.ts        # 本月/最近三个月/预算年度/自定义范围
│   │   ├── pagination.ts       # PostgREST 循环分页
│   │   ├── errors.ts           # 统一中文错误映射
│   │   ├── importLimits.ts     # 导入大小/条数上限
│   │   ├── push.ts             # Web Push 工具
│   │   ├── csv.ts              # CSV 解析/导出
│   │   ├── useDialogA11y.ts    # 对话框焦点/Esc 语义
│   │   └── __tests__/          # Vitest 单元测试
│   └── styles.css
├── e2e/app.spec.ts             # Playwright E2E
├── supabase/
│   ├── migrations/             # 0001–0028 SQL 迁移
│   ├── tests/                  # PostgreSQL SQL 集成测试
│   ├── email-templates/        # 认证邮件中文 HTML 模板
│   ├── deploy.sh / query.sh    # Management API 执行 SQL
│   ├── apply-email-templates.sh# 应用认证邮件模板
│   └── README.md               # 数据库迁移与脚本索引
├── docs/                       # 本目录文档
├── scripts/                    # 备份/恢复/提醒/删除账号/构建辅助
├── .github/workflows/          # ci.yml / deploy.yml / backup.yml / budget-reminders.yml
├── CHANGELOG.md                # 更新日志（按次记录问题/处理/验证）
└── 开发文档.md                  # 历史开发过程记录
```

---

## 3. 本地开发

```bash
cd /Users/yang/reader/FamilyBudgetWeb
npm install
npm run dev
```

打开 `http://127.0.0.1:5173/`。

常用命令：

```bash
npm run dev            # Vite 开发服务器
npm run check          # tsc --noEmit + vitest run
npm run lint           # ESLint
npm run format:check   # Prettier 检查
npm test               # 单元测试
npm run test:e2e       # Playwright E2E（本地用系统 Chrome：PLAYWRIGHT_CHANNEL=chrome）
npm run test:db        # PostgreSQL 16 SQL 集成测试（本机 initdb 或 Docker，见 TESTING.md）
BASE_PATH=/FamilyBudgetWeb/ npm run build   # 生产构建（含 dist/404.html）
```

### 环境变量

默认使用已部署的 BudgetApp Supabase 项目，配置在 `src/lib/supabase.ts`。
如需切换项目，在本地创建 `.env.local`：

```bash
VITE_SUPABASE_URL=https://xxxx.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_xxx
```

- Publishable Key 是客户端公开密钥，数据安全由 RLS 保证；
- **不要把 `service_role` / secret key 放进前端或提交到仓库**；
- `supabase/.env`（本地）用于 Management API 脚本，已 gitignore，模板见 `supabase/.env.example`；
- 其他本地服务端密钥：`SUPABASE_SERVICE_ROLE_KEY`、VAPID 私钥等只保存在本机/CI Secrets。

### PWA 与离线相关

- `vite-plugin-pwa` 使用 `registerType: 'prompt'`；
- 构建生成 `dist/sw.js`、`dist/workbox-*.js` 和 `dist/404.html`；
- 自定义推送处理脚本 `public/push-sw.js`；
- 页面内置静态启动页（`index.html`），JS 加载前不会白屏；
- 更新提示由 `useRegisterSW` 管理，账户页提供检查更新与强制刷新。

---

## 4. Supabase 配置

### 认证与 URL

当前项目 Auth URL 配置：

```text
Site URL: https://yangplainman.github.io/FamilyBudgetWeb/
Redirect URLs:
  https://yangplainman.github.io/FamilyBudgetWeb/
  http://localhost:5173
  http://127.0.0.1:5173
```

- 注册确认邮件回到网页版，点击链接确认后自动登录；
- 主客户端使用 PKCE 流程；
- 忘记密码邮件使用独立的隐式（implicit）客户端，使恢复链接可以在手机或电脑任意浏览器打开；
- 跨设备恢复链接的 tokens 由 `src/lib/authRecovery.ts` 与 App 的 `implicitRecoveryTokensFromLocation` 消费。

### 认证邮件模板

模板位于 `supabase/email-templates/`，包括：

- 注册确认（`confirmation.html`）
- 更换邮箱确认（`email-change.html`）
- 重置密码（`recovery.html`）
- 密码修改通知（`password-changed-notification.html`）
- 邮箱修改通知（`email-changed-notification.html`）

应用方式：

```bash
# 需要 SUPABASE_ACCESS_TOKEN（可在 supabase/.env 或环境变量中）
./supabase/apply-email-templates.sh
```

邮件模板通过 Management API 更新到 Supabase Auth 配置；
模板中使用 Supabase 变量：`.ConfirmationURL`、`.NewEmail`、`.OldEmail`、`.Email`、`.SiteURL`。
SMTP 发件人为 `FamilyBudgetWeb <yangapplework@icloud.com>`。

### 密码/邮箱安全

- 修改密码：前端先调用 `signInWithPassword` 验证当前密码，然后调用 `updateUser({ password })` 直接设置新密码（新密码输入两遍，无需邮件确认）；忘记密码仍走 `requestPasswordReset` 邮件恢复链接 + `ResetPassword` 页面；
- 修改邮箱：`updateUser({ email }, { emailRedirectTo })`；
- 项目开启了 Secure Email Change，新旧邮箱均可能需要点击确认邮件；
- 错误文案由 `src/lib/errors.ts` 的 `userError` 统一映射为中文。

---

## 5. 开发与发布流程

项目采用普通的本地开发流程，不依赖自定义快捷命令：

1. 先确认需求和验收标准，有不清楚的地方先向用户确认；
2. 在本地修改代码和文档；
3. 运行格式检查、静态检查、单元测试、E2E 和构建；
4. 本地自测确认效果后，再提交到 git 并推送到 `main`；
5. 等待 GitHub Actions 的 CI 与 Deploy 工作流完成，并在线上验证版本。

提交前至少运行：

```bash
npm run format:check
npm run lint
npm run check
PLAYWRIGHT_CHANNEL=chrome npm run test:e2e
BASE_PATH=/FamilyBudgetWeb/ npm run build
```

> 发布前请先确认没有未完成的本地改动，并检查版本号（见下文“版本号管理”）。

## 6. 部署与发布

### GitHub Pages

已经部署完成，当前状态：

```text
仓库：https://github.com/YangPlainMan/FamilyBudgetWeb（public）
Pages：https://yangplainman.github.io/FamilyBudgetWeb/
工作流：.github/workflows/deploy.yml（每次 push main 自动部署）
```

更新流程：

```bash
cd /Users/yang/reader/FamilyBudgetWeb
git add .
git commit -m "描述改动"
git push
```

GitHub Actions 会自动构建并发布；手机上刷新页面即可，添加到主屏幕的 PWA 也会提示更新。

- 工作流会把仓库名作为 `BASE_PATH`；如果部署到根仓库或自定义域名，需要修改工作流里的 `BASE_PATH`；
- 应用版本号来自 `package.json` 的 `version`，构建时注入；账户页底部显示 `版本 x.y.z`。

### 部署顺序与数据库闸门

**涉及新前端读取新表/新 RPC 时，先执行对应 Supabase 迁移并核对数据，再部署前端。**

- `0012`：原子写入 RPC、乐观锁、软删除（先于使用新 RPC 的前端）；
- `0014`：离线创建 `p_id`、周期交易、Web Push 表/RPC；
- `0015`：分类 v3 模板；
- `0016`：活动预算表/RPC；
- `0017` / `0018`：历史旧分类流水映射；
- `0019`：家庭级分类预算结转开关（先于前端结转开关上线）；
- `0025`：预算保存原子 RPC `save_budget_atomic`（先于新前端保存预算）；
- `0026` / `0027`：流水 RPC 分类校验与预算分类归属触发器（建议先于新前端执行）。

详细迁移清单、前置检查与指纹核对 SQL 见 [DATABASE.md](DATABASE.md) 和 [../supabase/README.md](../supabase/README.md)。

### 更新与版本

- 每次 push `main`，GitHub Actions 自动部署；
- 检测到新版本时页面顶部出现「发现新版本 → 立即更新」；
- 账户页提供：
  - **检查更新**：显示检查中 / 已是最新 / 发现新版本（立即更新）/ 失败重试；
  - **强制刷新（清除缓存）**：清除 Service Worker 与 Cache Storage 后重载，云端数据不受影响；
- 如果手机主屏幕仍是旧版：
  1. 从后台完全关闭 PWA 再重新打开；
  2. Safari 打开线上地址下拉刷新；
  3. 账户页 → 检查更新 → 仍无效则强制刷新；
  4. 仍无效时删除主屏幕图标后重新「添加到主屏幕」（云端数据不会丢）。

### 版本号管理

- 当前正式版本：`1.0.6`（`package.json`）；
- 账户页底部显示 `版本 1.0.6`；以后发布只需递增 `package.json` 版本号：
  - 修复类：`1.0.3`
  - 功能类：`1.1.0`
  - 不兼容大版本：`2.0.0`
- 「检查更新」提示已是最新版本时也会显示当前应用版本号；
- 发布前同步更新 `CHANGELOG.md` 和必要时更新 `README.md` / `docs/USER_GUIDE.md`。

### 定时任务与备份

- `.github/workflows/budget-reminders.yml`：每天 12:00 UTC（北京时间 20:00）运行
  `scripts/send-budget-reminders.mjs`，发送预算提醒（需要 Secrets：`VAPID_PRIVATE_KEY`、
  `VAPID_SUBJECT`，仓库变量 `VAPID_PUBLIC_KEY`，以及现有的
  `SUPABASE_SERVICE_ROLE_KEY`；脚本不再提供默认邮箱或默认公钥，缺失时会直接报错）；
- `.github/workflows/backup.yml`：每日加密数据库备份，脚本 `scripts/backup.mjs` /
  `scripts/restore-backup.mjs`，步骤见 [BACKUP.md](BACKUP.md)；
- `scripts/delete-account.mjs`：账号/数据删除脚本；
- 登录页隐私与数据说明：`public/privacy.html`。

---

## 7. 核心工程实现说明

### 7.1 预算与统计口径

- 支出 = 支出合计 − 退款；
- 收入 = 收入合计；
- 转账不计入支出或收入；
- 首页、统计、明细、分类明细、每天合计使用同一份聚合逻辑（`src/lib/aggregate.ts`）；
- 预算周期由 `monthlyPeriod` / `annualPeriod` 计算，支持自定义月度起始日和年度起始月/日；
- 分类预算支持年度结转（`computeRollovers`），按二级分类（canonical category）计算；
- 保存预算调用 0025 `save_budget_atomic` 单事务 RPC，周期与计划生效日均基于同一 anchor 计算；
- 首页只加载月度快照（`includeAnnual: false`），预算设置页加载年度快照。

### 7.2 时间范围与缓存

- `src/lib/timeRange.ts` 统一生成：
  - 本月
  - 最近三个月
  - 本年（家庭预算年度，可切换上/下一年）
  - 自定义月份区间（`YYYY-MM`，按月度起始日换算）
- 统计和明细共用 `TimeRangeControls`；
- `src/lib/cache.ts` 保存：
  - 用户 bootstrap 缓存 + 当月中数据（按预算周期命中，最长 7 天）；
  - 时间范围缓存（最多 12 个范围/用户，离线可读取）；
- 本地缓存用于启动加速与离线查看，联网后仍会后台刷新。

### 7.3 离线 outbox

- 断网或网络失败时新增/修改/删除/恢复流水写入 `localStorage` 队列（按用户隔离）；
- `writeOutbox` 写入失败（配额满/隐私模式）时 `enqueueOutbox` 抛出「离线记录保存失败」，
  调用方不会提交乐观状态或提示已离线保存；
- 新增使用客户端 UUID + `create_transaction_with_tags(..., p_id)` 幂等；
- 修改使用乐观锁 `version`；
- 联网后自动按顺序重放；若其他设备已修改则进入 conflict 状态，
  用户可选择「用我的覆盖」或「放弃我的修改」；
- 离线编辑/删除/撤销会同步更新当前明细范围缓存。

### 7.4 周期交易与活动预算

- 周期规则表 `recurring_rules`，生成记录表 `recurring_occurrences`；
- 同一规则同一日期由唯一约束保证不会重复生成/跳过；
- 自动周期遇到部分失败会继续处理其他项，并稍后自动重试；
- 活动预算表 `activities` + RPC `get_activity_summaries(p_household)`；
- 活动默认独立模式，不占日常预算，也可勾选计入日常预算；
- 同一标签同一时间只能有一个进行中的活动预算。

### 7.5 大数据与分页

- `src/lib/pagination.ts` 的 `fetchAllPages` 对 PostgREST 查询循环 `.range(from, to)` 分页；
- `loadTransactions`、`loadTransactionsRange`、`loadRecurringData` 和 `exportArchive`
  （流水、预算计划、周期、实例、标签关联）都使用分页，不受单次 1000 行限制；
- 周期 occurrence 不再使用 2000 条硬截断；
- 首页/收支明细/分类明细按天列表支持分批「显示更多」；
- 导入限制在 `src/lib/importLimits.ts`：单文件 10 MB、合计 30 MB、最多 20 个文件，
  流水 2 万 / 预算计划 5 千 / 预算周期 5 千条上限。

### 7.6 可靠性设计

- 顶层 `ErrorBoundary`、统一 `userError` 中文错误映射；
- 启动失败、设置页加载失败提供重试；
- 首页/明细/统计请求使用序号防止陈旧响应覆盖新数据；
- 在线编辑版本冲突（40001）提供「用我的覆盖 / 放弃我的修改」；
- 模态页对话框语义（`role=dialog`、焦点陷阱、Esc、焦点返回）；
- 删除撤销 toast（10 秒）、离线状态横幅、新版本提示；
- 减少动效支持、对比度调整；
- 设置页异步操作统一处理中/成功/失败反馈，并在处理中禁用重复操作。

### 7.7 认证与账号安全

- 登录/注册/忘记密码/重置密码在 `Login.tsx` / `ResetPassword.tsx`；
- 修改密码在 `ChangePasswordPage.tsx`（当前密码 + 新密码 + 确认新密码，验证后直接 `updateUser` 生效，无需邮件确认）；
- 修改登录邮箱在 `ChangeEmailPage.tsx`（邮件确认后生效）；
- 认证邮件使用中文暖色卡片模板（见第 4 节）；
- 注册确认/重置密码/更换邮箱模板需通过 Supabase Auth 配置应用。

### 7.8 UI 规范

- 暖色系视觉：背景 `#FFF7EF` / 强调珊瑚红 `#E4676B` / 深棕文字 `#3D2B25`；
- 功能图标统一在 `src/components/Icons.tsx`：
  - `24×24` 网格、`1.8` 线宽、圆角端点/转角、暖深棕描边；
  - 账户页图标放在柔和 pastel 圆角小方块中；
- 模板分类图标统一在 `src/components/categoryGlyphData.ts`：
  - 当前覆盖 62 个模板分类（14 父 + 48 叶）；
  - 线稿 + 少量低透明度柔和填充；
  - 自定义/历史分类回退 emoji；
- 状态反馈：加载中、空状态、部分完成、错误、禁用、离线、权限不足、
  大数据分页、操作中断均有对应 UI 处理。

---

## 8. 性能与构建记录（摘要）

历史 README 中的性能说明已迁移并保持更新，当前要点：

- 首页预算投影、收支合计、分类排序、按天分组、每天合计使用 `useMemo`；
- 分类年度结转先将年度流水按 canonical 分类建立一次索引，再按分类单次遍历；
- 预算投影使用可复用的期间支出索引，分类预算行和分类明细不再逐行扫描整月流水；
- `Stats`、`BudgetSettings`、`DataPage`、`FamilyPage`、`CategorySettings`、
  `TagSettings`、`RecurringPage`、`ActivityPage`、`ChangeEmailPage`、`ChangePasswordPage`
  等使用 `React.lazy` + `Suspense` 按需加载；
- 本地缓存最近一次家庭信息和当月数据，启动时先显示缓存再后台校验；
- `index.html` 内置静态启动页；
- 首页分类预算列表固定高度 218px，内部上下滑动，避免撑长首页；
- 具体构建体积/测试数字以实际运行 `npm run build` / `npm run check` 为准。

---

## 9. 相关文档

- [用户使用说明](USER_GUIDE.md)
- [数据库与迁移](DATABASE.md)
- [测试指南](TESTING.md)
- [备份与恢复](BACKUP.md)
- [Supabase 迁移索引](../supabase/README.md)
- [更新日志](../CHANGELOG.md)
- [历史开发记录](../开发文档.md)
