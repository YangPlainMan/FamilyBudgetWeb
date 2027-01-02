# FamilyBudget Web 数据库与迁移

> 本文档集中记录 Supabase 数据库迁移、分类体系、标签与活动预算的数据模型、
> 部署闸门、历史数据映射和导入解析规则。
> 日常 SQL 迁移索引与脚本见 [../supabase/README.md](../supabase/README.md)。

---

## 1. 迁移文件总览

项目 ref：`sfmnltmrsqjkzjyanges`（BudgetApp）。

迁移按编号顺序执行，0001–0003 为项目初始基线 schema。

```text
0001_init.sql                          # 基线 schema + RLS
0002_grants_and_initial_membership.sql # 授权、profiles、owner 自动入组
0003_invites_and_owner_visibility.sql  # 邀请 RPC、owner 可见性
0004_family_interaction.sql            # 成员资料互读、Realtime
0005_household_management.sql          # 家庭管理
0006_household_realtime.sql            # Realtime
0007_owner_protection.sql              # 所有者保护
0008_performance_indexes.sql           # 索引
0009_category_tree.sql                 # 两级分类树
0010_category_v2.sql                   # 分类 v2 模板
0011_transaction_tags.sql              # 流水标签
0012_integrity_and_atomicity.sql       # 原子写入、乐观锁、软删除、边界校验
0013_service_role_grants.sql           # service_role 表权限（服务器端备份/恢复）
0014_offline_recurring_push.sql        # 幂等离线创建(p_id)、周期交易、Web Push 订阅
0015_category_v3.sql                   # v3 分类模板（10 支出父类 / 4 收入父类）
0016_activity_budgets.sql              # 活动/专项预算（独立模式 + 标签关联）
0017_map_legacy_categories.sql         # 历史旧分类流水映射到 v3
0018_finish_legacy_mapping.sql         # 第二轮历史映射（31 条不确定项人工确认归类）
0019_category_rollover_toggle.sql       # 家庭级分类预算结转开关（默认开启）
0020_category_rollover_rpc.sql          # 分类结转 RPC（get_category_rollovers）
0021_membership_insert_hardening.sql    # 收紧成员自插入策略（仅允许 invited member；管理员不可插入 owner）
0022_household_owner_immutable.sql      # households.owner_id 不可变更（BEFORE UPDATE 触发器 + WITH CHECK）
0023_revoke_direct_transaction_writes.sql # 撤销 authenticated 对 transactions / transaction_tags 的直接写权限
0024_swap_category_order_rpc.sql        # 分类排序交换 RPC（swap_category_sort_order，单事务原子交换）
0025_save_budget_atomic.sql             # 预算保存原子 RPC（save_budget_atomic：settings + instances + plans 单事务）
0026_transaction_category_validation.sql # 流水 RPC 分类校验（收支类型/二级叶子/未归档）
0027_budget_category_guard.sql          # budget_plans / budget_instances 分类归属与支出叶子触发器
0028_recurring_category_validation.sql   # 周期记账生成流水走 0026 分类校验（归档/父分类拒绝生成）
```

**新环境按编号顺序执行即可重建整个数据库。**

### 部署闸门（重要）

前端会读取新表/新 RPC，因此涉及新结构时必须**先执行迁移并核对数据，再部署前端**：

- `0012`：使用新原子 RPC 之前必须先执行；
- `0014`：新增 `create_transaction_with_tags` 9 参数版本、周期/推送表；
- `0015`：前端 v3 分类模板；
- `0016`：活动预算表与 `get_activity_summaries`；
- `0017` / `0018`：历史分类映射（只改有把握的流水，不改变有效流水金额合计）；
- `0020`（建议先执行）：分类结转改由 `get_category_rollovers` 计算，前端仅拉取当月流水；未执行时前端自动回退到本地结转计算，功能不受影响；
- `0025`：新前端保存预算改为调用 `save_budget_atomic`，须先执行；
- `0026` / `0027`：服务端流水分类校验与预算分类触发器，建议先于新前端执行（旧客户端直写也会受约束）。

