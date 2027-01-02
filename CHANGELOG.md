# 更新记录

> 每次更新都记录：**问题 / 原因 / 处理 / 验证 / 提交**，方便在 GitHub 上直接看懂改动逻辑。

## 2027-01-02 · v1.0.7 修改密码直接生效、记账已选分类始终可见

### 问题

- 已登录时点击修改密码邮件链接会回到已登录首页而不是设置新密码页；
- 记一笔时点金额弹出键盘后，已选分类和分类列表都会被滚出可视区域，看不到当前选中了哪个分类。

### 处理

- 修改密码改为无需邮件确认：`ChangePasswordPage.tsx` 输入当前密码 + 两遍新密码，
  先 `signInWithPassword` 验证当前密码，再 `updateUser({ password })` 直接生效
  （新密码 ≥ 8 位且不能与当前密码相同）；忘记密码仍保留邮件重置流程；
- 记一笔表单 `TransactionForm.tsx`：`已选：分类路径` 提示移入底部固定 `edit-sheet`，
  键盘弹出时始终可见；选分类或聚焦金额时自动把已选分类滚动到可视区域，已选分类在
  折叠分组内会自动展开；
- 同步更新用户指南、开发文档、README、E2E 修改密码用例。

### 验证

```text
npm run check        -> 35 files / 181 tests passed
npm run lint         -> 0 errors（仅既有 exhaustive-deps warnings）
npm run format:check -> 通过
npm run build        -> 成功
```

## 2027-01-01 · v1.0.6 记账与预算写入加固

### 问题

记账代码审查发现 8 个问题：保存预算分步写表无事务/乐观锁、流水 RPC 缺少分类一致
校验、预算表直写可跨家庭挂分类、新建流水无法选择退款/转账、周期记账与手工记账
`occurred_at` 时区口径不一致、CSV 金额使用浮点解析、离线队列写入失败被静默吞掉、
保存预算周期与计划生效日所用日期不一致。

### 处理

- `0025_save_budget_atomic.sql`：新增 `save_budget_atomic` 安全定义 RPC，单事务内
  校验所有者/管理员权限并锁定家庭行，完成周期设置、`budget_instances`、
  `budget_plans` 替换；周期与计划生效日统一基于调用方 anchor；归档/历史分类的
  计划和实例保持只读保留；`src/lib/data.ts` 的 `saveBudget` 改为调用该 RPC；
- `0026_transaction_category_validation.sql`：更新 `_assert_valid_transaction_fields`，
  校验分类 kind 与流水类型一致、必须是二级叶子且未归档，覆盖创建/更新/导入 RPC；
- `0027_budget_category_guard.sql`：为 `budget_plans` / `budget_instances` 增加
  BEFORE INSERT/UPDATE 触发器，校验分类属于同家庭且为支出二级叶子；
- `0028_recurring_category_validation.sql`：周期记账 `materialize_recurring_occurrence`
  生成流水前走 0026 分类校验，规则指向已归档/父分类时拒绝生成；SQL 测试同时覆盖
  幂等重试、历史分类规则与 service_role 执行权限；
- `src/lib/categoryTree.ts` / `src/lib/data.ts`：流水导入解析排除已归档叶子（回退到
  其他支出/其他收入 并计入 fallback），fallback 目标也要求是活动叶子，预算导入仍保留归档分类；
- `src/components/TransactionForm.tsx` / `src/lib/budget.ts`：新建与编辑流水都提供
  支出 / 收入 / 退款 / 转账四个类型选项；
- `src/lib/date.ts` / `src/App.tsx` / `src/lib/data.ts`：新增 `occurredAtForDate`，
  非当天流水统一使用 UTC 正午 `12:00:00Z`，与 `materialize_recurring_occurrence` 一致；
- `src/lib/csv.ts`：CSV 金额改为纯字符串解析并校验上限，非法/超限行跳过；
- `src/lib/outbox.ts` / `src/App.tsx`：`writeOutbox` 返回失败状态，离线入队失败抛出
  「离线记录保存失败」并保持乐观状态回滚（不提交本地更新）；
- `supabase/tests/integrity_0025_test.sql`、`integrity_0026_test.sql`、
  `integrity_0027_test.sql`、`integrity_0028_test.sql`：新增 SQL 回归测试并加入 `scripts/test-db.sh` 与 CI；
- `scripts/test-db.sh`：支持 `TEST_DB_BACKEND=auto|local|docker`，本机有 PostgreSQL
  二进制时直接起临时实例（无需 Docker）；
- 同步更新 `docs/TESTING.md`、`docs/DATABASE.md`、`docs/DEVELOPMENT.md`、
  `supabase/README.md` 与版本号 1.0.6。

### 验证

```text
npm run check        -> 35 files / 181 tests passed
npm run lint         -> 0 errors（仅既有 exhaustive-deps warnings）
npm run format:check -> 通过
npm run build        -> 成功
npm run test:db      -> 0001–0028 + 12 组 SQL 测试全部通过（本机 PostgreSQL）
```

## 2026-12-27 · v1.0.5 安全加固与稳定性修复

### 问题

代码审查发现 8 个问题：成员自插入可自封 owner/admin、管理员可篡改家庭
`owner_id`、客户端可绕过 RPC 直写流水表、备份明文落盘且包含推送订阅密钥、
CSV 导出公式注入、分类排序交换非原子、提醒脚本硬编码个人邮箱与 VAPID 公钥。

### 处理

- `0021_membership_insert_hardening.sql`：收紧 `household_members` 自插入策略；
- `0022_household_owner_immutable.sql`：禁止修改 `households.owner_id`（触发器 + WITH CHECK）；
- `0023_revoke_direct_transaction_writes.sql`：撤销 `authenticated` 对 `transactions` / `transaction_tags` 的直接写权限；
- `0024_swap_category_order_rpc.sql`：新增 `swap_category_sort_order` 原子交换 RPC；
- `scripts/backup-crypto.mjs`：备份 AES-256-GCM 加解密；
- `scripts/backup.mjs` / `scripts/restore-backup.mjs`：支持加密备份，导出不再包含 `push_subscriptions`；
- `scripts/send-budget-reminders.mjs`：强制从环境变量读取 `VAPID_SUBJECT` / `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`；
- `src/lib/csv.ts`：CSV 用户文本字段防公式注入；
- `src/lib/data.ts`：`swapCategoryOrder` 改为调用原子 RPC；
- `supabase/tests/security_hardening_test.sql`：新增 0021–0024 回归测试；
- 同步更新相关文档、CI 工作流与既有 SQL 测试；
- `src/components/TransactionForm.tsx` / `src/styles.css`：iOS Safari/PWA 弹出软键盘时按
  `visualViewport` 同步弹窗高度与偏移，修复记账页顶部保存栏被顶出屏幕的问题。

### 验证

```text
npm run check -> 33 files / 170 tests passed
npm run build -> 成功
PostgreSQL 16 -> 0001–0024 + 全部 SQL 测试通过
```

## 2026-12-26 · v1.0.4 修复分类预算「本月可用」未扣除本月已花

### 问题

首页分类预算行显示的「本月可用」仍为「本月基准 + 结转」的额度上限，
没有减去本月已花，已花金额较大时看起来像还有全额可用。

### 处理

- 首页分类预算行「本月可用」改为：本月基准 + 结转 − 本月已花；超支时显示为负数；
- 分组标题的次级数字同步改为扣除已花后的剩余可用；
- 超支项判断、进度条、结转标签和分类明细口径保持不变；
- 更新用户指南说明。

### 验证

```text
npm run check -> 32 files / 166 tests passed
npm run build -> 成功（版本 1.0.4）
本地 Mock 验证 -> 11 月：在家做饭 已花 ¥800 / 可用 ¥200；衣服鞋帽 已花 ¥600 / 可用 -¥100；
                日用家居 已花 ¥1000 / 可用 -¥500；12 月结转后在家做饭 可用 ¥1200
```

## 2026-12-25 · v1.0.3 加载性能优化与数据链路瘦身

### 为什么更新

首屏主包偏大（`@supabase/supabase-js` 全量包含未使用的 storage/functions 客户端），
且每月加载都要拉取整年流水并逐个查标签关联；切月只有单月缓存，离线无法回看其他月份。

### 处理

- **PWA 预缓存收敛**：PNG 图标不进首屏预缓存，改为运行时缓存；图标压缩为 128 色 PNG
  （三枚图标共从约 169 KB 降到约 76 KB）；
- **懒加载弹窗**：`AddTransaction`、`EditTransaction`、`CategoryDetail`、
  `MonthTransactions`、`AccountMenu`、`ReminderSettings`、`OutboxPanel` 改为按需加载；
- **Supabase 模块化**：移除 `@supabase/supabase-js` 伞包，改用
  `@supabase/auth-js` + `@supabase/postgrest-js` + `@supabase/realtime-js` 组装精简客户端，
  保留原 `sb-<ref>-auth-token` 存储键与 auth/realtime 令牌联动；
- **首月请求优化**：预算快照改为 `budget_periods` 联查 `budget_instances`；
  tags 只挂到当月流水和活动日期范围内的支出/退款，不再为整年流水查标签关联；
- **结转计算下推 SQL/RPC**：新增 `0020_category_rollover_rpc.sql` 与
  `get_category_rollovers(p_household_id, p_anchor)`，前端只拉取当月流水；
  RPC 不可用或快照刚生成时自动回退到本地 `computeRollovers`；
  新增 `supabase/tests/rollover_rpc_test.sql` 覆盖标准结转、自定义周期/生效日对齐、
  独立活动排除、结转开关与越权隔离；
- **多月份 IndexedDB 缓存**：`writeMonthCache` 同时写入 IndexedDB（每用户最多 24 个月，
  30 天过期），切月优先展示缓存并在后台刷新，离线可读已缓存月份；退出登录一并清理。

### 验证

```text
npm run check        -> 32 files / 166 tests passed
npm run build        -> 主包 622.65 kB -> 545.36 kB（gzip 180.20 -> 160.33 kB）
                        PWA precache 914.55 KiB -> 714.94 KiB
SQL 全量迁移+测试     -> 0001–0020 + 全部 SQL 测试通过（含 rollover_rpc_test）
本地 Mock 验证        -> 12 月结转正确；切到 11 月显示「超支项（2）」置顶；
                        IndexedDB 已缓存 2026-11、2026-12 两个月；分类明细懒加载正常
```

## 2026-12-24 · v1.0.2

### 为什么更新

v1.0.1 上线后，分类预算结转虽然可用，但实际使用时发现两个问题：

- 首页「基准 + 上月结转 = 本月可用」公式太长、信息太密，不方便一眼看出上月是结余还是超支；
- 所有分类只能一直自动结转，用户没有办法按自己的习惯关闭结转。

因此发布补丁版本 **1.0.2**：精简首页结转展示，并增加可随时开关的
「分类预算结转」设置。本版本包含数据库迁移 `0019`，发布前需要先执行迁移。

### 处理

- 新增 `0019_category_rollover_toggle.sql`：在 `households` 增加
  `category_rollover_enabled boolean not null default true`（家庭共享，默认开启）；
- 预算设置增加「分类预算结转」开关：
  - 开启：按原规则结转上月结余/超支；
  - 关闭：月度结转归零，本月可用 = 本月基准预算；年度预算/年度剩余继续统计；
  - 点击开关后随「保存」生效，再次开启仍按预算生效月重新计算；
- 首页分类预算行去掉冗长公式，只保留：
  - 绿色「上月结余 +¥xxx」或红色「上月超支 -¥xxx」；
  - 灰色「年度剩 / 年度超」；
  - 右侧「本月已花 ¥x / 本月可用 ¥y」；
- 分类明细页保留完整拆解卡片；结转关闭时隐藏上月/累计结转行；
- 同步更新用户指南、开发文档、数据库迁移文档、E2E 与单元测试。

### 验证

```text
npm run lint         -> 0 errors
npm run format:check -> 通过
npm run check        -> 28 files / 148 tests passed
npm run test:e2e     -> 23 passed
npm run build        -> 成功（版本 1.0.2）
```

## 2026-12-24 · 分类预算结转开关与展示精简

### 处理

- 新增迁移 `0019_category_rollover_toggle.sql`：`households.category_rollover_enabled`
  boolean default true（家庭共享，所有成员/设备同步）；
- 预算设置增加「分类预算结转」开关（默认开启，随保存生效）：
  - 开启：按原规则结转上月结余/超支；
  - 关闭：月度结转归零，本月可用=基准预算；年度预算/年度剩余仍继续计算；
- 首页分类预算行去除冗长公式，只显示：
  - 绿色标签「上月结余 +¥xxx」（超支为红色「上月超支 -¥xxx」，多月累计时显示累计结余/超支）；
  - 灰色「年度剩 / 年度超」；
- 分类明细保留完整拆解卡片，但结转关闭时隐藏上月/累计结转行；
- 更新用户指南、开发文档、数据库文档、Supabase README 与 E2E 测试。

## 2026-12-24 · 分类结转展示优化

### 处理

