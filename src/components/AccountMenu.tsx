import {
  CloseIcon,
  DownloadIcon,
  SettingsIcon,
  UserIcon
} from './Icons'

interface AccountMenuProps {
  email: string
  userId: string
  displayName: string
  avatarInitial: string
  onClose: () => void
  onOpenBudget: () => void
  onOpenData: () => void
  onSignOut: () => void
}

export default function AccountMenu({
  email,
  userId,
  displayName,
  avatarInitial,
  onClose,
  onOpenBudget,
  onOpenData,
  onSignOut
}: AccountMenuProps) {
  return (
    <div className="modal-page">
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
            <p className="mono small">{userId}</p>
          </div>
        </section>

        <div className="menu-list">
          <button className="menu-row" onClick={onOpenBudget}>
            <SettingsIcon />
            <span>预算设置</span>
          </button>
          <button className="menu-row" onClick={onOpenData}>
            <DownloadIcon />
            <span>导入 / 导出数据</span>
          </button>
          <button className="menu-row" onClick={onSignOut}>
            <UserIcon />
            <span>退出登录</span>
          </button>
        </div>

        <p className="muted small">
          登录后可在手机和电脑同时访问同一份数据。
        </p>
      </div>
    </div>
  )
}
