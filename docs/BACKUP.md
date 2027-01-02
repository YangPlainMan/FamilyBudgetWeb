# 备份与恢复

> 面向维护者的数据备份与恢复说明。用户日常导出 JSON/CSV 备份请见
> [用户使用说明](USER_GUIDE.md) 的「导入 / 导出数据」章节。

## 自动备份（GitHub Actions）

`.github/workflows/backup.yml` 每天 03:17 UTC 运行：

1. 用服务端密钥 `SUPABASE_SERVICE_ROLE_KEY` 通过 REST 导出 public 业务表
   （不包含 `push_subscriptions`：其中含 Web Push endpoint 与 p256dh/auth 订阅密钥，
   设备重新订阅即可）；
2. 校验行数与 SHA-256 校验和；
3. 由 `scripts/backup.mjs` 在内存中完成加密，再写盘：`BACKUP_PASSPHRASE` 经 scrypt
   派生密钥，AES-256-GCM 加密，每次备份随机生成 salt/IV，输出带版本标记的
   `familybudget-backup-v1-encrypted` JSON 信封（不再依赖 gpg）；
4. 上传加密文件（`familybudget-backup-*.json.enc`）为 GitHub Actions artifact，保留 90 天。

需要在 GitHub 仓库 Secrets 配置：

| Secret | 用途 |
|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | 只存在于 CI/脚本；**绝不放进前端** |
| `BACKUP_PASSPHRASE` | 加密口令；请单独保存在密码管理器 |

> 免费层 Supabase 不含长期 PITR/长期备份；artifact 只保留 90 天。
> 长期归档请把加密文件另行下载到你的密码管理器/私有存储，或升级 Supabase 套餐。
> GitHub 仓库若是 public，切勿提交未加密的备份文件。

## 手动备份

```bash
# 把 SUPABASE_SERVICE_ROLE_KEY 写入 supabase/.env（已 gitignore）
# 设置 BACKUP_PASSPHRASE 时输出加密备份（默认 .json.enc）
BACKUP_PASSPHRASE='你的口令' node scripts/backup.mjs --out backups/my-backup.json.enc
# 未设置 BACKUP_PASSPHRASE 时会打印警告并写入明文 JSON（仅建议本地临时确认）
node scripts/backup.mjs
```

校验备份（加密文件需要相同的 `BACKUP_PASSPHRASE`，也可写入环境变量或 `supabase/.env`）：

```bash
BACKUP_PASSPHRASE='你的口令' node scripts/backup.mjs --verify backups/familybudget-....json.enc
node scripts/backup.mjs --verify backups/familybudget-....json
```

## 恢复步骤（演练清单）

1. 校验备份文件（加密文件会自动解密校验）：
   ```bash
   BACKUP_PASSPHRASE='你的口令' node scripts/backup.mjs --verify backups/familybudget-YYYYMMDD.json.enc
   ```
2. 准备目标 Supabase 项目（按顺序执行 `supabase/migrations/0001`–`0027`；详见 [DATABASE.md](DATABASE.md)）。如需要邮件功能，再执行 `./supabase/apply-email-templates.sh` 配置认证邮件模板。
3. 在目标项目的 Auth 中重建对应用户（`auth.users` 不通过 REST 导出）。
   若只需恢复家庭账本到已有项目，跳过重建用户，确认 `profiles` 引用的
   `user_id` 在目标库存在。
4. 恢复 public 表（幂等 upsert，按外键顺序；加密备份由脚本自动解密）：
   ```bash
   BACKUP_PASSPHRASE='你的口令' \
   SUPABASE_URL=https://<target>.supabase.co \
   SUPABASE_SERVICE_ROLE_KEY=<target-service-key> \
     node scripts/restore-backup.mjs --file backups/familybudget-YYYYMMDD.json.enc
   ```
5. 打开应用核对：首页各月合计、支出/收入明细笔数、预算设置、标签与导出 JSON
   的条数/金额与备份 `counts` 一致。
6. 记录本次演练日期、备份文件校验和、恢复耗时（目标 RPO ≤ 24 小时）。

## 已知限制

- `auth.users` 及其密码/确认状态不在 REST 备份范围内，恢复账号需通过 Supabase
  Auth Admin 或重新邀请；账本数据本身完整保留。
- 备份范围是 `public` schema 的 17 张业务表（含周期规则/occurrences、活动预算；
  不含 `push_subscriptions` 订阅密钥）；Storage/Edge Functions 当前未使用。
- 恢复脚本不做业务级冲突合并：目标表已有同 ID 行时以备份覆盖。
