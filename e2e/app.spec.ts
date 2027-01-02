import { expect, test, type Download, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

const EMAIL = 'e2e-user@example.invalid'
const PASSWORD = 'e2e-password-123'

async function signUp(page: Page, email = EMAIL) {
  await page.goto('/')
  await page.getByRole('button', { name: '注册' }).click()
  await page.getByLabel('邮箱').fill(email)
  await page.getByLabel('密码').fill(PASSWORD)
  await page.getByRole('button', { name: '创建账户' }).click()
  await expect(page.locator('button[aria-label="记一笔"]')).toBeVisible()
}

async function openAccountItem(page: Page, label: string) {
  await page.locator('button[aria-label="账户"]').click()
  await page.getByRole('button', { name: label }).click()
}

async function addTransaction(
  page: Page,
  amount: string,
  note: string,
  category = '在家做饭'
) {
  await page.locator('button[aria-label="记一笔"]').click()
  await page.locator('.category-tile', { hasText: category }).click()
  await page.getByPlaceholder('金额').fill(amount)
  await page.getByPlaceholder('可选').fill(note)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.locator('.edit-page')).toHaveCount(0)
}

const expenseAmount = (page: Page) =>
  page.locator('.summary-card[aria-label="查看支出明细"] .summary-amount')

test.describe('FamilyBudgetWeb 关键路径', () => {
  test('注册登录与退出后重新登录', async ({ page }) => {
    await signUp(page)
    await expect(
      page.getByText('还没有设置月度预算').or(page.getByText('预算 ¥'))
    ).toBeVisible()

    // 退出登录
    await page.locator('button[aria-label="账户"]').click()
    await page.getByRole('button', { name: '退出登录' }).click()
    const submit = page
      .locator('form')
      .getByRole('button', { name: '登录', exact: true })
    await expect(submit).toBeVisible()

    // 重新登录（密码框支持小眼睛查看明文）
    const loginPassword = page.getByLabel('密码', { exact: true })
    await expect(loginPassword).toHaveAttribute('type', 'password')
    await page.getByRole('button', { name: '显示明文' }).click()
    await expect(loginPassword).toHaveAttribute('type', 'text')
    await page.getByRole('button', { name: '隐藏明文' }).click()
    await expect(loginPassword).toHaveAttribute('type', 'password')
    await page.getByLabel('邮箱').fill(EMAIL)
    await loginPassword.fill(PASSWORD)
    await submit.click()
    await expect(page.locator('button[aria-label="记一笔"]')).toBeVisible()
  })

  test('忘记密码请求会提示并在本机记录恢复标记', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: '忘记密码？' }).click()
    await page.getByLabel('邮箱').fill(EMAIL)
    await page.getByRole('button', { name: '发送重置邮件' }).click()
    await expect(page.getByText(/可以在手机或电脑任意浏览器打开/)).toBeVisible()
    const pending = await page.evaluate(() =>
      localStorage.getItem('familybudget.passwordResetPending')
    )
    expect(pending).toBeTruthy()
  })

  test('跨设备恢复链接（隐式 hash）会进入设置新密码页面', async ({ page }) => {
    // Simulates clicking the recovery email link on a different device/browser:
    // the implicit callback carries tokens in the hash, no PKCE verifier needed.
    await page.goto(
      '/#access_token=e2e-token&refresh_token=e2e-refresh&expires_in=3600&type=recovery'
    )
    await expect(
      page.getByRole('heading', { name: '设置新密码' })
    ).toBeVisible()
    const newPasswordInput = page.getByLabel('新密码', { exact: true })
    await expect(newPasswordInput).toHaveAttribute('type', 'password')
    await page.getByRole('button', { name: '显示明文' }).first().click()
    await expect(newPasswordInput).toHaveAttribute('type', 'text')
    await page.getByRole('button', { name: '隐藏明文' }).first().click()
    await expect(newPasswordInput).toHaveAttribute('type', 'password')
    await newPasswordInput.fill('new-password-123')
    const confirmPasswordInput = page.getByLabel('确认新密码', { exact: true })
    await expect(confirmPasswordInput).toHaveAttribute('type', 'password')
    await page.getByRole('button', { name: '显示明文' }).nth(1).click()
    await expect(confirmPasswordInput).toHaveAttribute('type', 'text')
    await confirmPasswordInput.fill('new-password-123')
    await page.getByRole('button', { name: '保存新密码' }).click()
    await expect(page.locator('button[aria-label="记一笔"]')).toBeVisible()
  })

  test('记一笔 → 编辑 → 删除 → 撤销', async ({ page }) => {
    page.on('dialog', (dialog) => void dialog.accept())
    await signUp(page)

    await addTransaction(page, '12.34', '午餐')
    await expect(expenseAmount(page)).toContainText('12.34')

    // 编辑金额
    await page.locator('button.transaction-row', { hasText: '12.34' }).click()
    await page.getByPlaceholder('金额').fill('23.45')
    await page.getByRole('button', { name: '保存', exact: true }).click()
    await expect(page.locator('.edit-page')).toHaveCount(0)
    await expect(expenseAmount(page)).toContainText('23.45')

    // 删除 → 撤销 toast → 恢复
    await page.locator('button.transaction-row', { hasText: '23.45' }).click()
    await page.getByRole('button', { name: '删除这笔流水' }).click()
    await expect(page.locator('.edit-page')).toHaveCount(0)
    await expect(expenseAmount(page)).toContainText('0.00')
    await expect(page.getByText('已删除流水')).toBeVisible()
    await page.getByRole('button', { name: '撤销' }).click()
    await expect(expenseAmount(page)).toContainText('23.45')
  })

  test('预算设置保存后首页更新', async ({ page }) => {
    await signUp(page)
    await openAccountItem(page, '预算设置')
    const dialog = page.getByRole('dialog', { name: '预算设置' })
    await expect(dialog).toBeVisible()
    // 默认「跟随分类合计」开启，月度输入框为只读；先关闭它
    await dialog.getByRole('button', { name: '总预算跟随分类合计' }).click()
    await dialog
      .locator('.form-row', { hasText: '月度总预算' })
      .locator('input')
      .fill('8888')
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(page.getByRole('dialog', { name: '预算设置' })).toHaveCount(0)
    await expect(page.getByText('预算 ¥8888.00')).toBeVisible()
  })

  test('分类管理与标签管理：新增后可在记一笔中选择', async ({ page }) => {
    await signUp(page)

    await openAccountItem(page, '分类管理')
    const categoryDialog = page.getByRole('dialog', { name: '分类管理' })
    await expect(categoryDialog).toBeVisible()
    await categoryDialog
      .getByPlaceholder('父分类名称，如 餐饮')
      .fill('测试父类')
    await categoryDialog.getByRole('button', { name: '添加父分类' }).click()
    await expect(
      categoryDialog.locator('.category-manage-name', { hasText: '测试父类' })
    ).toBeVisible()

    await categoryDialog
      .getByLabel('选择父分类')
      .selectOption({ label: '支出 · 测试父类' })
    await categoryDialog
      .getByPlaceholder('二级分类名称，如 在家做饭')
      .fill('测试子类')
    await categoryDialog.getByRole('button', { name: '添加二级分类' }).click()
    await expect(
      categoryDialog.locator('.category-manage-name', { hasText: '测试子类' })
    ).toBeVisible()
    await categoryDialog.getByRole('button', { name: '关闭' }).click()
    // 关闭子页面后回到上一页（账户菜单）
    await expect(page.getByRole('dialog', { name: '账户' })).toBeVisible()

    await page.getByRole('button', { name: '标签管理' }).click()
    const tagDialog = page.getByRole('dialog', { name: '标签管理' })
    await expect(tagDialog).toBeVisible()
    await tagDialog.getByLabel('新标签名称').fill('旅行')
    await tagDialog.getByRole('button', { name: '添加标签' }).click()
    await expect(tagDialog.getByText('旅行').first()).toBeVisible()
    await tagDialog.getByRole('button', { name: '关闭' }).click()
    await expect(page.getByRole('dialog', { name: '账户' })).toBeVisible()
    await page
      .getByRole('dialog', { name: '账户' })
      .getByRole('button', { name: '关闭' })
      .click()

    // 新增的分类与标签在记一笔表单中可用
    await page.locator('button[aria-label="记一笔"]').click()
    await expect(
      page.locator('.category-tile', { hasText: '测试子类' })
    ).toBeVisible()
    await page.locator('.tag-option', { hasText: '旅行' }).click()
    await page.locator('.category-tile', { hasText: '测试子类' }).click()
    await page.getByPlaceholder('金额').fill('66')
    await page.getByRole('button', { name: '保存', exact: true }).click()
    await expect(expenseAmount(page)).toContainText('66.00')
  })

  test('导出 JSON 备份并导入新的流水', async ({ page }) => {
    await signUp(page)
    await addTransaction(page, '10', '已有流水')

    await openAccountItem(page, '导入 / 导出数据')
    const dataDialog = page.getByRole('dialog', { name: '导入 / 导出数据' })
    await expect(dataDialog).toBeVisible()

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      dataDialog.getByRole('button', { name: /导出 JSON 备份/ }).click()
    ])
    const exported = JSON.parse(
      readFileSync((await (download as Download).path()) as string, 'utf8')
    )
    expect(exported.schemaVersion).toBe(1)
    expect(exported.transactions).toHaveLength(1)

    const archive = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      plans: [],
      periods: [],
      transactions: [
        {
          id: '99999999-9999-4999-8999-999999999999',
          occurredAt: '2026-12-05T12:00:00Z',
          occurredOn: { year: 2026, month: 12, day: 5 },
          type: 'expense',
          amountCents: 5500,
          category: '在家做饭',
          note: '导入测试',
          account: 'Default',
          currency: 'CNY',
          source: 'web',
          createdAt: '2026-12-05T12:00:00Z'
        }
      ]
    }
    await dataDialog
      .locator('input[type="file"][accept*="json"]')
      .setInputFiles({
        name: 'import.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(archive))
      })
    await expect(dataDialog.getByText(/导入完成：1 条流水/)).toBeVisible()
    await dataDialog.getByRole('button', { name: '关闭' }).click()
    await expect(expenseAmount(page)).toContainText('65.00')
  })

  test('导入外部 CSV 账单并去重', async ({ page }) => {
    await signUp(page)
    await openAccountItem(page, '导入 / 导出数据')
    const dataDialog = page.getByRole('dialog', { name: '导入 / 导出数据' })
    const csv = [
      'Date,Income Or Expenditure,Amount,Type,Remarks',
      '2026-12-06,Expenditure,42.50,在家做饭,CSV 午餐',
      '2026-12-07,Income,100.00,工资,CSV 收入'
    ].join('\n')
    const input = dataDialog.locator('input[type="file"][accept*="csv"]')
    await input.setInputFiles({
      name: 'bill.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv)
    })
    await expect(dataDialog.getByText(/CSV 导入完成：2 条流水/)).toBeVisible()

    // 同一文件再次导入：稳定 ID 去重，不新增
    await input.setInputFiles({
      name: 'bill.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv)
    })
    await expect(dataDialog.getByText(/CSV 导入完成：0 条流水/)).toBeVisible()
    await dataDialog.getByRole('button', { name: '关闭' }).click()
    await expect(expenseAmount(page)).toContainText('42.50')
  })

  test('离线记账：断网新增、修改、删除撤销后联网自动同步', async ({
    page,
    context
  }) => {
    page.on('dialog', (dialog) => void dialog.accept())
    await signUp(page)
    await addTransaction(page, '20', '晚餐')
    await expect(expenseAmount(page)).toContainText('20.00')

    // Go offline: edit, delete and undo are queued locally.
    await context.setOffline(true)
    await expect(page.getByText(/当前处于离线状态/)).toBeVisible()

    await page.locator('button.transaction-row', { hasText: '20.00' }).click()
    await page.getByPlaceholder('金额').fill('25')
    await page.getByRole('button', { name: '保存', exact: true }).click()
    await expect(page.locator('.edit-page')).toHaveCount(0)
    await expect(expenseAmount(page)).toContainText('25.00')
    await expect(page.locator('.outbox-banner')).toContainText(
      '1 条离线记录待同步'
    )

    await page.locator('button.transaction-row', { hasText: '25.00' }).click()
    await page.getByRole('button', { name: '删除这笔流水' }).click()
    await expect(expenseAmount(page)).toContainText('0.00')
    await page.getByRole('button', { name: '撤销' }).click()
    await expect(expenseAmount(page)).toContainText('25.00')

    // Also add a brand-new transaction offline.
    await page.locator('button[aria-label="记一笔"]').click()
    await page.locator('.category-tile', { hasText: '在家做饭' }).click()
    await page.getByPlaceholder('金额').fill('30')
    await page.getByPlaceholder('可选').fill('离线午餐')
    await page.getByRole('button', { name: '保存', exact: true }).click()
    await expect(expenseAmount(page)).toContainText('55.00')
    await expect(page.locator('.outbox-banner')).toContainText(
      '4 条离线记录待同步'
    )

    // Back online: outbox flushes automatically and server state matches.
    await context.setOffline(false)
    await expect(page.locator('.outbox-banner')).toHaveCount(0)
    await expect(expenseAmount(page)).toContainText('55.00')
    await expect(page.getByText(/待同步/)).toHaveCount(0)
  })

  test('周期交易：新增需确认规则并在首页确认入账', async ({ page }) => {
    await signUp(page)
    await openAccountItem(page, '周期交易')
    const dialog = page.getByRole('dialog', { name: '周期交易' })
    await expect(dialog).toBeVisible()

    const now = new Date()
    const day = String(now.getDate())
    await dialog.getByLabel('规则名称').fill('房租')
    await dialog.getByLabel('规则金额').fill('1000')
    const categorySelect = dialog.getByLabel('规则分类')
    const rentOption = await categorySelect
      .locator('option', { hasText: '房租房贷' })
      .getAttribute('value')
    expect(rentOption).toBeTruthy()
    await categorySelect.selectOption(rentOption as string)
    await dialog.getByLabel('每月几号').fill(day)
    await dialog.getByRole('button', { name: '添加规则' }).click()
    await expect(dialog.getByText('已新增周期规则')).toBeVisible()
    await expect(dialog.getByText('房租').first()).toBeVisible()
    await dialog.getByRole('button', { name: '关闭' }).click()
    // 回到账户菜单后再关闭，返回首页
    const accountDialog = page.getByRole('dialog', { name: '账户' })
    await expect(accountDialog).toBeVisible()
    await accountDialog.getByRole('button', { name: '关闭' }).click()

    const pendingCard = page.getByLabel('待确认的周期记账')
    await expect(pendingCard).toBeVisible()
    await pendingCard.getByRole('button', { name: '记入账本' }).click()
    await expect(pendingCard).toHaveCount(0)
    await expect(expenseAmount(page)).toContainText('1000.00')
  })

  test('活动预算：标签关联、独立模式不占用日常预算', async ({ page }) => {
    await signUp(page)

    // 先创建一个活动专用标签
    await openAccountItem(page, '标签管理')
    const tagDialog = page.getByRole('dialog', { name: '标签管理' })
    await expect(tagDialog).toBeVisible()
    await tagDialog.getByLabel('新标签名称').fill('2027春节回家')
    await tagDialog.getByRole('button', { name: '添加标签' }).click()
    await expect(tagDialog.getByText('2027春节回家').first()).toBeVisible()
    await tagDialog.getByRole('button', { name: '关闭' }).click()
    const accountDialog = page.getByRole('dialog', { name: '账户' })
    await expect(accountDialog).toBeVisible()
    await accountDialog.getByRole('button', { name: '活动预算' }).click()

    const dialog = page.getByRole('dialog', { name: '活动预算' })
    await expect(dialog).toBeVisible()
    await dialog.getByLabel('活动名称').fill('2027 春节回家')
    await dialog.getByLabel('活动预算金额').fill('3000')
    const tagSelect = dialog.getByLabel('活动关联标签')
    const tagValue = await tagSelect
      .locator('option', { hasText: '2027春节回家' })
      .getAttribute('value')
    expect(tagValue).toBeTruthy()
    await tagSelect.selectOption(tagValue as string)
    await dialog.getByRole('button', { name: '添加活动' }).click()
    await expect(dialog.getByText('已创建活动预算')).toBeVisible()
    await dialog.getByRole('button', { name: '关闭' }).click()
    await expect(accountDialog).toBeVisible()
    await accountDialog.getByRole('button', { name: '关闭' }).click()

    await expect(page.getByLabel('活动专项预算')).toBeVisible()
    await page.locator('button[aria-label="记一笔"]').click()
    await page.locator('.category-tile', { hasText: '长途出行' }).click()
    await page.locator('.tag-option', { hasText: '2027春节回家' }).click()
    await page.getByPlaceholder('金额').fill('500')
    await page.getByRole('button', { name: '保存', exact: true }).click()
    await expect(page.locator('.edit-page')).toHaveCount(0)

    // 实际支出包含 500，但日常预算支出仍为 0（独立模式）
    await expect(expenseAmount(page)).toContainText('500.00')
    const activityCard = page.getByLabel('活动专项预算')
    await expect(activityCard).toContainText('已花 ¥500.00')
    await expect(activityCard).toContainText('剩余 ¥2500.00')
    await expect(
      page.locator('.budget-card-main .budget-meta', { hasText: '已花' })
    ).toContainText('已花 ¥0.00')
  })
})