旧前端在完成迁移后仍可工作；新前端在未迁移时分类/标签/活动查询会失败（刻意的部署闸门）。

---

## 2. 分类体系（v3，0015 migration）

家庭共享一套两级分类：父分类只用于汇总，记账和预算只能选择二级分类。
历史迁移顺序：`0009_category_tree.sql`（两级树基础设施）→
`0010_category_v2.sql`（v2 模板）→ `0015_category_v3.sql`（当前 v3 模板，
原地更新已有模板行 UUID 并保留叶子稳定内部名）。

### 最终分类表（v3：支出 10 父 / 41 子，收入 4 父 / 7 子）

所有者/管理员可在「账户 → 分类管理」调整名称、图标、颜色、排序和归档。

- 支出：
  1. 食品烟酒：在家做饭 / 水果 / 零食 / 饮料 / 酒类 / 外出吃饭（含外卖）
  2. 衣着：衣服鞋帽 / 箱包配饰
  3. 居住：房租房贷 / 水电燃气 / 物业维修
  4. 生活用品及服务：日用家居 / 家具家电 / 个人护理 / 家政服务
  5. 交通通信：日常通勤 / 长途出行 / 通讯网络 / 数码设备
  6. 教育文化娱乐：书籍课程 / 学费培训 / 游戏影音 / 休闲活动 / 旅游住宿 / 景点门票 / 运动健身
  7. 医疗保健：门诊购药 / 体检保健 / 住院医疗 / 医疗保险
  8. 人情往来：请客聚餐 / 节日礼物 / 红包礼金
  9. 订阅会员：视频音乐 / 软件工具 / 其他订阅
  10. 其他用品及服务（默认折叠）：宠物 / 育儿 / 金融费用 / 捐赠 / 其他支出
- 收入（与 0009 相同）：
  - 工作收入：工资 / 奖金
  - 理财收入：理财收益
  - 人情收入：红包 / 礼金
  - 其他收入：退款 / 其他收入

### 分类规则

- 父分类只汇总，不能记账或建预算；叶子内部名唯一；`其他支出` / `其他收入` 是导入回退项；
- v3 分类参照国家统计局《居民消费支出分类》/ COICOP 大类框架，并结合家庭记账习惯增加
  「人情往来」「订阅会员」两类；叶子可超过 4 个（食品烟酒 6 个、教育文化娱乐 7 个）；
- 「其他用品及服务」在选择器中默认折叠，展开状态只在当前表单会话内有效；
  已置顶叶子仍出现在「常用」。分类管理和预算设置同样默认折叠、可展开；
- 首页/统计只在折叠组至少有一个叶子存在正预算或非零净支出时显示；无数据时整组隐藏；
- 迁移前已存在的自定义/历史分类不会被改写：每个家庭、每种收支各有一个只读的
  「未细分」父分类，旧分类挂在下面，名称、UUID、流水/预算关联保持原样；
  `0017_map_legacy_categories.sql` 只按规则（旧分类名 + 类型 + 备注正则）把可确定的
  历史流水改挂到 v3 叶子，不确定的保留在旧分类下等待人工确认；
  `0018_finish_legacy_mapping.sql` 按人工确认完成剩余 31 条旧分类流水的归类
  （其中押金退回转为 `refund` 类型并归入房租房贷）；
- 父分类不能建预算；父金额由子分类自动合计。首页、统计、预算设置按父分类分组，
  统计图表的每个项目是父分类，其金额为子分类净支出（支出 − 退款）；
- 每个用户最多可在本机置顶 8 个常用二级分类（localStorage，
  key 为 `familybudget.categoryPins.v1.<userId>.<householdId>`）。
  常用分类只保存在当前设备，不同步到其他设备；显式退出登录时清除；
- 新家庭调用 `seed_default_categories` 只创建 v3 模板，不创建「未细分」。

### 模板 0010 的旧数据处理与中止规则

- 先统计每个 `__tpl.*` 旧行被 transactions、budget_plans、budget_instances
  和子分类引用的次数；
