/** Guard rails that keep giant imports from freezing the browser tab. */
export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024
export const MAX_IMPORT_TOTAL_BYTES = 30 * 1024 * 1024
export const MAX_IMPORT_FILES = 20
export const MAX_IMPORT_TRANSACTIONS = 20_000
export const MAX_IMPORT_PLANS = 5_000
export const MAX_IMPORT_PERIODS = 5_000

const formatMegabytes = (bytes: number) =>
  `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`

export const validateImportFileSize = (
  files: readonly { name?: string; size: number }[]
) => {
  if (files.length > MAX_IMPORT_FILES) {
    throw new Error(`一次最多导入 ${MAX_IMPORT_FILES} 个文件，请分批导入`)
  }
  let total = 0
  for (const file of files) {
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      throw new Error(
        `文件${file.name ? `「${file.name}」` : ''}超过 ${formatMegabytes(
          MAX_IMPORT_FILE_BYTES
        )} 上限，请拆分后重试`
      )
    }
    total += file.size
  }
  if (total > MAX_IMPORT_TOTAL_BYTES) {
    throw new Error(
      `本次导入文件合计超过 ${formatMegabytes(
        MAX_IMPORT_TOTAL_BYTES
      )} 上限，请拆分后分批导入`
    )
  }
}

export const validateImportCounts = (counts: {
  transactions: number
  plans: number
  periods: number
}) => {
  if (counts.transactions > MAX_IMPORT_TRANSACTIONS) {
    throw new Error(
      `导入流水超过 ${MAX_IMPORT_TRANSACTIONS} 条上限，请拆分文件后重试`
    )
  }
  if (counts.plans > MAX_IMPORT_PLANS) {
    throw new Error(`导入预算计划超过 ${MAX_IMPORT_PLANS} 条上限，请拆分后重试`)
  }
  if (counts.periods > MAX_IMPORT_PERIODS) {
    throw new Error(
      `导入预算周期超过 ${MAX_IMPORT_PERIODS} 条上限，请拆分后重试`
    )
  }
}
