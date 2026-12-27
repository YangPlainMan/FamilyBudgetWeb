#!/usr/bin/env node
// Restores a familybudget-backup-v1 file (plaintext JSON or the encrypted
// familybudget-backup-v1-encrypted envelope) into a target Supabase project's
// public schema using upserts (idempotent). Requires auth users referenced by
// profiles / household owners to already exist in the target project.
//
// Usage:
//   SUPABASE_URL=https://xxx.supabase.co SUPABASE_SERVICE_ROLE_KEY=... \
//     [BACKUP_PASSPHRASE=...] \
//     node scripts/restore-backup.mjs --file backups/familybudget-xxx.json.enc
//   [BACKUP_PASSPHRASE=...] node scripts/restore-backup.mjs --file ... --dry-run

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { decryptBackup, isEncryptedBackup } from './backup-crypto.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// Dependency order; each entry carries the conflict target for upsert.
const TABLES = [
  { name: 'profiles', conflict: 'id' },
  { name: 'households', conflict: 'id' },
  { name: 'household_members', conflict: 'household_id,user_id' },
  { name: 'household_invites', conflict: 'id' },
  { name: 'categories', conflict: 'id' },
  { name: 'accounts', conflict: 'id' },
  { name: 'budget_plans', conflict: 'id' },
  { name: 'budget_periods', conflict: 'id' },
  { name: 'budget_instances', conflict: 'id' },
  { name: 'transactions', conflict: 'id' },
  { name: 'budget_alerts', conflict: 'id' },
  { name: 'audit_logs', conflict: 'id' },
  { name: 'tags', conflict: 'id' },
  { name: 'transaction_tags', conflict: 'transaction_id,tag_id' },
  { name: 'recurring_rules', conflict: 'id' },
  { name: 'recurring_occurrences', conflict: 'id' },
  { name: 'activities', conflict: 'id' },
  // Kept for backward compatibility with older backups that still contain
  // push subscriptions; new backups (backup.mjs) exclude this table.
  { name: 'push_subscriptions', conflict: 'id' }
]

const args = process.argv.slice(2)
const argValue = (flag) => {
  const index = args.indexOf(flag)
  return index >= 0 ? args[index + 1] : undefined
}
const dryRun = args.includes('--dry-run')

const loadDotEnv = (path) => {
  let text
  try {
    text = readFileSync(path, 'utf8')
  } catch {
    return
  }
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq < 0) continue
    const key = trimmed.slice(0, eq).trim()
    const value = trimmed
      .slice(eq + 1)
      .trim()
      .replace(/^['"]|['"]$/g, '')
    if (!process.env[key]) process.env[key] = value
  }
}

const checksumTables = (tables) =>
  createHash('sha256').update(JSON.stringify(tables)).digest('hex')

const main = async () => {
  const file = argValue('--file')
  if (!file) throw new Error('需要 --file <备份文件>')
  loadDotEnv(resolve(ROOT, 'supabase/.env'))
  let parsed
  try {
    parsed = JSON.parse(readFileSync(resolve(ROOT, file), 'utf8'))
  } catch {
    throw new Error('备份文件不是有效的 JSON')
  }
  let backup = parsed
  if (isEncryptedBackup(parsed)) {
    const passphrase = process.env.BACKUP_PASSPHRASE || ''
    if (!passphrase) {
      throw new Error('备份已加密：请设置 BACKUP_PASSPHRASE 后再恢复')
    }
    backup = decryptBackup(parsed, passphrase)
  }
  if (backup.format !== 'familybudget-backup-v1') {
    throw new Error('不认识的备份格式')
  }
  if (checksumTables(backup.tables) !== backup.checksum) {
    throw new Error('备份文件校验和不匹配')
  }

  if (dryRun) {
    console.log('校验通过（dry-run，不写入）')
    console.log(
      Object.entries(backup.counts)
        .map(([t, n]) => `${t}=${n}`)
        .join(' ')
    )
    return
  }

  const url = (process.env.SUPABASE_URL || '').replace(/\/$/, '')
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  if (!url || !key) {
    throw new Error(
      '缺少 SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY（环境变量或 supabase/.env）'
    )
  }

  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    Prefer: 'resolution=merge-duplicates,return=minimal'
  }

  for (const { name, conflict } of TABLES) {
    const rows = backup.tables[name] ?? []
    for (let index = 0; index < rows.length; index += 500) {
      const batch = rows.slice(index, index + 500)
      const response = await fetch(
        `${url}/rest/v1/${name}?on_conflict=${encodeURIComponent(conflict)}`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify(batch)
        }
      )
      if (!response.ok) {
        const body = await response.text()
        throw new Error(
          `恢复 ${name} 失败：HTTP ${response.status} ${body.slice(0, 300)}`
        )
      }
    }
    console.log(`restored ${name}: ${rows.length}`)
  }
  console.log('恢复完成。请运行一次应用内导出并与备份 counts 核对。')
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