- 未被引用的旧模板行可以删除，但必须先删叶子再删父级，且从不删除仍有子分类
  的父级；`__system.*` / `__custom.*` 永不删除或重挂；
- 被引用的旧行只有存在唯一 1:1 新分类时，才原地更新名称/父级/排序/图标/
  颜色/折叠标记，保留原 UUID 和外键；
- 与 0009 同名的保留父级（如 `social/transport/housing/other`）会归一化到
  v2 的 `sort_order`/显示名/图标/颜色；仅当当前值仍等于 0009 默认值时才更新，
  用户手动排序或改名不会被覆盖；
- 无继任者（例如旧叶子「其他购物」）或两个被引用旧行会合并到同一新分类时，
  在**任何写入前**整体中止并列出家庭、分类名和引用数；
- 用户自定义在旧模板父级下的 `__custom.*` 子分类视为必须保留的引用；该父级
  若有唯一新父级则原地改名保留，否则中止。

### 手动应用 0010 的部署闸门（历史记录）

新构建会读取 `categories.default_collapsed`。**在 0010 成功执行并核对指纹之前，
不要部署包含该版本的前端。**

1. 先执行并确认 `0009_category_tree.sql` 已在线上；
2. 记录迁移前指纹（每户执行一次，迁移前后必须一致）：

```sql
-- transactions / budget_plans / budget_instances 各执行一次，迁移前后必须一致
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

select count(*) as rows,
       coalesce(sum(amount_cents), 0) as amount_sum,
       count(category_id) as with_category,
       md5(string_agg(bi.id::text || ':' || coalesce(bi.category_id::text, '-'),
                      ',' order by bi.id)) as fingerprint
from public.budget_instances bi
join public.budget_periods bp on bp.id = bi.period_id
where bp.household_id = '<HOUSEHOLD_ID>';
```

3. 在 Supabase Dashboard → SQL Editor 完整执行
   `supabase/migrations/0010_category_v2.sql`（或审核后 `supabase db push`）；
   若前置检查或引用冲突中止，事务会整体回滚，不会留下部分数据；
4. 用同一组指纹查询核对三张表完全没变；
5. 迁移文件头部还包含旧模板引用预检、列/触发器/RPC/RLS 前置检查、
   每户期望计数（支出 11/34、收入 4/7）和只读核对查询；
6. 确认无误后再部署网页版；0010 未执行时新构建的分类查询会失败。

### 导入 / CSV 的旧名称解析

- 导入解析顺序：v2 稳定内部名 → 显示名 → 0009 旧稳定名/旧显示名 →
  内建/历史别名 → 精确历史名 → 其他支出/其他收入；
- 例如旧 `__tpl.leaf.consumables`、`日用消耗`、`家居用品` 都解析到「日用家居」；
  `服饰鞋包` → 「服饰」；`其他购物` 没有唯一继任者，会回退到「其他支出」
  并在数据页提示数量；
- 旧 `0009` 导出 CSV 的 `Type` 列因此仍可无损导入；新导出写 v2 稳定内部名；
- 旧五列 CSV（无 `Tags` 列）仍然兼容；有标签时追加可选 `Tags` 列，
  无标签的导出行仍保持五列，退款/转账方向约定不变。

### 分类图标（0015 后的前端表现）

- 模板分类的默认显示使用暖色圆角线稿 SVG（`src/components/categoryGlyphData.ts`），
  共 62 个模板分类（14 父 + 48 叶）；
- 用户自定义 emoji 或自定义/历史分类回退显示 emoji；
- 分类父/子结构、名称、UUID 和模板图标存储仍在分类表中。

---

## 3. 流水标签（0011 migration）

标签是独立于分类树的家庭共享维度（例如 社交 / 节日 / 出差 / 旅行 / 报销），
不改变分类预算、结转或分类统计口径。

### 数据模型与权限

- `public.tags`：`id`、`household_id`、`name`、`emoji`（默认 🏷️）、
  `color`（`#RRGGBB`，默认 `#D9D9CC`）、`sort_order`、`archived_at`、
  `created_by`、`created_at` / `updated_at`；
