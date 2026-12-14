import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { supabase } from './lib/supabase'
import { canonicalId } from './lib/categories'
import Login from './components/Login'
import Home from './components/Home'
import AddTransaction from './components/AddTransaction'
import BudgetSettings from './components/BudgetSettings'
import Stats from './components/Stats'
import DataPage from './components/DataPage'
import AccountMenu from './components/AccountMenu'
import FamilyPage from './components/FamilyPage'
import EditTransaction from './components/EditTransaction'
import CategoryDetail from './components/CategoryDetail'
import MonthTransactions from './components/MonthTransactions'
import {
  compareDates,
  isoDate,
  isoDateTime,
  monthTitle,
  parseLocalDate,
  sameDate,
  todayLocal,
  type LocalDate
} from './lib/date'
import {
  acceptHouseholdInvite,
  activeHouseholdKey,
  addTransaction,
  deleteTransaction,
  ensureHousehold,
  ensureProfile,
  extractInviteToken,
  loadMembers,
  loadMemberships,
  loadMonth,
  settingsFromHousehold,
  updateTransaction,
  type CategoryRow,
  type FamilyMember,
  type Household,
  type HouseholdMembership,
  type HouseholdRole,
  type MonthData
} from './lib/data'
import {
  defaultSettings,
  monthlyPeriod,
  nextMonthlyPeriod,
  previousMonthlyPeriod,
  type Budget,
  type BudgetCycleSettings,
  type TransactionRecord,
  type TransactionType
} from './lib/budget'
import {
  clearUserCache,
  readUserCache,
  writeBootstrapCache,
  writeMonthCache
} from './lib/cache'

type Screen = 'home' | 'stats' | 'budget' | 'data'
type DetailType = 'expense' | 'income'

interface DetailState {
  type: DetailType
  /** Start date of the budget period shown by the detail page. */
  anchor: LocalDate
  data: MonthData | null
  loading: boolean
  error: string | null
}

const roleText = (role: HouseholdRole) => {
  switch (role) {
    case 'owner':
      return '所有者'
    case 'admin':
      return '管理员'
    default:
      return '成员'
  }
}

