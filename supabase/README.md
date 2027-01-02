# Supabase 数据库与迁移

项目 ref：`sfmnltmrsqjkzjyanges`（BudgetApp）。

> 这是数据库脚本与迁移索引。产品与用户说明见 [../README.md](../README.md)，
> 数据库详细说明见 [../docs/DATABASE.md](../docs/DATABASE.md)，
> 测试说明见 [../docs/TESTING.md](../docs/TESTING.md)。

## 迁移文件（从零可重建）

```text
0001_init.sql                          # 基线 schema + RLS（已在线）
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
0017_map_legacy_categories.sql         # 历史旧分类流水映射到 v3（按备注拆解，不确定项保留）
0018_finish_legacy_mapping.sql         # 第二轮历史映射（31 条不确定项按人工确认归类）
0019_category_rollover_toggle.sql      # 家庭级分类预算结转开关（默认开启）
0020_category_rollover_rpc.sql         # 分类结转 RPC（未执行时前端自动回退本地计算）
0021_membership_insert_hardening.sql   # 收紧 household_members 自插入策略（禁止自封 owner/admin）
0022_household_owner_immutable.sql     # 禁止修改 households.owner_id（触发器 + WITH CHECK）
0023_revoke_direct_transaction_writes.sql # 撤销 authenticated 对 transactions/transaction_tags 的直接写权限
0024_swap_category_order_rpc.sql       # 分类排序交换原子 RPC（swap_category_sort_order）
0025_save_budget_atomic.sql            # 预算保存原子 RPC（save_budget_atomic，周期基于 anchor）
0026_transaction_category_validation.sql # 流水 RPC 分类校验（类型/二级叶子/未归档）
0027_budget_category_guard.sql         # budget_plans / budget_instances 分类归属触发器
0028_recurring_category_validation.sql  # 周期记账生成流水走 0026 分类校验
```

0001–0003 为项目初始基线 schema。**新环境按编号顺序执行即可重建整个数据库。**

## 脚本

```bash
./supabase/query.sh <sql-file>|-   # Management API 执行 SQL（需要 SUPABASE_ACCESS_TOKEN）
./supabase/deploy.sh <migration.sql>
./supabase/check_schema.sh         # 用 publishable key 检查表可达
./supabase/apply-email-templates.sh # 应用中文品牌认证邮件模板（需 SUPABASE_ACCESS_TOKEN）
```

认证邮件模板位于 `supabase/email-templates/`（注册确认、更换邮箱、重置密码、
密码修改通知、邮箱修改通知），通过 Management API 写入 Supabase Auth 配置。

`supabase/.env` 已被 gitignore；模板见 `supabase/.env.example`。
`SUPABASE_ACCESS_TOKEN` 与 `SUPABASE_SERVICE_ROLE_KEY` 是个人服务端密钥，
绝不提交，也绝不放进前端。

## 自动化测试

本地/CI 用临时 PostgreSQL 16 跑全部迁移 + SQL 测试（默认优先本机 `initdb`，
否则使用 Docker `postgres:16`；`TEST_DB_BACKEND=auto|local|docker` 可强制选择，
服务器需 `wal_level=logical`，脚本已带）：

```bash
npm run test:db
```

等价于：用 `supabase/tests/ci_bootstrap.sql` 创建角色/`auth.users`/`auth.uid()`/
`supabase_realtime` publication → 依次执行 `migrations/0001`–`0028` →
执行 `rls_test.sql`、`invite_rpc_test.sql`、`integrity_0012_test.sql`、
`integrity_0014_test.sql`、`integrity_0015_test.sql`、`integrity_0016_test.sql`、
`rollover_rpc_test.sql`、`security_hardening_test.sql`、`integrity_0025_test.sql`、
`integrity_0026_test.sql`、`integrity_0027_test.sql`、`integrity_0028_test.sql`。

也可以对真实 Supabase 项目手动跑（Management API）：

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
```

测试会创建临时用户/家庭并在结束时清理。**在正式库上运行前先确认没有冲突的
固定测试 UUID**（脚本使用固定 UUID 并先清理旧测试数据）。

## 部署顺序（0012 闸门）

新前端使用 0012 的 RPC；**先执行 0012，再部署前端**。

```bash
./supabase/deploy.sh supabase/migrations/0012_integrity_and_atomicity.sql
```

0012 是增量、幂等、单事务的：只新增列/触发器/函数/索引，不改写历史数据。
执行后旧版前端仍可正常使用（旧客户端直接写表也受新触发器保护）。

0025–0027 新增的预算保存 RPC、流水分类校验与预算分类触发器同样应**先于新前端
部署**；新前端保存预算会调用 `save_budget_atomic`。