- `public.transaction_tags`：`(transaction_id, tag_id)` 主键，删除流水级联、
  删除标签 restrict；
- 限制：每笔流水最多 **5** 个标签；名称去首尾空格后 1–20 字符；禁止控制字符与
  分号 `;`；同一家庭按 `lower(btrim(name))` 不区分大小写唯一（归档行也占用）；
  颜色必须 `#RRGGBB`；
- RLS：标签 SELECT 仅家庭 active 成员，INSERT/UPDATE 仅所有者/管理员，
  **无 DELETE 策略**（只能归档/恢复）；`transaction_tags` SELECT 仅流水所属家庭
  active 成员，INSERT/DELETE 仅所有者/管理员或该流水创建者；
- 触发器：`tags_guard` 校验形状/权限、家庭 ID 更新不可变、拒绝客户端删除；
  `transaction_tags_guard` 校验流水/标签存在、同家庭、标签未归档、调用者权限，
  锁定流水行后限制最多 5 个标签，拒绝 UPDATE；
- 标签与关联表加入 `supabase_realtime`，前端订阅后刷新当前家庭数据。

### 界面与行为

- 记一笔 / 编辑流水：已选标签彩色 chip（emoji + 名称，可移除）；选择器只列出
  活动标签；编辑旧流水时已归档标签仍显示但不能新选；最多 5 个时提示并禁用未选
  项；
- 账户 → 标签管理（仅所有者/管理员可见）：新增、改名、emoji、预设颜色、
  归档/恢复、使用次数；普通成员没有管理入口，只能选择已有标签；无硬删除；
- 活动预算页：所有者/管理员可以直接新建标签（名称 + 可选图标/颜色），
  创建后自动选中当前活动标签；普通成员仍只能选择已有标签；
- 首页流水最多显示 2 个紧凑标签 chip + `+N`；支出/收入明细与分类明细显示标签
  chips；
- 支出/收入明细与分类明细：按列表内出现的标签筛选，多选为 OR，默认「全部」，
  可清除；筛选时显示筛选后的笔数与合计，无结果显示空状态；默认不筛选时合计与
  首页一致；
- 统计页「标签」视图（与分类视图同一时间范围）：每标签净支出 = 支出 − 退款
  （收入/转账不计），显示笔数，按净支出降序；包含仍有流水的归档标签；
  同一流水可带多个标签，标签合计可能重叠/大于总支出，并在页面上注明。

### 导入 / 导出

- JSON：`ArchiveJson` 顶层可选 `tags: { name, emoji, color }[]`，流水可选
  `tags?: string[]`（标签名）；`schemaVersion` 保持 1；旧备份无标签照常导入；
- CSV：导出有标签时增加可选 `Tags` 列（分号分隔标签名）；外部/自有 CSV 导入在
  存在 `Tags` 列时读取；缺少该列时按原规则导入；
- 解析规则：按去首尾空格、不区分大小写的名称匹配已有标签；调用者为所有者/管理员
  时自动创建缺失标签（JSON 使用备份里的 emoji/颜色，缺失或非法回退默认；
  CSV 使用默认 🏷️ / `#D9D9CC`）；普通成员跳过未知标签并在导入结果中返回数量；
  非法名称、归档标签不会写入新关联，绝不写入 null/损坏标签行；
- 同一备份内重复的流水 ID：只取**第一条**作为流水行（按文件顺序确定性选择），
  并把该 ID 所有重复行的标签名按出现顺序合并、按标签去重后最多保留 5 个，
  不会产生重复 `(transaction_id, tag_id)` 或超过 5 个关联；
- 目标家庭中已存在的流水 ID：upsert 会跳过该流水，**不会更新其标签关联**；
  只有本次新插入的流水才会写入标签关联；
- 归档标签的 JSON 往返限制：顶层 `tags` 定义只包含 `name / emoji / color`，
  **不导出归档状态**；导入到新家庭时会创建为活动标签；若目标家庭已有同名
  归档标签，则已有标签按名称计入 resolved，但不会附加到新导入的流水；
