import type { ReactNode } from 'react'
import { useDialogA11y } from '../lib/useDialogA11y'
import type { UpdateCheckState } from '../lib/updateCheck'
import {
  ActivityIcon,
  BellIcon,
  CategoryIcon,
  CloseIcon,
  DataIcon,
  FamilyIcon,
  ForceRefreshIcon,
  LockIcon,
  LogoutIcon,
  MailIcon,
  RecurringIcon,
  TagIcon,
  UpdateIcon,
  WalletIcon
} from './Icons'

interface AccountMenuProps {
  email: string
  userId: string
  displayName: string
  avatarInitial: string
  version: string
  householdName: string
  role: string
  canManage: boolean
  onClose: () => void
  onOpenFamily: () => void
  onOpenEmail: () => void
  onOpenPassword: () => void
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

function AccountTile({
  icon,
  tone,
  label,
  sublabel,
  onClick,
  disabled = false,
  busy = false
}: {
  icon: ReactNode
  tone: string
  label: string
  sublabel?: string
  onClick: () => void
  disabled?: boolean
  busy?: boolean
}) {
  return (
    <button
      type="button"
      className="account-tile"
      onClick={onClick}
      disabled={disabled}
      aria-busy={busy}
    >
      <span className={`menu-icon tone-${tone}`}>{icon}</span>
      <span className="account-tile-text">
        <span className="account-tile-label">{label}</span>
        {sublabel && <span className="account-tile-sublabel">{sublabel}</span>}
      </span>
    </button>
  )
}

export default function AccountMenu({
  email,
  userId,
  displayName,
  avatarInitial,
  version,
  householdName,
  role,
  canManage,
  onClose,
  onOpenFamily,
  onOpenEmail,
  onOpenPassword,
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

      <div className="modal-body account-body">
        <section className="profile-card account-profile-card">
          <div className="avatar large">{avatarInitial}</div>
          <div className="profile-main">
            <strong>{displayName}</strong>
            <p className="muted small">{email}</p>
            <p className="muted small">
              {householdName} · {role}
            </p>
            <p className="mono small">{userId}</p>
            <div className="profile-security-actions">
              <button
                type="button"
                className="profile-security-action"
                onClick={onOpenEmail}
              >
                <MailIcon size={15} />
                修改登录邮箱
              </button>
              <button
                type="button"
                className="profile-security-action"
                onClick={onOpenPassword}
              >
                <LockIcon size={15} />
                修改密码
              </button>
            </div>
          </div>
        </section>

        <section className="account-group" aria-label="家庭与账本">
          <h2 className="account-group-title">家庭与账本</h2>
          <div className="account-tile-grid">
            <AccountTile
              tone="coral"
              icon={<FamilyIcon />}
              label="家庭 / 成员"
              onClick={onOpenFamily}
            />
            {canManage && (
              <AccountTile
                tone="amber"
                icon={<WalletIcon />}
                label="预算设置"
                onClick={onOpenBudget}
              />
            )}
            {canManage && (
              <AccountTile
                tone="sky"
                icon={<CategoryIcon />}
                label="分类管理"
                onClick={onOpenCategories}
              />
            )}
            {canManage && (
              <AccountTile
                tone="rose"
                icon={<TagIcon />}
                label="标签管理"
                onClick={onOpenTags}
              />
            )}
            <AccountTile
              tone="sage"
              icon={<RecurringIcon />}
              label="周期交易"
              onClick={onOpenRecurring}
            />
            <AccountTile
              tone="peach"
              icon={<ActivityIcon />}
              label="活动预算"
              onClick={onOpenActivities}
            />
          </div>
        </section>

        <section className="account-group" aria-label="提醒与数据">
          <h2 className="account-group-title">提醒与数据</h2>
          <div className="account-tile-grid">
            <AccountTile
              tone="rose"
              icon={<BellIcon />}
              label="预算提醒"
              onClick={onOpenReminders}
            />
            <AccountTile
              tone="sky"
              icon={<DataIcon />}
              label="导入 / 导出数据"
              onClick={onOpenData}
            />
            <AccountTile
              tone="sage"
              icon={<UpdateIcon />}
              label={
                updateCheck.status === 'checking'
                  ? '正在检查更新…'
                  : updateCheck.status === 'applying'
                    ? '正在更新…'
                    : '检查更新'
              }
              onClick={onCheckUpdate}
              disabled={updateBusy || forceRefreshing || signingOut}
              busy={updateBusy}
            />
            <AccountTile
              tone="peach"
              icon={<ForceRefreshIcon />}
              label={forceRefreshing ? '正在清除缓存…' : '强制刷新'}
              sublabel={forceRefreshing ? undefined : '清除缓存'}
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
              busy={forceRefreshing}
            />
          </div>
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
        </section>

        <button
          type="button"
          className="account-logout-button"
          onClick={onSignOut}
          disabled={signingOut || forceRefreshing}
          aria-busy={signingOut}
        >
          <span className="menu-icon tone-neutral">
            <LogoutIcon />
          </span>
          <span>{signingOut ? '正在退出登录…' : '退出登录'}</span>
        </button>

        <p className="muted small">版本 {version}</p>
        <p className="muted small">
          登录后可在手机和电脑同时访问同一份数据。更新后仍显示旧版本时，
          使用“强制刷新”；数据在云端，不会丢失。
        </p>
      </div>
    </div>
  )
}
