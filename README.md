# FamilyBudget Web

家庭预算记账 PWA。免费、无 7 天签名限制、可安装到手机主屏幕、支持多设备。

- 线上地址：https://yangplainman.github.io/FamilyBudgetWeb/
- GitHub：https://github.com/YangPlainMan/FamilyBudgetWeb
- 提交记录：https://github.com/YangPlainMan/FamilyBudgetWeb/commits/main
- 更新说明：[CHANGELOG.md](CHANGELOG.md)

- 前端：React + TypeScript + Vite + `vite-plugin-pwa`
- 后端：Supabase（Auth + PostgreSQL + RLS）
- 部署：GitHub Pages

现有 iOS 工程在 `../FamilyBudget`，本目录是独立网页版，不修改 iOS 代码。

## V1 功能

- 邮箱登录 / 注册 / 退出
- 首次登录自动创建家庭
- 首页预算能量卡、支出/收入汇总、分类预算进度、最近流水
- 点按预算卡正文进入当月分类统计（柱状图 / 饼图）；
  只有点按「修改预算 › / 点按设置预算 ›」才进入预算设置
- 点按支出 / 收入汇总卡打开对应明细页：
  按天列出该月全部支出或收入，标题金额与首页汇总卡一致；
  支出明细包含退款行（显示 `+`），因此净支出合计与首页一致；
  支持上 / 下月切换与左右滑动换月，点按流水可直接编辑
- 统计口径统一：支出 = 支出合计 − 退款，收入 = 收入合计，转账不计入；
  首页、支出/收入明细、分类明细、每天合计和分类统计使用同一份聚合逻辑
- 编辑流水支持退款 / 转账：打开和保存时保留原类型与分类，
  分类未变化时不会因为切换面板被重置
- 分类预算按金额排序，默认只占 5 行高度，更多分类在卡片内上下滑动
- 分类预算支持年度结转：本月没花完的额度自动滚到下月，
  首页显示「本月可用 / 结转 / 年度剩余」，不会每月清零
- 点按分类预算查看该分类明细：预算/已花/剩余、按天列出每笔时间、备注和记账人；
  明细中的流水可继续点按编辑，保存后自动回到并刷新明细
- 打开时优先显示本地缓存，再后台同步云端，减少等待白屏
- 缓存按预算周期命中，同一个月隔天打开也能立即显示
- HTML 内置静态启动页，JS 加载前也不会纯空白
- 记一笔（支出/收入、分类网格、日期、备注）
- 「记一笔」与「编辑流水」共用底部悬浮表单：
  分类在上半屏，金额/日期/备注固定在下半屏；
  顶栏取消在左、保存在右，避免误触
- 预算设置：总预算跟随分类合计，但只有用户修改分类金额或切换开关后
  才按「月度 = 分类合计、年度 = 月度 × 12」重算；
  直接打开并保存会保留已保存的月度 / 年度金额（B1）；
  另有分类预算与账单周期设置
- 分类统计（柱状图 / 饼图切换）；点击饼图扇区在中心显示分类、占比、金额；
  统计页复用首页当月数据，由预算卡正文进入
- 记一笔：支出 / 收入切换布局稳定，输入不触发 iOS 缩放
- 首页直接编辑流水：点按条目即可修改金额、分类、收支、日期、备注或删除；
  分类在上半屏，金额/日期/备注/删除固定悬浮在下半屏；
  所有者/管理员可编辑全部，普通成员只能编辑自己录入的流水
- 分类统计只保留图表；逐笔流水按「支出 / 收入」拆分到独立明细页，
  从首页汇总卡直接进入，明细页拥有自己的月份状态，关闭后首页月份不变
- JSON 导入（兼容 iOS 备份）/ 导出
- CSV 导入：外部账单 + 本 App 备份 CSV
- CSV 导出：全部流水导出为通用账单格式，可直接用 Excel / Numbers 打开，
  也可再次导入本 App
- 家庭互动：
  - 邀请链接 / 邀请码，家人加入同一账本；
  - 成员列表、角色、我的称呼；
  - 家庭重命名、成员移除、角色调整（所有者受保护）；
  - 流水显示记账人；
  - Supabase Realtime 实时同步；
  - 所有者/管理员管理预算，普通成员记账