- 导入结果返回 `tagsCreated`（新建）、`tagsResolved`（匹配已有标签，含归档）、
  `tagsSkipped`（未知/非法名称跳过）并在数据页显示；分类解析与
  “分类范围预算绝不写入空 category_id”规则不变。

### 手动应用 0011 的部署闸门（历史记录）

新前端会查询 `tags` / `transaction_tags`。**在 0011 成功执行并核对指纹之前，
不要部署包含标签功能的前端。**

1. 确认 `0009_category_tree.sql` 与 `0010_category_v2.sql` 已执行；
2. 记录迁移前指纹（同 0010 的三张表指纹 SQL，迁移前后必须一致）；
3. 在 Supabase Dashboard → SQL Editor 完整执行
   `supabase/migrations/0011_transaction_tags.sql`（或审核后 `supabase db push`）；
   迁移单事务、可重复执行，只新增标签相关表/策略/触发器/索引/发布项，不写入
   财务表；前置检查失败时整体回滚；
4. 用同一组指纹查询核对 `transactions` / `budget_plans` / `budget_instances`
   完全没变；
5. 迁移文件头包含 0009/0010 前置检查、期望状态、恢复说明与只读核对查询；
6. 确认无误后再部署网页版；0011 未执行时标签查询会失败（刻意部署闸门）。

---

## 4. 完整性、原子写入与乐观锁（0012 migration）

`0012_integrity_and_atomicity.sql` 是数据写入可靠性的核心迁移：

- 写入改为原子 RPC：
  - `create_transaction_with_tags`
  - `update_transaction_with_tags`
  - `soft_delete_transaction`
  - `restore_transaction`
  - `import_transactions_atomic`
  - `import_budget_atomic`
- `0023` 起撤销 `authenticated` 对 `transactions` / `transaction_tags` 的直接
  INSERT/UPDATE/DELETE 权限（保留 SELECT 与 RPC / `service_role`），客户端只能经
  RPC 写入，避免绕过服务端校验；`categories` / `budget_plans` / `budget_instances`
  仍保留管理员直接写路径（分类管理、导入仍直接写表），其中预算两表由 0027 触发器
  校验分类归属与支出叶子，预算保存由 0025 RPC 单事务完成。
- 流水 + 标签关联在同一事务内完成；
- 导入的流水/标签/预算在单事务内完成；
- 更新带乐观锁 `version`（SQLSTATE `40001`），并发修改会提示刷新，
  在线编辑或离线 outbox 可解决冲突；
- 删除为软删除（`deleted_at`），支持 10 秒撤销和恢复；
- 服务端校验：
  - 金额 0.01–9,999,999.99；
  - 备注 ≤ 2000 字；
  - 标签 ≤ 5 个且必须同家庭、未归档；
  - 分类存在且属于当前家庭；0026 起还要求分类 kind 与流水类型一致
    （支出/退款/转账 → 支出分类，收入 → 收入分类）、必须是二级叶子且未归档；
  - 类型合法（expense / income / refund / transfer）；
  - 导入流水/预算格式与家庭一致性；
- RLS/RPC 通过 `42501` 等错误码返回权限/校验失败，前端 `userError` 映射为中文。

### 预算保存原子性（0025 migration）

- `save_budget_atomic(p_household_id, p_cycle_start_day, p_annual_start_month,
  p_annual_start_day, p_anchor, p_monthly_total_cents, p_annual_total_cents,
  p_categories, p_rollover_enabled)`：
  - 仅家庭所有者/管理员可调用（`is_household_admin`，否则 `42501`）；
  - 锁定 `households` 行，串行化同一家庭的并发保存，避免重复 active 计划/23505；
  - 单事务内更新周期设置、确保月度/年度 `budget_periods`、替换
    `budget_instances` 与 `budget_plans`；
  - 周期与计划 `effective_from` 全部由 `p_anchor` + 本次设置经 0020 周期函数计算，
    与前端 `monthlyPeriod` / `annualPeriod` 使用同一锚点（修复以前
    `insertPlanRows` 内部重算 `todayLocal()` 导致周期不一致的问题）；
  - 校验周期参数、金额 0–9,999,999.99、分类属于同家庭且为支出二级叶子、无重复分类、
    分类合计不超过月度总预算；
  - 复刻只读语义：归档/`__system.legacy.*` 叶子的既有计划和实例保持不变，只替换
    总预算与可编辑叶子的计划/实例。
