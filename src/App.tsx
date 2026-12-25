import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import type { Session } from '@supabase/auth-js'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { supabase } from './lib/supabase'
import { clearUserPins } from './lib/categoryPins'
import { userError } from './lib/errors'
import {
  clearPasswordResetPending,
  hasRecentPasswordResetPending,
  implicitRecoveryTokensFromLocation
} from './lib/authRecovery'
import Login from './components/Login'
import Home from './components/Home'
import ResetPassword from './components/ResetPassword'
import {
  compareDates,
  daysInMonth,
  isoDate,
  isoDateTime,
  makeDate,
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
  loadCategories,
  loadMembers,
  loadMemberships,
  loadMonth,
  loadTransactionsRange,
  materializeRecurringOccurrence,
  restoreTransaction,
  settingsFromHousehold,
  skipRecurringOccurrence,
  syncOutboxOp,
  updateTransaction,
  type CategoryRow,
  type FamilyMember,
  type Household,
  type HouseholdMembership,
  type HouseholdRole,
  type MonthData
} from './lib/data'
import {
  annualPeriod,
  categoryKey,
  defaultSettings,
  monthlyPeriod,
  nextMonthlyPeriod,
  previousMonthlyPeriod,
  type Budget,
  type BudgetCycleSettings,
  type TransactionInput,
  type TransactionRecord
} from './lib/budget'
import type { TagRow } from './lib/tags'
import type { UpdateCheckState } from './lib/updateCheck'
import {
  clearUserCache,
  readCachedMonth,
  readRangeCache,
  readUserCache,
  writeBootstrapCache,
  writeMonthCache,
  writeRangeCache
} from './lib/cache'
import {
  buildTimeRange,
  defaultCustomKeys,
  transactionInRange,
  type TimeRange,
  type TimeRangePreset
} from './lib/timeRange'
import {
  buildOptimisticTransaction,
  clearUserOutbox,
  enqueueOutbox,
  isNetworkError,
  newClientId,
  outboxCounts,
  readOutbox,
  removeOutboxOp,
  updateOutboxOp,
  type OutboxOp
} from './lib/outbox'
import {
  pendingRecurringOccurrences,
  type RecurringPendingItem
} from './lib/recurring'

// Secondary pages are loaded on demand so they stay out of the first-screen
// chunk. They still render as the same modal pages and keep App state.
const Stats = lazy(() => import('./components/Stats'))
const BudgetSettings = lazy(() => import('./components/BudgetSettings'))
const DataPage = lazy(() => import('./components/DataPage'))
const FamilyPage = lazy(() => import('./components/FamilyPage'))
const CategorySettings = lazy(() => import('./components/CategorySettings'))
const TagSettings = lazy(() => import('./components/TagSettings'))
const RecurringPage = lazy(() => import('./components/RecurringPage'))
const ActivityPage = lazy(() => import('./components/ActivityPage'))
const ChangePasswordPage = lazy(() => import('./components/ChangePasswordPage'))
const ChangeEmailPage = lazy(() => import('./components/ChangeEmailPage'))
const AddTransaction = lazy(() => import('./components/AddTransaction'))
const AccountMenu = lazy(() => import('./components/AccountMenu'))
const EditTransaction = lazy(() => import('./components/EditTransaction'))
const CategoryDetail = lazy(() => import('./components/CategoryDetail'))
const MonthTransactions = lazy(() => import('./components/MonthTransactions'))
const OutboxPanel = lazy(() => import('./components/OutboxPanel'))
const ReminderSettings = lazy(() => import('./components/ReminderSettings'))

type ScreenEntry =
  | 'account'
  | 'family'
  | 'stats'
  | 'budget'
  | 'data'
  | 'categories'
  | 'tags'
  | 'recurring'
  | 'activities'
  | 'reminders'
  | 'password'
  | 'email'
type Screen = 'home' | ScreenEntry
type DetailType = 'expense' | 'income'

interface DetailState {
  type: DetailType
  preset: TimeRangePreset
  /** Anchor month for single-month detail navigation. */
  anchor: LocalDate
  /** Anchor used for previous/next budget year navigation. */
  rangeAnchor: LocalDate
  customStart: string
  customEnd: string
  range: TimeRange | null
  customError: string | null
  transactions: TransactionRecord[] | null
  loading: boolean
  error: string | null
}

const pageFallback = (
  <div className="modal-page">
    <div className="modal-body">
      <p className="muted">加载中…</p>
    </div>
  </div>
)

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