- 可安装为 PWA

## 本地开发

```bash
cd /Users/yang/reader/FamilyBudgetWeb
npm install
npm run dev
```

打开 `http://127.0.0.1:5173/`。

## 多 Agent 开发流程

项目内配置了三个 Claude Code 角色：

- `.claude/agents/requirement-analyst.md`：拆需求、写验收标准，只读；
- `.claude/agents/implementer.md`：实现并跑构建/测试，不提交；
- `.claude/agents/reviewer.md`：独立审查 diff，含安全硬门禁，不修改代码。

使用方式：

```text
/ship 给分类预算增加年度结转
```

流程为：需求 → 实现 → 审查（安全不通过也算失败）→ 修复复审（最多 3 轮）
→ 通过后整个 milestone 只提交一次并发布。审查失败期间不 commit、不 push。

新建的 agent/command 可能需要在新会话中才会被加载。

## Supabase 配置

默认使用已部署的 BudgetApp 项目，配置在 `src/lib/supabase.ts`。
如需换项目，创建 `.env.local`：

```bash
VITE_SUPABASE_URL=https://xxxx.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_xxx
```

Publishable Key 是客户端公开密钥，数据安全由 RLS 保证；**不要**把
service_role / secret key 放进前端。

## 数据迁移（从 iOS）

1. iOS App：账户 → 导入/导出数据 → 导出 JSON 备份；
2. 网页版：账户 → 导入/导出数据 → 导入 iOS JSON 备份；
3. 导入会合并流水，并用备份里的预算快照替换对应周期；
4. 网页版随时可以导出同结构 JSON。

也支持 CSV：

- 外部账单 CSV：表头 `Date / Income Or Expenditure / Amount / Type / Remarks`；
- 本 App 备份 CSV：流水、预算计划、预算周期、账户四类，可一次多选；
- 外部账单按文件内容生成稳定 ID，重复导入不会重复记账；
- 导出流水 CSV：数据页 →「导出 CSV」，
  表头与外部账单导入一致，UTF-8 BOM 保证 Excel 中文正常显示；
- 导出 / 导入的收支方向约定固定如下，可往返：
  - 支出 → `Income Or Expenditure=Expenditure`，金额正数；
  - 收入 → `Income Or Expenditure=Income`，金额正数；
  - 退款 → `Income Or Expenditure=Expenditure`，金额为负数；
    再次导入时，负数支出行识别为退款（金额取正）；
  - 转账 → `Income Or Expenditure=Transfer`，金额正数，不计入支出或收入；
  - 正数 Income / Expenditure 导入后仍是收入 / 支出；
  - 同一文件重复导入使用相同稳定 ID，不会新增重复流水。
  - CSV 的 `Type` 列写入分类的稳定内部名（如 `__tpl.leaf.home-cooking`）；
    再次导入时优先按内部名匹配，因此本 App 导出的 CSV 可以无损往返。
    外部账单仍可使用内建别名或历史分类名，无法识别时归入「其他/其他收入」并提示数量。

## 分类体系（0009 migration）

家庭共享一套两级分类：父分类只用于汇总，记账和预算只能选择二级分类。

- 推荐模板（所有者/管理员可在「账户 → 分类管理」调整）：
  - 支出：餐饮、人情社交、生活日用、购物、交通、居住、通讯订阅、医疗健康、
    学习教育、旅行住宿、美容个护、运动健身、宠物、育儿母婴、金融费用、捐赠、其他；
  - 收入：工作收入、理财收入、人情收入、其他收入。
- 迁移前已存在的分类不会被改写：每个家庭、每种收支各有一个只读的
  「未细分」父分类，旧分类挂在下面，名称、UUID、流水/预算关联都保持原样。
- 父分类不能建预算；父金额由子分类自动合计。首页、统计、预算设置按父分类分组，
  统计图表的每个项目是父分类，其金额为子分类净支出（支出 − 退款）。
