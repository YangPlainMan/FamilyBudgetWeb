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

- 邮箱登录 / 注册 / 退出 / 忘记密码（邮件重置，PKCE 流程）
- 首次登录自动创建家庭
- 首页预算能量卡、支出/收入汇总、分类预算进度、最近流水
- 点按预算卡正文进入分类统计（柱状图 / 饼图 / 标签视图）；
  支持「本月 / 最近三个月 / 本年 / 自定义月份区间」时间范围，
  年度按家庭预算年度（跟随年度起始月日设置）并可切换上/下一年；
  多个月份范围显示月度趋势图（每月净支出），点按月份可下钻到该月统计；
  只有点按「修改预算 › / 点按设置预算 ›」才进入预算设置
- 点按支出 / 收入汇总卡打开对应明细页：
  按天列出所选时间范围内的全部支出或收入，标题金额与首页汇总卡一致；
  支出明细包含退款行（显示 `+`），因此净支出合计与首页一致；
  支持「本月 / 最近三个月 / 本年 / 自定义月份区间」；
  本月仍支持上 / 下月切换与左右滑动换月；跨月/跨年范围按月份折叠卡片展示
  （最新月份默认展开，其余月份可点开），点按流水可直接编辑并刷新整个范围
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
  统计页由预算卡正文进入，初始复用首页当月数据，切换时间范围时按需加载并缓存
- 记一笔：支出 / 收入切换布局稳定，输入不触发 iOS 缩放
- 流水标签（0011 migration）：家庭共享、独立于分类的交叉标签，
  记一笔 / 编辑流水最多选 5 个；名称 1–20 字、同一家庭不区分大小写唯一；
  首页/明细显示标签，支出与收入明细及分类明细支持按标签多选 OR 筛选；
  统计页增加「标签」视图（净支出 = 支出 − 退款，排除收入/转账）
- 标签管理：所有者/管理员在「账户 → 标签管理」新增、改名、设置 emoji/预设颜色、
  归档/恢复；普通成员只能选择已有标签；无硬删除，归档名称仍占用唯一性
- 首页直接编辑流水：点按条目即可修改金额、分类、收支、日期、备注、标签或删除；
  分类在上半屏，金额/日期/备注/删除固定悬浮在下半屏；
  所有者/管理员可编辑全部，普通成员只能编辑自己录入的流水
- 分类统计只保留图表；逐笔流水按「支出 / 收入」拆分到独立明细页，
  从首页汇总卡直接进入，明细页拥有自己的时间范围状态，关闭后首页月份不变
- JSON 导入（兼容 iOS 备份）/ 导出；备份包含标签定义与流水标签名
- CSV 导入：外部账单 + 本 App 备份 CSV；支持可选的 `Tags` 列
- CSV 导出：全部流水导出为通用账单格式，可直接用 Excel / Numbers 打开，
  也可再次导入本 App；有标签时增加可选 `Tags` 列
- 家庭互动：
  - 邀请链接 / 邀请码，家人加入同一账本；
  - 成员列表、角色、我的称呼；
  - 家庭重命名、成员移除、角色调整（所有者受保护）；
  - 流水显示记账人；
  - Supabase Realtime 实时同步；
  - 所有者/管理员管理预算，普通成员记账
- 边界与可靠性：
  - 流水查询与 JSON/CSV 导出自动分页（不受 Supabase 单次 1000 行限制）；导入有文件大小与条数上限提示；
  - 网络、权限（42501）、登录过期、版本冲突等错误统一中文提示；启动与设置页失败可重试；
  - 分类统计 / 明细时间范围本地缓存（最多 12 个范围），离线可查看已缓存范围，离线编辑即时刷新当前明细；
  - 在线编辑版本冲突可选择「用我的覆盖 / 放弃我的修改」；
  - 首页 / 明细 / 分类明细按天列表分批加载更多；自动周期失败自动重试；
  - 预算/分类/标签管理页面级角色守卫
  - 账户「检查更新」有检查中 / 已是最新 / 发现新版本（立即更新）/ 失败重试反馈；设置页异步按钮统一处理中、成功、失败提示
  - 活动预算页所有者/管理员可直接新建标签（名称 + 可选图标/颜色）并自动选中，普通成员仍只能选择已有标签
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
4. 网页版随时可以导出同结构 JSON（含标签时增加顶层 `tags` 定义与流水 `tags` 名称）；
   没有标签的旧备份仍按原逻辑导入。

