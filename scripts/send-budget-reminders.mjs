#!/usr/bin/env node
// Daily Web Push budget reminders.
//
// Reads every household's push subscriptions and current monthly total budget,
// computes net spending for the current budget cycle, and sends a Web Push
// notification when spending reaches REMINDER_THRESHOLD (default 80%) or
// exceeds the budget.
//
// Required env:
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
//   VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY, VAPID_SUBJECT (e.g. mailto:you@example.com)
// Optional:
//   REMINDER_THRESHOLD (0..1, default 0.8), REMINDER_DRY_RUN=1

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const webpush = require('web-push')

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PAGE_SIZE = 1000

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

loadDotEnv(resolve(ROOT, 'supabase/.env'))

const url = (process.env.SUPABASE_URL || '').replace(/\/$/, '')
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || ''
if (!url || !serviceKey) {
  console.error('缺少 SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY')
  process.exit(1)
}

const vapidSubject = (process.env.VAPID_SUBJECT || '').trim()
if (!vapidSubject) {
  console.error(
    '缺少 VAPID_SUBJECT（例如 mailto:you@example.com），请在环境变量或 GitHub Secrets 中配置'
  )
  process.exit(1)
}
const vapidPublicKey = (process.env.VAPID_PUBLIC_KEY || '').trim()
if (!vapidPublicKey) {
  console.error('缺少 VAPID_PUBLIC_KEY')
  process.exit(1)
}
const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY || ''
if (!vapidPrivateKey) {
  console.error('缺少 VAPID_PRIVATE_KEY')
  process.exit(1)
}
webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey)

const threshold = Number(process.env.REMINDER_THRESHOLD || '0.8')
const dryRun = process.env.REMINDER_DRY_RUN === '1'

const headers = {
  apikey: serviceKey,
  Authorization: `Bearer ${serviceKey}`,
  Accept: 'application/json'
}

const rest = async (path, options = {}) => {
  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...options,
    headers: {
      ...headers,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    }
  })
  return response
}

const fetchAll = async (table, query) => {
  const rows = []
  for (;;) {
    const response = await rest(
      `${table}?${query}&limit=${PAGE_SIZE}&offset=${rows.length}`
    )
    if (!response.ok) {
      const body = await response.text()
      throw new Error(
        `查询 ${table} 失败：HTTP ${response.status} ${body.slice(0, 200)}`
      )
    }
    const page = await response.json()
    if (!Array.isArray(page)) throw new Error(`查询 ${table} 返回了非数组`)
    rows.push(...page)
    if (page.length < PAGE_SIZE) break
  }
  return rows
}

const pad = (value) => String(value).padStart(2, '0')
const isoDate = (year, month, day) => `${year}-${pad(month)}-${pad(day)}`

const daysInMonth = (year, month) =>
  new Date(Date.UTC(year, month, 0)).getUTCDate()

const chinaToday = () => {
  const now = new Date(Date.now() + 8 * 60 * 60 * 1000)
  return {
    year: now.getUTCFullYear(),
    month: now.getUTCMonth() + 1,
    day: now.getUTCDate()
  }
}

const monthlyPeriod = (today, startDayInput) => {
  const startDay = Math.max(1, Math.min(31, Number(startDayInput) || 1))
  const effectiveStart = Math.min(
    startDay,
    daysInMonth(today.year, today.month)
  )
  let year = today.year
  let month = today.month
  if (today.day < effectiveStart) {
    month -= 1
    if (month === 0) {
      month = 12
      year -= 1
    }
  }
  const start = isoDate(
    year,
    month,
    Math.min(startDay, daysInMonth(year, month))
  )
  let endYear = year
  let endMonth = month + 1
  if (endMonth === 13) {
    endMonth = 1
    endYear += 1
  }
  const end = isoDate(
    endYear,
    endMonth,
    Math.min(startDay, daysInMonth(endYear, endMonth))
  )
  return { start, end }
}

const yuan = (cents) => (cents / 100).toFixed(2)