- 每个用户最多可在本机置顶 8 个常用二级分类（localStorage，
  key 为 `familybudget.categoryPins.v1.<userId>.<householdId>`）。
  常用分类只保存在当前设备，不同步到其他设备；显式退出登录时清除。
- 新家庭只创建推荐模板，不创建「未细分」；已有家庭由迁移补齐。
- 迁移重复执行是安全的：历史重挂只处理尚无 `__tpl.*` / `__system.*` 行的家庭，
  并跳过 `__custom.*` 根分类；首次执行后新建的家庭和自定义父分类不会被移动。

### 手动应用迁移（部署闸门）

代码依赖 `0009_category_tree.sql`。**在迁移成功执行并核对指纹之前，不要把本版本部署到线上。**

1. 在 Supabase Dashboard → SQL Editor 打开并完整执行
   `supabase/migrations/0009_category_tree.sql`（或审核后 `supabase db push`）；
2. 先记录迁移前指纹，再执行迁移，最后用相同查询核对流水和预算计划没有被改写：

```sql
-- 迁移前后各执行一次，两次数值必须完全一致
select count(*) as rows,
       coalesce(sum(amount_cents), 0) as amount_sum,
       count(category_id) as with_category,
       md5(string_agg(id::text || ':' || coalesce(category_id::text, '-'),
                      ',' order by id)) as fingerprint
from public.transactions
where household_id = '<HOUSEHOLD_ID>';

select count(*) as rows,
       coalesce(sum(amount_cents), 0) as amount_sum,
       count(category_id) as with_category,
       md5(string_agg(id::text || ':' || coalesce(category_id::text, '-'),
                      ',' order by id)) as fingerprint
from public.budget_plans
where household_id = '<HOUSEHOLD_ID>';
```

3. 迁移文件头部注释还包含列 / 约束 / 索引 / 策略、`is_household_admin` 签名和
   null 计数的只读核对查询；
4. 确认无误后再按团队流程部署网页版；新家庭创建会调用
   `seed_default_categories` RPC，迁移未执行时该调用会失败。

## 部署到 GitHub Pages

已经部署完成，当前状态：

```text
仓库：https://github.com/YangPlainMan/FamilyBudgetWeb（public）
Pages：https://yangplainman.github.io/FamilyBudgetWeb/
工作流：.github/workflows/deploy.yml（每次 push main 自动部署）
```

以后更新只需要：

```bash
cd /Users/yang/reader/FamilyBudgetWeb
git add .
git commit -m "描述改动"
git push
```

GitHub Actions 会自动构建并发布；手机上刷新页面即可，
添加到主屏幕的 PWA 也会自动更新。

工作流会把仓库名作为 `BASE_PATH`。如果部署到 `<账号>.github.io`
根仓库或自定义域名，把工作流里的 `BASE_PATH` 改成 `/`。

### Supabase Auth URL

已在 Supabase 控制台配置：

```text
Site URL: https://yangplainman.github.io/FamilyBudgetWeb/
Redirect URLs: 上述地址 + http://localhost:5173 + http://127.0.0.1:5173
```

注册确认邮件会回到网页版；点击确认链接后会自动登录并进入首页。
如果点击旧邮件里的链接看到 404，但账号已经确认成功，直接回网页登录即可。
构建会同时生成 `dist/404.html`，任何未知路径都会回落到应用页面。

## iPhone 安装

Safari 打开页面 → 分享 → **添加到主屏幕**。之后从主屏幕打开，
全屏运行，不需要 App Store，也没有 7 天有效期。

## 更新与版本

- 每次 push `main`，GitHub Actions 自动部署；
- 构建会注入 commit SHA，账户页底部显示版本号；
- 检测到新版本时，页面顶部出现「发现新版本 → 立即更新」；
- 账户页另有：
  - **检查更新**；
  - **强制刷新（清除缓存）**，云端数据不受影响。

如果手机主屏幕上还是旧版，依次尝试：

1. 从后台完全关闭 PWA，再重新打开；
2. 用 Safari 打开线上地址，下拉刷新；
3. 账户页 → 检查更新 → 仍无效则强制刷新；
4. 仍无效时，删除主屏幕图标后重新“添加到主屏幕”
   （数据在 Supabase 云端，不会丢）。