- 前端 `saveBudget` 仅做快速校验后调用该 RPC，不再顺序直写多张表。

### 流水分类服务端校验（0026 migration）

- `_assert_valid_transaction_fields` 保持签名不变，补充：分类 kind 与流水类型一致；
  必须 `parent_id is not null` 且父级同家庭/同 kind/最多两级；`archived_at is null`。
- 生效范围：`create_transaction_with_tags`、`update_transaction_with_tags`、
  `import_transactions_atomic`；历史分类（legacy）叶子仍可编辑，归档/父分类历史
  流水保留但不能经 RPC 新增或改挂。

### 预算分类直写保护（0027 migration）

- `budget_plans` 与 `budget_instances` 增加 BEFORE INSERT/UPDATE 触发器：
  `monthly_category` 行的分类必须属于同一 household（实例以所属
  `budget_periods.household_id` 为准）、kind = expense、为二级叶子且父级结构合法；
  `budget_plans.household_id` 更新被拒绝；归档/历史叶子允许保留与更新。
- 校验口径与前端 `validateBudgetCategory` / `categories_tree_guard` 一致。

---

## 5. 离线创建、周期交易、Web Push（0014 migration）

### 离线创建幂等

- `create_transaction_with_tags(..., p_id)` 接收客户端 UUID；
- 客户端离线队列重放时传入同一 `p_id`，重复请求不会产生重复流水。

### 周期交易

- 表：`recurring_rules`、`recurring_occurrences`；
- 规则字段：名称、类型、金额、分类、备注、frequency（daily / weekly / monthly / yearly）、
  day_of_month / weekday / month、start_date / end_date、auto_generate、active；
- `recurring_occurrences` 对 (rule_id, occurrence_date) 唯一，
  保证同一规则同一日期只生成/跳过一次；
- 首页待确认周期通过 `pending_recurring_occurrences` / 客户端逻辑计算；
- 自动生成调用 `materialize_recurring_occurrence` RPC；跳过调用跳过 RPC；
- 月份/年份规则月底自动顺延到当月最后一天；
- 生成流水的 `occurred_at` 固定为发生日 `12:00:00Z`（UTC 正午）；手工记账非当天
  日期通过前端 `occurredAtForDate` 使用同样的 UTC 正午，当天记录保留实际时刻；
  日期分组与日历语义始终使用 `occurred_on` 字段。

### Web Push 预算提醒

- 表：`push_subscriptions`（endpoint、p256dh、auth、user_agent、household_id、user_id）；
- 提醒脚本：`scripts/send-budget-reminders.mjs`；
- GitHub Actions：`.github/workflows/budget-reminders.yml`，每天 12:00 UTC（北京时间 20:00）；
- 条件：本月净支出达到月度总预算 80% 或超支；
- Secrets：`VAPID_PRIVATE_KEY`、`VAPID_SUBJECT`、`SUPABASE_SERVICE_ROLE_KEY`，
  以及仓库变量 `VAPID_PUBLIC_KEY`（脚本强制要求，不再使用硬编码默认值）；
- 推送只对已订阅设备生效。

---

## 6. 活动专项预算（0016 migration）

- 表 `activities`：名称、预算金额、关联标签、起止日期、`include_in_daily_budget`、
  `archived_at`、创建人、家庭；
- 同一标签同一时间只能有一个未归档活动预算（唯一约束/触发器）；
- 流水打上活动关联标签后自动计入活动进度：
  - 净支出 = 支出 − 退款，收入/转账不计；
- 统计 RPC：`get_activity_summaries(p_household)`；
- **独立模式**（默认）：活动流水不占用日常月度/年度分类预算和普通总预算，
  但完整保留在实际支出汇总、流水列表和统计中；