- 首页分类预算行改为明确显示「本月已花 ¥x / 本月可用 ¥y」；
- 增加上月结余/上月超支标签：
  - 正数绿色标签「上月结余 +¥x」；
  - 负数红色标签「上月超支 -¥x」；
- 显示计算公式：`基准 ¥x ± 上月结转/上月超支 ¥y = 本月可用 ¥z`；
  多月累计时标注「累计结转/累计超支」；
- 结转为 0 且无超支时隐藏多余结转行；
- 分类明细页新增完整预算拆解卡片：本月基准预算、上月结余/超支、
  本月可用、本月已花、本月剩余/超支、年度预算、年度已花、年度剩余/超支；
- `computeRollovers` 增加 `lastMonthBalanceCents` 字段，并补充单元测试。

## 2026-12-23 · v1.0.1

### 为什么更新

v1.0.0 上线后，在实际使用中发现三个需要改进的小问题：

- 分类预算中，超支分类散落在各个父分类下，不直观，也不方便快速发现当月超支项；
- 预算设置中，分类预算合计超过月度总预算时，错误提示原来显示在长表单最底部，
  点击保存后当前视野内看不到任何反馈，容易误以为按钮没反应；
- 修改密码原来直接保存生效，缺少邮箱确认步骤；设置新密码、修改密码、登录等页面的
  密码框都只能显示密文，不方便核对输入内容。

因此发布补丁版本 **1.0.1**，集中改善预算可见性/校验反馈和账号密码安全体验；
本版本不涉及数据库结构变更。

### 处理

- 首页分类预算新增「超支项（N）」汇总分组：按本月可用预算（含结转）判断超支，
  按超支金额降序显示，合计显示超支金额；超支分类只显示在超支项中，不再在原父分类
  下重复显示；同父分类下未超支的分类仍然保留；
- 预算设置错误反馈：
  - 分类预算合计超过月度总预算时，在顶部显示带具体金额的错误并自动滚动到可见位置；
  - 分类预算合计旁实时显示「超出月度总预算 ¥xx」提示，修改后自动清除；
- 修改密码改为邮箱链接确认流程：验证当前密码 → 发送确认邮件 → 点击链接进入
  「设置新密码」页面 → 保存后生效；未确认前当前密码继续有效；
- 所有密码输入框（登录/注册、修改密码当前密码、设置新密码与确认新密码）增加
  小眼睛按钮，可切换显示明文/密文；
- 同步更新「修改或重置密码」邮件模板文案、用户指南、开发文档、CHANGELOG 和 E2E 测试。

### 验证

```text
npm run lint         -> 0 errors
npm run format:check -> 通过
npm run check        -> 28 files / 146 tests passed
npm run test:e2e     -> 22 passed
npm run build        -> 成功（版本 1.0.1）
```

## 2026-12-23 · 修改密码改为邮箱链接确认流程

### 处理

- 账户「修改密码」页面改为：输入当前密码验证身份 → 发送确认邮件链接 → 点击邮件链接进入「设置新密码」页面 → 保存后生效；
- 未点击邮件链接前当前密码继续有效；确认链接支持跨设备打开（1 小时有效）；
- 调整重置/修改密码邮件标题与文案为「修改或重置你的 FamilyBudget 密码」；
- 所有密码输入框（登录/注册、当前密码、设置新密码/确认新密码）新增小眼睛按钮，可切换显示明文/密文；
- 更新用户指南、开发文档和 E2E 测试。

## 2026-12-23 · 分类预算新增「超支项」汇总组

### 处理

- 首页「分类预算」列表在存在超支分类时，顶部新增「超支项（N）」汇总分组；
- 超支判断：已配置预算的二级分类，当前已花金额超过本月可用预算（含结转）；
- 按超支金额从大到小排序，标题显示合计超支金额与数量；
- 组内分类行保持原图标、已花/预算、红色进度条和结转信息，点击仍进入分类明细；
- 超支分类只显示在「超支项」汇总组中，不再重复出现在原父分类分组；
  同父分类下未超支的分类仍保留在原分组；没有超支分类时不显示汇总组；
- 新增 Alert 图标与对应样式，补充 Playwright E2E 用例。
- 预算设置校验反馈修复：分类预算合计超过月度总预算时，在顶部显示具体金额错误并自动滚动到可见位置；分类预算合计旁实时显示超出金额提示，修改后自动清除。

## 2026-12-22 · v1.0.0 正式版

- 首个正式版本，版本号统一为 `1.0.0`，账户页底部和「检查更新」显示应用版本；
- 整合 2026-12-21 / 2026-12-22 的本地改动：时间范围统计与明细、分页/错误/离线可靠性补强、
  检查更新与设置反馈、账户安全（修改邮箱/密码）与中文品牌认证邮件模板、账户页紧凑布局、
  62 个分类图标重画、活动预算快捷新建标签、饼图侧边详情、预算快照并发修复；
- 清理未发布 iOS 版相关文档与界面说明；整理产品说明、用户指南、开发/数据库/测试/备份文档；
- 精简开发流程说明，移除自定义快捷命令和角色配置，开发流程改为普通本地开发与发布流程。

## 2026-12-22 · 账户安全、品牌邮件模板与预算快照并发修复

### 问题

- 注册确认邮件为 Supabase 默认英文纯文本模板，与 App 风格不一致；
- 新账号首次打开预算设置偶发「数据已存在，请勿重复提交」错误；
- 账户菜单缺少修改密码与修改登录邮箱入口。

### 处理

- 新增 `supabase/email-templates/` 与 `supabase/apply-email-templates.sh`：
  中文暖色卡片式 HTML 邮件（注册确认、更换邮箱确认、重置密码、密码修改通知、
  邮箱修改通知），保留点击链接确认流程与 `{{ .ConfirmationURL }}` 等变量，
  已应用到 Supabase 项目 Auth 邮件配置；
- 修复 `loadSnapshot` 预算快照并发初始化：并发创建同一年度/月度快照命中唯一约束时
  回读已存在快照而非报错（修复 React StrictMode 下新账号打开预算设置报错），
  并新增并发回归单元测试；统一错误映射补充邮箱/密码校验文案；
- 账户菜单新增「修改登录邮箱」「修改密码」入口（沿用暖色圆角线稿图标）：
  - 修改密码：当前密码 + 新密码 + 确认新密码，先验证当前密码再更新，
    成功后保持登录；
  - 修改登录邮箱：校验格式/相同邮箱/两次一致，发送确认邮件并显示待确认邮箱，
    确认链接点击后生效；
- 新增账户安全页面与 E2E 用例（修改密码后可用新密码登录、修改邮箱校验与发送提示、
  新账号打开预算设置无重复提交错误）。
- 账户页布局精简：修改登录邮箱/修改密码合并到顶部资料卡；其余入口按「家庭与账本」
  与「提醒与数据」两组两列卡片展示，退出登录单独一行，账户页从 13 行长列表缩减为约 6 行。
- 饼图交互优化：中心固定显示「支出合计 + 总金额」，点击扇形后在饼图侧边显示分类名称、金额和占比（窄屏显示在下方），未选中时侧边留白。
- 分类图标重画：模板内 62 个分类（14 个父分类 + 48 个叶子）统一改为暖色圆角线稿
  （24 网格 / 1.8 线宽 / 圆角端点 + 少量柔和实心填充），图标数据抽到
  `categoryGlyphData.ts` 并增加模板覆盖率测试；保留自定义/历史分类 emoji 回退与现有
  pastel 底色、选中描边、布局。

### 验证

```text
npm run lint         -> 0 errors
npm run format:check -> 通过
npm run check        -> 27 files / 144 tests passed
npm run test:e2e     -> 19 passed
npm run build        -> 成功
```

### 提交

- 已包含在 v1.0.0 发布中。

## 2026-12-22 · 检查更新反馈、设置页操作反馈、活动预算快捷新建标签

### 问题

- 账户菜单「检查更新」静默调用 Service Worker update()，无检查中/已是最新/发现新版本/失败反馈；
- 强制刷新、退出登录、家庭页刷新成员/切换家庭等操作缺少处理中与可见结果提示；
- 活动预算「关联标签」只能选择已有标签，无法直接创建。

### 处理

- 检查更新：按钮显示「正在检查更新…」并禁用；已是最新显示成功提示（版本号）；
  发现新版本显示「发现新版本，可立即更新」与「立即更新」按钮；离线/未就绪/失败显示中文错误与重试；
  顶部更新提示条保留；更新 5 秒未完成时提示改用强制刷新；
- 设置页反馈统一：
  - 强制刷新、退出登录增加处理中状态与禁用，退出失败保留登录态并提示错误；
  - 家庭页：保存家庭名/角色调整/移除成员/刷新成员/称呼/邀请/加入/切换家庭/复制邀请
    均增加处理中文案、禁用、成功或失败提示；刷新成员带旋转状态；
  - 预算设置保存成功后首页提示「预算已保存」；分类/标签/周期/活动页各操作按钮增加
    「添加中/保存中/归档中/删除中/处理中」等文案与成功/失败提示；失败时保留表单内容；
- 活动预算新增标签快捷创建：
  - 所有者/管理员可见「＋ 新建标签」按钮及下拉框「＋ 新建标签…」入口；
  - 内联表单支持名称（必填）、图标与颜色（复用标签预设，默认 🏷️/默认色）；
  - 校验重名与非法名称，离线阻止创建；「创建并选中」后自动选中当前活动标签并同步标签列表；
  - 普通成员仍仅可选择已有标签，并提示联系所有者/管理员创建。

### 验证

```text
npm run lint         -> 0 errors
npm run format:check -> 通过
npm run check        -> 26 files / 143 tests passed
npm run test:e2e     -> 16 passed（新增检查更新反馈、活动快捷新建标签用例）
npm run build        -> 成功
```

### 提交

- 见下方提交。

## 2026-12-21 · 边界状态补强（分页 / 错误重试 / 离线缓存 / 权限守卫 / 冲突处理）

### 问题

- 流水查询与全量导出未分页，超过 Supabase 单次返回上限会静默截断；
- 大量页面直接展示原始英文错误，首次启动与设置页加载失败缺少重试；
- 首页换月与表单保存中的加载/禁用反馈不完整，保存中仍可取消或按 Esc 关闭；
- 离线只缓存首页当月，统计/明细切换范围会失败；离线编辑明细不即时刷新；
- 预算设置缺少页面级权限守卫；自动周期批量失败后不会重试；
- 在线编辑遇到版本冲突只能报错，不能像离线队列一样覆盖或放弃。

### 处理

- 新增 `pagination.ts`（`fetchAllPages` 循环 `.range` 分页 + 稳定排序），
  `loadTransactions` / `loadTransactionsRange` / `loadRecurringData` /
  `exportArchive`（流水、预算计划、周期、实例、标签关联）全部改为分页读取，
  去掉周期 occurrence 的 2000 条硬截断；超过 1000 条流水的导出回归测试；
- 新增 `importLimits.ts`：单文件 10 MB、合计 30 MB、最多 20 个文件，
  流水 2 万 / 预算计划 5 千 / 预算周期 5 千条上限，并在导入/导出页提示；
- 新增 `errors.ts`（`userError`）：统一映射网络失败、42501 权限不足、
  登录过期、40001 版本冲突、鉴权/重复/校验/JSON 解析错误为中文，保留已有中文提示；
  App 及所有组件接入；启动失败、预算/分类/标签/活动/周期/提醒设置增加重试；
- 首页加载时禁用月份箭头、增加 `aria-busy`；表单保存中禁用取消并忽略 Esc；
- 预算设置增加页面级角色守卫（仅所有者/管理员）；
- 新增持久化时间范围缓存（`cache.ts`，每用户最多 12 个范围）：
  分类统计与收支明细优先显示缓存，离线可查看已缓存范围；
  离线编辑/删除/撤销即时更新当前明细范围与缓存；首次无缓存离线启动给出明确提示；
- 首页、收支明细、分类明细按天列表改为分批“显示更多”；
- 在线编辑冲突在表单内提供「用我的覆盖 / 放弃我的修改」，与离线队列一致；
- 自动周期批量生成继续处理其余条目，失败项 15 秒后自动重试并可在刷新后恢复。

### 验证

```text
npm run lint         -> 0 errors
npm run format:check -> 通过
npm run check        -> 26 files / 143 tests passed
npm run test:e2e     -> 14 passed（本地 Chrome，新增离线明细/范围缓存用例）
npm run build        -> 成功
```

### 提交

- 见下方提交。

## 2026-12-21 · 统计与流水明细支持时间范围（本月 / 最近三个月 / 本年 / 自定义）

### 问题

- 点击预算卡进入的分类统计只有当月，无法查看年度或跨月统计；
- 点击支出/收入明细只能一个月一个月翻看，无法查看一年或跨月流水。

### 处理

- 新增 `src/lib/timeRange.ts`：统一生成时间范围与月份桶；
  - 本月 = 当前家庭预算月；
  - 最近三个月 = 所选月及前两个月；
  - 本年 = 家庭预算年度（跟随年度起始月/日设置，不固定自然年），支持上/下一年；
  - 自定义 = 起止月份（`YYYY-MM`），按月度起始日换算，校验起始不晚于结束；