也支持 CSV：

- 外部账单 CSV：表头 `Date / Income Or Expenditure / Amount / Type / Remarks`；
  可选第 6 列 `Tags`（分号分隔标签名，标签名不能包含 `;`）；
- 本 App 备份 CSV：流水、预算计划、预算周期、账户四类，可一次多选；
- 外部账单按文件内容生成稳定 ID，重复导入不会重复记账；
- 导出流水 CSV：数据页 →「导出 CSV」，
  表头与外部账单导入一致，UTF-8 BOM 保证 Excel 中文正常显示；
  仅当导出流水有标签时附加 `Tags` 列（无标签时仍为五列）；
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

## 分类体系（v3，0015 migration）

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

规则：

- 父分类只汇总，不能记账或建预算；叶子内部名唯一；`其他支出` / `其他收入` 是导入回退项。
- v3 分类参照国家统计局《居民消费支出分类》/ COICOP 大类框架，并结合家庭记账习惯增加
  「人情往来」「订阅会员」两类；叶子可超过 4 个（食品烟酒 6 个、教育文化娱乐 7 个）。
- 「其他用品及服务」在选择器中默认折叠，展开状态只在当前表单会话内有效；
  已置顶叶子仍出现在「常用」。分类管理和预算设置同样默认折叠、可展开。
- 首页/统计只在折叠组至少有一个叶子存在正预算或非零净支出时显示；无数据时整组隐藏。
- 迁移前已存在的自定义/历史分类不会被改写：每个家庭、每种收支各有一个只读的
  「未细分」父分类，旧分类挂在下面，名称、UUID、流水/预算关联保持原样；
  `0017_map_legacy_categories.sql` 只按规则（旧分类名 + 类型 + 备注正则）把可确定的
  历史流水改挂到 v3 叶子，不确定的保留在旧分类下等待人工确认。
- 父分类不能建预算；父金额由子分类自动合计。首页、统计、预算设置按父分类分组，
  统计图表的每个项目是父分类，其金额为子分类净支出（支出 − 退款）。
- 每个用户最多可在本机置顶 8 个常用二级分类（localStorage，
  key 为 `familybudget.categoryPins.v1.<userId>.<householdId>`）。
  常用分类只保存在当前设备，不同步到其他设备；显式退出登录时清除。
- 新家庭调用 `seed_default_categories` 只创建 v3 模板，不创建「未细分」。

### 0010 的旧模板处理与中止规则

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

### 手动应用 0010（部署闸门）

新构建会读取 `categories.default_collapsed`。**在 0010 成功执行并核对指纹之前，
不要部署包含本版本的前端。**

1. 先执行并确认 `0009_category_tree.sql` 已在线上；
2. 记录迁移前指纹（每户执行一次）：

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
  无标签的导出行仍保持五列，退款/转账方向约定不变（见上文）。

## 流水标签（0011 migration）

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
- 标签与关联表加入 `supabase_realtime`，前端订阅后刷新当前家庭数据（沿用节流与
  请求序号防陈旧响应）。

### 界面与行为

- 记一笔 / 编辑流水：已选标签彩色 chip（emoji + 名称，可移除）；选择器只列出
  活动标签；编辑旧流水时已归档标签仍显示但不能新选；最多 5 个时提示并禁用未选
  项；表单内不能新建标签；
- 账户 → 标签管理（仅所有者/管理员可见）：新增、改名、emoji、预设颜色、
  归档/恢复、使用次数；普通成员没有管理入口，只能选择已有标签；无硬删除；
- 首页流水最多显示 2 个紧凑标签 chip + `+N`；支出/收入明细与分类明细显示标签
  chips；
