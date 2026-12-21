import { useDialogA11y } from '../lib/useDialogA11y'
import type { UpdateCheckState } from '../lib/updateCheck'
import {
  CloseIcon,
  DownloadIcon,
  RefreshIcon,
  SettingsIcon,
  UserIcon
} from './Icons'

interface AccountMenuProps {
  email: string
  userId: string
  displayName: string
  avatarInitial: string
  buildId: string
  householdName: string
  role: string
  canManage: boolean
  onClose: () => void
  onOpenFamily: () => void
  onOpenBudget: () => void
  onOpenData: () => void
  onOpenCategories: () => void
  onOpenTags: () => void
  onOpenRecurring: () => void
  onOpenActivities: () => void
  onOpenReminders: () => void
  updateCheck: UpdateCheckState
  forceRefreshing: boolean
  signingOut: boolean
  onCheckUpdate: () => void
  onApplyUpdate: () => void
  onForceRefresh: () => void
  onSignOut: () => void
}

export default function AccountMenu({
  email,
  userId,
  displayName,
  avatarInitial,
  buildId,
  householdName,
  role,
  canManage,
  onClose,
  onOpenFamily,
  onOpenBudget,
  onOpenData,
  onOpenCategories,
  onOpenTags,
  onOpenRecurring,
  onOpenActivities,
  onOpenReminders,
  updateCheck,
  forceRefreshing,
  signingOut,
  onCheckUpdate,
  onApplyUpdate,
  onForceRefresh,
  onSignOut
}: AccountMenuProps) {
  const dialogRef = useDialogA11y(onClose)
  const updateBusy =
    updateCheck.status === 'checking' || updateCheck.status === 'applying'
  return (
    <div
      className="modal-page"
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="账户"
    >
      <div className="modal-header">
        <span className="modal-title">账户</span>
        <button className="icon-button" onClick={onClose} aria-label="关闭">
          <CloseIcon />
        </button>
      </div>

      <div className="modal-body">
        <section className="profile-card">
          <div className="avatar large">{avatarInitial}</div>
          <div>
            <strong>{displayName}</strong>
            <p className="muted small">{email}</p>
            <p className="muted small">
              {householdName} · {role}
            </p>
            <p className="mono small">{userId}</p>
          </div>
        </section>

        <div className="menu-list">
          <button className="menu-row" onClick={onOpenFamily}>
            <UserIcon />
            <span>家庭 / 成员</span>
          </button>
          {canManage && (
            <button className="menu-row" onClick={onOpenBudget}>
              <SettingsIcon />
              <span>预算设置</span>
            </button>
          )}
          {canManage && (
            <button className="menu-row" onClick={onOpenCategories}>
              <SettingsIcon />
              <span>分类管理</span>
            </button>
          )}
          {canManage && (
            <button className="menu-row" onClick={onOpenTags}>
              <SettingsIcon />
              <span>标签管理</span>
            </button>
          )}
          <button className="menu-row" onClick={onOpenRecurring}>
            <RefreshIcon />
            <span>周期交易</span>
          </button>
          <button className="menu-row" onClick={onOpenActivities}>
            <RefreshIcon />
            <span>活动预算</span>
          </button>
          <button className="menu-row" onClick={onOpenReminders}>
            <RefreshIcon />
            <span>预算提醒</span>
          </button>
          <button className="menu-row" onClick={onOpenData}>
            <DownloadIcon />
            <span>导入 / 导出数据</span>
          </button>
          <button
            className="menu-row"
            onClick={onCheckUpdate}
            disabled={updateBusy || forceRefreshing || signingOut}
            aria-busy={updateBusy}
          >
            <RefreshIcon />
            <span>
              {updateCheck.status === 'checking'
                ? '正在检查更新…'
                : updateCheck.status === 'applying'
                  ? '正在更新…'
                  : '检查更新'}
            </span>
          </button>
          {updateCheck.status !== 'idle' && (
            <div
              className={`menu-update-feedback status-${updateCheck.status}`}
              role={updateCheck.status === 'error' ? 'alert' : 'status'}
              aria-live="polite"
            >
              <span>{updateCheck.message}</span>
              {updateCheck.status === 'available' && (
                <button
                  type="button"
                  className="text-button accent"
                  onClick={onApplyUpdate}
                >
                  立即更新
                </button>
              )}
              {updateCheck.status === 'error' && (
                <button
                  type="button"
                  className="text-button accent"
                  onClick={onCheckUpdate}
                >
                  重试
                </button>
              )}
            </div>
          )}
          <button
            className="menu-row"
            onClick={() => {
              if (forceRefreshing || signingOut) return
              if (
                window.confirm(
                  '清除本机网页缓存并重新加载？云端数据不会受影响。'
                )
              ) {
                onForceRefresh()
              }
            }}
            disabled={forceRefreshing || signingOut}
            aria-busy={forceRefreshing}
          >
            <RefreshIcon />
            <span>
              {forceRefreshing ? '正在清除缓存并刷新…' : '强制刷新（清除缓存）'}
            </span>
          </button>
          <button
            className="menu-row"
            onClick={onSignOut}
            disabled={signingOut || forceRefreshing}
            aria-busy={signingOut}
          >
            <UserIcon />
            <span>{signingOut ? '正在退出登录…' : '退出登录'}</span>
          </button>
        </div>

        <p className="muted small">版本 {buildId.slice(0, 7)}</p>
        <p className="muted small">
          登录后可在手机和电脑同时访问同一份数据。更新后仍显示旧版本时，
          使用“强制刷新”；数据在云端，不会丢失。
        </p>
      </div>
    </div>
  )
}