- 新增共享 `TimeRangeControls` 时间范围切换组件与 `MonthlyTrendChart` 月度趋势图；
- 分类统计页：按范围加载流水（`loadTransactionsRange`，结果按范围缓存），
  范围切换时分类图、标签视图、合计同步更新；跨月范围显示每月净支出趋势图，
  点按趋势图月份可下钻到该月分类统计；
- 支出/收入明细页：接入同一套时间范围控件；本月保留上/下月按钮与左右滑动，
  跨月/跨年范围按月份折叠卡片展示（最新月份默认展开，其余可展开/收起），
  月份标题显示该月净额与笔数；标签筛选与合计作用于整个所选范围；
  在跨月明细中编辑/删除/撤销流水后会重新加载当前整个范围并保持展开状态；
- 增加时间范围单元测试与两条 Playwright E2E（统计范围/趋势/自定义校验、
  明细折叠/编辑刷新/预算年度切换）。

### 验证

```text
npm run lint         -> 0 errors
npm run format:check -> 通过
npm run check        -> 23 files / 130 tests passed
npm run test:e2e     -> 13 passed（本地 Chrome）
npm run build        -> 成功
```

### 提交

- 见下方提交。

## 2026-12-21 · 历史映射第二轮完成（0018）

- 按用户确认把 0017 剩余的 31 条旧分类流水全部归类：
  Housing（含押金）→ 房租房贷；Learn → 学费培训；Shopping → 衣服鞋帽；
  Office → 其他支出；Social → 请客聚餐；Medicine（妈妈看病）→ 住院医疗；
  Red Packet（收入）→ 人情收入 › 红包；
  Borrow（押金退回）转为 `refund` 类型并归入房租房贷，用于冲减押金支出。
- 线上验证：有效流水 1318 条、金额合计不变，旧分类已无未映射流水。

## 2026-12-21 · 分类体系 v3 + 活动专项预算 + 历史数据映射

### 问题

- 旧分类缺少水果/零食等位置，大类不统一；
- 月度预算对春节回家等一次性大额波动不友好，容易“假超支”；
- 大量历史旧分类（Dining、Traffic、Housing 等）仍挂在「未细分」，新记账不能使用。

### 处理

- 新增 `0015_category_v3.sql`：参照国标/COICOP 框架调整为 10 个支出一级
  （食品烟酒 / 衣着 / 居住 / 生活用品及服务 / 交通通信 / 教育文化娱乐 / 医疗保健 /
  人情往来 / 订阅会员 / 其他用品及服务），收入仍 4 父 7 子；原地更新模板行保留叶子 UUID；
  「其他用品及服务」移到最后并默认折叠；`seed_default_categories` 更新为 v3。
  食品烟酒叶子：在家做饭（合并米面粮油/肉蛋奶/蔬菜）、水果、零食、饮料、酒类、
  外出吃饭（含外卖）；医疗保健保留 4 个叶子。
- 新增 `0016_activity_budgets.sql`：`activities` 表（名称/预算/起止日期/标签/独立模式）、
  RLS 与守卫触发器、`get_activity_summaries` RPC、Realtime；前端新增「活动预算」页与
  首页进度卡，独立模式流水不占日常月度/年度预算，但保留在实际支出与流水中；
- 新增 `0017_map_legacy_categories.sql`：按旧分类名 + 类型 + 备注正则把历史流水映射到
  v3（如 Dining 按备注拆外出吃饭/在家做饭/日常通勤/水电燃气/请客聚餐 等；
  invest/Repayment/Lend 归入 金融费用）；已迁移 1287 条，剩余 31 条不确定保留在旧分类；
- 模板/图标/导入别名/测试同步更新；备份/恢复脚本纳入 activities（18 张表）。

### 验证

```text
npm run lint         -> 0 errors
npm run format:check -> 通过
npm run check        -> 22 files / 125 tests passed
npm run test:e2e     -> 11 passed（本地 Chrome，新增活动预算用例）
npm run build        -> 成功（precache 23 entries）
SQL（PostgreSQL 16 从零执行 0001–0017）-> 6 组测试全部 PASSED
生产库：0015/0016/0017 已应用；迁移前后总笔数/金额核对一致（1318 笔有效流水）
```

### 提交

- 见下方提交。

## 2026-12-21 · 子页面返回上一页（导航栈）

### 问题

- 从账户菜单进入子页面（预算设置、分类/标签管理、周期交易、导入导出、家庭成员等）后，
  点关闭总是直接回到首页，而不是返回进入前的账户菜单/上一页。

### 处理

- `App.tsx` 用导航栈 `navStack` 替代单一的 `screen` / `showAccount` / `showFamily` 状态：
  账户、家庭、统计、预算设置、数据、分类管理、标签管理、周期交易、预算提醒都按栈 push/pop；
  子页面关闭/保存后 pop 回上一页（例如 首页 → 账户 → 分类管理 → 关闭 → 账户 → 关闭 → 首页）。
- 登录状态变化/退出登录时清空导航栈；E2E 用例同步验证「关闭子页面回到账户菜单」。

### 验证

```text
npm run lint         -> 0 errors
npm run format:check -> 通过
npm run check        -> 21 files / 126 tests passed
npm run test:e2e     -> 10 passed
npm run build        -> 成功
```

### 提交

- 见下方提交。

## 2026-12-21 · 离线记账 outbox、周期交易、Web Push 预算提醒

### 问题

- 离线时只能看缓存，无法记账；弱网写入失败就直接报错；
- 房租/订阅/工资等固定收支需要每月手动录入；
- 预算快用完时没有主动提醒。

### 处理

- 新增 `0014_offline_recurring_push.sql`：
  - `create_transaction_with_tags` 增加可选 `p_id uuid`（客户端 UUID 幂等重试）；
  - `recurring_rules` / `recurring_occurrences` + RLS + `materialize_recurring_occurrence` /
    `skip_recurring_occurrence`（同一规则同一日期只处理一次）；
  - `push_subscriptions` + RLS（每人仅能读写自己的订阅）。
- 新增 `src/lib/outbox.ts`（按用户隔离的 localStorage 队列、连续修改折叠、网络错误识别、
  版本冲突识别）+ 单元测试；
- App 接入离线队列：离线/网络失败自动入队并乐观更新首页与缓存，联网/启动/切回前台自动
  重放；冲突在顶部提示条 → 队列面板中「用我的覆盖 / 放弃我的修改」；退出登录前提醒未同步
  记录；离线删除/撤销同样入队；
- 新增 `src/lib/recurring.ts` 与 `RecurringPage`：每天/每周/每月/每年规则管理、月底顺延、
  自动记账开关；首页「待确认的周期记账」可确认入账/跳过；自动规则在打开应用时到期生成；
- 新增 `ReminderSettings`、`public/push-sw.js`（Workbox `importScripts` 注入 push/
  notificationclick）、`push.ts`、VAPID 公钥；sender 脚本 `scripts/send-budget-reminders.mjs`
  + 每日定时工作流 `.github/workflows/budget-reminders.yml`（80% 阈值/超支提醒）；
- SQL 测试新增 `integrity_0014_test.sql`；E2E 新增离线 outbox 与周期交易 2 条（共 10 条）；
  更新 README / supabase README。

### 验证

```text
npm run lint         -> 0 errors
npm run format:check -> 通过
npm run check        -> 21 files / 126 tests passed
npm run test:e2e     -> 10 passed（本地 Chrome）
npm run build        -> 成功（precache 22 entries，sw.js 含 importScripts("push-sw.js")）
SQL（本地 PostgreSQL 16 从零执行 0001–0014）-> 4 组测试全部 PASSED
```

### 提交

- 见下方提交。

## 2026-12-20 · 找回密码链接回到登录页修复（手动消费 implicit 恢复 hash）

### 问题

- 邮件链接点击后跳到 `/#access_token=...&type=recovery`，但页面仍停在登录页；
- 线上 Playwright 复现确认 hash 未被消费、未出现「设置新密码」。

### 原因

- 主 Supabase 客户端是 `flowType: 'pkce'`；auth-js 在 `_getSessionFromURL` 中
  明确拒绝 PKCE 客户端处理 implicit 回调（`Not a valid PKCE flow url`），
  所以恢复 hash 被忽略。

### 处理

- `authRecovery.ts` 新增 `implicitRecoveryTokensFromLocation()`：读取 hash 中的
  `access_token`/`refresh_token`；
- `App.tsx` 启动时若检测到恢复 hash，立即清理地址栏并用
  `supabase.auth.setSession()` 建立会话，再显示「设置新密码」页面；
- 失效链接会回到登录页并显示「重置链接无效或已过期，请重新发送重置密码邮件。」；
- 补充 E2E mock 的 `setSession`，保留跨设备恢复用例。

### 验证

```text
npm run lint         -> 0 errors
npm run check        -> 18 files / 114 tests passed
npm run test:e2e     -> 8 passed（本地 Chrome）
npm run build        -> 成功
```

### 提交

- 见下方提交。

## 2026-12-20 · 找回密码修复（PKCE 回调识别 + 跨设备重置）

### 问题

- PKCE 流程下找回密码邮件链接回跳只带 `?code=...`，不带 `type=recovery`；
  App 没有进入「设置新密码」页面，而是直接进入首页；
- PKCE 的 code verifier 存在发起请求的浏览器里，电脑发邮件、手机点链接会失败。

### 原因

- `App` 只在 URL 带 `type=recovery` 或收到 `PASSWORD_RECOVERY` 事件时显示重置页，
  PKCE 回调两者都没有；
- Supabase 免费层默认邮件模板不能修改（Management API 返回 400
  `entitlement_required`），无法改用 `token_hash` 模板链接。

### 处理

- 新增 `src/lib/authRecovery.ts`：发起重置时写入 30 分钟本机恢复标记，
  App 识别 PKCE 回调并进入重置页，重置完成/取消/正常登录时清理；
- 登录页的 `resetPasswordForEmail` 改用独立的 implicit-flow 客户端
  （仅恢复邮件使用 implicit）：邮件链接回跳带
  `#access_token=...&type=recovery`，不依赖本机 verifier，**电脑发、手机点
  或手机发、电脑点都可以**；
- 主客户端仍保持 PKCE；auth-js 会消费 implicit 恢复 hash 并触发
  `PASSWORD_RECOVERY`，App 处理并清理 URL；
- 提示文案更新；E2E 新增「忘记密码请求」与「跨设备 hash 恢复设置新密码」
  两条用例（共 8 条）。

### 验证

```text
npm run lint         -> 0 errors
npm run format:check -> 通过
npm run check        -> 18 files / 114 tests passed
npm run test:e2e     -> 8 passed（本地 Chrome）
npm run build        -> 成功
Supabase 模板 PATCH  -> 400 entitlement_required（免费层不支持自定义模板，未改动）
```

### 提交

- 见下一行提交记录。

## 2026-12-20 · 测试金字塔补齐（SQL/RLS CI + Playwright E2E + Lint）

### 问题

- 最近两周功能迭代快，但验证依赖人工浏览器回归；
- 已有 SQL 测试只能在线上库手动跑；0012 的原子 RPC 没有自动化回归；
- 没有浏览器级关键路径测试，也没有 lint / 格式 / 依赖更新检查。

### 处理

- 新增 `supabase/tests/ci_bootstrap.sql`（模拟 Supabase 角色、`auth.users`、
  `auth.uid()`、`supabase_realtime`，可在普通 PostgreSQL 16 上从零重建）；
- 新增 `supabase/tests/integrity_0012_test.sql`（原子创建/更新+标签、版本冲突、
  金额边界、软删/恢复、重复导入去重、预算导入权限）；
- 新增 `scripts/test-db.sh` 与 `npm run test:db`；CI 增加 `db` job；
- 新增 Playwright E2E（`e2e/app.spec.ts`，6 条关键路径）与
  `src/lib/supabaseE2E.ts` 浏览器内 Supabase 替身（仅 `VITE_E2E_MOCK=1` 生效，
  生产构建不包含）；CI 增加 `e2e` job；
- 新增 ESLint（Babel 解析 TS/TSX，适配 TypeScript 7）+ Prettier +
  Dependabot；修复 CSV 中不可见 BOM 字面量为 `\uFEFF`，分类选择补 aria-label；
- CI `check` job 增加 lint 与 format:check；
- 补充 `0013_service_role_grants.sql`：为 `service_role` 补齐 public 表/序列/函数权限，
  修复 GitHub Actions 备份工作流（HTTP 42501 permission denied）；已应用到线上，
  并手动触发 `backup.yml` 验证成功。

### 验证

```text
npm run lint          -> 0 errors（10 条既有 exhaustive-deps warnings）
npm run format:check  -> 通过
npm run check         -> 18 files / 114 tests passed
npm run build         -> 成功（主包 556.71 kB，E2E mock 未进入生产包）
npm run test:e2e      -> 6 passed（本地 Chrome）
SQL 测试（临时 PostgreSQL 16 从零建库）：
  rls_test / invite_rpc_test / integrity_0012_test -> 全部 PASSED
```

