# FamilyBudget Web 测试指南

> 本文档集中记录单元测试、数据库 SQL 测试、Playwright E2E、CI 配置和验证命令。
> 架构与部署见 [DEVELOPMENT.md](DEVELOPMENT.md)；数据库迁移见 [DATABASE.md](DATABASE.md)。

---

## 1. 测试金字塔

| 层 | 工具 | 覆盖内容 |
|---|---|---|
| 静态检查 | TypeScript、ESLint、Prettier | 类型、React Hooks、格式 |
| 单元测试 | Vitest | 聚合/周期/结转/分类树/标签/CSV/JSON/缓存/金额边界/错误映射/分页/导入限制/时间范围等纯逻辑 |
| SQL 集成测试 | PostgreSQL 16 + 临时集群 | 从零执行 0001–0028 迁移 + RLS/RPC/触发器/完整性/活动/标签/邀请/安全加固/预算原子保存/分类校验测试 |
| 浏览器 E2E | Playwright + 浏览器内 Supabase mock | 注册登录、记账编辑删除撤销、预算、分类/标签管理、导入导出、离线 outbox、周期、活动预算、时间范围、设置反馈、账户安全等关键路径 |
| CI/CD | GitHub Actions | `check`、`db`、`e2e` 三个 job；部署前仍需通过测试 |

---

## 2. 常用命令

```bash
# 静态检查
npm run lint
npm run format:check

# 类型检查 + 单元测试
npm run check
# 等价拆分：
npx tsc --noEmit
npm test

# 生产构建
BASE_PATH=/FamilyBudgetWeb/ npm run build

# Playwright E2E（本地使用系统 Chrome）
PLAYWRIGHT_CHANNEL=chrome npm run test:e2e

# PostgreSQL 16 SQL 集成测试（本机 initdb 或 Docker，服务器需 wal_level=logical）
npm run test:db
```

> 如果本地已经有 `npm run dev` 占用了 Vite 的项目锁，Playwright 启动 webServer 可能报
> `vite:command-lock`。可以先停掉本地 dev，或在本地手动以
> `--bypass-lock` 启动 4173 端口后运行 `npx playwright test`。

---

## 3. 单元测试（Vitest）

当前测试位于 `src/lib/__tests__/` 与 `src/components/__tests__/`，近期统计为
**35 个文件 / 179 条用例**。

主要覆盖模块与主题：

- `aggregate.test.ts` / `project.test.ts` / `rollover.test.ts` / `rolloverUuid.test.ts` / `periods.test.ts`：
  聚合口径、预算投影、年度结转、周期边界；
- `categoryTree.test.ts` / `migrationTemplate.test.ts` / `categoryGlyphs.test.ts`：
  分类树、归档/只读规则、v3 模板迁移、62 个分类图标覆盖；
- `tags.test.ts` / `tagsImport.test.ts` / `tagsMigration.test.ts`：
  标签校验/唯一/最多 5 个/归档语义、CSV/JSON 标签往返、未知标签权限、
  重复流水 ID 合并、0011 级联/前置检查、大导出分页（1505 条不截断）；
- `csv.test.ts` / `importResolve.test.ts` / `importAbort.test.ts`：
  CSV 解析导出（金额纯字符串解析、符号/两位小数/上限跳过）、旧分类名称解析、导入中止保护、导入条数上限；
- `saveBudget.test.ts` / `transactionTypes.test.ts`：
  `saveBudget` 单次调用 `save_budget_atomic`（带 anchor 与分类负载）、新建流水类型入口包含退款/转账；
- `cache.test.ts`：用户缓存版本、时间范围缓存、最多 12 个范围、清理；
- `outbox.test.ts` / `recurring.test.ts` / `activityBudget.test.ts` / `timeRange.test.ts`：
  离线队列合并/冲突判断、周期日期、活动进度、时间范围（含预算年度/最近三个月/自定义）；
- `activityBudget.test.ts`：活动独立模式与进度；
- `errors.test.ts`：网络/权限/版本冲突/鉴权/重复/校验等中文错误映射；
- `pagination.test.ts`：PostgREST 循环分页和错误传播；
- `importLimits.test.ts`：文件大小、文件数、流水/预算条数上限；
- `amount.test.ts` / `date.test.ts` / `push.test.ts` 等基础逻辑。

