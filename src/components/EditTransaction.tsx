import type { CategoryRow } from '../lib/data'
import type { TransactionInput, TransactionRecord } from '../lib/budget'
import TransactionForm from './TransactionForm'

interface EditTransactionProps {
  transaction: TransactionRecord
  categories: CategoryRow[]
  onSave: (input: TransactionInput) => Promise<void>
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
  return (
    <TransactionForm
      title="编辑流水"
      categories={categories}
      initial={transaction}
      onSave={onSave}
      onDelete={onDelete}
      onClose={onClose}
    />
  )
}