### 提交

- 未提交（工作区改动，待确认后提交/推送）。

## 2026-12-20 · 生产可靠性加固（密码重置 / 原子写入 / 备份 / CI）

### 问题

- 忘记密码无法自助恢复；认证仍用 implicit flow；
- 流水与标签分两次写入、导入分多批无事务、更新无并发版本检查，可能半成功或静默覆盖；
- 删除为硬删除且不可撤销；金额输入无上限/安全整数校验；
- CI 只构建不跑测试；数据库基线 0001–0003 不在本仓库；无自动备份；
- 无 Error Boundary、无离线提示、模态页无对话框语义与焦点管理。

### 处理

- 登录新增「忘记密码」邮件重置；`ResetPassword` 页面处理 `PASSWORD_RECOVERY`；
  `flowType` 改为 `pkce`；新增 `public/privacy.html` 与 `scripts/delete-account.mjs`；
- 新增 `0012_integrity_and_atomicity.sql`：`version` 乐观锁触发器、
  `updated_at/updated_by`、软删除、金额约束（NOT VALID）、6 个安全定义者 RPC
  （创建/更新/软删/恢复流水 + 原子导入流水与预算）；
- `data.ts` 改为调用原子 RPC；读取与导出过滤 `deleted_at`；删除后 10 秒撤销；
- `centsFromInput` 改为字符串精确解析并限制 0.01–9,999,999.99，新增 3 组单测；
- 复制基线迁移 0001–0003、RLS/邀请测试与 `query/deploy/check_schema` 脚本到本仓库；
- 新增 `.github/workflows/ci.yml`；`deploy.yml` 部署前跑 `npm test`；
- 新增每日加密备份工作流、`scripts/backup.mjs`、`scripts/restore-backup.mjs`、
  `docs/BACKUP.md`；
- 新增 `ErrorBoundary`、离线横幅、`useDialogA11y`（role=dialog / 焦点陷阱 /
  Esc / 焦点返回）并接入 10 个模态组件；CSS 对比度、focus-visible、减少动效；
- PWA `registerType` 改为 `prompt`，与更新横幅一致。

### 验证

```text
npm run check    -> tsc --noEmit 通过；18 files / 114 tests passed
BASE_PATH=/FamilyBudgetWeb/ npm run build -> 成功，PWA 20 entries
git diff --check -> 通过
0012 SQL 语法/前置检查 -> 在正式库的 begin…rollback 事务中通过（未持久化）
0012 RPC 功能断言       -> 在 begin…rollback 事务中通过：创建+标签原子、过期
                          version 拒绝（40001）、软删/恢复、重复导入去重、
                          成员不能导入预算
```

- 未在正式库持久执行 0012（需确认后执行 `./supabase/deploy.sh
  supabase/migrations/0012_integrity_and_atomicity.sql`）；
- 未运行浏览器 / iOS 真机回归；备份工作流需先在 GitHub 配置两个 Secrets。

### 提交

- 未提交（工作区改动，待确认后提交/推送）。

## 2026-12-15 · 收入流水不显示、不保存标签

### 问题

- 记一笔切换到「收入」或编辑收入流水时，仍显示标签区和「旅游」等标签选项；
- 收入明细仍显示标签 chips 和「按标签筛选」；
- JSON/CSV 导出仍会输出收入流水的标签，导入也会给收入流水关联标签。

### 原因

- 标签功能按全类型流水实现，未区分收入与支出；
- 表单、列表、导出和导入都直接读写 `transaction_tags`，没有按 `type === 'income'` 过滤。

### 处理

- `TransactionForm`：`type === 'income'` 时隐藏整个标签区；切换到收入时清空已选标签；
  收入保存时 `tagIds = []`；编辑收入流水时不加载原标签；
- 首页与收入明细不再渲染收入流水的标签 chips；收入明细不显示标签筛选；
- JSON/CSV 导出跳过收入流水的标签；导入跳过收入流水的标签定义和关联；
- 补充单测：收入导入不建立标签关联、CSV 导出收入行 `Tags` 为空。

### 验证

```text
npm run build    -> 成功（tsc --noEmit + vite build + 生成 dist/404.html）
npm test         -> 17 files / 111 tests passed
git diff --check -> 通过
```

- 未运行浏览器 / 390px 真机回归。

### 提交

- 本轮提交位于 `fix/income-no-tags`，随后合并 `main` 部署。

## 2026-12-15 · 记一笔不再默认选中第一个分类

### 问题

- 只填金额、选了「旅游」标签、没有主动选分类时，流水被记到了
  「其他生活 › 宠物」；
- 切换支出 / 收入时也会自动选中新类型的第一个二级分类。

### 原因

- `TransactionForm` 新建流水时用 `selectableLeaves(tree, kind)[0]` 作为默认分类；
- 二级分类按 `sort_order` 再按中文拼音排序，`sort_order` 同为 0 的一批里
  「宠物」（chǒngwù）排在最前，因此未主动选择时会落到「宠物」；
- 标签选择本身不会改分类，根因是新建表单预选了第一个叶子。

### 处理

- 新增 `initialCategorySelection(tree, initial)`：
  - 新建流水（无 `initial`）不预选分类，返回空；
  - 编辑流水优先按 `categoryId`，其次按名称/显示名解析；无法解析时保持为空，
    不再回退到第一个叶子；
  - 支出 / 收入切换若当前分类不匹配，清空选择而不是自动选第一个叶子；
- 记一笔表单在未选分类时显示「请选择分类」，保存时提示且不写库；
- 补充单测：新建不默认选分类、编辑按 id / 显示名解析、未知分类不回退到第一项。

### 验证

```text
npm run build    -> 成功（tsc --noEmit + vite build + 生成 dist/404.html）
npm test         -> 17 files / 109 tests passed
git diff --check -> 通过
```

- 未运行浏览器 / 390px 真机回归。

### 提交

- 本轮提交位于 `fix/default-category-selection`，随后合并 `main` 部署。

## 2026-12-15 · 未设置预算的分类显示修复

### 问题

- 没有设置预算的二级分类（例如「其他生活 › 宠物」）在首页显示
  「¥20.00 / ¥0.00」并配上空进度条；
- 分类明细显示「本月可用 ¥0.00 / 本月超 ¥20.00」和
  「基准 ¥0.00 · 结转 +¥0.00 · 年度超 ¥20.00 / ¥0.00」，
  把 0 预算误当成已设置的预算。

### 原因

- `project()` 对 0 预算返回 `status: 'unconfigured'`，但首页和分类明细仍用
  `overspentCents > 0` 判断超支，并固定渲染「已花 / 可用」、进度条和年度结转；
- 折叠组里的仅消费行（spend-only）没有和已设置预算的分类区分。

### 处理

- 新增 `isBudgetConfigured(budget, rollover)`：基准预算 > 0，或月度可用 /
  年度预算来自结转 > 0；
- 首页：未设置预算的叶子行与父级小计显示「¥20.00 · 未设置预算」，
  隐藏进度条和结转行；
- 分类明细：未设置预算时显示「未设置预算 / 仅显示本月支出」，
  隐藏进度条与本月超/年度超文案，金额不标红；
- 已设置预算（含结转后可用为 0）和「未细分」历史分类的显示保持不变；
- 补充 `isBudgetConfigured` 单测。

### 验证

```text
npm run build    -> 成功（tsc --noEmit + vite build + 生成 dist/404.html）
npm test         -> 17 files / 107 tests passed
git diff --check -> 通过
```

- 未运行浏览器/390px 真机回归；本次只改显示条件，布局类名未变。

### 提交

- 本轮提交位于 `fix/unconfigured-budget-display`，随后合并 `main` 部署。

## 2026-12-15 · 流水标签：共享标签、筛选统计与导入导出

### 问题

- 分类树只能表达“这笔钱花在哪个分类”，无法跨分类标记「社交 / 节日 / 出差 / 旅行 / 报销」等维度；
- 家庭需要共享标签，且普通成员可以选已有标签但不能随意新建/改名；
- 现有 JSON/CSV 备份没有标签字段，旧备份必须继续可导入；
- 标签需要限制数量、名称长度、大小写不敏感唯一，且不能硬删除破坏历史流水。

### 原因

- 标签与分类是正交维度，不能塞进 `categories` 或改变分类预算/结转/统计口径；
- 每笔流水最多 5 个标签、归档标签仍保留历史关联，需要独立的关联表与数据库约束/触发器兜底；
- 导入时未知标签是否自动创建取决于导入者角色，且不能写入 null/非法标签行。

### 处理

- 新增 `supabase/migrations/0011_transaction_tags.sql`（**未执行**，单事务、可重复执行、只增不改 0004–0010）：
  - 新增 `public.tags`（名称 1-20 字符去首尾空格、禁止控制字符与 `;`、emoji 非空、`#RRGGBB` 颜色、排序、归档、创建者/时间）与 `public.transaction_tags`（主键 `(transaction_id, tag_id)`，`tag_id` 索引，删除标签 restrict、删除流水 cascade）；
  - `tags (household_id, lower(btrim(name)))` 唯一索引包含归档行；`(household_id, archived_at, sort_order)` 普通索引；
  - RLS：标签 SELECT 仅家庭 active 成员、INSERT/UPDATE 仅所有者/管理员、无 DELETE 策略；`transaction_tags` SELECT 仅流水所属家庭 active 成员，INSERT/DELETE 仅所有者/管理员或流水创建者；
  - 安全定义器触发器（固定 `search_path=public`）：`tags_guard` 做权限、家庭不可变、客户端禁删与形状校验（客户端新增强制 `created_by = auth.uid()`）；`transaction_tags_guard` 校验流水/标签存在、同家庭、标签未归档、调用者权限，锁定流水行 `for update` 后限制最多 5 个标签，拒绝 UPDATE，DELETE 校验权限并在父流水已删除时放行 FK 级联删除；
  - 将两张表加入 `supabase_realtime` 并设置 `replica identity full`；
  - 文件头包含 0009/0010 前置检查、三张财务表迁移前后指纹查询、期望状态、恢复说明与“不写财务表”声明。
- `src/lib/tags.ts`：纯函数校验名称/emoji/颜色、大小写不敏感唯一判断、最多 5 个选择、归档/恢复语义、标签筛选 OR、标签统计（支出 − 退款，排除收入/转账，支持多标签重叠与归档标签）、CSV 名称列表与导入定义清洗。
- 数据层 `src/lib/data.ts`：
  - 新增 `TagRow`、`MonthData.tags`，`TransactionRecord.tags`；
  - `loadMonth` 并行加载家庭标签，再按月流水 ID 分块查询 `transaction_tags` 并映射，过滤其他家庭标签；
  - 新增标签管理 CRUD（新增/更新/归档恢复、使用次数；使用次数按标签 ID 分块批量查询并分页，非 N+1）与客户端校验；
  - `addTransaction` / `updateTransaction` 支持 `tagIds`（最多 5），校验标签存在/同家庭/新选必须未归档、编辑可保留已有归档标签；更新按差集删除/新增，不重删未变化的归档标签；错误显式抛出提示；
  - JSON 导出含顶层 `tags` 定义与流水 `tags` 名称（不保留归档状态，导入到新家庭会创建为活动标签；已有同名归档标签不附加到新流水）；导入按大小写不敏感名称解析，所有者/管理员可创建缺失标签（使用备份中的 emoji/颜色，缺失或非法时回退默认），成员跳过未知标签并计数；旧无标签备份不查询标签表、照常导入；重复流水 ID 只保留第一条并合并标签去重后最多 5 个，已存在流水 ID 跳过且不更新标签；结果返回 `tagsCreated / tagsResolved / tagsSkipped`；
  - CSV 导出在有标签时增加可选 `Tags` 列（分号分隔）；外部与本 App 自有 CSV 导入读取 `Tags` 列并复用同一解析/创建规则；旧五列 CSV 保持兼容。
- 缓存版本升至 v4（`familybudget.cache.v4`），旧 v3 缓存直接忽略；缓存保留 `MonthData.tags` 与流水标签；`clearUserCache` 继续清理该用户所有版本键。
- 界面（奶油/珊瑚风格、390px 移动优先）：
  - `TransactionForm` 增加标签区：已选标签彩色 chip + 移除按钮、仅可选活动标签、编辑时保留已归档标签但不可新选、最多 5 个的提示与禁用态、44px 触摸目标、无内联新建标签；
  - 新增懒加载 `TagSettings` 页面（账户 → 标签管理，仅所有者/管理员可见）：新增/改名/emoji/预设颜色/归档/恢复、使用次数、加载/空白/错误/忙碌状态，无硬删除；
  - 首页流水最多显示 2 个紧凑标签 chip + `+N`；支出/收入明细与分类明细显示标签 chips；
  - 支出/收入明细与分类明细增加多选 OR 标签筛选（「全部」重置、清除筛选、筛选后笔数/合计标签、空状态），默认不筛选，金额语义不变；
  - 统计页新增「分类 / 标签」切换，标签页按净支出降序显示金额与笔数、包含有流水的归档标签、注明多标签金额可能重叠；原有柱状图/饼图/分类合计不变；
  - 导入/导出页提示标签字段与普通成员跳过未知标签规则，并展示导入的标签计数。