```bash
npm run check
```

---

## 4. SQL 集成测试（PostgreSQL 16）

### 本地/CI 执行方式

`scripts/test-db.sh` 会自动选择后端（`TEST_DB_BACKEND=auto|local|docker`，默认
本机有 `initdb`/`pg_ctl` 时用 local，否则用 Docker `postgres:16`）并启动临时
PostgreSQL 16 集群：

1. 用 `supabase/tests/ci_bootstrap.sql` 创建 `anon` / `authenticated` / `service_role`、
   `auth.users`、`auth.uid()` 和 `supabase_realtime` publication；
2. 依次执行 `supabase/migrations/0001`–`0027`；
3. 执行以下测试：

```text
supabase/tests/rls_test.sql
supabase/tests/invite_rpc_test.sql
supabase/tests/integrity_0012_test.sql
supabase/tests/integrity_0014_test.sql
supabase/tests/integrity_0015_test.sql
supabase/tests/integrity_0016_test.sql
supabase/tests/rollover_rpc_test.sql
supabase/tests/security_hardening_test.sql
supabase/tests/integrity_0025_test.sql
supabase/tests/integrity_0026_test.sql
supabase/tests/integrity_0027_test.sql
supabase/tests/integrity_0028_test.sql
```

### 测试内容概览

- **rls_test.sql**：家庭隔离、成员权限、所有者/管理员权限、跨家庭不可见；
- **invite_rpc_test.sql**：邀请码创建/接受、有效期、重复加入限制；
- **integrity_0012_test.sql**：原子流水+标签 RPC、乐观锁冲突（40001）、
  软删除/恢复、导入原子性、金额/备注/标签长度与服务端校验；
- **integrity_0014_test.sql**：离线幂等创建（p_id）、周期规则/occurrence 唯一性、
  跳过/生成、推送订阅权限；
- **integrity_0015_test.sql**：分类 v3 模板、父子结构、默认折叠、
  历史分类保留与迁移；
- **integrity_0016_test.sql**：活动预算创建、同标签唯一、净支出统计、
  日期范围过滤、外部家庭隔离；
- **rollover_rpc_test.sql**：分类结转 RPC 口径（周期、结转开关、活动排除）；
- **security_hardening_test.sql**（0021–0024）：非成员不能自封 owner/admin、
  `households.owner_id` 不可变更、客户端直写 transactions/transaction_tags 被拒绝
  （RPC 仍可用）、`swap_category_sort_order` 原子交换与权限/跨家庭校验；
- **integrity_0025_test.sql**（0025）：`save_budget_atomic` 单事务保存预算、周期/生效日
  基于 anchor、归档/历史分类只读保留、非法输入整体回滚、普通成员/外部用户被拒；
- **integrity_0026_test.sql**（0026）：流水 RPC 分类校验：支出类不能挂收入分类、
  父分类/归档分类/跨家庭分类被拒、合法支出/退款/转账/收入/导入通过、历史分类可编辑；
- **integrity_0027_test.sql**（0027）：`budget_plans` / `budget_instances` 触发器拒绝
  跨家庭/收入/父分类直写与更新，合法叶子与归档历史行仍可写入；
- **integrity_0028_test.sql**（0028）：周期记账生成流水走分类校验：分类已归档/指向父分类的
  周期规则拒绝生成且不写流水/occurrence，合法叶子仍按 12:00 UTC 生成。

### 对真实 Supabase 项目手动执行

部署到线上库的旧方式（Management API，需要 `supabase/.env` 中的 `SUPABASE_ACCESS_TOKEN`）：