const netExpense = (transactions) => {
  let total = 0
  for (const transaction of transactions) {
    if (transaction.type === 'expense')
      total += Number(transaction.amount_cents)
    else if (transaction.type === 'refund')
      total -= Number(transaction.amount_cents)
  }
  return total
}

const currentBudgetCents = async (householdId, period) => {
  const periods = await fetchAll(
    'budget_periods',
    `select=id&household_id=eq.${householdId}&kind=eq.monthly&start_date=eq.${period.start}`
  )
  if (periods.length > 0) {
    const instances = await fetchAll(
      'budget_instances',
      `select=amount_cents&period_id=eq.${periods[0].id}&scope=eq.monthly_total`
    )
    if (instances.length > 0) return Number(instances[0].amount_cents || 0)
  }
  const plans = await fetchAll(
    'budget_plans',
    `select=amount_cents&household_id=eq.${householdId}&scope=eq.monthly_total&active=eq.true&effective_from=lte.${period.start}&order=effective_from.desc`
  )
  return plans.length > 0 ? Number(plans[0].amount_cents || 0) : 0
}

const main = async () => {
  const today = chinaToday()
  const households = await fetchAll(
    'households',
    'select=id,name,cycle_start_day'
  )
  const subscriptions = await fetchAll(
    'push_subscriptions',
    'select=id,household_id,user_id,endpoint,p256dh,auth'
  )
  const subsByHousehold = new Map()
  for (const subscription of subscriptions) {
    const list = subsByHousehold.get(subscription.household_id) ?? []
    list.push(subscription)
    subsByHousehold.set(subscription.household_id, list)
  }

  let sent = 0
  let notifiedHouseholds = 0
  for (const household of households) {
    const subs = subsByHousehold.get(household.id) ?? []
    if (subs.length === 0) continue
    const period = monthlyPeriod(today, household.cycle_start_day)
    const budget = await currentBudgetCents(household.id, period)
    if (budget <= 0) continue
    const transactions = await fetchAll(
      'transactions',
      `select=type,amount_cents&household_id=eq.${household.id}&deleted_at=is.null&occurred_on=gte.${period.start}&occurred_on=lt.${period.end}`
    )
    const spent = netExpense(transactions)
    if (spent <= 0) continue
    const ratio = spent / budget
    const overspent = spent > budget
    if (!overspent && ratio < threshold) continue

    const body = overspent
      ? `本月预算 ¥${yuan(budget)}，已花 ¥${yuan(spent)}，已超支 ¥${yuan(spent - budget)}。`
      : `本月预算 ¥${yuan(budget)}，已花 ¥${yuan(spent)}（${Math.round(ratio * 100)}%），注意控制支出。`
    const payload = JSON.stringify({
      title: `预算提醒 · ${household.name}`,
      body,
      tag: `familybudget-${household.id}-${period.start.slice(0, 7)}`,
      url: './'
    })
    notifiedHouseholds += 1
    console.log(`[remind] ${household.name}: ${body}`)

    for (const sub of subs) {
      if (dryRun) {
        console.log(`  [dry-run] would send to ${sub.endpoint.slice(0, 40)}…`)
        sent += 1
        continue
      }
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth }
          },
          payload,
          { TTL: 3600, urgency: 'normal' }
        )
        sent += 1
      } catch (error) {
        const statusCode = Number(error?.statusCode || 0)
        if (statusCode === 404 || statusCode === 410) {
          console.log(`  [cleanup] removing expired subscription ${sub.id}`)
          await rest(`push_subscriptions?id=eq.${sub.id}`, { method: 'DELETE' })
        } else {
          console.error(
            `  [push error] ${sub.endpoint.slice(0, 40)}… status=${statusCode || 'n/a'} ${String(error?.body || error?.message || error).slice(0, 160)}`
          )
        }
      }
    }
  }
  console.log(
    `done: households=${notifiedHouseholds} notifications=${sent}${dryRun ? ' (dry-run)' : ''}`
  )
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