- 实时同步订阅 `tags`（按家庭过滤）与 `transaction_tags`，沿用现有刷新节流与请求序号防陈旧响应机制。
- 更新 README、开发文档与 CHANGELOG（schema/RLS/触发器、流程、接口约定、部署闸门与未验证项）。

### 验证

```text
npm run build     -> 成功（tsc --noEmit + vite build + 生成 dist/404.html）
npm test          -> 17 files / 105 tests passed
git diff --check  -> 通过
git status --short -> 仅本轮源码/测试/迁移/文档改动（未提交）
```

- 单测覆盖：标签名称/emoji/颜色校验、清洗非法定义、大小写不敏感唯一（含归档）、最多 5 个、归档/恢复语义与已归档保留、多选 OR 筛选、标签统计（支出 − 退款、排除收入/转账、多标签重叠、归档标签）、CSV `Tags` 列往返与缺列兼容、JSON/CSV 导入未知标签（管理员创建、成员跳过计数）、旧无标签备份不查询标签表、重复流水 ID 去重与合并标签上限、已存在流水 ID 跳过且不更新标签、归档标签导入限制、JSON 导出再导入往返、0011 级联删除/created_by/前置检查静态断言、缓存 v4 与旧 v3 忽略/清理；原有分类树、结转、聚合、CSV 等测试继续通过。
- 未验证（需要数据库/浏览器）：真实 Supabase 执行 0011、真实 RLS/触发器（含并发 5 标签锁）、迁移前后指纹、390px 真机/浏览器视觉与筛选交互、PWA 离线缓存升级、真实线上备份导入回环。

### 提交

- 本轮提交位于 `feature/transaction-tags`；`0011_transaction_tags.sql`
  已执行并核对指纹（幂等复跑、RLS/触发器行为已在回滚事务中验证），
  随后合并 `main` 部署包含标签功能的新前端。

## 2026-12-14 · 分类体系 v2：11 父 / 34 子与「其他生活」折叠组

### 问题

- 0009 的支出模板是 17 个父分类、38 个二级分类，分类过细且分组重复
  （购物/美容/宠物/育儿/金融/捐赠等各自单独成组），首页和选择器都很长；
- 新的确认分类表要求 11 个支出父分类 / 34 个二级分类，并把宠物、育儿、
  金融费用、捐赠合并到默认折叠的「其他生活」；
- 0009 的模板行可能已被流水、预算计划、预算实例或用户自定义子分类引用，
  直接删除会破坏历史数据；
- 选择器、分类管理、预算设置没有“默认折叠组”的交互，其他生活若直接铺开会
  挤占 390px 首屏；
- 导入/CSV 仍按 0009 的稳定名/显示名匹配，升级后旧备份会落入「其他」；
- 缓存仍可能复用 0009 的旧模板行。

### 原因

- 0009 只定义了第一版两级模板，且没有 `default_collapsed` 字段；
- 模板行一旦被引用就是真实外键，不能用“删除后重建”的方式替换；
- 旧模板的父/子关系与新分类不是一一对应（例如 consumables/home-goods
  都归入「日用家居」，shopping/beauty 合并到「日用生活」）；
- 导入解析没有 0009 → v2 的稳定名/显示名映射。

### 处理

- 新增 `supabase/migrations/0010_category_v2.sql`（**未执行**）：
  - 完整保留 0009 的列/RLS/触发器/RPC/Realtime；只新增
    `categories.default_collapsed`；
  - 前置检查 0009 列、`categories_tree_guard`、`seed_default_categories`、
    RLS 与策略，缺失时在任何写入前报错；
  - 单事务、可重复执行。先统计每个旧 `__tpl.*` 行被
    transactions / budget_plans / budget_instances / 子分类引用的次数；
    未被引用的旧行按“先子后父”删除，从不删除仍有子分类的父行；
  - 被引用的旧行只有在存在**唯一 1:1 继任者**时才原地更新
    `display_name/parent_id/sort_order/icon/color/default_collapsed`，保留
    原 UUID 和外键；无继任者或会多对一合并时，在写入前整体中止并列出
    `household_id + 分类名 + 引用数`；
  - 从不删除或重挂 `__system.*` / `__custom.*` 行；旧父级下有自定义子分类时，
    通过原地改名保留该父级，否则中止；
  - 为每个家庭补齐 v2 模板（支出 11 父 / 34 子，收入 4 父 / 7 子），
    父先于子，按 `household_id+name` 幂等，只有「其他生活」为
    `default_collapsed=true`；
  - 保留的 0009 同名父级（social/transport/housing/other 等）按 0009 默认值
    做 v2 元数据归一化（sort_order 1/4/5/16 → 5/3/2/9），仅在当前值仍等于
    0009 默认值时更新，不覆盖用户手动排序/改名，使迁移路径与 RPC 新家庭顺序一致；
  - 替换 `seed_default_categories(uuid)`，保留 security definer、固定
    search_path、active owner/admin 校验、revoke public / grant authenticated；
  - 不做任何 drop/truncate/disable RLS，不写 transactions/budget_plans/
    budget_instances/budget_periods；
  - `__tpl.*` 匹配改用 `left(c.name, 6) = '__tpl.'`，避免 `_` 被当作 LIKE 通配符；
  - 文件头包含前置检查查询（含 `protected_children` 语义）、三张表迁移前后
    指纹查询、每户期望计数与父级 sort_order（支出 11/34、收入 4/7）以及恢复说明。
- `src/lib/categoryTemplate.ts`：支出模板改为最终树，收入模板不变；
  稳定名使用 `__tpl.parent.*` / `__tpl.leaf.*`；新增 0009 → v2 旧名/显示名映射。
- `CategoryRow` 增加 `default_collapsed`，`loadCategories` 读取；缓存版本升到
  v3（`familybudget.cache.v3`），旧缓存行缺失字段一律按 `false` 处理；
  退出登录清理所有 `familybudget.cache.v*.<userId>` 旧版本缓存。
- 纯函数：`isDefaultCollapsedCategory`、`categoryGroupHasData`
  （正预算或非零净支出）；导入解析新增 0009 模板别名步骤并使用
  `Object.hasOwn` 查表，无法唯一解析时仍回退到 其他支出/其他收入 并统计数量。
- 选择器：`其他生活` 默认折叠、会话内展开，展开按钮 44px 触摸目标并可见焦点；
  已置顶的叶子仍出现在「常用」，即使所在组折叠。
- 首页：直接使用 `categoryGroupHasData` 判断折叠组可见性，只有存在正预算或
  非零净支出时才显示；无预算但有消费时增加仅消费行，父级小计/历史置底/
  固定高度滚动保持。
- 统计：`其他生活` 无净支出时不出现，有净支出时按父级 rollup 正常显示，
  其余父级图表和子分类明细不变。
- 分类管理：`其他生活` 可见、默认折叠、可展开、父/子仍可改名/排序/归档，
  无硬删除；预算设置同理，只有叶子可编辑，历史/归档只读行为不变。

### 验证

```text
npm run build    -> 成功（tsc --noEmit + vite build + 404）
npm test         -> 14 files / 76 tests passed
git diff --check -> 通过
git status --short -> 仅本轮源码/测试/迁移/文档与 .gitignore 改动
```

- 单测覆盖：0010 SQL 与 TS 模板在 `_category_v2_final` 与 RPC 两个区块分别
  逐字段对齐、支出 11/34 与收入 4/7、每父最多 4 个叶子、内部名唯一、
  父/子 kind 合法、只有其他生活折叠、收入模板不变、其他支出/其他收入
  回退存在、0009 旧稳定名/显示名解析、其他购物无法解析时回退、
  折叠组“有数据”判断、旧缓存缺字段按 false、退出清理全部旧缓存版本、
  原型键不当作别名、保留父级 sort_order 归一化与用户排序保护、
  0010 的引用计数/唯一继任者/多对一中止规则静态检查。
- 未验证（需要数据库/浏览器）：真实 Supabase 执行 0010、真实
  RLS/trigger/RPC、迁移前后指纹、390px 视觉、PWA 离线、真实数据导入回环。

### 提交

- 本轮提交位于 `feature/category-v2`；用户执行并核对 `0010_category_v2.sql`
  通过后，才合并 `main` 部署包含 `default_collapsed` 的新构建。
  迁移完成前线上继续使用上一版本 `ebe34fe`。

## 2026-12-14 · 两级分类树与共享分类模板

### 问题

- 分类只有扁平列表，无法表达「餐饮 → 在家做饭 / 外出吃饭」这类父子关系；
- 预算只能挂在一个混合了父子和历史名称的扁平分类上，无法按父分类汇总；
- 分类名称既是显示名又是运行时身份，用户改名/导入别名可能把不同分类合并；
- 历史分类没有只读归属，迁移后容易被误改或误选；
- 没有分类管理入口，所有者/管理员无法新增、改名、排序、归档；
- 记账分类选择没有常用分类，常用项每次都要翻找；
- 统计图表按旧内建分类/名称聚合，无法做父级 rollup；
- 新家庭仍写入 22 个扁平内建分类，与两级模板不一致。

### 原因

- 原 `categories` 只有 `name/kind/icon`，前端用 `canonicalId` 把显示名、别名、
  内建 id 全部映射到同一个字符串 key；
- 预算和结转也沿用该字符串 key，未使用分类 UUID；
- 导入通过 `ensureCategories` 直接补建分类，无法保证不创建/不合并；
- 没有迁移把历史分类放入只读桶，也没有数据库层父子约束/触发器；
- 选择器只渲染 `categoryOptions` 扁平网格。

### 处理

- 新增 `supabase/migrations/0009_category_tree.sql`（未执行）：
  - 增加 `parent_id/display_name/color/sort_order/archived_at`；
  - 兼容已有 22 个内建分类回填中文显示名/颜色/排序；
  - 只为「尚未迁移」的已有家庭（没有 `__tpl.*` / `__system.*` 行）创建
    `__system.legacy.expense/income`「未细分」只读父级，把迁移前根分类原样挂入，
    不改 UUID/name/流水/预算外键；`__custom.*` 根分类永不重挂；
  - 重复执行时跳过已迁移家庭（包括首次执行后新建的家庭），不会把用户后来
    创建的父分类移进「未细分」；模板插入只补缺失
    `(household_id, name)`，不覆盖改名/归档；
  - 提供 `seed_default_categories(uuid)` RPC，校验 owner/admin；
  - 重置 `categories` RLS，新增 `categories_tree_guard` 触发器；
  - `categories` 加入 Realtime publication；
  - 头部提供列/约束/索引/策略/函数签名/null 计数和迁移前后指纹查询。
- 新增纯函数模块：
  - `src/lib/categoryTemplate.ts`：模板、历史桶前缀、emoji/颜色预设；
  - `src/lib/categoryTree.ts`：建树、父子/路径/active leaves、历史分组、
    导入名称解析、父级净支出 rollup；
  - `src/lib/categoryPins.ts`：本机常用分类校验/裁剪/切换/退出清理。
- 运行时身份改为 UUID：
  - `CategoryRow` 增加新字段；
  - `Budget/BudgetPlan/TransactionRecord` 增加 `categoryId`；
  - 结转、统计、预算投影、分类明细按 `categoryId`，字符串 canonical 仅作旧数据兜底。
- 新家庭创建改调 `seed_default_categories`，不再写扁平内建分类。
- 记账/编辑选择器改为「常用 + 父分类分组二级分类」，支持长按/星标置顶；
  历史流水保持原历史分类，切换时只提供 active 非历史分类。
- 新增懒加载 `CategorySettings`：父/子新增、改名、emoji/颜色、上下移、
  归档/恢复、应用推荐分类、只读「未细分」；无硬删除。
- 首页预算按父分类分组，父级小计只读，历史组置底，保留固定高度内滚动；
  统计图表项改为父分类并展示子分类明细。
- 预算设置只给 active 非历史二级分类输入；历史/归档预算只读但继续计入合计/校验/保存。
  保存时只替换总额和可编辑二级分类的计划/当月实例；
  历史/归档二级分类的 active 计划、生效日、金额和当月实例原样保留，不再
  “全部停用 + 全量删除重建”。
- 导入解析顺序固定为内部名 → 显示名 → 内建/历史别名 → 精确历史名 →
  其他/其他收入；全部预算分类先解析，失败则写库前整体中止；回退数量在数据页提示。
  `monthlyCategory` 计划/实例缺少分类名时直接报错中止，绝不写入
  `category_id = null` 的分类预算；null 仅允许总额行。
- 自有 CSV `Type` 列改为稳定内部名；JSON/CSV 往返不丢分类。
- 缓存版本升到 v2；订阅 `categories` Realtime；显式退出清理本机置顶。

### 验证

```text
npm run build    -> 成功（tsc --noEmit + vite build + 404）
npm test         -> 13 files / 58 tests passed
git diff --check -> 通过
```

