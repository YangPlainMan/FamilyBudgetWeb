#!/usr/bin/env node
// Account deletion helper (server-side, service-role key required).
//
// Usage:
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
//     node scripts/delete-account.mjs --email user@example.com [--delete-owned-households] [--dry-run]
//
// Safety:
//   * Finds the user by email via the Auth Admin API.
//   * Refuses to delete an account that owns a household unless
//     --delete-owned-households is passed (that cascades the household's
//     ledger data, including other members' shared rows).
//   * Prints a summary; nothing is deleted with --dry-run.

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const args = process.argv.slice(2)
const argValue = (flag) => {
  const index = args.indexOf(flag)
  return index >= 0 ? args[index + 1] : undefined
}
const dryRun = args.includes('--dry-run')
const deleteOwned = args.includes('--delete-owned-households')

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

const main = async () => {
  const email = (argValue('--email') || '').trim().toLowerCase()
  if (!email) throw new Error('需要 --email')

  loadDotEnv(resolve(ROOT, 'supabase/.env'))
  const url = (process.env.SUPABASE_URL || '').replace(/\/$/, '')
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  if (!url || !key) {
    throw new Error(
      '缺少 SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY（环境变量或 supabase/.env）'
    )
  }

  const headers = { apikey: key, Authorization: `Bearer ${key}` }

  let user = null
  for (let page = 1; page <= 100 && !user; page += 1) {
    const response = await fetch(
      `${url}/auth/v1/admin/users?page=${page}&per_page=1000`,
      { headers }
    )
    if (!response.ok) {
      throw new Error(`查询用户失败：HTTP ${response.status}`)
    }
    const body = await response.json()
    const users = body.users ?? body
    if (!Array.isArray(users) || users.length === 0) break
    user = users.find(
      (item) => String(item.email ?? '').toLowerCase() === email
    )
    if (users.length < 1000) break
  }
  if (!user) throw new Error(`找不到邮箱对应的用户：${email}`)

  const ownedResponse = await fetch(
    `${url}/rest/v1/households?select=id,name&owner_id=eq.${user.id}`,
    { headers }
  )
  if (!ownedResponse.ok) {
    throw new Error(`查询名下家庭失败：HTTP ${ownedResponse.status}`)
  }
  const owned = await ownedResponse.json()

  console.log(`用户：${user.email} (${user.id})`)
  console.log(`名下家庭：${owned.length}`)
  for (const row of owned) console.log(` - ${row.id} ${row.name ?? ''}`)

  if (owned.length > 0 && !deleteOwned) {
    throw new Error(
      '该用户拥有家庭账本。确认要连同家庭数据一起删除时，追加 --delete-owned-households'
    )
  }
  if (dryRun) {
    console.log('dry-run：未执行删除')
    return
  }

  for (const row of owned) {
    const delHousehold = await fetch(
      `${url}/rest/v1/households?id=eq.${row.id}`,
      { method: 'DELETE', headers }
    )
    if (!delHousehold.ok) {
      throw new Error(`删除家庭 ${row.id} 失败：HTTP ${delHousehold.status}`)
    }
  }

  const delUser = await fetch(`${url}/auth/v1/admin/users/${user.id}`, {
    method: 'DELETE',
    headers
  })
  if (!delUser.ok) {
    throw new Error(`删除账号失败：HTTP ${delUser.status}`)
  }
  console.log('已删除账号及相关数据。')
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
