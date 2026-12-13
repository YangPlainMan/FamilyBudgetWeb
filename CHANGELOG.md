# 更新记录

> 每次更新都记录：**问题 / 原因 / 处理 / 验证 / 提交**，方便在 GitHub 上直接看懂改动逻辑。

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
- GitHub Actions 构建时注入 `VITE_BUILD_ID = commit SHA`；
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
- JSON 导入（兼容 iOS 备份）/ 导出；
- GitHub Pages 自动部署：
  `https://yangplainman.github.io/FamilyBudgetWeb/`；
- 初始提交：`9332f2b`。