- 单测覆盖：建树/深度/跨家庭/跨 kind、模板完整性、模板与迁移 SQL 对齐、
  父级净支出 rollup、导入解析与回退、分类预算缺分类时写库前中止、
  置顶校验/顺序/裁剪、UUID 结转（新分类 vs 历史分类）。
- 未验证（需要迁移/浏览器/真实数据）：Supabase 实际执行 RLS/trigger/RPC、
  390px 视觉、PWA 离线、真实线上数据导入回环、迁移前后指纹。

### 提交

- 本轮提交位于 `feature/category-tree`；用户执行 `0009` 并核对指纹通过后，
  才合并 `main` 部署。迁移完成前线上继续使用上一版本。

## 2026-12-14 · 性能加固、数据一致性与退款/转账

### 问题

- 首页每次重渲染都重新计算预算投影、收支合计、分类排序和按天分组；
- 分类年度结转对每个分类都扫描全部年度流水，分类和年度数据一多就重复计算；
- 分类预算行和分类明细每个分类各扫描一次整月流水；
- 分类查找在热路径上线性遍历内置分类；
- 统计、预算设置、数据、家庭四个二级页面全部打进首屏包；
- 预算设置调用 `loadMonth` 时没有 `includeAnnual: true`，年度总预算总是显示 0；
- 清空日期后保存会写入 `NaN-NaN-NaN`；
- 编辑退款/转账时只有支出/收入两个选项，打开后被重置成支出并改写分类；
- 连续快速点“上个月”时，第二次仍按屏幕上旧月份计算，反复请求同一个月；
- 账单周期允许 0 / 13 / 32 等非法值直接保存；
- 首页支出不含退款，统计页按净额计算，同一月份数字不一致；
- CSV 导出把退款当普通支出、把转账当支出，导入无法还原类型；
- 退出登录只清用户缓存，未清待处理邀请和活动家庭，切换账号可能继承上一账号的本地状态。

### 原因

- 派生值写在组件函数体里，任何父级重渲染都会重算；
- 结转和投影都是“每个分类 × 全部流水”的双层扫描；
- 分类元数据每次通过 `Array.find` 线性查找；
- 页面使用静态 import，Vite 无法拆分首屏包；
- 年度快照默认不加载，`annualTotal` 因此永远为空；
- `parseLocalDate('')` 返回 `{ NaN, NaN, NaN }`，表单没有二次校验；
- 编辑表单的 `type` 只允许 expense/income，且有一个 effect 在选项不匹配时重置分类；
- 月份导航基于已加载的 `data.monthly.period`，请求在途时该值不会前进；
- 周期输入只靠 `<input type=number>` 的 min/max，JavaScript 保存前没有校验；
- 首页和统计页各自实现“支出”汇总，退款处理不同；
- CSV 导出只按 income / 其他两分支输出，丢掉了 refund/transfer 语义；
- 退出流程没有覆盖所有账户级 localStorage key。

### 处理

- `Home`：预算投影、收支合计、排序后的分类列表、按天分组、每天收支合计
  全部改为 `useMemo`，依赖各自的真实输入；
- `lib/data.ts`：抽出 `computeRollovers`，先把年度流水按 canonical 分类索引，
  再按分类单次遍历；`loadMonth` 调用该函数，算法结果与旧版逐项一致；
- `lib/budget.ts`：新增 `spendingIndex` / `projectWithSpending`，`project` 复用；
  `Home` 和 `CategoryDetail` 每次渲染只建一次索引；
- `lib/categories.ts`：模块加载时建立 id / 名称 / 别名 Map，
  `canonicalId`、`definitionFor`、`displayName`、`emojiFor`、`colorFor`
  改为 O(1) 查表，别名行为保持不变；
- `App`：`Stats`、`BudgetSettings`、`DataPage`、`FamilyPage` 改为
  `React.lazy` + `Suspense`；页面状态仍由 `App` 持有；
- B1：`BudgetSettings` 用 `{ includeAnnual: true }` 加载；
  “跟随分类合计”只在用户修改分类或切换开关后才重算总预算，
  直接打开并保存不会把已保存的年度预算改成 0；
- B2：`lib/date.ts` 新增 `isValidLocalDate` / `parseDateInput`；
  共享表单在请求前校验日期，空值或非法日期显示错误且不写入；
- B3：新增 `TransactionForm`，`AddTransaction` / `EditTransaction` 复用；
  退款使用支出分类，转账保留当前分类（含内置列表以外的分类）；
  类型控件显示已有类型（支出/收入 + 退款/转账），移除打开时自动重置分类的 effect；
- B4：`App` 新增 `intendedPeriod` ref，上/下月从“意图中的周期”推进；
  请求序列号仍会丢弃过期响应；两次快速点击可跨两个预算周期；
- B5：`validateCycleSettings` 校验每月起始日 1–31、年度起始月 1–12、
  年度起始日 1–31 且在该月存在（2/29 按闰年接受）；保存前报错不写库；
- B6：新增 `lib/aggregate.ts`，统一
  `支出 = sum(expense) − sum(refund)`、`收入 = sum(income)`、转账两边都不计；
  首页汇总、收入明细、支出明细（含退款 `+` 行）、分类明细每日合计、
  统计页“支出合计”共用该口径；
- B7：CSV 导出退款为 `Expenditure` + 负数、转账为 `Transfer`；
  导入负数 `Expenditure` 为退款、`Transfer` 为转账；
  导入兼容旧版 `YYYY-M-D` 变宽日期并校验真实日历日期，
  表单/API 日期仍使用严格解析；
  导入时间接受 `H:MM` / `HH:MM` / `HH:MM:SS`，异常时间回退 00:00:00，
  单行坏时间不会中断整份文件；
  导入日期要求年份 ≥ 1000，前导零年份行会跳过而不是抛 RangeError；
  稳定 ID 逻辑不变，重复导入仍去重；
- B8：退出登录额外清除 `familybudget.pendingInvite` 和
  `familybudget.activeHousehold`；自动会话失效（token 过期）复用同一清理，
  但初始匿名渲染不会清掉当前 URL 中的新邀请；
  只清本地，不删除云端数据；
- 删除零引用导出：`snapshotTotals`、`periodKey`、`addYears`、`addDays`；
  `annualTotal` 仍被预算设置引用，保留；
- 新增 Vitest、`npm test` 与 7 个纯单元测试文件，不访问网络或真实 Supabase 数据。

### 验证

```text
npm run build -> 成功
  tsc --noEmit 通过
  vite build 通过
  首屏 JS 506.90 kB（gzip 144.48 kB）
  Stats / BudgetSettings / DataPage / FamilyPage 各自输出独立 chunk
  PWA service worker 正常生成
  postbuild 生成 dist/404.html

npm test -> 成功
  7 个测试文件、35 个用例全部通过
  8 分类 × 500 条年度流水的结转结果与旧全量扫描逐项相等
  CSV expense/income/refund/transfer 往返通过
  旧版 2026-1-1 日期导入为 2026-01-01，非法 2026-2-30 被跳过
  异常时间 8:00 规范为 08:00:00，坏时区文本回退午夜，其余行继续导入
  0202-01-01 / 0001-01-01 行被跳过，同文件的有效行继续导入

git diff --check -> 通过（无空白错误）
git status --short -> 仅显示本轮修改文件
```

本轮未运行浏览器端回归（当前环境无浏览器），未对真实 Supabase 账号做写入测试。

### 说明

- 无数据库 schema / migration / RLS / Auth 流程改动；
- 无新增运行时依赖；仅新增测试 devDependency `vitest`；
- 未新增路由或状态库，未修改 `vite.config.ts` 语义；
- 由 lead 统一提交并部署到 GitHub Pages。

### 提交

- 本 milestone 单次提交：`feature/performance-hardening` → `main`；
  线上版本号由 GitHub Actions 注入的提交 SHA 生成，账户页底部可见。

## 2026-12-14 · 首页预算卡与收支明细

### 问题

- 首页预算卡整块只能进入预算设置，想查看分类统计必须先找右上角图表按钮；
- 支出 / 收入汇总卡只是静态展示，无法直接查看该月全部对应流水；
- 旧版「逐笔流水」页移除后，缺少一个按收支类型查看整月流水的入口；
- 首页和明细页的月份切换没有请求顺序保护，快速切换时可能出现旧月份覆盖新月份。

### 原因

- 预算卡是一个整体 `<button>`，正文和「修改预算」提示无法分别响应；
- 汇总卡是普通 `<div>`，没有明细页与独立月份状态；
- 月份加载只校验家庭 ID，未校验请求顺序。

### 处理

- `Home`：
  - 预算卡拆成非嵌套的正文按钮与提示按钮；
  - 正文按钮进入分类统计，只有「修改预算 › / 点按设置预算 ›」进入预算设置；
  - 普通成员仍显示纯文本「仅所有者/管理员可修改预算」，逻辑上不可进入设置；
  - 移除右上角图表按钮，保留头像；
  - 支出 / 收入汇总卡改为按钮，分别打开 `查看支出明细` / `查看收入明细`。
- 新增 `MonthTransactions` 明细页：
  - 按 `type === 'expense'` / `type === 'income'` 精确筛选；
  - 按天分组、同一天内新流水在前，展示分类图标、备注或分类名、时间、记账人、带符号金额；
  - 顶部显示 `YYYY年M月` 和与首页汇总卡完全一致的类型合计；
  - 上 / 下月按钮与左右滑动换月，不能进入未来月份；
  - 空月份显示「这个月还没有支出记录 / 收入记录」；
  - 加载中、加载失败与重试状态可见，失败时不会继续显示上个月的行。
- `App`：
  - 新增独立 `detail` 状态，打开时使用首页当前预算周期；
  - 首页已加载同周期时直接复用 `MonthData`，不重复请求；
  - 明细月份通过 `loadMonth` 加载，家庭过滤来自当前活动家庭，且不写入首页单月缓存；
  - 明细请求与首页请求分别增加序列号，过期响应直接丢弃；
  - 明细页打开时 Realtime 更新会静默刷新同一月份，月份标签不变时保留旧行；
  - 明细页点按流水复用 `EditTransaction`，保存 / 删除后刷新明细月份与首页月份；
  - 切换家庭或会话变化时关闭明细页，避免显示其他家庭数据。
- `styles.css`：
  - 预算卡正文、提示按钮、汇总卡增加按钮复位、键盘焦点样式与 44px 触控高度；
  - 明细页月份栏、合计卡、加载 / 错误状态、长备注换行与 390px 视口样式；
  - 明细页横向手势与纵向滚动分离，避免横向溢出。
- 文档：README、开发文档同步导航与数据加载行为。

### 验证

```text
npm run build -> 成功
  tsc --noEmit 通过
  vite build 通过（PWA 产物与 404.html 正常生成）
```

本轮未运行浏览器端回归，未对真实 Supabase 账号做写入测试。

### 说明

- 无数据库迁移、无新增 RLS、无新增依赖、无 URL 路由；
- 图表继续复用现有 `Stats` / `Charts`，没有新的图表实现；
- 退款 / 转账不计入支出或收入明细，与首页汇总卡口径一致；
- 备注与分类名仍作为 React 文本渲染，不使用 `dangerouslySetInnerHTML`。

### 提交

- 待提交

## 2026-12-14 · 分类预算年度结转

### 问题

- 分类预算每个月都从零开始，1 月吃饭没花完的额度不能在 2 月继续用；
- 年度只有总预算，没有分类年度封顶，容易只看月度而全年花超；
- 用户希望“月度有节奏，年度有封顶，结余不浪费”。

### 处理

- 分类年度预算 = 月度基准 × 该分类实际生效的月份数；
- 第 k 月结转：
  `k × 月度基准 - 该分类从生效月到上月的实际支出`；
- 当月可用 = 月度基准 + 上月结转；
- 年度剩余 = 年度分类预算 - 年度累计支出；
- `loadMonth` 一次性加载年度流水，按分类计算结转，不需要每月写一条结转记录；
- 分类预算从 `budget_plans.effective_from` 开始计算，年中新设预算不会把之前月份算成“结余”；
- 首页分类行显示：
  - 已花 / 本月可用；
  - 结转 +¥300 · 年度剩 ¥2,100；
- 分类明细页显示：
  - 本月可用、本月剩余；
  - 基准、结转、年度剩余 / 年度预算；
- 预算设置页增加说明：分类按「月度预算 × 12」作为年度封顶，月度结余自动结转。

### 验证（临时账号，2026-12）

```text
吃饭月度基准：¥1,800
1 月实际：¥1,500
2-11 月每月：¥1,800
12 月打开：
  本月可用 ¥2,100
  结转 +¥300
  年度已花 ¥19,500
  年度预算 ¥21,600
  年度剩余 ¥2,100
首页和分类明细显示一致
控制台错误 0
```

### 说明

- 当前结转按“当前月度基准”计算；如果年中修改分类预算，
  历史月份不会按旧基准重新拆分，后续可扩展为按每月快照计算；
- 年度分类预算从预算首次生效月份开始按剩余月份累计；
- 投资转账、还贷仍不计入分类消费。

### 提交

- `0c55645`

## 2026-12-13 · 记一笔与编辑流水布局统一

### 问题

