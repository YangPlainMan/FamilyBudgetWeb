import type { CategoryRow, TagRow } from '../lib/data'
import type { TransactionInput } from '../lib/budget'
import TransactionForm from './TransactionForm'

interface AddTransactionProps {
  categories: CategoryRow[]
  tags: TagRow[]
  userId: string
  householdId: string
  onSave: (input: TransactionInput) => Promise<void>
  onClose: () => void
}

export default function AddTransaction({
  categories,
  tags,
  userId,
  householdId,
  onSave,
  onClose
}: AddTransactionProps) {
  return (
    <TransactionForm
      title="记一笔"
      categories={categories}
      tags={tags}
      userId={userId}
      householdId={householdId}
      onSave={onSave}
      onClose={onClose}
    />
  )
}