const pad2 = (value: number) => String(value).padStart(2, '0')

function rangeFixtures() {
  const now = new Date()
  const makeDate = (year: number, month: number, day: number) => {
    const clampedDay = Math.min(day, new Date(year, month, 0).getDate())
    const iso = `${year}-${pad2(month)}-${pad2(clampedDay)}`
    return {
      year,
      month,
      day: clampedDay,
      iso,
      key: `${year}-${pad2(month)}`,
      label: `${year}年${month}月`
    }
  }
  const shifted = (delta: number, day: number) => {
    const base = new Date(now.getFullYear(), now.getMonth() + delta, 1)
    return makeDate(base.getFullYear(), base.getMonth() + 1, day)
  }
  const current = makeDate(now.getFullYear(), now.getMonth() + 1, now.getDate())
  const prev1 = shifted(-1, 10)
  const prev2 = shifted(-2, 10)
  const prevYear = makeDate(now.getFullYear() - 1, now.getMonth() + 1, 10)
  const toArchiveTx = (
    id: string,
    date: typeof current,
    amountCents: number,
    note: string
  ) => ({
    id,
    occurredAt: new Date(
      Date.UTC(date.year, date.month - 1, date.day, 12)
    ).toISOString(),
    occurredOn: { year: date.year, month: date.month, day: date.day },
    type: 'expense',
    amountCents,
    category: '在家做饭',
    note,
    account: 'Default',
    currency: 'CNY',
    source: 'web',
    createdAt: new Date(
      Date.UTC(date.year, date.month - 1, date.day, 12)
    ).toISOString()
  })
  const transactions = [
    toArchiveTx(
      '99999999-9999-4999-8999-999999999901',
      current,
      10000,
      '本月午餐'
    ),
    toArchiveTx(
      '99999999-9999-4999-8999-999999999902',
      prev1,
      5000,
      '上月晚餐'
    ),
    toArchiveTx(
      '99999999-9999-4999-8999-999999999903',
      prev2,
      2500,
      '前月零食'
    ),
    toArchiveTx(
      '99999999-9999-4999-8999-999999999904',
      prevYear,
      1000,
      '去年同月'
    )
  ]
  const yearCents =
    10000 +
    (prev1.year === current.year ? 5000 : 0) +
    (prev2.year === current.year ? 2500 : 0)
  return {
    transactions,
    current,
    prev1,
    prev2,
    prevYear,
    yearCents,
    last3Cents: 17500,
    customCents: 7500
  }
}