- 「记一笔」的金额、日期、备注仍在分类网格下方的滚动流里，
  与「编辑流水」的底部悬浮面板不一致；
- 「编辑流水」顶栏在 flex 容器里收缩成内容宽度，
  取消、标题、保存挤在中间，按钮之间距离很近，容易误触。

### 原因

- 只有编辑页使用了 `.edit-page` 固定布局；
- `.edit-page` 是纵向 flex 容器，`.modal-header` 带 `margin: 0 auto`
  且未设置宽度，作为 flex 子项会收缩到内容宽度；
- 顶栏文字按钮只有 6px 内边距，点击区域偏小。

### 处理

- 「记一笔」改为与编辑页相同的结构：
  - `.edit-page` + `.edit-body`；
  - 上半部分 `.edit-scroll`：支出/收入 + 分类网格；
  - 下半部分 `.edit-sheet`：金额、日期、备注；
  - 新增流水没有删除按钮；
- 两个页面的顶栏统一：
  - `.edit-page .modal-header` 设置 `width: 100%`、`max-width: 720px`；
  - 取消固定在左侧，保存固定在右侧，标题居中；
  - `.text-button` 内边距提升到 `8px 10px`，最小高度 40px；
- 日期输入框继续使用上一版的宽度约束。

### 验证（390 × 667，静态布局模拟）

```text
顶栏宽 = 390
取消 = 18–68（50 × 40）
保存 = 322–372（50 × 40）
两按钮间距 = 254px
标题居中

记一笔：
  面板 501–667
  金额、日期、备注全部在视口内
  无删除按钮

编辑流水：
  面板 455–667
  金额、日期、备注、删除全部在视口内
  日期输入 74–358，无溢出

页面宽度 390，无横向滚动
```

### 提交

- `fecbf34`

## 2026-12-13 · 编辑流水日期输入框在 iPhone 上溢出

### 问题

- iPhone 上打开编辑流水，日期行被撑到屏幕右侧：
  - 年份被裁切（只显示 `Dec 7, 202…`）；
  - 日期行右侧圆角看不到；
  - 整页有轻微横向溢出。

### 原因

- `.edit-sheet` 使用负外边距（`margin: 0 -18px`）且宽度自动；
- 内部 Grid 自动列会按日期控件的固有宽度计算；
- iOS 原生日期控件比 Chrome 宽，导致整列被撑出视口；
- 原来的 `max-width: 45vw` 只限制了输入框，没有限制 sheet 的网格列。

### 处理

- `.edit-sheet`：
  - 明确 `width: calc(100% + 36px)`；
  - `max-width` 同宽；
  - `grid-template-columns: minmax(0, 1fr)`；
  - `overflow: hidden`；
  - 所有子项 `min-width: 0`、`max-width: 100%`；
- `.edit-sheet .form-row` 限制最大宽度；
- 日期输入框：
  - `width: auto`；
  - `flex: 1 1 auto`；
  - `max-width: 100%`；
  - `min-width: 0`；
  - 保持右对齐和 16px 以上字号。

### 验证（390px 视口，模拟 22px 日期文本）

```text
documentScrollWidth = 390
sheet 左/右 = 0 / 390
日期行 左/右 = 18 / 372
日期输入 左/右 = 74 / 358
2026/12/07 + 日历图标完整可见
右侧圆角完整
无横向溢出
```

### 提交

- `9b94ea2`

## 2026-12-13 · 分类明细支持直接编辑

### 问题

- 分类明细页只能查看，发现某笔金额或备注需要修改时，
  必须关闭明细、回首页找到那笔流水再点开编辑。

### 处理

- `CategoryDetail` 接收与首页相同的 `canEditTransaction` 权限判断；
- 有权限的明细行改为可点按按钮，右侧显示 `›`；
- 点按后直接打开「编辑流水」页面：
  - 编辑页渲染在分类明细之上；
  - 保存或删除后分类明细保持打开，并自动刷新；
  - 取消后回到原来的分类明细；
- 普通成员仍只能编辑自己录入的流水；
- 明细中的金额、备注、时间、记账人会随编辑结果更新。

### 验证（390 × 844，临时账号）

```text
分类明细：居住 2 笔，已花 ¥173.45
点按「改过的房租」明细行 -> 打开编辑流水
同时存在 2 个弹层，编辑页在最上层，分类明细仍在
金额改为 222.22，备注改为「诊断修改」-> 保存
编辑页关闭 -> 分类明细仍打开
明细行变为「诊断修改 · -¥222.22」
汇总变为已花 ¥272.22，剩余 ¥527.78
缓存同步为 诊断修改:22222
控制台错误 0
```

### 提交

- `7a45968`

## 2026-12-13 · 启动加固、编辑流水改版与分类预算明细

### 问题

- PWA 冷启动仍可能空白十几秒；上次的月份缓存按“打开当天”命中，
  隔天再打开会失效；
- 编辑流水页需要上下滚动才能同时看到金额、日期、备注和删除按钮；
- 分类预算只能看到进度条，点按没有反应，看不到钱具体花在哪里。

### 原因

- 月份缓存的命中键是具体日期，不是预算周期；
- `index.html` 只有一个空的 `#root`，JS 下载完成前页面没有任何内容；
- 编辑页把分类、金额、日期、备注、删除按钮放在同一个滚动流里；
- 分类预算行只是展示组件，没有明细数据入口。

### 处理

- 启动缓存：
  - `CachedMonth` 增加 `periodStart`；
  - 保存时使用预算周期的开始日期，而不是打开当天；
  - 启动时按当前预算周期匹配，同一个月内隔天打开仍能命中；
  - 兼容旧缓存：没有 `periodStart` 时从旧 `anchor` 推导周期；
- 静态首屏：
  - `index.html` 内联奶油色背景、FamilyBudget 标识、
    「正在打开…」和 CSS 旋转指示器；
  - 不依赖 JS 即可显示，React 首次渲染时自动替换；
  - 降低“纯空白页”的观感。
- 编辑流水页：
  - 改为 `100dvh` 固定布局，页面本身不滚动；
  - 上半部分为可滚动的支出/收入切换与分类网格；
  - 下半部分为悬浮编辑面板，固定展示：
    - 金额；
    - 日期；
    - 备注；
    - 删除这笔流水；
  - 面板顶部圆角、阴影和半透明背景，底部适配安全区；
  - 390 × 667 小屏下四个操作都在视口内，无需滚动。
- 分类预算明细：
  - 分类预算行改为可点按按钮，带 `›` 指示；
  - 新增 `CategoryDetail`：
    - 展示分类名称、月份、笔数、已花、预算、剩余/超支和进度；
    - 按天分组展示每一笔支出；
    - 每笔显示备注、具体时间、记账人和金额；
    - 退款按 `+` 显示，并计入净支出；
    - 没有记录时显示空状态。
  - 新增共享 `groupTransactionsByDay` / `transactionTimeLabel`，
    首页和分类明细复用同一套分组、时间格式。

### 验证（390 × 667，临时账号）

```text
静态首屏（阻断 app JS）：
  显示 ¥ FamilyBudget 正在打开…
  奶油色渐变背景，指示器可见

编辑流水：
  面板 top = 462，bottom = 667（视口 667）
  金额 473–521
  日期 529–566
  备注 574–611
  删除按钮 619–657
  分类区 119–452，与面板不重叠
  无需滚动即可看到四个操作

分类明细：
  标题「分类明细」
  居住 · 2026年12月 · 4 笔
  已花 ¥5000.00，预算 ¥800.00，超支 ¥4200.00
  4 条明细，含 08:15 / 18:45 / 14:20 / 09:30 与备注

月份缓存：
  将缓存 anchor 改为昨天，阻断全部 REST 请求后重新打开
  首页 191ms 内出现
  仍显示 5 条流水、8 个分类预算
```

### 提交

- `c3d9f49`

## 2026-12-13 · 启动加速与分类预算内滑动

### 问题

- 每次打开 PWA 都要先显示「正在准备家庭账本…」，等待好几秒才出现首页；
- 首页「分类预算」把所有分类一次性铺开，分类多时占据大半个屏幕，
  下面的流水记录被推得很远。

### 原因

- 启动时必须依次等待 `ensureProfile`、`ensureHousehold`、`loadMonth`；
- 首页不需要年度预算快照，但 `loadMonth` 每次都一起加载；
- 分类被重复查询：`loadPlans` 查一次，`loadMonth` 又查一次；
- 分类、预算、流水查询基本串行；
- 没有本地缓存，断网或后端慢时首页完全无法显示；
- 分类预算按固定顺序渲染全部项目，没有高度限制。

### 处理

- 新增 `src/lib/cache.ts`：
  - 按用户缓存家庭引导信息（家庭、角色、分类、成员关系）；
  - 缓存最近一次当月数据（预算快照 + 流水）；
  - 缓存最多保留 7 天，退出登录时清除；
  - 打开时先用缓存立即渲染首页，再在后台重新校验云端数据；
  - 缓存写入失败（隐私模式 / 配额不足）时静默忽略，不影响功能。
- 启动流程：
  - `ensureProfile` 与 `ensureHousehold` 改为并行；
  - 有缓存时先 `applyHousehold` + `setData`，不再显示空白等待页。
- `loadMonth` 优化：
  - 分类、预算计划、流水三个请求并行；
  - `loadPlans` 复用同一份分类结果，不再重复查询；
  - 首页和保存预算后的刷新传 `includeAnnual: false`，跳过年度快照；
  - 只有预算设置页继续加载年度数据。
- `refresh` 使用 `householdRef`，同一家庭的自动刷新不会因对象引用变化重复请求；
  切换家庭时丢弃旧家庭的迟到响应。
- 新增 `0008_performance_indexes.sql`：
  - `household_members(user_id, status)`；
  - `budget_plans(household_id, effective_from)`。
- 首页分类预算：
  - 按预算金额从大到小排序，最大的 5 项优先显示；
  - 列表固定最大高度 218px（5 行），超出部分在卡片内部上下滑动；
  - 标题右侧显示「N 项 · 上下滑动」；
  - 支持触屏惯性滚动、`overscroll-behavior: contain` 和键盘焦点；
  - 页面本身不再被分类预算撑长。

### 验证（390px 视口，临时账号，8 个分类预算）

```text
分类数量 = 8
列表 clientHeight = 218
列表 scrollHeight = 356
提示 = 8 项 · 上下滑动
第一项 = 居住 ¥800
最后一项 = 数码 ¥50
滚动前最后一项不可见
滚动到底后最后一项可见
页面宽度 390，无横向溢出
阻断全部 Supabase REST 请求后重新打开：
  首页 543ms 内出现
  仍显示 8 项分类预算
  控制台仅有被主动阻断的请求错误
```

测试账号、家庭和临时脚本已清理，真实账号数据未动。

### 提交

- `69d1613`

## 2026-12-13 · 流水 CSV 导出

### 问题

- 数据页只能导出完整 JSON 备份，JSON 不适合直接给 Excel / Numbers 使用；
- 已经支持外部账单 CSV 导入，但没有对应的导出，数据只能进不能出；
- 想把家庭流水交给其他记账 App 或做表格分析时没有入口。

### 处理

- `src/lib/csv.ts` 新增 `transactionsToExternalCsv`：
  - 表头与外部账单导入完全一致：
    `Date,Income Or Expenditure,Amount,Type,Remarks`；
  - 日期输出 `YYYY-MM-DD`，金额输出元并保留两位小数；
  - 支出 / 收入输出 `Expenditure` / `Income`；
  - 退款等负数金额保留负号；
  - 分类名、备注中的逗号、双引号、换行按 RFC4180 转义；
  - 输出前加 UTF-8 BOM，Excel 打开中文不乱码；
  - 按日期、录入时间升序，输出可复现。
- `src/components/DataPage.tsx` 新增「导出 CSV」面板：
  - 「导出流水 CSV（通用格式）」按钮；
  - 导出当前家庭全部流水，文件名
    `familybudget-transactions-<时间戳>.csv`；
  - 没有流水时提示「当前没有流水可导出」。

### 验证

纯函数 + 实际导入器回环测试：

```text
BOM = feff
表头 = Date|Income Or Expenditure|Amount|Type|Remarks
金额 123456 分 -> 1234.56
收入 -> Income，支出 -> Expenditure
备注中的逗号 / 双引号 / 换行正确转义
导出 CSV 再用 archiveFromCSVFiles 导入 -> 3 条流水，金额、分类、备注一致
CSV EXPORT OK
```

### 提交

- `53d9ea1`

## 2026-12-13 · 首页直接编辑流水与统计页精简

### 问题

- 想修改一笔流水时，必须先打开「逐笔流水」页，再从列表里找到它；
- 首页已经按天展示全部流水，逐笔流水页与首页、统计页内容重复；
- 逐笔流水页的编辑/删除入口和统计图表混在一起，移动端操作路径偏长。

### 原因

- 首页已经按天展示流水，独立流水页造成重复入口；
- 统计页同时承担图表和流水管理，职责不清；
- 编辑需要跨页面，移动端操作不连贯。

### 处理

