#!/usr/bin/env node
// Full public-schema backup for FamilyBudget via the Supabase REST API.
//
// Usage:
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/backup.mjs [--out file.json]
//   node scripts/backup.mjs --verify backups/familybudget-....json
//
// Reads supabase/.env when env vars are missing. The service-role key is a
// server secret: NEVER put it in client code or commit it. Auth users
// (auth.users) are not exposed by PostgREST; see docs/BACKUP.md.

import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(SCRIPT_DIR, '..')
const PAGE_SIZE = 1000

// Dependency order (parents before children).
const TABLES = [
  { name: 'profiles', order: 'id' },
  { name: 'households', order: 'id' },
  { name: 'household_members', order: 'household_id,user_id' },
  { name: 'household_invites', order: 'id' },
  { name: 'categories', order: 'id' },
  { name: 'accounts', order: 'id' },
  { name: 'budget_plans', order: 'id' },
  { name: 'budget_periods', order: 'id' },
  { name: 'budget_instances', order: 'id' },
  { name: 'transactions', order: 'id' },
  { name: 'budget_alerts', order: 'id' },
  { name: 'audit_logs', order: 'id' },
  { name: 'tags', order: 'id' },
  { name: 'transaction_tags', order: 'transaction_id,tag_id' },
  { name: 'recurring_rules', order: 'id' },
  { name: 'recurring_occurrences', order: 'id' },
  { name: 'activities', order: 'id' },
  { name: 'push_subscriptions', order: 'id' }
]

const args = process.argv.slice(2)
const argValue = (flag) => {
  const index = args.indexOf(flag)
  return index >= 0 ? args[index + 1] : undefined
}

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

const countsOf = (tables) =>
  Object.fromEntries(
    Object.entries(tables).map(([name, rows]) => [name, rows.length])
  )

const verify = (file) => {
  const backup = JSON.parse(readFileSync(file, 'utf8'))
  if (backup.format !== 'familybudget-backup-v1') {
    throw new Error('不认识的备份格式')
  }
  const actual = checksumTables(backup.tables)
  if (actual !== backup.checksum) {
    throw new Error('备份文件校验和不匹配，文件可能已损坏')
  }
  const counts = countsOf(backup.tables)
  for (const [table, count] of Object.entries(backup.counts ?? {})) {
    if (counts[table] !== count) {
      throw new Error(
        `表 ${table} 行数不一致：期望 ${count}，实际 ${counts[table]}`
      )
    }
  }
  console.log(
    `备份有效：${backup.createdAt}，共 ${Object.values(counts).reduce((a, b) => a + b, 0)} 行`
  )
  console.log(
    Object.entries(counts)
      .map(([t, n]) => `${t}=${n}`)
      .join(' ')
  )
}

const main = async () => {
  const verifyIndex = args.indexOf('--verify')
  if (verifyIndex >= 0) {
    verify(args[verifyIndex + 1] ?? '')
    return
  }

  loadDotEnv(resolve(ROOT, 'supabase/.env'))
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
    Accept: 'application/json'
  }

  const tables = {}
  for (const { name, order } of TABLES) {
    const rows = []
    for (;;) {
      const endpoint =
        `${url}/rest/v1/${name}?select=*&order=${encodeURIComponent(order)}` +
        `&limit=${PAGE_SIZE}&offset=${rows.length}`
      const response = await fetch(endpoint, { headers })
      if (!response.ok) {
        const body = await response.text()
        throw new Error(
          `导出 ${name} 失败：HTTP ${response.status} ${body.slice(0, 200)}`
        )
      }
      const page = await response.json()
      if (!Array.isArray(page)) {
        throw new Error(`导出 ${name} 返回了非数组`)
      }
      rows.push(...page)
      if (page.length < PAGE_SIZE) break
    }
    tables[name] = rows
  }

  const createdAt = new Date().toISOString()
  const backup = {
    format: 'familybudget-backup-v1',
    createdAt,
    projectUrl: url,
    counts: countsOf(tables),
    checksum: checksumTables(tables),
    tables
  }
  const defaultName = `backups/familybudget-${createdAt.replace(/[:.]/g, '-')}.json`
  const out = resolve(ROOT, argValue('--out') ?? defaultName)
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, JSON.stringify(backup))
  console.log(`已写入 ${out}`)
  console.log(
    Object.entries(backup.counts)
      .map(([t, n]) => `${t}=${n}`)
      .join(' ')
  )
  console.log(`checksum=${backup.checksum}`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