async function importRangeFixtures(
  page: Page,
  fixtures: ReturnType<typeof rangeFixtures>
) {
  await openAccountItem(page, '导入 / 导出数据')
  const dataDialog = page.getByRole('dialog', { name: '导入 / 导出数据' })
  await expect(dataDialog).toBeVisible()
  const archive = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    plans: [],
    periods: [],
    transactions: fixtures.transactions
  }
  await dataDialog.locator('input[type="file"][accept*="json"]').setInputFiles({
    name: 'range.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(archive))
  })
  await expect(dataDialog.getByText(/导入完成：4 条流水/)).toBeVisible()
  await dataDialog.getByRole('button', { name: '关闭' }).click()
  const accountDialog = page.getByRole('dialog', { name: '账户' })
  if (await accountDialog.isVisible()) {
    await accountDialog.getByRole('button', { name: '关闭' }).click()
  }
  await expect(expenseAmount(page)).toContainText('100.00')
}

test.describe('时间范围统计与明细', () => {
  test('分类统计支持最近三个月、月度趋势与自定义月份区间', async ({ page }) => {
    await signUp(page)
    const fixtures = rangeFixtures()
    await importRangeFixtures(page, fixtures)

    await page.locator('button[aria-label="查看分类统计"]').click()
    const dialog = page.getByRole('dialog', { name: '分类统计' })
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('.stats-total strong')).toContainText('¥100.00')

    await dialog.getByRole('button', { name: '最近三个月' }).click()
    await expect(dialog.locator('.stats-total strong')).toContainText('¥175.00')
    await expect(dialog.locator('.trend-panel')).toBeVisible()
    await expect(dialog.locator('.monthly-trend-row')).toHaveCount(3)

    // 点趋势图中的上月 → 进入该月分类统计
    await dialog.locator('.monthly-trend-row').nth(1).click()
    await expect(dialog.locator('.modal-title')).toContainText(
      `${fixtures.prev1.label}分类统计`
    )
    await expect(dialog.getByRole('button', { name: '本月' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await expect(dialog.locator('.stats-total strong')).toContainText('¥50.00')

    // 自定义区间：先验证起止倒置的错误提示
    await dialog.getByRole('button', { name: '自定义' }).click()
    await dialog.getByLabel('开始月份').fill(fixtures.current.key)
    await dialog.getByLabel('结束月份').fill(fixtures.prev1.key)
    await expect(dialog.getByText('起始月份不能晚于结束月份')).toBeVisible()

    await dialog.getByLabel('开始月份').fill(fixtures.prev2.key)
    await dialog.getByLabel('结束月份').fill(fixtures.prev1.key)
    await expect(dialog.locator('.stats-total strong')).toContainText('¥75.00')
  })

  test('明细支持跨月折叠、编辑后刷新与预算年度切换', async ({ page }) => {
    await signUp(page)
    const fixtures = rangeFixtures()
    await importRangeFixtures(page, fixtures)

    await page.locator('button[aria-label="查看支出明细"]').click()
    const detail = page.getByRole('dialog', { name: '收支明细' })
    await expect(detail).toBeVisible()
    await expect(detail.locator('.tx-detail-total-amount')).toContainText(
      '¥100.00'
    )

    await detail.getByRole('button', { name: '最近三个月' }).click()
    await expect(detail.locator('.tx-detail-total-amount')).toContainText(
      '¥175.00'
    )
    await expect(detail.locator('.month-section-header')).toHaveCount(3)
    // 最新月份默认展开，其他月份折叠
    await expect(detail.getByText('本月午餐')).toBeVisible()
    await expect(detail.getByText('上月晚餐')).toHaveCount(0)
    await expect(detail.getByText('前月零食')).toHaveCount(0)

    // 展开上月
    await detail.locator('.month-section-header').nth(1).click()
    await expect(detail.getByText('上月晚餐')).toBeVisible()
    await expect(detail.getByText('前月零食')).toHaveCount(0)

    // 在跨月明细中编辑流水，范围数据保持并刷新
    await detail
      .locator('button.transaction-row', { hasText: '100.00' })
      .click()
    await page.getByPlaceholder('金额').fill('120')
    await page.getByRole('button', { name: '保存', exact: true }).click()
    await expect(page.locator('.edit-page')).toHaveCount(0)
    await expect(detail).toBeVisible()
    await expect(detail.locator('.tx-detail-total-amount')).toContainText(
      '¥195.00'
    )
    await expect(
      detail.getByRole('button', { name: '最近三个月' })
    ).toHaveAttribute('aria-pressed', 'true')

    // 自定义月份区间（上月 + 前月）
    await detail.getByRole('button', { name: '自定义' }).click()
    await detail.getByLabel('开始月份').fill(fixtures.prev2.key)
    await detail.getByLabel('结束月份').fill(fixtures.prev1.key)
    await expect(detail.locator('.tx-detail-total-amount')).toContainText(
      '¥75.00'
    )
    await expect(detail.locator('.month-section-header')).toHaveCount(2)

    // 本年（家庭预算年度），并翻到上一年查看去年同月流水
    await detail.getByRole('button', { name: '本年' }).click()
    await expect(detail.locator('.tx-detail-total-amount')).toContainText(
      `¥${((fixtures.yearCents + 2000) / 100).toFixed(2)}`
    )
    await detail.getByRole('button', { name: '上一年' }).click()
    await expect(detail.locator('.tx-detail-total-amount')).toContainText(
      '¥10.00'
    )
    await expect(detail.getByText('去年同月')).toBeVisible()
  })

  test('离线时明细编辑即时更新，已缓存的统计范围可离线查看', async ({
    page,
    context
  }) => {
    await signUp(page)
    const fixtures = rangeFixtures()
    await importRangeFixtures(page, fixtures)

    // Cache the last-3-months stats range while online.
    await page.locator('button[aria-label="查看分类统计"]').click()
    const stats = page.getByRole('dialog', { name: '分类统计' })
    await stats.getByRole('button', { name: '最近三个月' }).click()
    await expect(stats.locator('.stats-total strong')).toContainText('¥175.00')
    await stats.getByRole('button', { name: '关闭' }).click()

    await page.locator('button[aria-label="查看支出明细"]').click()
    const detail = page.getByRole('dialog', { name: '收支明细' })
    await expect(detail.locator('.tx-detail-total-amount')).toContainText(
      '¥100.00'
    )

    await context.setOffline(true)
    await expect(page.locator('.offline-banner')).toBeVisible()
    await detail
      .locator('button.transaction-row', { hasText: '100.00' })
      .click()
    await page.getByPlaceholder('金额').fill('120')
    await page.getByRole('button', { name: '保存', exact: true }).click()
    await expect(page.locator('.edit-page')).toHaveCount(0)
    await expect(detail).toBeVisible()
    await expect(detail.locator('.tx-detail-total-amount')).toContainText(
      '¥120.00'
    )

    // Reopen Stats while offline: the cached range is shown without error.
    await detail.getByRole('button', { name: '关闭' }).click()
    await page.locator('button[aria-label="查看分类统计"]').click()
    const offlineStats = page.getByRole('dialog', { name: '分类统计' })
    await offlineStats.getByRole('button', { name: '最近三个月' }).click()
    await expect(offlineStats.locator('.stats-total strong')).toContainText(
      '¥175.00'
    )
    await expect(offlineStats.locator('.trend-panel')).toBeVisible()
    await context.setOffline(false)
  })
})

test.describe('设置反馈与快捷新建标签', () => {
  test('检查更新会显示检查中与结果反馈', async ({ page }) => {
    await signUp(page)
    await page.locator('button[aria-label="账户"]').click()
    const account = page.getByRole('dialog', { name: '账户' })
    await expect(account.getByText('版本 1.0.2')).toBeVisible()
    const checkButton = account.getByRole('button', { name: '检查更新' })
    await checkButton.click()
    const feedback = account.locator('.menu-update-feedback')
    await expect(feedback).toBeVisible()
    await expect(feedback).toContainText(
      /正在检查更新|已是最新版本|发现新版本|离线|不支持|尚未就绪|检查更新失败/
    )
  })

  test('活动预算可直接新建标签并自动选中', async ({ page }) => {
    await signUp(page)
    await openAccountItem(page, '活动预算')
    const dialog = page.getByRole('dialog', { name: '活动预算' })
    await expect(dialog).toBeVisible()

    await dialog.getByLabel('活动名称').fill('2027 春节回家')
    await dialog.getByLabel('活动预算金额').fill('3000')
    await dialog.getByRole('button', { name: /新建标签/ }).click()
    await dialog.getByLabel('新标签名称').fill('2027春节回家')
    await dialog.getByLabel('标签图标').selectOption('🎉')
    await dialog.getByRole('button', { name: '创建并选中' }).click()
    await expect(
      dialog.getByText('已创建标签「2027春节回家」并选中')
    ).toBeVisible()

    const select = dialog.getByLabel('活动关联标签')
    const selectedText = await select.locator('option:checked').textContent()
    expect(selectedText).toContain('2027春节回家')
    expect(selectedText).toContain('🎉')

    await dialog.getByRole('button', { name: '添加活动' }).click()
    await expect(dialog.getByText('已创建活动预算')).toBeVisible()
    await dialog.getByRole('button', { name: '关闭' }).click()

    const account = page.getByRole('dialog', { name: '账户' })
    await expect(account).toBeVisible()
    await account.getByRole('button', { name: '标签管理' }).click()
    const tagsDialog = page.getByRole('dialog', { name: '标签管理' })
    await expect(tagsDialog.getByText('2027春节回家').first()).toBeVisible()
  })
})

test.describe('账户安全', () => {
  test('修改密码验证当前密码后直接生效', async ({ page }) => {
    await signUp(page)
    await page.locator('button[aria-label="账户"]').click()
    const account = page.getByRole('dialog', { name: '账户' })
    await account.getByRole('button', { name: '修改密码' }).click()
    const dialog = page.getByRole('dialog', { name: '修改密码' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText(EMAIL)).toBeVisible()

    const currentInput = dialog.getByLabel('当前密码')
    await expect(currentInput).toHaveAttribute('type', 'password')
    await dialog.getByRole('button', { name: '显示明文' }).first().click()
    await expect(currentInput).toHaveAttribute('type', 'text')
    await dialog.getByRole('button', { name: '隐藏明文' }).first().click()
    await expect(currentInput).toHaveAttribute('type', 'password')

    const newInput = dialog.getByLabel('新密码', { exact: true })
    const confirmInput = dialog.getByLabel('确认新密码', { exact: true })
    const submit = dialog.getByRole('button', { name: '确认修改' })

    await currentInput.fill('wrong-password')
    await newInput.fill('new-password-123')
    await confirmInput.fill('new-password-123')
    await submit.click()
    await expect(dialog.getByText('当前密码不正确，请重新输入')).toBeVisible()

    await currentInput.fill(PASSWORD)
    await newInput.fill('short')
    await confirmInput.fill('short')
    await submit.click()
    await expect(dialog.getByText('新密码至少 8 位')).toBeVisible()

    await newInput.fill(PASSWORD)
    await confirmInput.fill(PASSWORD)
    await submit.click()
    await expect(dialog.getByText('新密码不能与当前密码相同')).toBeVisible()

    await newInput.fill('new-password-123')
    await confirmInput.fill('new-password-other')
    await submit.click()
    await expect(dialog.getByText('两次输入的新密码不一致')).toBeVisible()

    await confirmInput.fill('new-password-123')
    await submit.click()
    await expect(
      dialog.getByText(/密码已修改，下次登录请使用新密码/)
    ).toBeVisible()

    // 新密码立即生效：退出后可用新密码重新登录
    await dialog.getByRole('button', { name: '关闭' }).click()
    const accountAgain = page.getByRole('dialog', { name: '账户' })
    if (!(await accountAgain.isVisible().catch(() => false))) {
      await page.locator('button[aria-label="账户"]').click()
    }
    await page.getByRole('button', { name: '退出登录' }).click()
    await page.getByLabel('邮箱').fill(EMAIL)
    await page.getByLabel('密码', { exact: true }).fill('new-password-123')
    await page
      .locator('form')
      .getByRole('button', { name: '登录', exact: true })
      .click()
    await expect(page.locator('button[aria-label="记一笔"]')).toBeVisible()
  })

  test('修改登录邮箱会校验并发送确认邮件提示', async ({ page }) => {
    await signUp(page)
    await page.locator('button[aria-label="账户"]').click()
    const account = page.getByRole('dialog', { name: '账户' })
    await account.getByRole('button', { name: '修改登录邮箱' }).click()
    const dialog = page.getByRole('dialog', { name: '修改登录邮箱' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText(EMAIL)).toBeVisible()

    const newInput = dialog.getByLabel('新邮箱', { exact: true })
    const confirmInput = dialog.getByLabel('确认新邮箱')
    await newInput.fill('not-an-email')
    await confirmInput.fill('not-an-email')
    await dialog.getByRole('button', { name: '发送确认邮件' }).click()
    await expect(dialog.getByText('请输入有效的邮箱地址')).toBeVisible()

    await newInput.fill(EMAIL)
    await confirmInput.fill(EMAIL)
    await dialog.getByRole('button', { name: '发送确认邮件' }).click()
    await expect(dialog.getByText('新邮箱不能与当前邮箱相同')).toBeVisible()

    await newInput.fill('new-email@example.invalid')
    await confirmInput.fill('new-email@example.invalid')
    await dialog.getByRole('button', { name: '发送确认邮件' }).click()
    await expect(dialog.getByText(/确认邮件已发送到新邮箱/)).toBeVisible()
    await expect(dialog.locator('.security-pending')).toContainText(
      'new-email@example.invalid'
    )
  })

  test('新账号首次打开预算设置不出现重复提交错误', async ({ page }) => {
    await signUp(page)
    await openAccountItem(page, '预算设置')
    const dialog = page.getByRole('dialog', { name: '预算设置' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText('数据已存在，请勿重复提交')).toHaveCount(0)
    await expect(dialog.getByText('总预算跟随分类合计')).toBeVisible()
  })
})

test.describe('饼图详情', () => {
  test('中心固定显示支出合计，点击扇形在侧边显示分类金额和占比', async ({
    page
  }) => {
    await signUp(page)
    await addTransaction(page, '100', '午餐', '在家做饭')
    await addTransaction(page, '50', '衣服', '衣服鞋帽')

    await page.locator('button[aria-label="查看分类统计"]').click()
    const dialog = page.getByRole('dialog', { name: '分类统计' })
    await dialog.getByRole('button', { name: '饼图' }).click()
    await expect(dialog.locator('.pie-center')).toContainText('支出合计')
    await expect(dialog.locator('.pie-center')).toContainText('¥150.00')
    await expect(dialog.locator('.pie-detail-card')).toHaveCount(0)

    const slice = dialog.getByRole('button', { name: /^食品烟酒，/ })
    await slice.focus()
    await page.keyboard.press('Enter')
    const side = dialog.locator('.pie-side')
    await expect(side).toContainText('食品烟酒')
    await expect(side).toContainText('¥100.00')
    await expect(side).toContainText('66.7%')
    // 中心仍然显示支出合计，不被选中项替换
    await expect(dialog.locator('.pie-center')).toContainText('支出合计')
    await expect(dialog.locator('.pie-center')).toContainText('¥150.00')

    await slice.focus()
    await page.keyboard.press('Enter')
    await expect(dialog.locator('.pie-detail-card')).toHaveCount(0)
    await expect(dialog.locator('.pie-center')).toContainText('¥150.00')
  })
})

test.describe('分类预算超支项', () => {
  test('超支分类只显示在超支项汇总组中，不重复显示在父分类', async ({
    page
  }) => {
    await signUp(page)
    await openAccountItem(page, '预算设置')
    const budgetDialog = page.getByRole('dialog', { name: '预算设置' })
    const homeRow = budgetDialog.locator('.budget-category-row', {
      hasText: '在家做饭'
    })
    const fruitRow = budgetDialog.locator('.budget-category-row', {
      hasText: '水果'
    })
    await expect(homeRow).toBeVisible()
    await homeRow.locator('input').fill('50')
    await fruitRow.locator('input').fill('100')
    await budgetDialog
      .getByRole('button', { name: '保存', exact: true })
      .click()
    await expect(budgetDialog).toHaveCount(0)
    const account = page.getByRole('dialog', { name: '账户' })
    if (await account.isVisible()) {
      await account.getByRole('button', { name: '关闭' }).click()
    }
    await expect(page.locator('.overspent-group')).toHaveCount(0)

    await addTransaction(page, '60', '超支午餐', '在家做饭')
    const overspent = page.locator('.category-budget-group.overspent-group')
    await expect(overspent).toBeVisible()
    await expect(overspent.locator('.category-budget-parent')).toContainText(
      '超支项（1）'
    )
    await expect(overspent.locator('.overspent-amount')).toContainText(
      '超支 ¥10.00'
    )
    await expect(overspent.locator('.category-budget-row')).toContainText(
      '在家做饭'
    )
    // 超支分类不再重复出现在原父分类分组中；未超支的水果仍在父分类中
    await expect(
      page.locator('.category-budget-row').filter({ hasText: '在家做饭' })
    ).toHaveCount(1)
    await expect(
      page
        .locator(
          '.category-budget-group:not(.overspent-group) .category-budget-row'
        )
        .filter({ hasText: '在家做饭' })
    ).toHaveCount(0)
    await expect(
      page
        .locator(
          '.category-budget-group:not(.overspent-group) .category-budget-row'
        )
        .filter({ hasText: '水果' })
    ).toBeVisible()
    await expect(
      page.locator('.section-hint').filter({ hasText: '共 2 项' })
    ).toBeVisible()
  })
})

test.describe('预算设置校验反馈', () => {
  test('分类预算超过月度总预算时显示可见错误并提供实时提示', async ({
    page
  }) => {
    await signUp(page)
    await openAccountItem(page, '预算设置')
    const dialog = page.getByRole('dialog', { name: '预算设置' })
    await expect(dialog).toBeVisible()

    // 关闭「跟随分类合计」后手动设置较低的月度总预算
    await dialog.getByRole('button', { name: '总预算跟随分类合计' }).click()
    await dialog
      .locator('.form-row', { hasText: '月度总预算' })
      .locator('input')
      .fill('50')
    await dialog
      .locator('.budget-category-row', { hasText: '在家做饭' })
      .locator('input')
      .fill('60')

    await expect(dialog.locator('.budget-sum-warning')).toContainText(
      '超出月度总预算 ¥10.00'
    )
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    const alert = dialog.getByRole('alert')
    await expect(alert).toBeVisible()
    await expect(alert).toContainText(
      '分类预算合计 ¥60.00 超过月度总预算 ¥50.00'
    )
    await expect(dialog).toBeVisible()

    // 调低分类预算后错误提示消失，可以正常保存
    await dialog
      .locator('.budget-category-row', { hasText: '在家做饭' })
      .locator('input')
      .fill('40')
    await expect(dialog.locator('.budget-sum-warning')).toHaveCount(0)
    await expect(dialog.getByRole('alert')).toHaveCount(0)
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(dialog).toHaveCount(0)
  })

  test.describe('分类预算结转开关', () => {
    test('结转开关默认开启，可关闭并持久化', async ({ page }) => {
      await signUp(page)
      await openAccountItem(page, '预算设置')
      const dialog = page.getByRole('dialog', { name: '预算设置' })
      const toggle = dialog.getByRole('button', { name: '分类预算结转' })
      await expect(toggle).toHaveAttribute('aria-pressed', 'true')
      await toggle.click()
      await expect(toggle).toHaveAttribute('aria-pressed', 'false')
      await dialog.getByRole('button', { name: '保存', exact: true }).click()
      await expect(dialog).toHaveCount(0)
      const account = page.getByRole('dialog', { name: '账户' })
      if (await account.isVisible()) {
        await account.getByRole('button', { name: '关闭' }).click()
      }
      await openAccountItem(page, '预算设置')
      const reopened = page.getByRole('dialog', { name: '预算设置' })
      await expect(
        reopened.getByRole('button', { name: '分类预算结转' })
      ).toHaveAttribute('aria-pressed', 'false')
    })
  })
})