- 首页流水行改为可点按：
  - 所有者 / 管理员可以编辑家庭内全部流水；
  - 普通成员只能编辑自己录入的流水；
  - 可编辑的行右侧显示 `›`，并显示记账人；
- 新增「编辑流水」弹窗 `EditTransaction`：
  - 支出 / 收入切换、分类网格、金额、日期、备注；
  - 保存时如果日期没变，保留原录入时间；改到今天用当前时间，
    改到其他日期用当天中午，避免时间顺序错乱；
  - 底部提供「删除这笔流水」，二次确认后删除；
- 保存 / 删除后先刷新当前月数据，再关闭弹窗，避免列表短暂显示旧数据；
- 统计页只保留分类统计：
  - 柱状图 / 饼图切换；
  - 移除「逐笔流水」标签、流水列表和删除入口；
- 编辑弹窗分类网格行高 86px，长分类名（如 Books / Communication）
  不再被裁切。

### 验证（390px 视口，临时账号）

```text
首页点按流水 -> 打开编辑弹窗
金额 12.34 -> 15.00 保存后首页即时更新
删除流水 -> 二次确认 -> 列表移除
统计页无「逐笔流水」标签
编辑弹窗无横向溢出，分类名称完整显示
控制台错误 0
```

### 提交

- `aa58e84`

## 2026-12-13 · 家庭管理：重命名、成员移除与角色调整

### 问题

- 家庭创建后名称固定，无法改成家人熟悉的称呼；
- 只能邀请成员，不能移除已离开的成员；
- 角色只有邀请时的默认值，不能把家人提升为管理员或降回成员；
- 家庭名修改后，其他成员已经打开的页面不会同步。

### 处理

- 家庭页新增所有者 / 管理员操作：
  - 修改家庭名称；
  - 把成员设为管理员，或把管理员降为成员；
  - 移除成员（二次确认）；
- 所有者保护：
  - 所有者行不显示移除按钮；
  - 数据库策略禁止修改或删除所有者成员行；
- 新增数据层函数：
  - `renameHousehold`；
  - `updateMemberRole`；
  - `removeHouseholdMember`；
- `households` 表加入 Realtime publication，家庭名变化后其他成员页面自动刷新；
- 家庭页操作成功后刷新成员列表和家庭信息，失败时显示具体错误。

### 数据库

- `supabase/migrations/0005_household_management.sql`：
  - 管理员 / 所有者可以更新成员角色，但角色只能是 `admin` / `member`；
  - 管理员 / 所有者可以删除成员，但不能删除 `owner` 行。
- `supabase/migrations/0006_household_realtime.sql`：
  - 将 `households` 加入 `supabase_realtime` publication。
- `supabase/migrations/0007_owner_protection.sql`：
  - 修复 0005 的缺口：`USING` 同时排除已存在的 `owner` 行，
    管理员不能先把所有者降级再删除；
  - `WITH CHECK` 继续禁止把任何成员行改成 `owner`。

### 验证（两个临时账号）

```text
A 修改家庭名称 -> B 页面自动更新
A 将 B 设为管理员 -> B 获得预算/邀请权限
A 将 B 降为成员 -> B 权限恢复为成员
A 移除 B -> B 从成员列表消失
所有者行无移除按钮，数据库拒绝删除所有者
控制台错误 0（被移除成员收到 403 属预期 RLS）
```

数据库策略回归（模拟 authenticated 用户，事务内回滚）：

```text
管理员把所有者降为成员 -> 影响 0 行
管理员删除所有者       -> 影响 0 行
管理员重命名家庭       -> 影响 1 行
所有者修改自己的成员行 -> 影响 0 行
把成员提升为 owner     -> RLS 拒绝
```

测试账号、家庭与临时脚本已清理，真实账号数据未动。

### 提交

- `aa58e84`

## 2026-12-13 · 记一笔移动端横向溢出修复

### 问题

- iPhone 上打开「记一笔」：
  - 页面被撑得比屏幕宽；
  - 左侧「取消」和右侧部分分类被裁掉；
  - 日期字段宽到超出屏幕，看起来像整页被放大。

### 原因

- `.modal-body` 使用隐式 Grid 轨道（`auto`），
  iOS 原生日期控件的固有宽度把轨道撑大；
- 分类网格使用 `1fr`，最小内容宽度可以撑破容器；
- 页面没有横向溢出保护。

### 处理

- `.modal-body { grid-template-columns: minmax(0, 1fr) }`，
  强制单列轨道不超过容器；
- `.modal-page` / `.modal-body` 增加 `overflow-x: hidden`、
  `width: 100%`、子元素 `min-width: 0`；
- 分类网格改为 `repeat(4, minmax(0, 1fr))`，
  分类卡片和名称 `max-width: 100%`，长分类名省略显示；
- 日期输入：
  - `-webkit-appearance: none`；
  - `max-width: 45vw`；
  - `font-size: 16px`；
- `.form-row` 增加 `overflow: hidden`、`min-width: 0`。

### 验证

390px 视口、包含 24 个分类（含 Books / Communi / Repayment 等长名称）：

```text
documentScrollWidth = 390
modalScrollWidth = 390
日期输入右边缘 = 356
取消按钮可见
长分类名不撑破页面
控制台错误 0
```

### 提交

- `251e63f`

## 2026-12-13 · 第二版：家庭互动

### 功能

- 邀请家人：
  - 生成 7 天有效的邀请码 / 邀请链接；
  - 家人打开链接后自动加入，或粘贴邀请码加入。
- 成员列表：
  - 显示成员称呼、角色（所有者 / 管理员 / 成员）；
  - 当前用户标记「我」。
- 多家庭：
  - 一个账号可加入多个家庭；
  - 家庭页可以切换当前家庭。
- 我的称呼：
  - 可修改显示名称，家人会看到。
- 共享账本：
  - 所有成员看到同一份家庭流水；
  - 流水显示记账人；
  - Supabase Realtime 实时同步，成员记账后其他设备自动刷新。
- 权限：
  - 所有者 / 管理员：修改预算、生成邀请；
  - 普通成员：记账、查看全部流水、删除自己的流水；
  - 普通成员没有预算设置入口，修改预算会被拦截；
  - 普通成员不能删除别人的流水。

### 数据库

新增迁移 `supabase/migrations/0004_family_interaction.sql`：

- 允许同一家庭的活跃成员读取彼此的 `profiles` 显示名称；
- 将 `transactions`、`budget_instances`、`budget_periods`、
  `household_members` 加入 `supabase_realtime` publication；
- 为流水和预算实例设置 `replica identity full`。

### 验证（两个临时账号）

```text
A 生成邀请 -> B 加入
B 看到 A 的流水和记账人 family-a
A 新增流水 -> B 自动出现（Realtime）
B 新增流水 -> A 自动出现（Realtime）
B 没有预算设置入口，点预算卡提示仅管理员可修改
B 不能删除 A 的流水
邀请链接直接打开 -> 登录后自动加入
控制台错误 0
```

### 提交

- `8841cc5fe36c23f19a8249503dd255e33c91f4d6`

## 2026-12-13 · 饼图点击详情与记一笔布局稳定

### 问题

- 饼图的分类、占比、金额放在下方图例里，不够直观；
- 切换到收入后，分类从 16 个变成 6 个，网格变短，
  金额、日期、备注整体向上跳，页面看起来变形；
- 输入框聚焦时可能触发 iOS Safari 整页缩放。

### 原因

- 饼图使用固定图例展示数据，没有点击交互；
- 分类网格高度由分类数量决定；
- 部分输入框字体小于 16px，iOS 会在聚焦时自动放大页面。

### 处理

- 饼图改为可点击扇区：
  - 选中扇区轻微外移并放大 2%；
  - 中心直接显示分类名、占比、金额；
  - 移除下方图例；
  - 点击其他扇区切换，点击空白或再次点击取消。
- 分类网格固定 4 行高度（376px）：
  - 支出 / 收入切换时金额区域位置不变。
- 移除金额输入框自动聚焦，避免打开页面时键盘和滚动跳动；
- 日期、备注、预算输入框字体提升到 16px，避免 iOS 自动缩放。

### 验证

```text
点击扇区 -> 中心显示「居住 / 99.0% / ¥1234.50」
下方图例已移除
支出 / 收入切换网格高度 376 -> 376
金额输入框不再自动聚焦
控制台错误 0
```

### 提交

- `b47a4bc3d9649a5a4518eae027383b96ac3fb78d`

## 2026-12-13 · 邮箱确认回跳 404 与自动登录

### 问题

- 点击注册确认邮件里的链接，页面显示 404；
- 但账号实际上已经确认成功，可以正常登录。

### 原因

- 网页端 Supabase 客户端设置了 `detectSessionInUrl: false`，
  不会处理确认链接回跳后 URL 里的 access token；
- GitHub Pages 对不存在的路径返回 404，确认链接如果落到任意子路径
  就会看到 GitHub 的 404 页面；
- 历史确认链接可能使用了旧的 Site URL（localhost），点开自然找不到页面。

### 处理

- `detectSessionInUrl: true` + `flowType: 'implicit'`：
  回跳后自动从 URL 建立登录会话；
- 注册时显式传 `emailRedirectTo = BASE_URL`；
- 登录成功后清理地址栏里的 access token / refresh token；
- 构建生成 `dist/404.html`（内容同 index.html）：
  GitHub Pages 上任何未知路径都会回落到应用，而不是显示 404；
- Supabase Site URL 和 Redirect URLs 覆盖：
  - `https://yangplainman.github.io/FamilyBudgetWeb/`
  - `https://yangplainman.github.io/FamilyBudgetWeb/**`
  - 本地 `localhost:5173` / `127.0.0.1:5173` 及通配路径。

### 验证

- 使用真实 access/refresh token 模拟确认回跳；
- 未知路径应返回应用 HTML，而不是 GitHub 404；
- 账号已确认的旧链接无法追溯修复，直接登录即可。

### 提交

- `52dc82d`（邮箱确认回跳与自动登录）
- `736e020`（PWA 更新机制）

## 2026-12-13 · PWA 更新机制与更新记录

### 问题

- 手机主屏幕上的 PWA 刷新、重新打开后仍显示旧版本；
- GitHub 提交信息只有英文简述，看不出问题是怎么定位和修复的。

### 原因

- Service Worker 缓存了旧的应用壳；iOS 主屏幕应用长期挂起，
  不一定触发新版本检查；
- 旧版本没有“发现新版本 / 立即更新”的界面；
- 提交信息缺少问题、原因、处理、验证的结构。

### 处理

- 接入 `useRegisterSW`：
  - 检测到新 Service Worker 时显示「发现新版本」横幅；
  - 点击「立即更新」后激活新版本并重新加载。
- 页面恢复可见、窗口重新聚焦时主动检查更新；
- 账户页新增：
  - 「检查更新」；
  - 「强制刷新（清除缓存）」；
  - 显示当前版本（构建 commit SHA 前 7 位）。
- Workbox 开启 `skipWaiting`、`clientsClaim`、
  `cleanupOutdatedCaches`；
- GitHub Actions 构建时注入应用版本号（来自 `package.json`）；
- 新增本 CHANGELOG，后续每次更新按同一结构记录。

### 验证

```text
npm run build -> 成功
GitHub Actions -> 成功
线上账户页显示版本号
```

### 提交

- `736e020c0cb057be84834c1c01bbbb67f4e40240`

---

## 2026-12-13 · 年度总预算联动与 CSV 导入

### 问题

- 打开「总预算跟随分类合计」后，月度总预算会变化，但年度总预算不联动；
- 网页版只能导入 JSON，不能导入 CSV。

### 原因

- 年度总预算此前是独立字段，没有定义与月度总预算的关系；
- CSV 解析与数据库导入没有实现。

### 处理

- 跟随开启时：
  - 月度总预算 = 分类预算合计；
  - 年度总预算 = 月度总预算 × 12；
  - 年度总预算输入框只读。
- 新增 `src/lib/csv.ts`：
  - 外部账单 CSV：`Date / Income Or Expenditure / Amount / Type / Remarks`；
  - 本 App 备份 CSV：流水、预算计划、预算周期、账户；
  - 外部账单按「文件哈希 + 行号」生成稳定 ID，重复导入不会重复记账；
  - CSV 与 JSON 共用同一个 `importArchive` 数据库导入路径。
- 数据页新增「导入 CSV（外部账单 / 本 App 备份）」。

### 验证

```text
分类填 100 -> 月度 100.00，年度 1200.00
外部 CSV -> 3 条流水；再导入同一文件 -> 0 条新增
本 App CSV -> 1 条流水、3 条计划、2 个周期
首页预算 -> ¥5000.00
控制台错误 -> 0
```

### 提交

- `dea4fbf73873dc6dc8a515acec0f502dedb97c61`

---

## 2026-12-13 · 网页版首次上线

- React + TypeScript + Vite PWA；
- Supabase 登录、家庭、流水、预算、分类统计；
- JSON 导入 / 导出；
- GitHub Pages 自动部署：
  `https://yangplainman.github.io/FamilyBudgetWeb/`；
- 初始提交：`9332f2b`。