- 支出/收入明细与分类明细：按列表内出现的标签筛选，多选为 OR，默认「全部」，
  可清除；筛选时显示筛选后的笔数与合计，无结果显示空状态；默认不筛选时合计与
  首页一致；明细页月份切换与返回行为不变；
- 统计页新增「标签」视图（与分类视图同一时间范围）：每标签净支出 = 支出 − 退款
  （收入/转账不计），显示笔数，按净支出降序；包含仍有流水的归档标签；同一流水可
  带多个标签，标签合计可能重叠/大于总支出，并在页面上注明；无带标签支出时为空状态。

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

### 手动应用 0011（部署闸门）

新前端会查询 `tags` / `transaction_tags`。**在 0011 成功执行并核对指纹之前，
不要部署包含标签功能的前端。**

1. 确认 `0009_category_tree.sql` 与 `0010_category_v2.sql` 已执行；
2. 记录迁移前指纹（每户执行一次，迁移前后必须一致）：

```sql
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
   `supabase/migrations/0011_transaction_tags.sql`（或审核后 `supabase db push`）；
   迁移单事务、可重复执行，只新增标签相关表/策略/触发器/索引/发布项，不写入
   财务表；前置检查失败时整体回滚；
4. 用同一组指纹查询核对 `transactions` / `budget_plans` / `budget_instances`
   完全没变；
5. 迁移文件头还包含 0009/0010 前置检查、期望状态、恢复说明与只读核对查询；
6. 确认无误后再部署网页版；0011 未执行时标签查询会失败（刻意部署闸门）。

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
npm run check                      # tsc --noEmit + vitest run（22 文件 / 125 用例）
npm run lint                       # ESLint（Babel 解析 TS/TSX + React Hooks）
npm run format:check               # Prettier
npm run test:db                    # PostgreSQL 16 + 全部迁移 0001–0017 + RLS/RPC SQL 测试（需 Docker）
PLAYWRIGHT_CHANNEL=chrome npm run test:e2e   # Playwright 6 条关键路径（本地用系统 Chrome）
BASE_PATH=/FamilyBudgetWeb/ npm run build
```

### 测试金字塔

| 层 | 内容 |
|---|---|
| 单元测试（Vitest） | 聚合/周期/结转/分类树/标签/CSV/JSON/缓存/金额边界等纯逻辑 |
| SQL 集成测试（PostgreSQL 16） | `supabase/tests/ci_bootstrap.sql` 模拟 Supabase auth/角色/publication；从零执行 `0001`–`0018` 迁移，再跑 `rls_test.sql`、`invite_rpc_test.sql`、`integrity_0012_test.sql`（原子 RPC、乐观锁、软删除、导入、权限） |
| 浏览器 E2E（Playwright） | 登录/退出、忘记密码/跨设备恢复、记一笔→编辑→删除→撤销、预算设置、分类/标签管理、JSON 导出→导入、CSV 导入去重、离线 outbox 同步、周期交易确认入账、活动预算独立模式。测试使用 `VITE_E2E_MOCK=1` 的浏览器内 Supabase 替身（不联网、可重复）；真实数据库语义由 SQL 集成测试覆盖 |
| 静态检查 | ESLint + Prettier + Dependabot |

CI（`.github/workflows/ci.yml`）包含 `check` / `db` / `e2e` 三个 job；`deploy.yml` 部署前仍跑 `npm test`。

部署到线上库的旧方式（Management API，需要 `supabase/.env` 中的 `SUPABASE_ACCESS_TOKEN`）：

```bash
./supabase/query.sh supabase/tests/rls_test.sql
./supabase/query.sh supabase/tests/invite_rpc_test.sql
```

本轮「流水标签」实际执行：

