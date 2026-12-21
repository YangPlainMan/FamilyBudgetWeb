import type { CategoryRow, TagRow } from '../lib/data'
import type { TransactionInput, TransactionRecord } from '../lib/budget'
import TransactionForm from './TransactionForm'

interface EditTransactionProps {
  transaction: TransactionRecord
  categories: CategoryRow[]
  tags: TagRow[]
  userId: string
  householdId: string
  onSave: (
    input: TransactionInput,
    options?: { force?: boolean }
  ) => Promise<void>
  onDelete: () => Promise<void>
  onDiscardConflict?: () => Promise<void> | void
  onClose: () => void
}

export default function EditTransaction({
  transaction,
  categories,
  tags,
  userId,
  householdId,
  onSave,
  onDelete,
  onDiscardConflict,
  onClose
}: EditTransactionProps) {
  return (
    <TransactionForm
      title="编辑流水"
      categories={categories}
      tags={tags}
      userId={userId}
      householdId={householdId}
      initial={transaction}
      onSave={onSave}
      onDelete={onDelete}
      onDiscardConflict={onDiscardConflict}
      onClose={onClose}
    />
  )
}