- 勾选「计入日常预算」后按普通流水计入日常预算；
- `activities` 已加入 Realtime；
- RLS/权限：家庭成员可读取/管理，仅所有者/管理员可修改或删除（参考迁移内策略）。

---

## 7. 历史分类流水映射（0017 / 0018 migration）

- `0017_map_legacy_categories.sql`：
  - 按旧分类名 + 类型 + 备注正则，把可确定的历史流水改挂到 v3 叶子；
  - 例如 Dining 按备注拆分到外出吃饭/在家做饭/日常通勤/水电燃气/请客聚餐；
  - invest / Repayment / Lend 归入金融费用；
  - 不确定的流水保留在旧分类「未细分」下。
- `0018_finish_legacy_mapping.sql`：
  - 完成 31 条不确定旧分类流水的人工确认归类：
    - Housing（含押金）→ 房租房贷；
    - Learn → 学费培训；
    - Shopping → 衣服鞋帽；
    - Office → 其他支出；
    - Social → 请客聚餐；
    - Medicine（妈妈看病）→ 住院医疗；
    - Red Packet（收入）→ 人情收入 › 红包；
    - Borrow（押金退回）转为 `refund` 类型并归入房租房贷，用于冲减押金支出。
- 线上验证结果：有效流水 1318 条、金额合计不变，旧分类已无未映射流水。
- 迁移只修改 `category_id` / `type`（押金退款）等关联字段，不删除流水，
  不改变金额总计。

---

## 8. SQL 执行脚本与测试

### 脚本

```bash
./supabase/query.sh <sql-file>|-     # Management API 执行 SQL
./supabase/deploy.sh <migration.sql> # 应用单个迁移
./supabase/check_schema.sh           # publishable key 检查表可达
./supabase/apply-email-templates.sh  # 应用认证邮件模板（Auth 配置，不是 SQL）
```

`supabase/.env` 已被 gitignore；模板见 `supabase/.env.example`。
`SUPABASE_ACCESS_TOKEN` 与 `SUPABASE_SERVICE_ROLE_KEY` 是个人服务端密钥，
绝不提交、绝不放进前端。

### SQL 集成测试

本地/CI 用临时 PostgreSQL 16 从零执行 `0001`–`0027` 迁移 + SQL 测试，
详见 [TESTING.md](TESTING.md) 与 [../supabase/README.md](../supabase/README.md)。

测试文件：

- `supabase/tests/rls_test.sql`
- `supabase/tests/invite_rpc_test.sql`
- `supabase/tests/integrity_0012_test.sql`
- `supabase/tests/integrity_0014_test.sql`
- `supabase/tests/integrity_0015_test.sql`
- `supabase/tests/integrity_0016_test.sql`
- `supabase/tests/rollover_rpc_test.sql`
- `supabase/tests/security_hardening_test.sql`
- `supabase/tests/integrity_0025_test.sql`
- `supabase/tests/integrity_0026_test.sql`
- `supabase/tests/integrity_0027_test.sql`
- `supabase/tests/integrity_0028_test.sql`

测试会创建临时用户/家庭并清理；在正式库运行前确认固定测试 UUID 不冲突。

### 预算快照并发初始化（2026-12-22 修复）

- 问题：新账号首次打开「预算设置」时偶发「数据已存在，请勿重复提交」；
- 原因：本地开发 React StrictMode 双执行/并发请求同时创建同一年度预算快照，
  `budget_instances` 唯一约束（period_id + scope + category）拒绝其中一个；
- 修复：`src/lib/data.ts` 的 `loadSnapshot` 在插入命中唯一约束（23505）时，
  回读该 period 已有实例而不是报错；
- 回归测试：`src/lib/__tests__/budgetRace.test.ts`。

---

## 9. 相关文档

- [Supabase 项目说明](../supabase/README.md)
- [开发与维护](DEVELOPMENT.md)
- [测试指南](TESTING.md)
- [备份与恢复](BACKUP.md)
- [更新日志](../CHANGELOG.md)
