import type { TransactionRecord } from '../budget'
import type { LocalDate } from '../date'
import type { TagRow } from '../tags'

let sequence = 0

export const makeTag = (
  input: Partial<TagRow> & { id: string; name: string }
): TagRow => ({
  household_id: 'h1',
  emoji: '🏷️',
  color: '#D9D9CC',
  sort_order: 0,
  archived_at: null,
  ...input
})

export const makeTransaction = (
  input: Pick<
    TransactionRecord,
    'type' | 'amountCents' | 'category' | 'occurredOn'
  > &
    Partial<
      Pick<
        TransactionRecord,
        'note' | 'occurredAt' | 'createdAt' | 'id' | 'categoryId' | 'tags'
      >
    >
): TransactionRecord => {
  sequence += 1
  const occurredAt =
    input.occurredAt ??
    `${input.occurredOn.year}-${String(input.occurredOn.month).padStart(
      2,
      '0'
    )}-${String(input.occurredOn.day).padStart(2, '0')}T08:00:00Z`
  return {
    id: input.id ?? `tx-${sequence}`,
    occurredAt,
    occurredOn: input.occurredOn,
    type: input.type,
    amountCents: input.amountCents,
    category: input.category,
    categoryId: input.categoryId,
    note: input.note ?? '',
    account: 'Default',
    currency: 'CNY',
    source: 'test',
    createdAt: input.createdAt ?? occurredAt,
    tags: input.tags ?? []
  }
}

export const date = (year: number, month: number, day: number): LocalDate => ({
  year,
  month,
  day
})

