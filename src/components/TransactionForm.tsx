import { useMemo, useState } from 'react'
import {
  canonicalId,
  categoriesForKind as builtInForKind,
  categoryOptions,
  colorFor,
  displayName,
  emojiFor,
  type CategoryDefinition,
  type CategoryKind
} from '../lib/categories'
import type { CategoryRow } from '../lib/data'
import type {
  TransactionInput,
  TransactionRecord,
  TransactionType
} from '../lib/budget'
import {
  centsFromInput,
  isoDate,
  money,
  parseDateInput,
  todayLocal
} from '../lib/date'

interface TransactionFormProps {
  title: string
  categories: CategoryRow[]
  /** Present when editing an existing transaction. */
  initial?: TransactionRecord
  onSave: (input: TransactionInput) => Promise<void>
  onDelete?: () => Promise<void>
  onClose: () => void
}

interface TypeOption {
  value: TransactionType
  label: string
}

const kindForType = (type: TransactionType): CategoryKind =>
  type === 'income' ? 'income' : 'expense'

/**
 * Shared add/edit transaction form. Refunds offset an expense and use the
 * expense category set; transfers keep their own category (including custom or
 * imported categories that are not in the built-in list). The form never resets
 * an existing refund/transfer category on open.
 */
export default function TransactionForm({
  title,
  categories,
  initial,
  onSave,
  onDelete,
  onClose
}: TransactionFormProps) {
  const [type, setType] = useState<TransactionType>(initial?.type ?? 'expense')
  const [amount, setAmount] = useState(
    initial ? money(initial.amountCents) : ''
  )
  const [category, setCategory] = useState(() =>
    initial
      ? canonicalId(initial.category) || builtInForKind('expense')[0]?.id || 'Others'
      : builtInForKind('expense')[0]?.id ?? 'Others'
  )
  const [note, setNote] = useState(initial?.note ?? '')
  const [dateValue, setDateValue] = useState(
    isoDate(initial?.occurredOn ?? todayLocal())
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const kind = kindForType(type)

  const options = useMemo<CategoryDefinition[]>(() => {
    const base = categoryOptions(categories, kind)
    // Keep an existing custom/imported category visible instead of silently
    // replacing it with the first built-in option.
    if (category && !base.some((option) => option.id === category)) {
      return [
        ...base,
        {
          id: category,
          displayName: displayName(category),
          kind,
          emoji: emojiFor(category),
          colorHex: colorFor(category),
          sortOrder: 1000
        }
      ]
    }
    return base
  }, [categories, kind, category])

  const typeOptions = useMemo<TypeOption[]>(() => {
    const list: TypeOption[] = [
      { value: 'expense', label: '支出' },
      { value: 'income', label: '收入' }
    ]
    if (initial?.type === 'refund') {
      list.push({ value: 'refund', label: '退款' })
    }
    if (initial?.type === 'transfer') {
      list.push({ value: 'transfer', label: '转账' })
    }
    return list
  }, [initial?.type])

  const changeType = (next: TransactionType) => {
    setType(next)
    const nextKind = kindForType(next)
    const nextOptions = categoryOptions(categories, nextKind)
    // Preserve the current category when it belongs to the next kind;
    // otherwise fall back to the first option (explicit user action only).
    if (!nextOptions.some((option) => option.id === category)) {
      setCategory(nextOptions[0]?.id ?? 'Others')
    }
  }

  const submit = async () => {
    const cents = centsFromInput(amount)
    if (!cents || cents <= 0) {
      setError('请输入有效金额')
      return
    }
    const occurredOn = parseDateInput(dateValue)
    if (!occurredOn) {
      setError('请选择有效日期')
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
        occurredOn
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!onDelete) return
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
        <span className="modal-title">{title}</span>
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
            {typeOptions.map((option) => (
              <button
                key={option.value}
                className={type === option.value ? 'active' : ''}
                onClick={() => changeType(option.value)}
              >
                {option.label}
              </button>
            ))}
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

          {onDelete && (
            <button
              className="danger-wide edit-delete"
              onClick={() => void remove()}
              disabled={busy}
            >
              删除这笔流水
            </button>
          )}

          {error && <div className="alert error">{error}</div>}
        </div>
      </div>
    </div>
  )
}