```text
npm run build -> 成功（tsc --noEmit + vite build + 生成 dist/404.html）
npm test     -> 17 个测试文件、105 个用例全部通过
                （含标签校验/唯一/最多 5 个/归档语义、多选 OR 筛选、
                 标签净支出统计与多标签重叠、CSV/JSON 标签往返、
                 未知标签管理员创建与成员跳过、旧无标签备份、
                 重复流水 ID 去重与合并标签上限、已存在流水 ID 不更新标签、
                 归档标签导入限制、0011 级联删除/created_by/前置检查静态断言、
                 缓存 v4 与旧 v3 忽略/清理；原有分类树/结转/聚合等全部通过）
git diff --check -> 通过
```

本轮未运行浏览器端回归（当前环境无浏览器），未对真实 Supabase 执行 0011；
上一轮及更早的浏览器验证记录仍保留：登录、首页默认预算、记一笔、
预算跟随分类合计（旧版联动年度 = 月度 × 12）、柱状图/饼图、JSON 导出/导入、
iOS 备份迁移、外部 CSV 导入、本 App CSV 导入与重复导入去重、
首页直接编辑/删除流水、家庭重命名、成员角色调整与移除、
CSV 导出与再导入回环、分类预算内部滑动、
分类预算年度结转（结转/本月可用/年度剩余）、分类预算明细、
分类明细中直接编辑流水、记一笔/编辑流水统一底部悬浮面板、
顶栏取消与保存分列两端、编辑流水日期框在 390px 视口下不溢出、
静态启动页、按月缓存启动（阻断 REST 后仍能在 191ms 内显示首页）。

上一轮分类体系 v2（0010）只做了数据库执行计数与单测核对，未做浏览器端验证。

## 性能

以下为 2026-12-15 本轮构建与单测的实际条件，不做倍数承诺：

- `Home` 的预算投影、收支合计、分类排序、按天分组和每天合计使用
  `useMemo`；打开/关闭弹窗或加载指示变化时，输入不变就不重算；
- 分类年度结转先把年度流水按 canonical 分类建立一次索引，再按分类单次遍历；
  单测用 8 个分类、500 条年度流水与旧版“每个分类全量扫描”逐项比对，结果相等；
- 预算投影新增可复用的期间支出索引，首页分类预算行和分类明细不再
  每行扫描整月流水；退款按负数、转账排除、收入排除的语义保持不变；
- 分类 `canonicalId` / `definitionFor` / 名称 / emoji / 颜色在模块加载时
  建立 Map，热路径没有线性 `find`；
- `Stats`、`BudgetSettings`、`DataPage`、`FamilyPage`、`CategorySettings`、
  `TagSettings` 使用 `React.lazy` + `Suspense` 按需加载；
  本次构建首屏 JS 为 543.65 kB（gzip 155.64 kB，仍有 >500 kB 提示），
  Stats / TagSettings / BudgetSettings / DataPage / FamilyPage / CategorySettings
  分别输出 6.61 / 6.80 / 7.51 / 12.77 / 6.24 / 10.50 kB 的独立 chunk；
  分类 v2 与流水标签均未新增运行时依赖；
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

## 活动专项预算（0016 migration）

- 账户 → **活动预算**：为「2027 春节回家」等一次性事件创建独立预算（名称、预算金额、
  起止日期、关联标签；默认独立模式）。
- 流水打上活动关联的标签后自动计入活动进度：净支出 = 支出 − 退款，收入/转账不计；
  首页显示活动预算进度卡（已花 / 剩余 / 超支）。
- **独立模式**：活动流水不占用日常月度/年度分类预算和普通总预算（首页预算卡与分类预算
  不计入这些流水），但完整保留在实际支出汇总、流水列表和统计中；也可勾选「计入日常预算」
  改为计入模式。
- 每个活动同一时间只能使用一个标签（同一标签不可重复建立进行中的活动）；归档后可保留历史。
- 相关 RPC：`get_activity_summaries(p_household)`；表 `activities` 已加入 Realtime。

## 离线记账、周期交易与预算提醒（0014）

