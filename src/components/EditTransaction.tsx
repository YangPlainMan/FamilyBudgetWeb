import { useEffect, useMemo, useState } from 'react'
import {
  canonicalId,
  categoryOptions
} from '../lib/categories'
import type { CategoryRow } from '../lib/data'
import type { TransactionRecord, TransactionType } from '../lib/budget'
import {
  centsFromInput,
  isoDate,
  money,
  parseLocalDate
} from '../lib/date'

interface EditTransactionProps {
  transaction: TransactionRecord
  categories: CategoryRow[]
  onSave: (input: {
    type: TransactionType
    amountCents: number
    category: string
    note: string
    occurredOn: ReturnType<typeof parseLocalDate>
  }) => Promise<void>
  onDelete: () => Promise<void>
  onClose: () => void
}

export default function EditTransaction({
  transaction,
  categories,
  onSave,
  onDelete,
  onClose
}: EditTransactionProps) {
  const [type, setType] = useState<TransactionType>(transaction.type)
  const [amount, setAmount] = useState(money(transaction.amountCents))
  const [category, setCategory] = useState(
    canonicalId(transaction.category)
  )
  const [note, setNote] = useState(transaction.note)
  const [dateValue, setDateValue] = useState(isoDate(transaction.occurredOn))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const kind = type === 'income' ? 'income' : 'expense'
  const options = useMemo(
    () => categoryOptions(categories, kind),
    [categories, kind]
  )

  useEffect(() => {
    if (!options.some((option) => option.id === category)) {
      setCategory(options[0]?.id ?? 'Others')
    }
  }, [options, category])

  const submit = async () => {
    const cents = centsFromInput(amount)
    if (!cents || cents <= 0) {
      setError('请输入有效金额')
      return
    }
    if (!category) {
      setError('请选择分类')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSave({
        type,
        amountCents: cents,
        category,
        note: note.trim(),
        occurredOn: parseLocalDate(dateValue)
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!window.confirm('确定删除这笔流水吗？')) return
    setBusy(true)
    setError(null)
    try {
      await onDelete()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
    }
  }

  return (
    <div className="modal-page edit-page">
      <div className="modal-header">
        <button className="text-button" onClick={onClose}>
          取消
        </button>
        <span className="modal-title">编辑流水</span>
        <button
          className="text-button accent"
          onClick={() => void submit()}
          disabled={busy}
        >
          {busy ? '保存中…' : '保存'}
        </button>
      </div>

      <div className="modal-body edit-body">
        <div className="edit-scroll">
          <div className="segmented">
            <button
              className={type === 'expense' ? 'active' : ''}
              onClick={() => setType('expense')}
            >
              支出
            </button>
            <button
              className={type === 'income' ? 'active' : ''}
              onClick={() => setType('income')}
            >
              收入
            </button>
          </div>

          <div className="category-grid edit-category-grid">
            {options.map((option) => (
              <button
                key={option.id}
                className={`category-tile ${
                  category === option.id ? 'selected' : ''
                }`}
                onClick={() => setCategory(option.id)}
              >
                <span
                  className="emoji-bubble large"
                  style={{ background: option.colorHex }}
                >
                  {option.emoji}
                </span>
                <span className="category-tile-name">
                  {option.displayName}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="edit-sheet">
          <div className="amount-field edit-amount">
            <span className="currency">¥</span>
            <input
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="金额"
            />
          </div>

          <div className="form-row edit-form-row">
            <label>日期</label>
            <input
              type="date"
              value={dateValue}
              onChange={(event) => setDateValue(event.target.value)}
            />
          </div>

          <div className="form-row edit-form-row">
            <label>备注</label>
            <input
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="可选"
            />
          </div>

          <button
            className="danger-wide edit-delete"
            onClick={() => void remove()}
            disabled={busy}
          >
            删除这笔流水
          </button>

          {error && <div className="alert error">{error}</div>}
        </div>
      </div>
    </div>
  )
}
