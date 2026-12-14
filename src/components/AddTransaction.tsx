import type { CategoryRow } from '../lib/data'
import type { TransactionInput } from '../lib/budget'
import TransactionForm from './TransactionForm'

interface AddTransactionProps {
  categories: CategoryRow[]
  userId: string
  householdId: string
  onSave: (input: TransactionInput) => Promise<void>
  onClose: () => void
}

export default function AddTransaction({
  categories,
  userId,
  householdId,
  onSave,
  onClose
}: AddTransactionProps) {
  return (
    <TransactionForm
      title="记一笔"
      categories={categories}
      userId={userId}
      householdId={householdId}
      onSave={onSave}
      onClose={onClose}
    />
  )
}
