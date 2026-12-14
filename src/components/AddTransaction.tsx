import type { CategoryRow } from '../lib/data'
import type { TransactionInput } from '../lib/budget'
import TransactionForm from './TransactionForm'

interface AddTransactionProps {
  categories: CategoryRow[]
  onSave: (input: TransactionInput) => Promise<void>
  onClose: () => void
}

export default function AddTransaction({
  categories,
  onSave,
  onClose
}: AddTransactionProps) {
  return (
    <TransactionForm
      title="记一笔"
      categories={categories}
      onSave={onSave}
      onClose={onClose}
    />
  )
}
