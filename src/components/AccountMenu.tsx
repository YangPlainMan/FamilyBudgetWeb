import { useDialogA11y } from '../lib/useDialogA11y'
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
  onCheckUpdate: () => void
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
  onCheckUpdate,
  onForceRefresh,
  onSignOut
}: AccountMenuProps) {
  const dialogRef = useDialogA11y(onClose)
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
          <button className="menu-row" onClick={onCheckUpdate}>
            <RefreshIcon />
            <span>检查更新</span>
          </button>
          <button
            className="menu-row"
            onClick={() => {
              if (
                window.confirm(
                  '清除本机网页缓存并重新加载？云端数据不会受影响。'
                )
              ) {
                onForceRefresh()
              }
            }}
          >
            <RefreshIcon />
            <span>强制刷新（清除缓存）</span>
          </button>
          <button className="menu-row" onClick={onSignOut}>
            <UserIcon />
            <span>退出登录</span>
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