- **离线记账 + outbox**：断网（或请求网络失败）时新增/修改/删除/恢复流水会写入本机队列
  （`localStorage`，按用户隔离），首页立即乐观显示并标记「待同步」；联网后自动按顺序
  重放到云端。创建流水使用客户端 UUID + `create_transaction_with_tags(..., p_id)` 幂等，
  重复重试不会产生重复流水；修改沿用乐观锁 `version`，若其他设备已修改会进入「冲突」，
  点击顶部提示条在队列面板中选择「用我的覆盖」或「放弃我的修改」。
- **周期交易**（账户 → 周期交易）：支持每天/每周/每月/每年、开始/结束日期、月底自动
  顺延、备注与自动记账开关；关闭自动记账时首页显示「待确认的周期记账」，可一键
  「记入账本」或「跳过」。同一规则同一日期由 `recurring_occurrences` 唯一约束保证只
  生成/跳过一次；开启自动记账的规则会在打开应用联网时自动补生成到期流水。
- **Web Push 预算提醒**（账户 → 预算提醒）：开启后订阅保存在 `push_subscriptions`；
  `.github/workflows/budget-reminders.yml` 每天 12:00 UTC（北京时间 20:00）运行
  `scripts/send-budget-reminders.mjs`，当本月净支出达到月度总预算 80% 或超支时向已订阅
  设备推送通知。需要 GitHub Secrets：`VAPID_PRIVATE_KEY`、`VAPID_SUBJECT`
  （已有 `SUPABASE_SERVICE_ROLE_KEY`）。iPhone 需要先从主屏幕 PWA 打开（iOS 16.4+）且
  系统版本/浏览器支持 Web Push。
- **部署闸门**：新前端依赖 0014 的新表与 RPC（`create_transaction_with_tags` 9 参数、
  `recurring_rules`/`recurring_occurrences`/`push_subscriptions`）；**先执行 0014，
  再部署前端**。0014 对旧前端向后兼容（新增 RPC 默认参数/新表）。

## 可靠性与发布工程（2026-12-20）

- 数据库迁移已补齐基线：`supabase/migrations/0001`–`0018` 可从零重建（说明见
  `supabase/README.md`）；
- 写入改为原子 RPC（`0012_integrity_and_atomicity.sql`）：流水 + 标签同事务；
  导入的流水/标签/预算在单事务内完成；更新带乐观锁（`version`），并发修改会提示
  刷新；删除改为软删除并支持 10 秒内撤销；
- `0012` 是新的部署闸门：**先执行 0012，再部署前端**；旧前端在 0012 之后仍可用；
- 服务端校验金额 0.01–9,999,999.99、备注 ≤2000 字、标签 ≤5 个且同家庭/未归档；
- GitHub Actions `ci.yml` 在 push/PR 上跑 `npm run check`（tsc + vitest）、
  `git diff --check` 与生产构建；`deploy.yml` 部署前也跑 `npm test`；
- 每日加密备份工作流 `.github/workflows/backup.yml` + `scripts/backup.mjs`
  （校验和与行数核对）/ `scripts/restore-backup.mjs`，恢复步骤见 `docs/BACKUP.md`；
- 登录页新增隐私与数据说明 `public/privacy.html`；账号/数据删除脚本
  `scripts/delete-account.mjs`；
- UI：顶层 Error Boundary、离线状态横幅、删除撤销 toast、模态页对话框语义
  （role=dialog / 焦点陷阱 / Esc / 焦点返回）、减少动效支持、对比度调整；
- PWA 更新模式改为 `prompt`，与页面顶部「发现新版本 → 立即更新」横幅一致。

数据库迁移：

- 已通过 Management API 部署：
  - `supabase/migrations/0004_family_interaction.sql`
  - `supabase/migrations/0005_household_management.sql`
  - `supabase/migrations/0006_household_realtime.sql`
  - `supabase/migrations/0007_owner_protection.sql`
  - `supabase/migrations/0008_performance_indexes.sql`
- 需要用户手动执行并核对指纹后再部署前端：
  - `supabase/migrations/0009_category_tree.sql`
  - `supabase/migrations/0010_category_v2.sql`（必须先于 v2 前端部署）
  - `supabase/migrations/0011_transaction_tags.sql`（必须先于标签功能前端部署）