```bash
./supabase/query.sh supabase/tests/rls_test.sql
./supabase/query.sh supabase/tests/invite_rpc_test.sql
./supabase/query.sh supabase/tests/integrity_0012_test.sql
./supabase/query.sh supabase/tests/integrity_0014_test.sql
./supabase/query.sh supabase/tests/integrity_0015_test.sql
./supabase/query.sh supabase/tests/integrity_0016_test.sql
./supabase/query.sh supabase/tests/rollover_rpc_test.sql
./supabase/query.sh supabase/tests/security_hardening_test.sql
./supabase/query.sh supabase/tests/integrity_0025_test.sql
./supabase/query.sh supabase/tests/integrity_0026_test.sql
./supabase/query.sh supabase/tests/integrity_0027_test.sql
./supabase/query.sh supabase/tests/integrity_0028_test.sql
supabase/tests/integrity_0028_test.sql
```

> 测试会创建临时用户/家庭并在结束时清理。**在正式库上运行前先确认没有冲突的固定测试 UUID。**

---

## 5. Playwright E2E

当前 E2E 位于 `e2e/app.spec.ts`，近期统计为 **19 条用例**。

### Mock 机制

- 使用 `VITE_E2E_MOCK=1` 启用浏览器内 Supabase 替身（`src/lib/supabaseE2E.ts`）；
- 不联网、不依赖线上数据，可重复运行；
- 支持认证、家庭/成员、预算、分类、标签、流水、周期、活动、推送订阅、
  RPC、筛选/排序/分页等前端所需子集；
- 真实数据库的安全与 RPC 语义由 SQL 集成测试覆盖，不由 mock 替代。

### 覆盖用例

- 注册登录与退出后重新登录；
- 忘记密码请求提示与恢复标记；
- 跨设备恢复链接（隐式 hash）进入设置新密码；
- 记一笔 → 编辑 → 删除 → 撤销；
- 预算设置保存后首页更新；
- 分类管理与标签管理：新增后可在记一笔中选择；
- 导出 JSON 并导入新流水；
- 导入外部 CSV 并去重；
- 离线记账：断网新增/修改/删除撤销后联网自动同步；
- 周期交易：新增规则并首页确认入账；
- 活动预算：标签关联、独立模式不占日常预算；
- 分类统计：最近三个月、月度趋势图、自定义月份区间与错误提示；
- 支出明细：跨月折叠、编辑后刷新、家庭预算年度切换；
- 离线明细编辑即时更新 + 已缓存统计范围离线查看；
- 检查更新反馈；
- 活动预算快捷新建标签并自动选中；
- 修改密码（验证当前密码 + 新密码可登录）；
- 修改登录邮箱（格式/相同邮箱校验 + 发送确认提示）；
- 新账号首次打开预算设置不出现重复提交错误。

```bash
PLAYWRIGHT_CHANNEL=chrome npm run test:e2e
```

---

## 6. CI 与部署前检查

### `.github/workflows/ci.yml`

在 push / PR 上运行三个 job：

1. `check`： ESLint、Prettier、`tsc --noEmit`、Vitest、生产构建；
2. `db`：PostgreSQL 16 service，执行全部迁移 + 11 组 SQL 测试；
3. `e2e`：Chromium Playwright，使用 `VITE_E2E_MOCK=1`。

### `.github/workflows/deploy.yml`

- push `main` 自动部署 GitHub Pages；
- 部署前运行 `npm test`（Vitest）和生产构建；
- 构建从 `package.json` 注入应用版本号，`BASE_PATH` 为仓库名路径。

### 其他工作流

- `.github/workflows/backup.yml`：每日加密数据库备份；
- `.github/workflows/budget-reminders.yml`：每日预算提醒推送脚本。

---

## 7. 最近一次本地验证结果（2027-01-01）

```text
npm run lint         -> 0 errors（仅既有 exhaustive-deps warnings）
npm run format:check -> 通过
npm run check        -> 35 files / 179 tests passed
npm run build        -> 成功（precache 32 entries + dist/404.html）
npm run test:db      -> 0001–0028 + 12 组 SQL 测试全部通过（本机 PostgreSQL）
```

> 数据库与 SQL 测试在 CI 的 `db` job 中执行；本地改动若涉及迁移，请同时运行
> `npm run test:db`。

---

## 8. 相关文档

- [开发与维护](DEVELOPMENT.md)
- [数据库与迁移](DATABASE.md)
- [Supabase 项目说明](../supabase/README.md)
- [更新日志](../CHANGELOG.md)
