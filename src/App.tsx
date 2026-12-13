import { useCallback, useEffect, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { supabase } from './lib/supabase'
import Login from './components/Login'
import Home from './components/Home'
import AddTransaction from './components/AddTransaction'
import BudgetSettings from './components/BudgetSettings'
import Stats from './components/Stats'
import DataPage from './components/DataPage'
import AccountMenu from './components/AccountMenu'
import {
  compareDates,
  monthTitle,
  sameDate,
  todayLocal,
  type LocalDate
} from './lib/date'
import {
  addTransaction,
  deleteTransaction,
  ensureHousehold,
  loadMonth,
  settingsFromHousehold,
  type CategoryRow,
  type Household,
  type MonthData
} from './lib/data'
import {
  defaultSettings,
  monthlyPeriod,
  nextMonthlyPeriod,
  previousMonthlyPeriod,
  type BudgetCycleSettings,
  type TransactionType
} from './lib/budget'

type Screen = 'home' | 'stats' | 'budget' | 'data'

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  const [household, setHousehold] = useState<Household | null>(null)
  const [categories, setCategories] = useState<CategoryRow[]>([])
  const [selected, setSelected] = useState<LocalDate>(todayLocal())
  const [data, setData] = useState<MonthData | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [screen, setScreen] = useState<Screen>('home')
  const [showAdd, setShowAdd] = useState(false)
  const [showAccount, setShowAccount] = useState(false)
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

  useEffect(() => {
    if (!session?.user) {
      setHousehold(null)
      setCategories([])
      setData(null)
      return
    }

    let canceled = false
    setLoading(true)
    setError(null)

    ensureHousehold(session.user.id)
      .then((result) => {
        if (canceled) return
        setHousehold(result.household)
        setCategories(result.categories)
        setSelected(todayLocal())
      })
      .catch((err) => {
        if (!canceled) {
          setError(err instanceof Error ? err.message : String(err))
        }
      })
      .finally(() => {
        if (!canceled) setLoading(false)
      })

    return () => {
      canceled = true
    }
  }, [session?.user.id])

  const refresh = useCallback(
    async (anchor: LocalDate) => {
      if (!household) return
      setLoading(true)
      try {
        const next = await loadMonth(household, anchor)
        setData(next)
        setCategories(next.categories)
        setError(null)
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setLoading(false)
      }
    },
    [household]
  )

  useEffect(() => {
    if (household) void refresh(selected)
  }, [household, selected, refresh])

  const settings: BudgetCycleSettings = household
    ? settingsFromHousehold(household)
    : defaultSettings
  const currentPeriod = monthlyPeriod(todayLocal(), settings)
  const viewPeriod = data?.monthly?.period ?? monthlyPeriod(selected, settings)
  const isCurrent = sameDate(viewPeriod.start, currentPeriod.start)
  const canGoNext =
    compareDates(viewPeriod.start, currentPeriod.start) < 0

  const goPrev = () => {
    setSelected(previousMonthlyPeriod(viewPeriod, settings).start)
  }

  const goNext = () => {
    const next = nextMonthlyPeriod(viewPeriod, settings)
    if (compareDates(next.start, currentPeriod.start) <= 0) {
      setSelected(next.start)
    }
  }

  const email = session?.user.email ?? '未登录'
  const accountName = email.includes('@') ? email.split('@')[0] : '我'
  const avatarInitial = accountName.slice(0, 1).toUpperCase() || '我'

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

  const handleDelete = async (id: string) => {
    await deleteTransaction(id)
    await refresh(selected)
  }

  const handleBudgetSaved = async () => {
    if (!session?.user) return
    const result = await ensureHousehold(session.user.id)
    setHousehold(result.household)
    setCategories(result.categories)
    setScreen('home')
    setSelected(todayLocal())
    const next = await loadMonth(result.household, todayLocal())
    setData(next)
  }

  const handleImported = async () => {
    setSelected(todayLocal())
    await refresh(todayLocal())
  }

  const signOut = async () => {
    await supabase.auth.signOut()
    setScreen('home')
    setShowAccount(false)
    setShowAdd(false)
    setData(null)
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
            <button
              className="ghost"
              onClick={() => setNeedRefresh(false)}
            >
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

      <Home
        household={household}
        monthData={data}
        selected={viewPeriod.start}
        settings={settings}
        isCurrent={isCurrent}
        canGoNext={canGoNext}
        avatarInitial={avatarInitial}
        onPrev={goPrev}
        onNext={goNext}
        onAdd={() => setShowAdd(true)}
        onOpenBudget={() => setScreen('budget')}
        onOpenStats={() => setScreen('stats')}
        onOpenAccount={() => setShowAccount(true)}
      />

      {screen === 'stats' && (
        <Stats
          transactions={data.transactions}
          periodStart={viewPeriod.start}
          periodEnd={viewPeriod.end}
          title={isCurrent ? '本月明细' : `${monthTitle(viewPeriod.start)}明细`}
          onDelete={handleDelete}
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

      {showAccount && (
        <AccountMenu
          email={email}
          userId={session.user.id}
          displayName={accountName}
          avatarInitial={avatarInitial}
          buildId={buildId}
          onCheckUpdate={checkForUpdates}
          onForceRefresh={forceRefresh}
          onClose={() => setShowAccount(false)}
          onOpenBudget={() => {
            setShowAccount(false)
            setScreen('budget')
          }}
          onOpenData={() => {
            setShowAccount(false)
            setScreen('data')
          }}
          onSignOut={signOut}
        />
      )}

      {loading && <div className="busy-dot" />}
    </div>
  )
}