详细变更记录见 [CHANGELOG.md](CHANGELOG.md)。

## 测试

```bash
npm run build
npm test
BASE_PATH=/FamilyBudgetWeb/ npm run build
```

本轮「性能加固与数据一致性」实际执行：

```text
npm run build -> 成功（tsc --noEmit + vite build + 生成 dist/404.html）
npm test     -> 7 个测试文件、35 个用例全部通过
                （日期校验、月/年度周期与非法设置、退款/转账投影、
                 8 分类 × 500 条年度流水的结转等价、CSV 四类型往返、
                 聚合一致性、分类别名/Map 查找）
```

本轮未运行浏览器端回归（当前环境无浏览器），未对真实 Supabase 账号做写入测试；
上一轮及更早的浏览器验证记录仍保留：登录、首页默认预算、记一笔、
预算跟随分类合计（旧版联动年度 = 月度 × 12）、柱状图/饼图、JSON 导出/导入、
iOS 备份迁移、外部 CSV 导入、本 App CSV 导入与重复导入去重、
首页直接编辑/删除流水、家庭重命名、成员角色调整与移除、
CSV 导出与再导入回环、分类预算内部滑动、
分类预算年度结转（结转/本月可用/年度剩余）、分类预算明细、
分类明细中直接编辑流水、记一笔/编辑流水统一底部悬浮面板、
顶栏取消与保存分列两端、编辑流水日期框在 390px 视口下不溢出、
静态启动页、按月缓存启动（阻断 REST 后仍能在 191ms 内显示首页）。

## 性能

以下为 2026-12-14 本轮构建与单测的实际条件，不做倍数承诺：

- `Home` 的预算投影、收支合计、分类排序、按天分组和每天合计使用
  `useMemo`；打开/关闭弹窗或加载指示变化时，输入不变就不重算；
- 分类年度结转先把年度流水按 canonical 分类建立一次索引，再按分类单次遍历；
  单测用 8 个分类、500 条年度流水与旧版“每个分类全量扫描”逐项比对，结果相等；
- 预算投影新增可复用的期间支出索引，首页分类预算行和分类明细不再
  每行扫描整月流水；退款按负数、转账排除、收入排除的语义保持不变；
- 分类 `canonicalId` / `definitionFor` / 名称 / emoji / 颜色在模块加载时
  建立 Map，热路径没有线性 `find`；
- `Stats`、`BudgetSettings`、`DataPage`、`FamilyPage` 使用
  `React.lazy` + `Suspense` 按需加载；
  本次构建首屏 JS 为 506.90 kB（gzip 144.48 kB，仍有 >500 kB 提示），
  四个页面分别输出 4.32 / 5.26 / 6.24 / 11.69 kB 的独立 chunk；
  改动前单包为 532.21 kB；
- PWA 构建正常，`navigateFallback: 'index.html'`、`dist/404.html`
  与 `vite.config.ts` 语义未改动；
- 首页路径继续使用 `loadMonth(..., { includeAnnual: false })`；
  只有预算设置页加载年度快照（B1 修复）；
- 本地缓存最近一次家庭信息和当月数据，打开时先显示、再后台校验；
- 缓存按预算周期命中，同一月份内隔天打开仍有效；
- `index.html` 内置静态启动页，JS 加载前也能看到品牌和加载状态；
- 退出登录会清除用户缓存、`familybudget.pendingInvite` 和
  `familybudget.activeHousehold`，缓存最长保留 7 天；
- 分类、预算计划、流水查询并行，预算计划复用分类结果；
- 分类预算固定 218px 高度，内部上下滑动，不再撑长首页。

## 后续

- 离线编辑与 outbox
- Web Push 预算提醒

数据库迁移（均已通过 Management API 部署）：

- `supabase/migrations/0004_family_interaction.sql`
- `supabase/migrations/0005_household_management.sql`
- `supabase/migrations/0006_household_realtime.sql`
- `supabase/migrations/0007_owner_protection.sql`
- `supabase/migrations/0008_performance_indexes.sql`
