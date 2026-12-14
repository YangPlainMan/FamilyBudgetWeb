import type { CategoryRow, TagRow } from '../lib/data'
import type { TransactionInput, TransactionRecord } from '../lib/budget'
import TransactionForm from './TransactionForm'

interface EditTransactionProps {
  transaction: TransactionRecord
  categories: CategoryRow[]
  tags: TagRow[]
  userId: string
  householdId: string
  onSave: (input: TransactionInput) => Promise<void>
  onDelete: () => Promise<void>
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
      onClose={onClose}
    />
  )
}