const recoveryLinkPresent = (): boolean => {
  if (typeof window === 'undefined') return false
  const query = new URLSearchParams(window.location.search)
  if (query.get('type') === 'recovery') return true
  const rawHash = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : ''
  if (new URLSearchParams(rawHash).get('type') === 'recovery') return true
  // PKCE recovery callbacks only carry ?code=..., so rely on the marker set
  // when the reset email was requested in this browser.
  return hasRecentPasswordResetPending()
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
  const [navStack, setNavStack] = useState<ScreenEntry[]>([])
  const currentScreen: Screen = navStack[navStack.length - 1] ?? 'home'
  const pushScreen = useCallback((entry: ScreenEntry) => {
    setNavStack((stack) =>
      stack[stack.length - 1] === entry ? stack : [...stack, entry]
    )
  }, [])
  const popScreen = useCallback(
    () => setNavStack((stack) => stack.slice(0, -1)),
    []
  )
  const [showAdd, setShowAdd] = useState(false)
  const [editing, setEditing] = useState<TransactionRecord | null>(null)
  const [categoryDetail, setCategoryDetail] = useState<Budget | null>(null)
  const [detail, setDetail] = useState<DetailState | null>(null)
  const [recovery, setRecovery] = useState(false)
  const [authLinkError, setAuthLinkError] = useState<string | null>(null)
  const [online, setOnline] = useState(
    typeof navigator === 'undefined' ? true : navigator.onLine
  )
  const [undoDelete, setUndoDelete] = useState<{
    id: string
    transaction?: TransactionRecord
  } | null>(null)
  const [outbox, setOutbox] = useState<OutboxOp[]>([])
  const [showOutbox, setShowOutbox] = useState(false)
  const [syncingOutbox, setSyncingOutbox] = useState(false)
  const [recurringBusyKey, setRecurringBusyKey] = useState<string | null>(null)
  const [bootstrapRetry, setBootstrapRetry] = useState(0)
  const [autoRecurringTick, setAutoRecurringTick] = useState(0)
  const [updateCheck, setUpdateCheck] = useState<UpdateCheckState>({
    status: 'idle',
    message: null
  })
  const [forceRefreshing, setForceRefreshing] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const flushingOutbox = useRef(false)
  const autoRecurringSignature = useRef<string | null>(null)
  const recoveryLink = useRef(recoveryLinkPresent())
  const [pendingInvite, setPendingInvite] = useState<string | null>(
    inviteFromLocation
  )
  const processedInvite = useRef<string | null>(null)
  const selectedRef = useRef(selected)
  // The month the user intended to reach, even before its data lands. Rapid
  // previous/next taps advance from this ref instead of the stale loaded month.
  const intendedPeriod = useRef<LocalDate | null>(null)
  const householdRef = useRef<Household | null>(null)
  const detailRef = useRef<DetailState | null>(null)
  const detailSeq = useRef(0)
  const tagsRef = useRef<TagRow[]>([])
  const userIdRef = useRef<string | null>(null)
  const homeSeq = useRef(0)
  const dataHouseholdRef = useRef<string | null>(null)
  const swRegistration = useRef<ServiceWorkerRegistration | null>(null)
  const needRefreshRef = useRef(false)
  // Prevents the signed-out effect from repeatedly clearing keys and, after an
  // explicit sign-out, from restoring an invite from the current URL.
  const signedOutCleanup = useRef(false)

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker
  } = useRegisterSW({
    immediate: true,
    onRegisteredSW(_url, registration) {
      swRegistration.current = registration ?? null
    }
  })

  const appVersion =
    typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '1.0.0'

  useEffect(() => {
    needRefreshRef.current = needRefresh
    if (needRefresh) {
      setUpdateCheck((current) =>
        current.status === 'available'
          ? current
          : { status: 'available', message: '发现新版本，可立即更新' }
      )
    }
  }, [needRefresh])

  /**
   * Clears account-scoped local keys on explicit logout and on automatic
   * session loss. Cloud data is never touched. On automatic loss we keep a
   * fresh invite from the current URL so opening an invite link still works;
   * stale persisted invites are removed.
   */
  const clearSessionLocalState = (keepUrlInvite: boolean) => {
    localStorage.removeItem('familybudget.pendingInvite')
    localStorage.removeItem(activeHouseholdKey)
    processedInvite.current = null
    const urlInvite =
      keepUrlInvite && typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('invite')
        : null
    if (urlInvite) {
      localStorage.setItem('familybudget.pendingInvite', urlInvite)
      setPendingInvite(urlInvite)
    } else {
      setPendingInvite(null)
    }
  }

  useEffect(() => {
    selectedRef.current = selected
  }, [selected])

  useEffect(() => {
    detailRef.current = detail
  }, [detail])

  useEffect(() => {
    tagsRef.current = data?.tags ?? []
  }, [data?.tags])

  useEffect(() => {
    userIdRef.current = session?.user.id ?? null
  }, [session?.user.id])

  useEffect(() => {
    householdRef.current = household
  }, [household])

  useEffect(() => {
    // A detail page only ever shows the active household's data. Close it when
    // the session or household changes so no stale rows can remain on screen.
    detailSeq.current += 1
    setDetail(null)
  }, [session?.user.id, household?.id])

  useEffect(() => {
    // Remove one-time auth codes / tokens from the address bar once the
    // redirect has been consumed. Error hashes are kept for the login screen.
    if (!session) return
    const hash = window.location.hash
    const params = new URLSearchParams(window.location.search)
    let changed = false
    if (hash.includes('access_token') || hash.includes('type=recovery')) {
      changed = true
    }
    if (params.has('code')) {
      params.delete('code')
      changed = true
    }
    if (params.get('type') === 'recovery') {
      params.delete('type')
      changed = true
    }
    if (!changed) return
    const search = params.toString()
    window.history.replaceState(
      null,
      '',
      window.location.pathname +
        (search ? `?${search}` : '') +
        (hash.includes('error') ? hash : '')
    )
  }, [session, recovery])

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
    if (
      updateCheck.status === 'checking' ||
      updateCheck.status === 'applying'
    ) {
      return
    }
    if (
      !online ||
      (typeof navigator !== 'undefined' && navigator.onLine === false)
    ) {
      setUpdateCheck({
        status: 'error',
        message: '当前处于离线状态，无法检查更新'
      })
      return
    }
    if (!('serviceWorker' in navigator)) {
      setUpdateCheck({
        status: 'error',
        message: '当前环境不支持自动检查更新，请使用“强制刷新”或重新打开页面'
      })
      return
    }
    setUpdateCheck({ status: 'checking', message: '正在检查更新…' })
    try {
      const registration =
        swRegistration.current ??
        (await navigator.serviceWorker.getRegistration()) ??
        null
      if (!registration) {
        setUpdateCheck({
          status: 'error',
          message: '离线服务尚未就绪，请稍后重试或使用“强制刷新”'
        })
        return
      }
      swRegistration.current = registration
      if (needRefreshRef.current || registration.waiting) {
        setNeedRefresh(true)
        setUpdateCheck({
          status: 'available',
          message: '发现新版本，可立即更新'
        })
        return
      }
      await registration.update()
      const waitForNewWorker = async (): Promise<'available' | 'latest'> => {
        const started = Date.now()
        let sawInstalling = false
        while (Date.now() - started < 8000) {
          if (needRefreshRef.current || registration.waiting) {
            return 'available'
          }
          if (registration.installing) {
            sawInstalling = true
          } else if (Date.now() - started >= 800) {
            if (!sawInstalling || Date.now() - started >= 1500) {
              return 'latest'
            }
          }
          await new Promise((resolve) => window.setTimeout(resolve, 200))
        }
        return needRefreshRef.current || registration.waiting
          ? 'available'
          : 'latest'
      }
      const result = await waitForNewWorker()
      if (result === 'available') {
        setNeedRefresh(true)
        setUpdateCheck({
          status: 'available',
          message: '发现新版本，可立即更新'
        })
      } else {
        setUpdateCheck({
          status: 'latest',
          message: `当前已是最新版本（版本 ${appVersion}）`
        })
      }
    } catch (err) {
      const message = userError(err)
      setUpdateCheck({
        status: 'error',
        message:
          message === '操作失败，请稍后重试'
            ? '检查更新失败，请检查网络后重试'
            : message
      })
    }
  }

  const applyUpdate = async () => {
    if (updateCheck.status === 'applying') return
    setUpdateCheck({
      status: 'applying',
      message: '正在更新，页面将自动刷新…'
    })
    try {
      await updateServiceWorker(true)
      window.setTimeout(() => {
        setUpdateCheck((current) =>
          current.status === 'applying'
            ? {
                status: 'error',
                message: '更新未完成，请使用“强制刷新”或重新打开页面'
              }
            : current
        )
      }, 5000)
    } catch {
      setUpdateCheck({
        status: 'error',
        message: '更新失败，请使用“强制刷新”或重新打开页面'
      })
    }
  }

  const forceRefresh = async () => {
    if (forceRefreshing) return
    setForceRefreshing(true)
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
    } catch {
      // Reload anyway; cloud data is unaffected by local cache errors.
    } finally {
      window.location.reload()
    }
  }

  useEffect(() => {
    let mounted = true
    const init = async () => {
      // Cross-device recovery links use the implicit flow (#access_token=...&
      // type=recovery). The main client is PKCE and auth-js rejects implicit
      // callbacks on it, so consume the hash manually with setSession().
      const recoveryTokens = implicitRecoveryTokensFromLocation()
      if (recoveryTokens) {
        window.history.replaceState(
          null,
          '',
          window.location.pathname + window.location.search
        )
        setRecovery(true)
        const { data, error } = await supabase.auth.setSession({
          access_token: recoveryTokens.accessToken,
          refresh_token: recoveryTokens.refreshToken
        })
        if (!mounted) return
        if (error || !data.session) {
          setRecovery(false)
          setAuthLinkError('重置链接无效或已过期，请重新发送重置密码邮件。')
        }
      }
      const { data: authData } = await supabase.auth.getSession()
      if (!mounted) return
      if (authData.session && recoveryLink.current) {
        setRecovery(true)
        recoveryLink.current = false
      }
      setSession(authData.session)
      setReady(true)
    }
    void init()

    const { data: subscription } = supabase.auth.onAuthStateChange(
      (event, nextSession) => {
        if (event === 'PASSWORD_RECOVERY') {
          setRecovery(true)
        } else if (nextSession && recoveryLink.current) {
          setRecovery(true)
          recoveryLink.current = false
        }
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
    const today = todayLocal()
    intendedPeriod.current = monthlyPeriod(
      today,
      settingsFromHousehold(result.household)
    ).start
    setSelected(today)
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
      intendedPeriod.current = null
      setData(null)
      dataHouseholdRef.current = null
      setNavStack([])
      return
    }

    let canceled = false
    setLoading(true)
    setError(null)

    // Render the last known household/month immediately, then revalidate in
    // the background. This makes reopening the installed PWA feel instant.
    const cached = readUserCache(session.user.id)
    let cachedDataApplied = false
    if (cached) {
      applyHousehold(cached.bootstrap)
      const cachedSettings = settingsFromHousehold(cached.bootstrap.household)
      const currentPeriodStart = isoDate(
        monthlyPeriod(todayLocal(), cachedSettings).start
      )
      const cachedPeriodStart = cached.month
        ? (cached.month.periodStart ??
          isoDate(
            monthlyPeriod(parseLocalDate(cached.month.anchor), cachedSettings)
              .start
          ))
        : null
      if (
        cached.month &&
        cached.month.householdId === cached.bootstrap.household.id &&
        cachedPeriodStart === currentPeriodStart
      ) {
        setData(cached.month.data)
        dataHouseholdRef.current = cached.bootstrap.household.id
        cachedDataApplied = true
        // The month cache is written after category edits and may be newer than
        // the bootstrap cache; prefer it so the offline picker shows the tree.
        if (cached.month.data.categories?.length) {
          setCategories(cached.month.data.categories)
        }
      }
    }

    const offlineNow =
      typeof navigator !== 'undefined' && navigator.onLine === false
    if (offlineNow) {
      if (!cached) {
        setError(
          '当前处于离线状态。首次打开或清除缓存后需要联网一次完成初始化。'
        )
      } else if (!cachedDataApplied) {
        setError('当前处于离线状态，且没有本月的本地缓存。联网后可继续使用。')
      }
      setLoading(false)
      return () => {
        canceled = true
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
          const offlineAfter =
            typeof navigator !== 'undefined' && navigator.onLine === false
          if (!(offlineAfter && cachedDataApplied)) {
            setError(userError(err))
          }
        }
      } finally {
        if (!canceled) setLoading(false)
      }
    })()

    return () => {
      canceled = true
    }
  }, [session?.user.id, bootstrapRetry])

  // Automatic session loss (token expiry, sign-out from another tab) must also
  // drop account-scoped keys. Wait for auth to settle so the initial anonymous
  // render does not erase a fresh invite from the URL.
  useEffect(() => {
    if (session?.user) {
      signedOutCleanup.current = false
      return
    }
    if (!ready || signedOutCleanup.current) return
    signedOutCleanup.current = true
    clearSessionLocalState(true)
  }, [ready, session?.user.id])

  const refreshMembers = useCallback(async () => {
    if (!household || !session?.user) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    try {
      setMembers(await loadMembers(household.id, session.user.id))
    } catch (err) {
      const message = userError(err)
      setError(message)
      throw new Error(message)
    }
  }, [household, session?.user.id])

  useEffect(() => {
    if (household) void refreshMembers().catch(() => undefined)
  }, [household?.id, refreshMembers])

  const refreshHousehold = useCallback(async () => {
    if (!session?.user) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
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
      setError(userError(err))
    }
  }, [session?.user.id, household?.id])

  const refresh = useCallback(
    async (anchor: LocalDate) => {
      const active = householdRef.current
      if (!active) return
      // Rapid previous/next taps can resolve out of order. Only the latest
      // request may update the home month.
      const seq = ++homeSeq.current
      const userId = session?.user?.id
      const settings = settingsFromHousehold(active)
      const periodStart = isoDate(monthlyPeriod(anchor, settings).start)
      const offlineNow =
        typeof navigator !== 'undefined' && navigator.onLine === false

      setLoading(true)
      if (offlineNow) {
        const cached = userId
          ? await readCachedMonth(userId, active.id, periodStart).catch(
              () => null
            )
          : null
        if (seq !== homeSeq.current) return
        if (cached) {
          intendedPeriod.current =
            cached.monthly?.period.start ??
            monthlyPeriod(anchor, settings).start
          setData(cached)
          dataHouseholdRef.current = active.id
          setCategories(cached.categories)
          setError(null)
        } else {
          setError('当前处于离线状态，且没有这个月份的本地缓存。')
        }
        setLoading(false)
        return
      }

      const cachedPromise = userId
        ? readCachedMonth(userId, active.id, periodStart).catch(() => null)
        : Promise.resolve(null)
      // The home screen only needs the monthly snapshot. Loading the annual
      // snapshot here would add two round trips to every app start.
      const networkPromise = loadMonth(active, anchor, { includeAnnual: false })
      let cachedApplied = false

      const cached = await cachedPromise
      if (seq !== homeSeq.current) {
        networkPromise.catch(() => undefined)
        return
      }
      if (cached) {
        intendedPeriod.current =
          cached.monthly?.period.start ?? monthlyPeriod(anchor, settings).start
        setData(cached)
        dataHouseholdRef.current = active.id
        setCategories(cached.categories)
        setError(null)
        cachedApplied = true
      }

      try {
        const next = await networkPromise
        if (seq !== homeSeq.current) return
        if (householdRef.current?.id !== active.id) return
        intendedPeriod.current =
          next.monthly?.period.start ??
          monthlyPeriod(anchor, settingsFromHousehold(active)).start
        setData(next)
        dataHouseholdRef.current = active.id
        setCategories(next.categories)
        setError(null)
        if (session?.user) {
          writeMonthCache(session.user.id, active.id, anchor, next)
        }
      } catch (err) {
        if (seq !== homeSeq.current) return
        if (!cachedApplied) setError(userError(err))
      } finally {
        if (seq === homeSeq.current) setLoading(false)
      }
    },
    [session?.user.id]
  )

  const loadDetailState = useCallback(
    async (base: DetailState, options: { silent?: boolean } = {}) => {
      const active = householdRef.current
      if (!active) return
      const rangeResult = buildTimeRange({
        preset: base.preset,
        anchor: base.anchor,
        rangeAnchor: base.rangeAnchor,
        customStart: base.customStart,
        customEnd: base.customEnd,
        settings: settingsFromHousehold(active)
      })
      if (!rangeResult.ok) {
        detailSeq.current += 1
        setDetail((current) =>
          current
            ? {
                ...current,
                ...base,
                range: null,
                customError: rangeResult.error,
                transactions: null,
                loading: false,
                error: null
              }
            : current
        )
        return
      }
      const range = rangeResult.range
      const seq = ++detailSeq.current
      const startIso = isoDate(range.start)
      const endIso = isoDate(range.end)
      const userId = userIdRef.current
      const cached = userId
        ? readRangeCache(userId, active.id, startIso, endIso)
        : null
      setDetail((current) => {
        if (!current) return current
        const next = { ...current, ...base, range, customError: null }
        if (options.silent) {
          return { ...next, loading: false, error: null }
        }
        if (cached) {
          return {
            ...next,
            transactions: cached,
            loading: false,
            error: null
          }
        }
        return { ...next, transactions: null, loading: true, error: null }
      })
      const offlineNow =
        typeof navigator !== 'undefined' && navigator.onLine === false
      if (cached && offlineNow) return
      try {
        const rows = await loadTransactionsRange(
          active.id,
          range.start,
          range.end,
          tagsRef.current
        )
        if (seq !== detailSeq.current) return
        if (householdRef.current?.id !== active.id) return
        if (userId) {
          writeRangeCache(userId, active.id, startIso, endIso, rows)
        }
        setDetail((current) =>
          current
            ? {
                ...current,
                range,
                transactions: rows,
                loading: false,
                error: null
              }
            : current
        )
      } catch (err) {
        if (seq !== detailSeq.current) return
        setDetail((current) =>
          current
            ? {
                ...current,
                range,
                loading: false,
                error: cached ? null : userError(err)
              }
            : current
        )
      }
    },
    []
  )

  const updateDetailLocal = useCallback(
    (updater: (transactions: TransactionRecord[]) => TransactionRecord[]) => {
      const current = detailRef.current
      if (!current?.transactions || !current.range) return
      const nextTransactions = updater(current.transactions).filter(
        (transaction) => transactionInRange(transaction, current.range!)
      )
      const next = { ...current, transactions: nextTransactions }
      detailRef.current = next
      setDetail(next)
      const userId = userIdRef.current
      const householdId = householdRef.current?.id
      if (userId && householdId) {
        writeRangeCache(
          userId,
          householdId,
          isoDate(current.range.start),
          isoDate(current.range.end),
          nextTransactions
        )
      }
    },
    []
  )

  const refreshDetailSilent = useCallback(async () => {
    const current = detailRef.current
    if (!current) return
    await loadDetailState(current, { silent: true })
  }, [loadDetailState])

  const flushOutbox = useCallback(async () => {
    const userId = session?.user?.id
    if (!userId || !online || flushingOutbox.current) return
    const initial = readOutbox(userId)
    if (!initial.some((op) => op.status === 'pending')) return
    flushingOutbox.current = true
    setSyncingOutbox(true)
    let changed = false
    try {
      for (const op of initial) {
        if (op.status !== 'pending') continue
        try {
          const result = await syncOutboxOp(op)
          if (result.conflict) {
            setOutbox(
              updateOutboxOp(userId, op.id, {
                status: 'conflict',
                error: '这笔流水已在其他设备被修改'
              })
            )
            continue
          }
          setOutbox(removeOutboxOp(userId, op.id))
          changed = true
        } catch (err) {
          if (isNetworkError(err)) break
          setOutbox(
            updateOutboxOp(userId, op.id, {
              status: 'error',
              error: userError(err)
            })
          )
        }
      }
    } finally {
      flushingOutbox.current = false
      setSyncingOutbox(false)
    }
    if (changed) {
      await refresh(selectedRef.current)
      if (detailRef.current) await refreshDetailSilent()
      setNotice('离线记录已同步到云端')
    }
  }, [session?.user?.id, online, refresh, refreshDetailSilent])

  useEffect(() => {
    const handleOnline = () => {
      setOnline(true)
      void flushOutbox()
      void refresh(selectedRef.current)
      void refreshMembers().catch(() => undefined)
    }
    const handleOffline = () => setOnline(false)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [flushOutbox, refresh, refreshMembers])

  useEffect(() => {
    if (!session?.user) {
      setOutbox([])
      return
    }
    setOutbox(readOutbox(session.user.id))
  }, [session?.user?.id])

  useEffect(() => {
    if (!online || !session?.user || !household) return
    if (readOutbox(session.user.id).some((op) => op.status === 'pending')) {
      void flushOutbox()
    }
  }, [online, session?.user?.id, household?.id, flushOutbox])

  // Automatically materialize due occurrences of auto-generate rules. Manual
  // rules stay pending until the user confirms or skips them on Home.
  useEffect(() => {
    if (!online || !household || !data) return
    const rules = data.recurringRules ?? []
    const occurrences = data.recurringOccurrences ?? []
    if (rules.length === 0) return
    const autoItems = pendingRecurringOccurrences(
      rules,
      occurrences,
      todayLocal()
    ).filter((item) => item.rule.autoGenerate)
    if (autoItems.length === 0) return
    const batch = autoItems.slice(0, 30)
    const signature = `${household.id}:${batch
      .map((item) => `${item.rule.id}:${isoDate(item.date)}`)
      .join(',')}`
    if (autoRecurringSignature.current === signature) return
    autoRecurringSignature.current = signature
    let cancelled = false
    let retryTimer: number | undefined
    ;(async () => {
      let created = false
      let failures = 0
      for (const item of batch) {
        if (cancelled) break
        try {
          const result = await materializeRecurringOccurrence(
            item.rule.id,
            item.date
          )
          if (result.created) created = true
        } catch (err) {
          failures += 1
          setError(userError(err))
        }
      }
      if (!cancelled && failures > 0) {
        // Leave the signature cleared so a refresh/realtime event or the
        // timed retry can pick up the remaining due items again.
        autoRecurringSignature.current = null
      }
      if (!cancelled && created) {
        await refresh(selectedRef.current)
      }
      if (!cancelled && failures > 0) {
        retryTimer = window.setTimeout(() => {
          if (!cancelled) setAutoRecurringTick((value) => value + 1)
        }, 15_000)
      }
    })()
    return () => {
      cancelled = true
      window.clearTimeout(retryTimer)
    }
  }, [online, household?.id, data, refresh, autoRecurringTick])

  useEffect(() => {
    if (!undoDelete) return
    const timer = window.setTimeout(() => setUndoDelete(null), 10_000)
    return () => window.clearTimeout(timer)
  }, [undoDelete])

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
        if (detailRef.current) {
          // Silent refresh: keep rows visible while reloading the active range.
          void refreshDetailSilent()
        }
        void refreshMembers().catch(() => undefined)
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
          table: 'categories',
          filter: `household_id=eq.${household.id}`
        },
        schedule
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'tags',
          filter: `household_id=eq.${household.id}`
        },
        schedule
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'transaction_tags'
        },
        // transaction_tags has no household_id column and cannot use a
        // server-side household filter. Realtime still applies the table's
        // RLS SELECT policy, and the schedule callback refreshes only the
        // active household through loadMonth's household scope and sequence
        // guards, so no cross-household rows can land on screen.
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
  }, [
    household?.id,
    refresh,
    refreshMembers,
    refreshHousehold,
    refreshDetailSilent
  ])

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
        setError(userError(err))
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
    // Advance from the pending target, not from the month still on screen.
    const base = monthlyPeriod(
      intendedPeriod.current ?? viewPeriod.start,
      settings
    )
    const previous = previousMonthlyPeriod(base, settings)
    intendedPeriod.current = previous.start
    setSelected(previous.start)
  }

  const goNext = () => {
    const base = monthlyPeriod(
      intendedPeriod.current ?? viewPeriod.start,
      settings
    )
    const next = nextMonthlyPeriod(base, settings)
    if (compareDates(next.start, currentPeriod.start) <= 0) {
      intendedPeriod.current = next.start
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
    const custom = defaultCustomKeys(anchor, settings)
    const rangeResult = buildTimeRange({
      preset: 'month',
      anchor,
      settings
    })
    detailSeq.current += 1
    const base: DetailState = {
      type,
      preset: 'month',
      anchor,
      rangeAnchor: anchor,
      customStart: custom.customStart,
      customEnd: custom.customEnd,
      range: rangeResult.ok ? rangeResult.range : null,
      customError: rangeResult.ok ? null : rangeResult.error,
      transactions: reuse && data ? data.transactions : null,
      loading: !reuse,
      error: null
    }
    setDetail(base)
    if (!reuse) void loadDetailState(base)
  }

  const closeDetail = () => {
    detailSeq.current += 1
    setDetail(null)
  }

  const goDetailMonth = (nextAnchor: LocalDate) => {
    const current = detailRef.current
    if (!current) return
    void loadDetailState({
      ...current,
      preset: 'month',
      anchor: nextAnchor
    })
  }

  const goDetailPrev = () => {
    const current = detailRef.current
    if (!current) return
    const previous = previousMonthlyPeriod(
      monthlyPeriod(current.anchor, settings),
      settings
    )
    goDetailMonth(previous.start)
  }

  const goDetailNext = () => {
    const current = detailRef.current
    if (!current) return
    const anchor = current.anchor
    if (compareDates(anchor, currentPeriod.start) >= 0) return
    const next = nextMonthlyPeriod(monthlyPeriod(anchor, settings), settings)
    if (compareDates(next.start, currentPeriod.start) <= 0) {
      goDetailMonth(next.start)
    }
  }

  const retryDetail = () => {
    const current = detailRef.current
    if (current) void loadDetailState(current)
  }

  const handleDetailPreset = (preset: TimeRangePreset) => {
    const current = detailRef.current
    if (!current) return
    void loadDetailState({ ...current, preset })
  }

  const handleDetailCustomStart = (value: string) => {
    const current = detailRef.current
    if (!current) return
    void loadDetailState({ ...current, customStart: value })
  }

  const handleDetailCustomEnd = (value: string) => {
    const current = detailRef.current
    if (!current) return
    void loadDetailState({ ...current, customEnd: value })
  }

  const handleDetailYear = (delta: number) => {
    const current = detailRef.current
    if (!current) return
    const base = current.rangeAnchor
    const nextYear = base.year + delta
    const nextDate = makeDate(
      nextYear,
      base.month,
      Math.min(base.day, daysInMonth(nextYear, base.month))
    )
    void loadDetailState({ ...current, rangeAnchor: nextDate })
  }

  const detailNextYearAnchor = detail
    ? makeDate(
        detail.rangeAnchor.year + 1,
        detail.rangeAnchor.month,
        Math.min(
          detail.rangeAnchor.day,
          daysInMonth(detail.rangeAnchor.year + 1, detail.rangeAnchor.month)
        )
      )
    : null
  const canGoNextDetailYear = detailNextYearAnchor
    ? compareDates(
        annualPeriod(detailNextYearAnchor, settings).start,
        annualPeriod(todayLocal(), settings).start
      ) <= 0
    : false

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

  const categoryNameFor = (categoryId: string) => {
    const row = categories.find((category) => category.id === categoryId)
    return row ? (row.display_name ?? row.name) : categoryId
  }

  const selectedTagsFor = (input: TransactionInput) => {
    if (input.type === 'income') return []
    const ids = input.tagIds ?? []
    return (data?.tags ?? []).filter((tag) => ids.includes(tag.id))
  }

  const viewPeriodStart = viewPeriod.start

  const isInViewPeriod = (date: LocalDate) =>
    sameDate(monthlyPeriod(date, settings).start, viewPeriodStart)

  const commitLocalTransactions = (nextTransactions: TransactionRecord[]) => {
    if (!data || !household || !session?.user) return
    const next = { ...data, transactions: nextTransactions }
    setData(next)
    writeMonthCache(session.user.id, household.id, selectedRef.current, next)
  }

  const outboxPayload = (input: TransactionInput, occurredAt: string) => ({
    type: input.type,
    amountCents: input.amountCents,
    categoryId: input.categoryId,
    note: input.note,
    occurredOn: input.occurredOn,
    occurredAt,
    tagIds: input.type === 'income' ? [] : (input.tagIds ?? [])
  })

  const handleAdd = async (input: TransactionInput) => {
    if (!household || !session?.user) throw new Error('请先登录')
    const today = todayLocal()
    const occurredAt = sameDate(input.occurredOn, today)
      ? isoDateTime(new Date())
      : isoDateTime(new Date(`${isoDate(input.occurredOn)}T12:00:00`))
    const clientId = newClientId()

    if (online) {
      try {
        await addTransaction(
          household,
          session.user.id,
          input,
          categories,
          data?.tags ?? [],
          { clientId, occurredAt }
        )
        setShowAdd(false)
        if (!isCurrent) {
          intendedPeriod.current = monthlyPeriod(today, settings).start
          setSelected(today)
        } else {
          await refresh(selected)
        }
        return
      } catch (err) {
        if (!isNetworkError(err)) throw err
      }
    }

    const payload = outboxPayload(input, occurredAt)
    const optimistic = buildOptimisticTransaction({
      id: clientId,
      type: input.type,
      amountCents: input.amountCents,
      categoryId: input.categoryId,
      categoryName: categoryNameFor(input.categoryId),
      note: input.note,
      occurredOn: input.occurredOn,
      occurredAt,
      createdBy: session.user.id,
      version: 1,
      tags: selectedTagsFor(input)
    })
    const ops = enqueueOutbox(session.user.id, {
      householdId: household.id,
      kind: 'create',
      transactionId: clientId,
      payload
    })
    setOutbox(ops)
    if (isInViewPeriod(input.occurredOn)) {
      commitLocalTransactions([optimistic, ...(data?.transactions ?? [])])
    }
    setShowAdd(false)
    setNotice('已离线保存，联网后会自动同步')
  }

  const canEditTransaction = (transaction: TransactionRecord) =>
    isAdmin || transaction.createdBy === session?.user.id

  const saveEditing = async (
    input: TransactionInput,
    options: { force?: boolean } = {}
  ) => {
    const current = editing
    if (!current || !household || !session?.user) throw new Error('流水不存在')

    const occurredAt = sameDate(current.occurredOn, input.occurredOn)
      ? current.occurredAt
      : sameDate(input.occurredOn, todayLocal())
        ? isoDateTime(new Date())
        : isoDateTime(new Date(`${isoDate(input.occurredOn)}T12:00:00`))

    if (online) {
      try {
        await updateTransaction(
          household.id,
          current.id,
          { ...input, occurredAt },
          categories,
          current.categoryId,
          data?.tags ?? [],
          options.force ? undefined : current.version
        )
        await refresh(selected)
        if (detailRef.current) await refreshDetailSilent()
        setEditing(null)
        return
      } catch (err) {
        if (!isNetworkError(err)) throw err
      }
    }

    const payload = outboxPayload(input, occurredAt)
    const optimistic: TransactionRecord = {
      ...current,
      type: input.type,
      amountCents: input.amountCents,
      categoryId: input.categoryId,
      category: categoryNameFor(input.categoryId),
      note: input.note,
      occurredOn: input.occurredOn,
      occurredAt,
      tags: selectedTagsFor(input),
      pending: true
    }
    const ops = enqueueOutbox(session.user.id, {
      householdId: household.id,
      kind: 'update',
      transactionId: current.id,
      payload,
      expectedVersion: current.version
    })
    setOutbox(ops)
    if (isInViewPeriod(input.occurredOn)) {
      commitLocalTransactions(
        (data?.transactions ?? []).map((transaction) =>
          transaction.id === current.id ? optimistic : transaction
        )
      )
    } else {
      commitLocalTransactions(
        (data?.transactions ?? []).filter(
          (transaction) => transaction.id !== current.id
        )
      )
    }
    updateDetailLocal((transactions) =>
      transactions.map((transaction) =>
        transaction.id === current.id ? optimistic : transaction
      )
    )
    setEditing(null)
    setNotice('离线修改已保存，联网后会自动同步')
  }

  const discardEditingConflict = async () => {
    setEditing(null)
    await refresh(selectedRef.current)
    if (detailRef.current) await refreshDetailSilent()
  }

  const deleteEditing = async () => {
    const current = editing
    if (!current || !household || !session?.user) return
    if (online) {
      try {
        await deleteTransaction(current.id)
        await refresh(selected)
        if (detailRef.current) await refreshDetailSilent()
        setEditing(null)
        setUndoDelete({ id: current.id, transaction: current })
        return
      } catch (err) {
        if (!isNetworkError(err)) throw err
      }
    }
    const ops = enqueueOutbox(session.user.id, {
      householdId: household.id,
      kind: 'delete',
      transactionId: current.id
    })
    setOutbox(ops)
    commitLocalTransactions(
      (data?.transactions ?? []).filter(
        (transaction) => transaction.id !== current.id
      )
    )
    updateDetailLocal((transactions) =>
      transactions.filter((transaction) => transaction.id !== current.id)
    )
    setEditing(null)
    setUndoDelete({ id: current.id, transaction: current })
    setNotice('已离线删除，联网后会自动同步')
  }

  const handleUndoDelete = async () => {
    const target = undoDelete
    if (!target || !household || !session?.user) return
    setUndoDelete(null)
    if (online) {
      try {
        await restoreTransaction(target.id)
        await refresh(selected)
        if (detailRef.current) await refreshDetailSilent()
        return
      } catch (err) {
        if (!isNetworkError(err)) {
          setError(userError(err))
          return
        }
      }
    }
    const ops = enqueueOutbox(session.user.id, {
      householdId: household.id,
      kind: 'restore',
      transactionId: target.id
    })
    setOutbox(ops)
    if (
      target.transaction &&
      isInViewPeriod(target.transaction.occurredOn) &&
      !(data?.transactions ?? []).some(
        (transaction) => transaction.id === target.id
      )
    ) {
      commitLocalTransactions([
        target.transaction,
        ...(data?.transactions ?? [])
      ])
    }
    if (target.transaction) {
      updateDetailLocal((transactions) =>
        transactions.some((transaction) => transaction.id === target.id)
          ? transactions
          : [target.transaction!, ...transactions]
      )
    }
    setNotice('已离线恢复，联网后会自动同步')
  }

  const handleForceOutbox = (opId: string) => {
    const userId = session?.user?.id
    if (!userId) return
    setOutbox(
      updateOutboxOp(userId, opId, {
        status: 'pending',
        force: true,
        error: undefined
      })
    )
    if (online) void flushOutbox()
    else setError('当前处于离线状态，联网后才能同步')
  }

  const handleDiscardOutbox = (opId: string) => {
    const userId = session?.user?.id
    if (!userId) return
    setOutbox(removeOutboxOp(userId, opId))
    if (online) void refresh(selectedRef.current)
  }

  const handleSyncOutbox = () => {
    if (!online) {
      setError('当前处于离线状态，联网后才能同步')
      return
    }
    void flushOutbox()
  }

  const handleRecurringChanged = async () => {
    await refresh(selectedRef.current)
  }

  const handleConfirmRecurring = async (item: RecurringPendingItem) => {
    if (!online) {
      setError('当前处于离线状态，联网后才能处理周期记账')
      return
    }
    const key = `${item.rule.id}:${isoDate(item.date)}`
    setRecurringBusyKey(key)
    try {
      const result = await materializeRecurringOccurrence(
        item.rule.id,
        item.date
      )
      await refresh(selected)
      if (result.created) setNotice(`已记入周期项目「${item.rule.name}」`)
    } catch (err) {
      setError(userError(err))
    } finally {
      setRecurringBusyKey(null)
    }
  }

  const handleSkipRecurring = async (item: RecurringPendingItem) => {
    if (!online) {
      setError('当前处于离线状态，联网后才能处理周期记账')
      return
    }
    const key = `${item.rule.id}:${isoDate(item.date)}`
    setRecurringBusyKey(key)
    try {
      await skipRecurringOccurrence(item.rule.id, item.date)
      await refresh(selected)
    } catch (err) {
      setError(userError(err))
    } finally {
      setRecurringBusyKey(null)
    }
  }

  const openBudget = () => {
    if (!isAdmin) {
      setError('只有所有者/管理员可以修改家庭预算')
      return
    }
    pushScreen('budget')
  }

  const handleBudgetSaved = async () => {
    if (!session?.user) return
    const result = await ensureHousehold(session.user.id)
    applyHousehold(result)
    const seq = ++homeSeq.current
    popScreen()
    setNotice('预算已保存')
    setLoading(true)
    try {
      const next = await loadMonth(result.household, todayLocal(), {
        includeAnnual: false
      })
      if (seq !== homeSeq.current) return
      setData(next)
      dataHouseholdRef.current = result.household.id
      if (session?.user) {
        writeMonthCache(
          session.user.id,
          result.household.id,
          todayLocal(),
          next
        )
      }
    } finally {
      if (seq === homeSeq.current) setLoading(false)
    }
  }

  const handleImported = async () => {
    const today = todayLocal()
    intendedPeriod.current = monthlyPeriod(today, settings).start
    setSelected(today)
    await refresh(today)
  }

  const handleCategoriesChanged = async () => {
    if (!household) return
    await refresh(selectedRef.current)
  }

  const handleTagsChanged = async () => {
    if (!household) return
    await refresh(selectedRef.current)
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
      const message = userError(err)
      setError(message)
      throw new Error(message)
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

  const pendingRecurring = useMemo(
    () =>
      data
        ? pendingRecurringOccurrences(
            data.recurringRules ?? [],
            data.recurringOccurrences ?? [],
            todayLocal()
          ).filter((item) => !item.rule.autoGenerate)
        : [],
    [data]
  )

  const outboxStat = outboxCounts(outbox)

  const signOut = async () => {
    if (signingOut) return
    if (session?.user) {
      if (
        readOutbox(session.user.id).length > 0 &&
        !window.confirm(
          '还有未同步的离线记录，退出登录会丢弃它们。确定退出吗？'
        )
      ) {
        return
      }
    }
    setSigningOut(true)
    try {
      const { error: signOutError } = await supabase.auth.signOut()
      if (signOutError) throw signOutError
      if (session?.user) {
        clearUserOutbox(session.user.id)
        clearUserCache(session.user.id)
        // Pins are device-local; an explicit sign-out must not leak them to the
        // next account on this device.
        clearUserPins(session.user.id)
      }
      // Do not let the next account inherit this session's invite or household
      // selection. This only removes local keys; cloud data is untouched.
      clearSessionLocalState(false)
      signedOutCleanup.current = true
      setNavStack([])
      setShowAdd(false)
      setCategoryDetail(null)
      detailSeq.current += 1
      setDetail(null)
      setEditing(null)
      homeSeq.current += 1
      intendedPeriod.current = null
      setData(null)
      dataHouseholdRef.current = null
      setUndoDelete(null)
      setOutbox([])
      setShowOutbox(false)
      setUpdateCheck({ status: 'idle', message: null })
      clearPasswordResetPending()
    } catch (err) {
      setError(userError(err))
    } finally {
      setSigningOut(false)
    }
  }

  if (!ready) {
    return <div className="app-loading">加载中…</div>
  }

  if (!session) {
    return <Login initialError={authLinkError} />
  }

  if (recovery) {
    return (
      <ResetPassword
        email={session.user.email ?? ''}
        onDone={() => {
          clearPasswordResetPending()
          setRecovery(false)
        }}
        onCancel={async () => {
          clearPasswordResetPending()
          setRecovery(false)
          await supabase.auth.signOut()
        }}
      />
    )
  }

  if (!household || !data) {
    return (
      <div className="app-loading">
        {error ? (
          <>
            <p>{error}</p>
            <div className="app-loading-actions">
              <button
                className="primary-button"
                onClick={() => setBootstrapRetry((value) => value + 1)}
              >
                重试
              </button>
              <button className="text-button" onClick={signOut}>
                退出登录
              </button>
            </div>
          </>
        ) : (
          '正在准备家庭账本…'
        )}
      </div>
    )
  }

  return (
    <div className="app" aria-busy={loading}>
      {!online && (
        <div className="offline-banner" role="status">
          当前处于离线状态：可以继续记账，恢复网络后会自动同步。
        </div>
      )}
      {outbox.length > 0 && (
        <button
          type="button"
          className={`outbox-banner ${outboxStat.conflict > 0 ? 'conflict' : ''}`}
          onClick={() => setShowOutbox(true)}
        >
          {outboxStat.conflict > 0
            ? `${outboxStat.conflict} 条离线修改有冲突，点击处理`
            : `有 ${outbox.length} 条离线记录待同步${syncingOutbox ? '（同步中…）' : '，点击查看'}`}
        </button>
      )}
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
        loading={loading}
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
        onOpenStats={() => pushScreen('stats')}
        onOpenDetail={openDetail}
        onOpenAccount={() => pushScreen('account')}
        pendingRecurring={pendingRecurring}
        recurringBusyKey={recurringBusyKey}
        onConfirmRecurring={(item) => void handleConfirmRecurring(item)}
        onSkipRecurring={(item) => void handleSkipRecurring(item)}
      />

      {currentScreen === 'stats' && (
        <Suspense fallback={pageFallback}>
          <Stats
            household={household}
            userId={session.user.id}
            anchor={viewPeriod.start}
            settings={settings}
            initialTransactions={data.transactions}
            categories={data.categories}
            tags={data.tags ?? []}
            onClose={popScreen}
          />
        </Suspense>
      )}

      {currentScreen === 'budget' && (
        <Suspense fallback={pageFallback}>
          <BudgetSettings
            household={household}
            role={role}
            userId={session.user.id}
            categories={categories}
            onClose={popScreen}
            onSaved={handleBudgetSaved}
          />
        </Suspense>
      )}

      {currentScreen === 'data' && (
        <Suspense fallback={pageFallback}>
          <DataPage
            household={household}
            userId={session.user.id}
            onClose={popScreen}
            onImported={handleImported}
          />
        </Suspense>
      )}

      {currentScreen === 'categories' && (
        <Suspense fallback={pageFallback}>
          <CategorySettings
            household={household}
            role={role}
            categories={categories}
            onClose={popScreen}
            onChanged={handleCategoriesChanged}
          />
        </Suspense>
      )}

      {currentScreen === 'tags' && (
        <Suspense fallback={pageFallback}>
          <TagSettings
            household={household}
            userId={session.user.id}
            role={role}
            tags={data.tags ?? []}
            onClose={popScreen}
            onChanged={handleTagsChanged}
          />
        </Suspense>
      )}

      {currentScreen === 'activities' && (
        <Suspense fallback={pageFallback}>
          <ActivityPage
            household={household}
            userId={session.user.id}
            role={role}
            tags={data.tags ?? []}
            onClose={() => {
              popScreen()
              void refresh(selectedRef.current)
            }}
            onChanged={handleRecurringChanged}
          />
        </Suspense>
      )}

      {currentScreen === 'reminders' && (
        <Suspense fallback={pageFallback}>
          <ReminderSettings household={household} onClose={popScreen} />
        </Suspense>
      )}

      {currentScreen === 'password' && (
        <Suspense fallback={pageFallback}>
          <ChangePasswordPage
            email={session.user.email ?? ''}
            onClose={popScreen}
          />
        </Suspense>
      )}

      {currentScreen === 'email' && (
        <Suspense fallback={pageFallback}>
          <ChangeEmailPage
            currentEmail={session.user.email ?? ''}
            onClose={popScreen}
          />
        </Suspense>
      )}

      {currentScreen === 'recurring' && (
        <Suspense fallback={pageFallback}>
          <RecurringPage
            household={household}
            categories={categories}
            onClose={() => {
              popScreen()
              void refresh(selectedRef.current)
            }}
            onChanged={handleRecurringChanged}
          />
        </Suspense>
      )}

      {showAdd && (
        <Suspense fallback={pageFallback}>
          <AddTransaction
            categories={categories}
            tags={data.tags ?? []}
            userId={session.user.id}
            householdId={household.id}
            onSave={handleAdd}
            onClose={() => setShowAdd(false)}
          />
        </Suspense>
      )}

      {categoryDetail && (
        <Suspense fallback={pageFallback}>
          <CategoryDetail
            budget={categoryDetail}
            transactions={data.transactions}
            categories={data.categories}
            memberNames={memberNames}
            rollover={
              data.rollovers?.[
                categoryKey(categoryDetail.categoryId, categoryDetail.category)
              ] ?? null
            }
            canEditTransaction={canEditTransaction}
            onEditTransaction={setEditing}
            onClose={() => setCategoryDetail(null)}
          />
        </Suspense>
      )}

      {detail && (
        <Suspense fallback={pageFallback}>
          <MonthTransactions
            type={detail.type}
            preset={detail.preset}
            onPresetChange={handleDetailPreset}
            anchor={detail.anchor}
            rangeAnchor={detail.rangeAnchor}
            range={detail.range}
            customStart={detail.customStart}
            customEnd={detail.customEnd}
            customError={detail.customError}
            onCustomStartChange={handleDetailCustomStart}
            onCustomEndChange={handleDetailCustomEnd}
            onPrevYear={() => handleDetailYear(-1)}
            onNextYear={() => handleDetailYear(1)}
            canGoNextYear={canGoNextDetailYear}
            transactions={detail.transactions}
            categories={data.categories}
            settings={settings}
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
        </Suspense>
      )}

      {editing && (
        <Suspense fallback={pageFallback}>
          <EditTransaction
            transaction={editing}
            categories={categories}
            tags={data.tags ?? []}
            userId={session.user.id}
            householdId={household.id}
            onSave={saveEditing}
            onDelete={deleteEditing}
            onDiscardConflict={discardEditingConflict}
            onClose={() => setEditing(null)}
          />
        </Suspense>
      )}

      {currentScreen === 'account' && (
        <Suspense fallback={pageFallback}>
          <AccountMenu
            email={email}
            userId={session.user.id}
            displayName={accountName}
            avatarInitial={avatarInitial}
            version={appVersion}
            householdName={household.name}
            role={roleText(role)}
            canManage={isAdmin}
            onClose={popScreen}
            onOpenFamily={() => pushScreen('family')}
            onOpenEmail={() => pushScreen('email')}
            onOpenPassword={() => pushScreen('password')}
            onOpenBudget={openBudget}
            onOpenData={() => pushScreen('data')}
            onOpenCategories={() => {
              if (!isAdmin) {
                setError('只有所有者/管理员可以管理分类')
                return
              }
              pushScreen('categories')
            }}
            onOpenTags={() => {
              if (!isAdmin) {
                setError('只有所有者/管理员可以管理标签')
                return
              }
              pushScreen('tags')
            }}
            onOpenRecurring={() => pushScreen('recurring')}
            onOpenActivities={() => pushScreen('activities')}
            onOpenReminders={() => pushScreen('reminders')}
            updateCheck={updateCheck}
            forceRefreshing={forceRefreshing}
            signingOut={signingOut}
            onCheckUpdate={() => void checkForUpdates()}
            onApplyUpdate={() => void applyUpdate()}
            onForceRefresh={() => void forceRefresh()}
            onSignOut={() => void signOut()}
          />
        </Suspense>
      )}

      {currentScreen === 'family' && (
        <Suspense fallback={pageFallback}>
          <FamilyPage
            household={household}
            role={role}
            memberships={memberships}
            members={members}
            currentUserId={session.user.id}
            displayName={accountName}
            onClose={popScreen}
            onSwitchHousehold={switchHousehold}
            onJoined={handleJoined}
            onRefreshMembers={refreshMembers}
            onNameSaved={setProfileName}
            onHouseholdRenamed={handleHouseholdRenamed}
          />
        </Suspense>
      )}

      {showOutbox && (
        <Suspense fallback={pageFallback}>
          <OutboxPanel
            ops={outbox}
            syncing={syncingOutbox}
            online={online}
            onClose={() => setShowOutbox(false)}
            onSync={handleSyncOutbox}
            onForce={handleForceOutbox}
            onDiscard={handleDiscardOutbox}
          />
        </Suspense>
      )}

      {undoDelete && (
        <div className="undo-toast" role="status" aria-live="polite">
          <span>已删除流水</span>
          <button type="button" onClick={() => void handleUndoDelete()}>
            撤销
          </button>
        </div>
      )}

      {loading && (
        <div className="busy-dot" role="status" aria-label="正在加载" />
      )}
    </div>
  )
}
