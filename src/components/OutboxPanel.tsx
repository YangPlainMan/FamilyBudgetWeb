import { useDialogA11y } from '../lib/useDialogA11y'
import { outboxCounts, type OutboxOp } from '../lib/outbox'
import { isoDate, money } from '../lib/date'

interface OutboxPanelProps {
  ops: OutboxOp[]
  syncing: boolean
  online: boolean
  onClose: () => void
  onSync: () => void
  onForce: (opId: string) => void
  onDiscard: (opId: string) => void
}

const KIND_LABEL: Record<OutboxOp['kind'], string> = {
  create: '新增流水',
  update: '修改流水',
  delete: '删除流水',
  restore: '恢复流水'
}

export default function OutboxPanel({
  ops,
  syncing,
  online,
  onClose,
  onSync,
  onForce,
  onDiscard
}: OutboxPanelProps) {
  const dialogRef = useDialogA11y(onClose)
  const counts = outboxCounts(ops)
  return (
    <div
      className="modal-page"
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="离线同步队列"
    >
      <div className="modal-header">
        <button className="text-button accent" onClick={onClose}>
          关闭
        </button>
        <span className="modal-title">离线同步队列</span>
        <button
          className="text-button accent"
          disabled={syncing || !online || counts.pending === 0}
          onClick={onSync}
        >
          {syncing ? '同步中…' : '立即同步'}
        </button>
      </div>
      <div className="modal-body">
        <p className="muted small">
          离线时新增、修改、删除的流水会先保存在本机，联网后自动同步到云端。
          若同一笔流水在其他设备上也被修改过，会提示冲突，由你决定保留哪一边。
        </p>
        {!online && (
          <div className="alert error">当前处于离线状态，联网后才能同步。</div>
        )}
        {ops.length === 0 ? (
          <p className="muted">没有待同步的离线操作。</p>
        ) : (
          <div className="outbox-list">
            {ops.map((op) => {
              const payload = op.payload
              const title = payload
                ? `${KIND_LABEL[op.kind]} · ${payload.note || (payload.type === 'income' ? '收入' : '支出')} · ¥${money(payload.amountCents)}`
                : KIND_LABEL[op.kind]
              return (
                <div
                  className={`panel outbox-row status-${op.status}`}
                  key={op.id}
                >
                  <div className="outbox-row-main">
                    <strong>{title}</strong>
                    {payload && (
                      <span className="muted small">
                        日期 {isoDate(payload.occurredOn)}
                      </span>
                    )}
                    <span className="muted small">
                      {op.status === 'pending' && '等待同步'}
                      {op.status === 'conflict' &&
                        '冲突：这笔流水已在其他设备被修改'}
                      {op.status === 'error' &&
                        `同步失败：${op.error ?? '未知错误'}`}
                    </span>
                  </div>
                  <div className="outbox-row-actions">
                    {op.status === 'conflict' && (
                      <>
                        <button
                          className="text-button accent"
                          onClick={() => onForce(op.id)}
                        >
                          用我的覆盖
                        </button>
                        <button
                          className="text-button"
                          onClick={() => onDiscard(op.id)}
                        >
                          放弃我的修改
                        </button>
                      </>
                    )}
                    {op.status === 'error' && (
                      <>
                        <button
                          className="text-button accent"
                          onClick={() => onForce(op.id)}
                        >
                          重试
                        </button>
                        <button
                          className="text-button"
                          onClick={() => onDiscard(op.id)}
                        >
                          放弃
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
