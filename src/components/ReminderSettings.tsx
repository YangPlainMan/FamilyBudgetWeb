import { useEffect, useState } from 'react'
import { userError } from '../lib/errors'
import { useDialogA11y } from '../lib/useDialogA11y'
import type { Household } from '../lib/data'
import {
  deletePushSubscription,
  loadPushSubscriptions,
  savePushSubscription
} from '../lib/data'
import {
  VAPID_PUBLIC_KEY,
  isIosDevice,
  isStandalonePwa,
  pushSupported,
  urlBase64ToUint8Array
} from '../lib/push'

interface ReminderSettingsProps {
  household: Household
  onClose: () => void
}

type Status =
  'checking' | 'unsupported' | 'no-service-worker' | 'enabled' | 'disabled'

export default function ReminderSettings({
  household,
  onClose
}: ReminderSettingsProps) {
  const dialogRef = useDialogA11y(onClose)
  const [status, setStatus] = useState<Status>('checking')
  const [permission, setPermission] = useState<
    NotificationPermission | 'unknown'
  >('unknown')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [retryTick, setRetryTick] = useState(0)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setStatus('checking')
    setError(null)
    const check = async () => {
      if (!pushSupported()) {
        if (!cancelled) setStatus('unsupported')
        return
      }
      setPermission(Notification.permission)
      try {
        const registration = await navigator.serviceWorker.getRegistration()
        if (!registration) {
          if (!cancelled) setStatus('no-service-worker')
          return
        }
        const [subscription, rows] = await Promise.all([
          registration.pushManager.getSubscription(),
          loadPushSubscriptions()
        ])
        if (cancelled) return
        const onServer = Boolean(
          subscription &&
          rows.some(
            (row) =>
              row.endpoint === subscription.endpoint &&
              row.household_id === household.id
          )
        )
        setStatus(subscription && onServer ? 'enabled' : 'disabled')
      } catch (err) {
        if (!cancelled) {
          setStatus('disabled')
          setError(userError(err))
        }
      }
    }
    void check()
    return () => {
      cancelled = true
    }
  }, [household.id, retryTick])

  const enable = async () => {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      if (!pushSupported()) throw new Error('当前浏览器不支持通知推送')
      const permissionResult = await Notification.requestPermission()
      setPermission(permissionResult)
      if (permissionResult !== 'granted') {
        throw new Error('未授予通知权限，请在浏览器/系统设置中允许通知后重试')
      }
      const registration = await navigator.serviceWorker.getRegistration()
      if (!registration) throw new Error('服务未就绪，请刷新页面后重试')
      let subscription = await registration.pushManager.getSubscription()
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(
            VAPID_PUBLIC_KEY
          ) as unknown as BufferSource
        })
      }
      const json = subscription.toJSON()
      const p256dh = json.keys?.p256dh
      const auth = json.keys?.auth
      if (!json.endpoint || !p256dh || !auth) {
        throw new Error('浏览器返回的推送订阅信息不完整')
      }
      await savePushSubscription(household.id, {
        endpoint: json.endpoint,
        p256dh,
        auth,
        userAgent: navigator.userAgent
      })
      setStatus('enabled')
      setMessage('已开启预算提醒。每天会在预算快用完或超支时推送提醒。')
    } catch (err) {
      setError(userError(err))
    } finally {
      setBusy(false)
    }
  }

  const disable = async () => {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const registration = await navigator.serviceWorker.getRegistration()
      const subscription = await registration?.pushManager.getSubscription()
      if (subscription) {
        await deletePushSubscription(subscription.endpoint).catch(
          () => undefined
        )
        await subscription.unsubscribe()
      }
      const rows = await loadPushSubscriptions()
      for (const row of rows.filter(
        (item) => item.household_id === household.id
      )) {
        await deletePushSubscription(row.endpoint).catch(() => undefined)
      }
      setStatus('disabled')
      setMessage('已关闭本设备上的预算提醒。')
    } catch (err) {
      setError(userError(err))
    } finally {
      setBusy(false)
    }
  }

  const iosNeedsHomeScreen = isIosDevice() && !isStandalonePwa()

  return (
    <div
      className="modal-page"
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="预算提醒"
    >
      <div className="modal-header">
        <button className="text-button accent" onClick={onClose}>
          关闭
        </button>
        <span className="modal-title">预算提醒</span>
        <span className="text-button" aria-hidden="true" />
      </div>
      <div className="modal-body push-settings">
        <p className="muted small">
          开启后，服务器每天检查一次当月总预算：当支出达到预算的 80%
          或已经超支时，
          会向本设备发送一条系统通知。推送只在本设备生效，不会同步给其他家庭成员。
        </p>

        {iosNeedsHomeScreen && (
          <div className="alert error">
            iPhone/iPad 需要先在 Safari 中把 FamilyBudget「添加到主屏幕」，
            再从主屏幕图标打开本页，才能开启通知提醒（iOS 16.4 及以上）。
          </div>
        )}
        {permission === 'denied' && (
          <div className="alert error">
            通知权限已被拒绝，请到系统/浏览器设置中允许 FamilyBudget
            的通知后再试。
          </div>
        )}

        {status === 'checking' && <p className="muted">正在检查推送状态…</p>}
        {status === 'unsupported' && (
          <div className="alert error">当前浏览器不支持 Web Push 通知。</div>
        )}
        {status === 'no-service-worker' && (
          <div className="alert error">
            离线服务尚未就绪，请刷新页面后再试。
          </div>
        )}

        {status === 'enabled' && (
          <section className="panel">
            <p>
              <strong>预算提醒已开启（本设备）</strong>
            </p>
            <p className="muted small">
              家庭：{household.name}
              。提醒由每日定时任务发送，通常在北京时间晚上。
            </p>
            <button
              type="button"
              className="wide-button"
              disabled={busy}
              onClick={() => void disable()}
            >
              {busy ? '处理中…' : '关闭本设备的预算提醒'}
            </button>
          </section>
        )}

        {status === 'disabled' && (
          <section className="panel">
            <p>
              <strong>预算提醒未开启</strong>
            </p>
            <button
              type="button"
              className="primary-button"
              disabled={busy}
              onClick={() => void enable()}
            >
              {busy ? '处理中…' : '开启预算提醒'}
            </button>
          </section>
        )}

        {message && (
          <div className="alert success" role="status">
            {message}
          </div>
        )}
        {error && (
          <div className="alert error" role="alert">
            <span>{error}</span>
            {status === 'disabled' && (
              <>
                {' '}
                <button
                  type="button"
                  className="text-button accent"
                  onClick={() => setRetryTick((value) => value + 1)}
                >
                  重试检查
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
