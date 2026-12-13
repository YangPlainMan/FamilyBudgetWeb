# FamilyBudget Web

家庭预算记账 PWA。免费、无 7 天签名限制、可安装到手机主屏幕、支持多设备。

- 前端：React + TypeScript + Vite + `vite-plugin-pwa`
- 后端：Supabase（Auth + PostgreSQL + RLS）
- 部署：GitHub Pages

现有 iOS 工程在 `../FamilyBudget`，本目录是独立网页版，不修改 iOS 代码。

## V1 功能

- 邮箱登录 / 注册 / 退出
- 首次登录自动创建家庭
- 首页预算能量卡、支出/收入汇总、分类预算进度、最近流水
- 记一笔（支出/收入、分类网格、日期、备注）
- 预算设置（总预算跟随分类合计、分类预算、账单周期）
- 分类统计（柱状图 / 饼图切换）与逐笔流水
- JSON 导入（兼容 iOS 备份）/ 导出
- 可安装为 PWA

## 本地开发

```bash
cd /Users/yang/reader/FamilyBudgetWeb
npm install
npm run dev
```

打开 `http://127.0.0.1:5173/`。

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

## 部署到 GitHub Pages

GitHub 免费账号的 Pages 需要 **public 仓库**。

1. 在 GitHub 创建仓库，例如 `FamilyBudgetWeb`；
2. 本地初始化并推送：

```bash
cd /Users/yang/reader/FamilyBudgetWeb
git init
git add .
git commit -m "Initial FamilyBudget web PWA"
git branch -M main
git remote add origin git@github.com:<你的账号>/FamilyBudgetWeb.git
git push -u origin main
```

3. 仓库 Settings → Pages → Source 选择 **GitHub Actions**；
4. 每次 push 到 `main`，`.github/workflows/deploy.yml` 自动构建部署；
5. 访问 `https://<账号>.github.io/FamilyBudgetWeb/`。

工作流会把仓库名作为 `BASE_PATH`。如果部署到 `<账号>.github.io`
根仓库或自定义域名，把工作流里的 `BASE_PATH` 改成 `/`。

### Supabase Auth URL

在 Supabase 控制台：

```
Authentication → URL Configuration
Site URL: https://<账号>.github.io/FamilyBudgetWeb/
Redirect URLs: 同上
```

这样注册确认邮件会回到网页版。

## iPhone 安装

Safari 打开页面 → 分享 → **添加到主屏幕**。之后从主屏幕打开，
全屏运行，不需要 App Store，也没有 7 天有效期。

## 测试

```bash
npm run build
BASE_PATH=/FamilyBudgetWeb/ npm run build
```

浏览器端已验证：登录、首页默认预算、记一笔、预算跟随分类合计、
柱状图/饼图、JSON 导出、JSON 导入、iOS 备份迁移。

## 后续

- 家庭邀请 / 成员管理
- Supabase Realtime 多设备同步
- CSV 导入 / 导出
- 离线编辑与 outbox
- Web Push 预算提醒
