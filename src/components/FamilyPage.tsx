import { useDialogA11y } from '../lib/useDialogA11y'
import { userError } from '../lib/errors'
import { useEffect, useState } from 'react'
import {
  acceptHouseholdInvite,
  createHouseholdInvite,
  extractInviteToken,
  removeHouseholdMember,
  renameHousehold,
  updateMemberRole,
  updateProfileName,
  type FamilyMember,
  type Household,
  type HouseholdMembership,
  type HouseholdRole
} from '../lib/data'
import { CloseIcon, RefreshIcon } from './Icons'

interface FamilyPageProps {
  household: Household
  role: HouseholdRole
  memberships: HouseholdMembership[]
  members: FamilyMember[]
  currentUserId: string
  displayName: string
  onClose: () => void
  onSwitchHousehold: (householdId: string) => Promise<void>
  onJoined: (householdId: string) => Promise<void>
  onRefreshMembers: () => Promise<void>
  onNameSaved: (name: string) => void
  onHouseholdRenamed: (name: string) => void
}

const roleLabel = (role: HouseholdRole) => {
  switch (role) {
    case 'owner':
      return '所有者'
    case 'admin':
      return '管理员'
    default:
      return '成员'
  }
}

export default function FamilyPage({
  household,
  role,
  memberships,
  members,
  currentUserId,
  displayName,
  onClose,
  onSwitchHousehold,
  onJoined,
  onRefreshMembers,
  onNameSaved,
  onHouseholdRenamed
}: FamilyPageProps) {
  const dialogRef = useDialogA11y(onClose)
  const isOwner = role === 'owner'
  const canManage = isOwner || role === 'admin'
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [inviteLink, setInviteLink] = useState<string | null>(null)
  const [joinToken, setJoinToken] = useState('')
  const [name, setName] = useState(displayName)
  const [householdName, setHouseholdName] = useState(household.name)

  useEffect(() => {
    setHouseholdName(household.name)
  }, [household.id, household.name])

  const runAction = async (
    key: string,
    action: () => Promise<void>,
    successMessage: string | (() => string)
  ) => {
    if (busy) return
    setBusy(key)
    setError(null)
    setMessage(null)
    try {
      await action()
      setMessage(
        typeof successMessage === 'function' ? successMessage() : successMessage
      )
    } catch (err) {
      setError(userError(err))
    } finally {
      setBusy(null)
    }
  }

  const saveHouseholdName = async () => {
    const trimmed = householdName.trim()
    if (!trimmed) {
      setError('家庭名称不能为空')
      return
    }
    await runAction(
      'rename',
      async () => {
        await renameHousehold(household.id, trimmed)
        onHouseholdRenamed(trimmed)
      },
      '家庭名称已更新。'
    )
  }

  const changeRole = async (member: FamilyMember) => {
    const nextRole = member.role === 'admin' ? 'member' : 'admin'
    const label = nextRole === 'admin' ? '管理员' : '成员'
    await runAction(
      `role-${member.userId}`,
      async () => {
        await updateMemberRole(household.id, member.userId, nextRole)
        await onRefreshMembers()
      },
      `已将 ${member.displayName} 设为${label}。`
    )
  }

  const removeMember = async (member: FamilyMember) => {
    if (busy) return
    if (!window.confirm(`确定移除 ${member.displayName} 吗？`)) return
    await runAction(
      `remove-${member.userId}`,
      async () => {
        await removeHouseholdMember(household.id, member.userId)
        await onRefreshMembers()
      },
      `已移除 ${member.displayName}。`
    )
  }

  const generateInvite = async () => {
    let token = ''
    await runAction(
      'invite',
      async () => {
        const invite = await createHouseholdInvite(household.id, 'member')
        token = invite.token
        const link = `${window.location.origin}${import.meta.env.BASE_URL}?invite=${invite.token}`
        setInviteLink(link)
      },
      () => `邀请码：${token}`
    )
  }

  const copyInvite = async () => {
    if (!inviteLink || busy) return
    setBusy('copy')
    setError(null)
    setMessage(null)
    try {
      await navigator.clipboard.writeText(inviteLink)
      setMessage('邀请链接已复制，发给家人即可。')
    } catch {
      setError('复制失败，请长按或手动复制上方邀请链接。')
    } finally {
      setBusy(null)
    }
  }

  const join = async () => {
    const token = extractInviteToken(joinToken)
    if (!token) {
      setError('请输入邀请码或邀请链接')
      return
    }
    await runAction(
      'join',
      async () => {
        const householdId = await acceptHouseholdInvite(token)
        setJoinToken('')
        await onJoined(householdId)
      },
      '已加入家庭。'
    )
  }

  const saveName = async () => {
    const trimmed = name.trim()
    if (!trimmed) {
      setError('称呼不能为空')
      return
    }
    await runAction(
      'name',
      async () => {
        await updateProfileName(currentUserId, trimmed)
        onNameSaved(trimmed)
        await onRefreshMembers()
      },
      '称呼已更新，家人能看到新名字。'
    )
  }

  const refreshMemberList = async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setError('当前处于离线状态，联网后才能刷新成员')
      return
    }
    await runAction(
      'refresh',
      async () => {
        await onRefreshMembers()
      },
      '成员列表已刷新。'
    )
  }

  const switchFamily = async (householdId: string) => {
    await runAction(
      `switch-${householdId}`,
      async () => {
        await onSwitchHousehold(householdId)
      },
      '家庭已切换。'
    )
  }

  return (
    <div
      className="modal-page"
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="家庭与成员"
    >
      <div className="modal-header">
        <span className="modal-title">家庭</span>
        <button className="icon-button" onClick={onClose} aria-label="关闭">
          <CloseIcon />
        </button>
      </div>

      <div className="modal-body">
        <section className="panel">
          <p className="muted small">当前家庭</p>
          <div className="family-title-row">
            <h2 className="family-name">{household.name}</h2>
            <span className="role-pill">{roleLabel(role)}</span>
          </div>
          <p className="muted small">
            家人添加的流水会实时出现在你的首页；预算只有所有者/管理员可以修改。
          </p>
          {canManage && (
            <div className="join-row">
              <input
                value={householdName}
                onChange={(event) => setHouseholdName(event.target.value)}
                placeholder="家庭名称"
              />
              <button
                className="small-action"
                onClick={() => void saveHouseholdName()}
                disabled={busy !== null}
              >
                {busy === 'rename' ? '保存中…' : '保存'}
              </button>
            </div>
          )}
        </section>

        <section className="panel">
          <div className="section-heading">
            <h2 className="section-title">成员</h2>
            <button
              className={`icon-button small-button ${
                busy === 'refresh' ? 'spinning' : ''
              }`}
              onClick={() => void refreshMemberList()}
              disabled={busy !== null}
              aria-busy={busy === 'refresh'}
              aria-label={busy === 'refresh' ? '正在刷新成员' : '刷新成员'}
            >
              <RefreshIcon size={16} />
            </button>
          </div>
          <div className="member-list">
            {members.map((member) => (
              <div className="member-row" key={member.userId}>
                <span className="member-avatar">
                  {member.displayName.slice(0, 1).toUpperCase()}
                </span>
                <div className="member-main">
                  <strong>{member.displayName}</strong>
                  {member.userId === currentUserId && (
                    <span className="muted small">我</span>
                  )}
                  {canManage &&
                    member.userId !== currentUserId &&
                    member.role !== 'owner' && (
                      <div className="member-actions">
                        {isOwner && (
                          <button
                            onClick={() => void changeRole(member)}
                            disabled={busy !== null}
                          >
                            {busy === `role-${member.userId}`
                              ? '处理中…'
                              : member.role === 'admin'
                                ? '设为成员'
                                : '设为管理员'}
                          </button>
                        )}
                        <button
                          className="danger"
                          onClick={() => void removeMember(member)}
                          disabled={busy !== null}
                        >
                          {busy === `remove-${member.userId}`
                            ? '移除中…'
                            : '移除'}
                        </button>
                      </div>
                    )}
                </div>
                {member.userId !== currentUserId && (
                  <span className="role-pill small-role">
                    {roleLabel(member.role)}
                  </span>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="panel">
          <h2 className="section-title">我的称呼</h2>
          <div className="join-row">
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="家人看到的名字"
            />
            <button
              className="small-action"
              onClick={() => void saveName()}
              disabled={busy !== null}
            >
              {busy === 'name' ? '保存中…' : '保存'}
            </button>
          </div>
        </section>

        {canManage && (
          <section className="panel">
            <h2 className="section-title">邀请家人</h2>
            <p className="muted small">
              生成一个 7 天有效的邀请码，家人打开链接或输入邀请码即可加入。
            </p>
            <button
              className="wide-button"
              onClick={() => void generateInvite()}
              disabled={busy !== null}
            >
              {busy === 'invite' ? '生成中…' : '生成邀请链接'}
            </button>
            {inviteLink && (
              <>
                <div className="invite-link">{inviteLink}</div>
                <button
                  className="wide-button"
                  onClick={() => void copyInvite()}
                  disabled={busy !== null}
                >
                  {busy === 'copy' ? '复制中…' : '复制邀请链接'}
                </button>
              </>
            )}
          </section>
        )}

        <section className="panel">
          <h2 className="section-title">加入其他家庭</h2>
          <div className="join-row">
            <input
              value={joinToken}
              onChange={(event) => setJoinToken(event.target.value)}
              placeholder="邀请码或邀请链接"
            />
            <button
              className="small-action"
              onClick={() => void join()}
              disabled={busy !== null}
            >
              {busy === 'join' ? '加入中…' : '加入'}
            </button>
          </div>
        </section>

        {memberships.length > 1 && (
          <section className="panel">
            <h2 className="section-title">切换家庭</h2>
            <div className="menu-list inline-menu">
              {memberships.map((item) => (
                <button
                  className={`menu-row ${
                    item.household.id === household.id ? 'current' : ''
                  }`}
                  key={item.household.id}
                  disabled={busy !== null}
                  aria-busy={busy === `switch-${item.household.id}`}
                  onClick={() => void switchFamily(item.household.id)}
                >
                  <span>{item.household.name}</span>
                  <span className="muted small">
                    {busy === `switch-${item.household.id}`
                      ? '切换中…'
                      : roleLabel(item.role)}
                    {item.household.id === household.id ? ' · 当前' : ''}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {message && (
          <div className="alert success" role="status">
            {message}
          </div>
        )}
        {error && (
          <div className="alert error" role="alert">
            {error}
          </div>
        )}
      </div>
    </div>
  )
}