const inviteFromLocation = (): string | null => {
  if (typeof window === 'undefined') return null
  const token = new URLSearchParams(window.location.search).get('invite')
  if (token) {
    localStorage.setItem('familybudget.pendingInvite', token)
  }
  return token ?? localStorage.getItem('familybudget.pendingInvite')
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  const [household, setHousehold] = useState<Household | null>(null)
  const [memberships, setMemberships] = useState<HouseholdMembership[]>([])
  const [role, setRole] = useState<HouseholdRole>('member')
  const [members, setMembers] = useState<FamilyMember[]>([])
  const [profileName, setProfileName] = useState('')
  const [categories, setCategories] = useState<CategoryRow[]>([])
  const [selected, setSelected] = useState<LocalDate>(todayLocal())
  const [data, setData] = useState<MonthData | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [screen, setScreen] = useState<Screen>('home')
  const [showAdd, setShowAdd] = useState(false)
  const [showAccount, setShowAccount] = useState(false)
  const [showFamily, setShowFamily] = useState(false)
  const [editing, setEditing] = useState<TransactionRecord | null>(null)
  const [categoryDetail, setCategoryDetail] = useState<Budget | null>(null)
  const [detail, setDetail] = useState<DetailState | null>(null)
  const [pendingInvite, setPendingInvite] = useState<string | null>(
    inviteFromLocation
  )
  const processedInvite = useRef<string | null>(null)
  const selectedRef = useRef(selected)
  const householdRef = useRef<Household | null>(null)
  const detailAnchorRef = useRef<LocalDate | null>(null)
  const detailSeq = useRef(0)
  const homeSeq = useRef(0)
  const dataHouseholdRef = useRef<string | null>(null)
  const swRegistration = useRef<ServiceWorkerRegistration | null>(null)

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker
  } = useRegisterSW({
    immediate: true,
    onRegisteredSW(_url, registration) {
      swRegistration.current = registration ?? null
    }
  })

  const buildId = import.meta.env.VITE_BUILD_ID || 'dev'

  useEffect(() => {
    selectedRef.current = selected
  }, [selected])

  useEffect(() => {
    householdRef.current = household
  }, [household])

  useEffect(() => {
    // A detail page only ever shows the active household's data. Close it when
    // the session or household changes so no stale rows can remain on screen.
    detailSeq.current += 1
    detailAnchorRef.current = null
    setDetail(null)
  }, [session?.user.id, household?.id])

  useEffect(() => {
    // Remove access/refresh tokens from the address bar after the confirmation
    // redirect has been consumed. Error hashes are kept for the login screen.
    if (session && window.location.hash.includes('access_token')) {
      window.history.replaceState(
        null,
        '',
        window.location.pathname + window.location.search
      )
    }
  }, [session])

  useEffect(() => {
    const check = () => {
      if (document.visibilityState === 'visible') {
        void swRegistration.current?.update()
      }
    }
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    const timer = window.setInterval(check, 30 * 60 * 1000)
    return () => {
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
      window.clearInterval(timer)
    }
  }, [])

  const checkForUpdates = async () => {
    try {
      await swRegistration.current?.update()
    } catch {
      // Ignore: the next load will try again.
    }
  }

  const forceRefresh = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations()
        await Promise.all(
          registrations.map((registration) => registration.unregister())
        )
      }
      if ('caches' in window) {
        const keys = await caches.keys()
        await Promise.all(keys.map((key) => caches.delete(key)))
      }
    } finally {
      window.location.reload()
    }
  }

  useEffect(() => {
    let mounted = true
    supabase.auth.getSession().then(({ data: authData }) => {
      if (!mounted) return
      setSession(authData.session)
      setReady(true)
    })

    const { data: subscription } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        setSession(nextSession)
        if (nextSession && window.location.hash.includes('access_token')) {
          window.history.replaceState(
            null,
            '',
            window.location.pathname + window.location.search
          )
        }
      }
    )

    return () => {
      mounted = false
      subscription.subscription.unsubscribe()
    }
  }, [])

  const applyHousehold = (result: {
    memberships: HouseholdMembership[]
    household: Household
    role: HouseholdRole
    categories: CategoryRow[]
  }) => {
    setMemberships(result.memberships)
    setHousehold(result.household)
    setRole(result.role)
    setCategories(result.categories)
    setSelected(todayLocal())
    if (session?.user) {
      writeBootstrapCache(session.user.id, result)
    }
  }

  useEffect(() => {
    if (!session?.user) {
      setHousehold(null)
      setMemberships([])
      setMembers([])
      setRole('member')
      setProfileName('')
      setCategories([])
      homeSeq.current += 1
      setData(null)
      dataHouseholdRef.current = null
      setShowFamily(false)
      return
    }

    let canceled = false
    setLoading(true)
    setError(null)

    // Render the last known household/month immediately, then revalidate in
    // the background. This makes reopening the installed PWA feel instant.
    const cached = readUserCache(session.user.id)
    if (cached) {
      applyHousehold(cached.bootstrap)
      const cachedSettings = settingsFromHousehold(cached.bootstrap.household)
      const currentPeriodStart = isoDate(
        monthlyPeriod(todayLocal(), cachedSettings).start
      )
      const cachedPeriodStart = cached.month
        ? cached.month.periodStart ??
          isoDate(
            monthlyPeriod(
              parseLocalDate(cached.month.anchor),
              cachedSettings
            ).start
          )
        : null
      if (
        cached.month &&
        cached.month.householdId === cached.bootstrap.household.id &&
        cachedPeriodStart === currentPeriodStart
      ) {
        setData(cached.month.data)
        dataHouseholdRef.current = cached.bootstrap.household.id
      }
    }

    ;(async () => {
      try {
        const email = session.user.email ?? '我'
        const fallback = email.includes('@') ? email.split('@')[0] : '我'
        const [name, result] = await Promise.all([
          ensureProfile(session.user.id, fallback),
          ensureHousehold(session.user.id)
        ])
        if (canceled) return
        setProfileName(name)
        applyHousehold(result)
      } catch (err) {
        if (!canceled) {
          setError(err instanceof Error ? err.message : String(err))
        }
      } finally {
        if (!canceled) setLoading(false)
      }
    })()

    return () => {
      canceled = true
    }
  }, [session?.user.id])

  const refreshMembers = useCallback(async () => {
    if (!household || !session?.user) return
    try {
      setMembers(await loadMembers(household.id, session.user.id))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [household, session?.user.id])

  useEffect(() => {
    if (household) void refreshMembers()
  }, [household?.id, refreshMembers])

  const refreshHousehold = useCallback(async () => {
    if (!session?.user) return
    try {
      const list = await loadMemberships(session.user.id)
      setMemberships(list)
      const active =
        list.find((item) => item.household.id === household?.id) ?? list[0]
      if (active) {
        setHousehold(active.household)
        setRole(active.role)
        return
      }

      // The current household no longer lists this user (for example an admin
      // removed them while the page was open). Bootstrap a personal household
      // instead of leaving stale shared data on screen.
      const result = await ensureHousehold(session.user.id)
      applyHousehold(result)
      setNotice('你已不在原家庭，已创建新的个人家庭')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [session?.user.id, household?.id])

  const refresh = useCallback(
    async (anchor: LocalDate) => {
      const active = householdRef.current
      if (!active) return
      // Rapid previous/next taps can resolve out of order. Only the latest
      // request may update the home month.
      const seq = ++homeSeq.current
      setLoading(true)
      try {
        // The home screen only needs the monthly snapshot. Loading the annual
        // snapshot here would add two round trips to every app start.
        const next = await loadMonth(active, anchor, { includeAnnual: false })
        if (seq !== homeSeq.current) return
        if (householdRef.current?.id !== active.id) return
        setData(next)
        dataHouseholdRef.current = active.id
        setCategories(next.categories)
        setError(null)
        if (session?.user) {
          writeMonthCache(session.user.id, active.id, anchor, next)
        }
      } catch (err) {
        if (seq !== homeSeq.current) return
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        if (seq === homeSeq.current) setLoading(false)
      }
    },
    [session?.user.id]
  )

  const loadDetailMonth = useCallback(
    async (anchor: LocalDate, options: { silent?: boolean } = {}) => {
      const active = householdRef.current
      if (!active) return
      // Detail navigation is independent from Home. Guard each request so only
      // the last requested month can land on screen.
      detailAnchorRef.current = anchor
      const seq = ++detailSeq.current
      setDetail((current) => {
        if (!current) return current
        if (options.silent) {
          // Keep the current rows while the label is unchanged.
          return { ...current, anchor, error: null }
        }
        return { ...current, anchor, data: null, loading: true, error: null }
      })
      try {
        // Deliberately no writeMonthCache: the detail page must not overwrite
        // the single-month cache Home relies on.
        const next = await loadMonth(active, anchor, { includeAnnual: false })
        if (seq !== detailSeq.current) return
        if (householdRef.current?.id !== active.id) return
        setDetail((current) =>
          current
            ? { ...current, anchor, data: next, loading: false, error: null }
            : current
        )
      } catch (err) {
        if (seq !== detailSeq.current) return
        setDetail((current) =>
          current
            ? {
                ...current,
                loading: false,
                error: err instanceof Error ? err.message : String(err)
              }
            : current
        )
      }
    },
    []
  )

  useEffect(() => {
    if (household) void refresh(selected)
  }, [household?.id, selected, refresh])

  // Live family updates: a member's writing refreshes everyone's view.
  useEffect(() => {
    if (!household) return

    let timer: number | undefined
    const schedule = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        void refresh(selectedRef.current)
        const detailAnchor = detailAnchorRef.current
        if (detailAnchor) {
          // Silent refresh: keep rows visible while the month label is
          // unchanged, and let the request sequence ignore stale responses.
          void loadDetailMonth(detailAnchor, { silent: true })
        }
        void refreshMembers()
      }, 450)
    }

    const channel = supabase
      .channel(`household-${household.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'transactions',
          filter: `household_id=eq.${household.id}`
        },
        schedule
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'budget_instances' },
        schedule
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'budget_periods',
          filter: `household_id=eq.${household.id}`
        },
        schedule
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'household_members',
          filter: `household_id=eq.${household.id}`
        },
        () => {
          schedule()
          void refreshHousehold()
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'households',
          filter: `id=eq.${household.id}`
        },
        () => {
          void refreshHousehold()
        }
      )
      .subscribe()

    return () => {
      window.clearTimeout(timer)
      void supabase.removeChannel(channel)
    }
  }, [household?.id, refresh, refreshMembers, refreshHousehold, loadDetailMonth])

  // Opening an invite link joins after login and switches to that household.
  useEffect(() => {
    if (!session?.user || !household || !pendingInvite) return
    const token = extractInviteToken(pendingInvite)
    if (!token || processedInvite.current === token) return
    processedInvite.current = token

    ;(async () => {
      setLoading(true)
      try {
        const joinedId = await acceptHouseholdInvite(token)
        localStorage.setItem(activeHouseholdKey, joinedId)
        localStorage.removeItem('familybudget.pendingInvite')
        setPendingInvite(null)
        window.history.replaceState(null, '', window.location.pathname)

        const result = await ensureHousehold(session.user.id)
        applyHousehold(result)
        const joined = result.memberships.find(
          (item) => item.household.id === joinedId
        )
        setNotice(`已加入家庭「${joined?.household.name ?? '新家庭'}」`)
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
        localStorage.removeItem('familybudget.pendingInvite')
        setPendingInvite(null)
        window.history.replaceState(null, '', window.location.pathname)
      } finally {
        setLoading(false)
      }
    })()
  }, [session?.user.id, household?.id, pendingInvite])

  const settings: BudgetCycleSettings = household
    ? settingsFromHousehold(household)
    : defaultSettings
  const currentPeriod = monthlyPeriod(todayLocal(), settings)
  const viewPeriod = data?.monthly?.period ?? monthlyPeriod(selected, settings)
  const isCurrent = sameDate(viewPeriod.start, currentPeriod.start)
  const canGoNext = compareDates(viewPeriod.start, currentPeriod.start) < 0

  const goPrev = () => {
    setSelected(previousMonthlyPeriod(viewPeriod, settings).start)
  }

  const goNext = () => {
    const next = nextMonthlyPeriod(viewPeriod, settings)
    if (compareDates(next.start, currentPeriod.start) <= 0) {
      setSelected(next.start)
    }
  }

  const openDetail = (type: DetailType) => {
    const anchor = viewPeriod.start
    const loadedStart = data?.monthly?.period.start ?? null
    // Reuse the exact MonthData Home already shows (same household and period)
    // without another request.
    const reuse = Boolean(
      data &&
        dataHouseholdRef.current === household?.id &&
        loadedStart &&
        sameDate(loadedStart, anchor)
    )
    detailAnchorRef.current = anchor
    detailSeq.current += 1
    setDetail({
      type,
      anchor,
      data: reuse ? data : null,
      loading: !reuse,
      error: null
    })
    if (!reuse) void loadDetailMonth(anchor)
  }

  const closeDetail = () => {
    detailSeq.current += 1
    detailAnchorRef.current = null
    setDetail(null)
  }

  const goDetailPrev = () => {
    const anchor = detailAnchorRef.current
    if (!anchor) return
    const previous = previousMonthlyPeriod(
      monthlyPeriod(anchor, settings),
      settings
    )
    void loadDetailMonth(previous.start)
  }

  const goDetailNext = () => {
    const anchor = detailAnchorRef.current
    if (!anchor) return
    if (compareDates(anchor, currentPeriod.start) >= 0) return
    const next = nextMonthlyPeriod(
      monthlyPeriod(anchor, settings),
      settings
    )
    if (compareDates(next.start, currentPeriod.start) <= 0) {
      void loadDetailMonth(next.start)
    }
  }

  const retryDetail = () => {
    const anchor = detailAnchorRef.current
    if (!anchor) return
    void loadDetailMonth(anchor)
  }

  const email = session?.user.email ?? '未登录'
  const fallbackName = email.includes('@') ? email.split('@')[0] : '我'
  const accountName = profileName || fallbackName
  const avatarInitial = accountName.slice(0, 1).toUpperCase() || '我'
  const isAdmin = role === 'owner' || role === 'admin'
  const memberNames = useMemo(
    () =>
      Object.fromEntries(
        members.map((member) => [member.userId, member.displayName])
      ),
    [members]
  )

  const handleAdd = async (input: {
    type: TransactionType
    amountCents: number
    category: string
    note: string
    occurredOn: LocalDate
  }) => {
    if (!household || !session?.user) throw new Error('请先登录')
    await addTransaction(household, session.user.id, input)
    setShowAdd(false)
    if (!isCurrent) {
      setSelected(todayLocal())
    } else {
      await refresh(selected)
    }
  }

  const canEditTransaction = (transaction: TransactionRecord) =>
    isAdmin || transaction.createdBy === session?.user.id

  const saveEditing = async (input: {
    type: TransactionType
    amountCents: number
    category: string
    note: string
    occurredOn: LocalDate
  }) => {
    const current = editing
    if (!current || !household) throw new Error('流水不存在')

    const occurredAt = sameDate(current.occurredOn, input.occurredOn)
      ? current.occurredAt
      : sameDate(input.occurredOn, todayLocal())
        ? isoDateTime(new Date())
        : isoDateTime(new Date(`${isoDate(input.occurredOn)}T12:00:00`))

    await updateTransaction(household.id, current.id, {
      ...input,
      occurredAt
    })
    await refresh(selected)
    const detailAnchor = detailAnchorRef.current
    if (detailAnchor) {
      await loadDetailMonth(detailAnchor, { silent: true })
    }
    setEditing(null)
  }

  const deleteEditing = async () => {
    const current = editing
    if (!current) return
    await deleteTransaction(current.id)
    await refresh(selected)
    const detailAnchor = detailAnchorRef.current
    if (detailAnchor) {
      await loadDetailMonth(detailAnchor, { silent: true })
    }
    setEditing(null)
  }

  const openBudget = () => {
    if (!isAdmin) {
      setError('只有所有者/管理员可以修改家庭预算')
      return
    }
    setScreen('budget')
  }

  const handleBudgetSaved = async () => {
    if (!session?.user) return
    const result = await ensureHousehold(session.user.id)
    applyHousehold(result)
    const seq = ++homeSeq.current
    setScreen('home')
    setLoading(true)
    try {
      const next = await loadMonth(result.household, todayLocal(), {
        includeAnnual: false
      })
      if (seq !== homeSeq.current) return
      setData(next)
      dataHouseholdRef.current = result.household.id
      if (session?.user) {
        writeMonthCache(session.user.id, result.household.id, todayLocal(), next)
      }
    } finally {
      if (seq === homeSeq.current) setLoading(false)
    }
  }

  const handleImported = async () => {
    setSelected(todayLocal())
    await refresh(todayLocal())
  }

  const switchHousehold = async (householdId: string) => {
    if (!session?.user) return
    localStorage.setItem(activeHouseholdKey, householdId)
    setLoading(true)
    try {
      const result = await ensureHousehold(session.user.id)
      applyHousehold(result)
      setNotice(`已切换到「${result.household.name}」`)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  const handleJoined = async (householdId: string) => {
    if (!session?.user) return
    localStorage.setItem(activeHouseholdKey, householdId)
    const result = await ensureHousehold(session.user.id)
    applyHousehold(result)
  }

  const handleHouseholdRenamed = (name: string) => {
    setHousehold((current) => (current ? { ...current, name } : current))
    setMemberships((list) =>
      list.map((item) =>
        item.household.id === household?.id
          ? { ...item, household: { ...item.household, name } }
          : item
      )
    )
  }

  const signOut = async () => {
    if (session?.user) clearUserCache(session.user.id)
    await supabase.auth.signOut()
    setScreen('home')
    setShowAccount(false)
    setShowFamily(false)
    setShowAdd(false)
    setCategoryDetail(null)
    detailSeq.current += 1
    detailAnchorRef.current = null
    setDetail(null)
    setEditing(null)
    homeSeq.current += 1
    setData(null)
    dataHouseholdRef.current = null
  }

  if (!ready) {
    return <div className="app-loading">加载中…</div>
  }

  if (!session) {
    return <Login />
  }

  if (!household || !data) {
    return (
      <div className="app-loading">
        {error ? (
          <>
            <p>{error}</p>
            <button className="primary-button" onClick={signOut}>
              退出登录
            </button>
          </>
        ) : (
          '正在准备家庭账本…'
        )}
      </div>
    )
  }

  return (
    <div className="app">
      {needRefresh && (
        <div className="update-banner">
          <span>发现新版本</span>
          <div className="update-actions">
            <button onClick={() => void updateServiceWorker(true)}>
              立即更新
            </button>
            <button className="ghost" onClick={() => setNeedRefresh(false)}>
              稍后
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="alert error dismissible">
          <span>{error}</span>
          <button onClick={() => setError(null)}>×</button>
        </div>
      )}

      {notice && (
        <div className="alert success dismissible">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)}>×</button>
        </div>
      )}

      <Home
        household={household}
        monthData={data}
        selected={viewPeriod.start}
        settings={settings}
        isCurrent={isCurrent}
        canGoNext={canGoNext}
        avatarInitial={avatarInitial}
        memberNames={memberNames}
        canManageBudgets={isAdmin}
        canEditTransaction={canEditTransaction}
        onEditTransaction={setEditing}
        onOpenCategory={setCategoryDetail}
        onPrev={goPrev}
        onNext={goNext}
        onAdd={() => setShowAdd(true)}
        onOpenBudget={openBudget}
        onOpenStats={() => setScreen('stats')}
        onOpenDetail={openDetail}
        onOpenAccount={() => setShowAccount(true)}
      />

      {screen === 'stats' && (
        <Stats
          transactions={data.transactions}
          title={
            isCurrent
              ? '本月分类统计'
              : `${monthTitle(viewPeriod.start)}分类统计`
          }
          onClose={() => setScreen('home')}
        />
      )}

      {screen === 'budget' && (
        <BudgetSettings
          household={household}
          userId={session.user.id}
          categories={categories}
          onClose={() => setScreen('home')}
          onSaved={handleBudgetSaved}
        />
      )}

      {screen === 'data' && (
        <DataPage
          household={household}
          userId={session.user.id}
          onClose={() => setScreen('home')}
          onImported={handleImported}
        />
      )}

      {showAdd && (
        <AddTransaction
          categories={categories}
          onSave={handleAdd}
          onClose={() => setShowAdd(false)}
        />
      )}

      {categoryDetail && (
        <CategoryDetail
          budget={categoryDetail}
          transactions={data.transactions}
          memberNames={memberNames}
          rollover={
            data.rollovers?.[
              canonicalId(categoryDetail.category ?? '')
            ] ?? null
          }
          canEditTransaction={canEditTransaction}
          onEditTransaction={setEditing}
          onClose={() => setCategoryDetail(null)}
        />
      )}

      {detail && (
        <MonthTransactions
          type={detail.type}
          anchor={detail.anchor}
          data={detail.data}
          loading={detail.loading}
          error={detail.error}
          memberNames={memberNames}
          canGoNext={compareDates(detail.anchor, currentPeriod.start) < 0}
          canEditTransaction={canEditTransaction}
          onEditTransaction={setEditing}
          onPrev={goDetailPrev}
          onNext={goDetailNext}
          onRetry={retryDetail}
          onClose={closeDetail}
        />
      )}

      {editing && (
        <EditTransaction
          transaction={editing}
          categories={categories}
          onSave={saveEditing}
          onDelete={deleteEditing}
          onClose={() => setEditing(null)}
        />
      )}

      {showAccount && (
        <AccountMenu
          email={email}
          userId={session.user.id}
          displayName={accountName}
          avatarInitial={avatarInitial}
          buildId={buildId}
          householdName={household.name}
          role={roleText(role)}
          canManage={isAdmin}
          onClose={() => setShowAccount(false)}
          onOpenFamily={() => {
            setShowAccount(false)
            setShowFamily(true)
          }}
          onOpenBudget={() => {
            setShowAccount(false)
            openBudget()
          }}
          onOpenData={() => {
            setShowAccount(false)
            setScreen('data')
          }}
          onCheckUpdate={checkForUpdates}
          onForceRefresh={forceRefresh}
          onSignOut={signOut}
        />
      )}

      {showFamily && (
        <FamilyPage
          household={household}
          role={role}
          memberships={memberships}
          members={members}
          currentUserId={session.user.id}
          displayName={accountName}
          onClose={() => setShowFamily(false)}
          onSwitchHousehold={switchHousehold}
          onJoined={handleJoined}
          onRefreshMembers={refreshMembers}
          onNameSaved={setProfileName}
          onHouseholdRenamed={handleHouseholdRenamed}
        />
      )}

      {loading && <div className="busy-dot" />}
    </div>
  )
}
