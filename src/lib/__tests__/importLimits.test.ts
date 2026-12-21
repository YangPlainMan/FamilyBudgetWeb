import { describe, expect, it } from 'vitest'
import {
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_TRANSACTIONS,
  validateImportCounts,
  validateImportFileSize
} from '../importLimits'

describe('import limits', () => {
  it('accepts normal files and rejects oversized or too many files', () => {
    expect(() =>
      validateImportFileSize([{ name: 'a.csv', size: 1024 }])
    ).not.toThrow()
    expect(() =>
      validateImportFileSize([
        { name: 'big.json', size: MAX_IMPORT_FILE_BYTES + 1 }
      ])
    ).toThrow('超过')
    expect(() =>
      validateImportFileSize(
        Array.from({ length: 21 }, (_, i) => ({ name: `${i}.csv`, size: 1 }))
      )
    ).toThrow('一次最多导入 20 个文件')
    expect(() =>
      validateImportFileSize(
        Array.from({ length: 4 }, (_, i) => ({
          name: `${i}.csv`,
          size: MAX_IMPORT_FILE_BYTES
        }))
      )
    ).toThrow('合计超过')
  })

  it('rejects archives with too many transactions/plans/periods', () => {
    expect(() =>
      validateImportCounts({ transactions: 1, plans: 1, periods: 1 })
    ).not.toThrow()
    expect(() =>
      validateImportCounts({
        transactions: MAX_IMPORT_TRANSACTIONS + 1,
        plans: 0,
        periods: 0
      })
    ).toThrow('导入流水超过')
    expect(() =>
      validateImportCounts({ transactions: 0, plans: 5001, periods: 0 })
    ).toThrow('导入预算计划超过')
    expect(() =>
      validateImportCounts({ transactions: 0, plans: 0, periods: 5001 })
    ).toThrow('导入预算周期超过')
  })
})
