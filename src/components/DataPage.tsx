import { useDialogA11y } from '../lib/useDialogA11y'
import { useRef, useState } from 'react'
import {
  exportArchive,
  importArchive,
  type ArchiveJson,
  type Household,
  type ImportResult
} from '../lib/data'
import { archiveFromCSVFiles, transactionsToExternalCsv } from '../lib/csv'
import { DownloadIcon, UploadIcon } from './Icons'
import { userError } from '../lib/errors'
import {
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_FILES,
  MAX_IMPORT_TOTAL_BYTES,
  validateImportFileSize
} from '../lib/importLimits'

interface DataPageProps {
  household: Household
  userId: string
  onClose: () => void
  onImported: () => Promise<void>
}

const timestamp = () => {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
    now.getHours()
  )}${pad(now.getMinutes())}${pad(now.getSeconds())}`
}

const tagImportSummary = (result: ImportResult): string => {
  const parts: string[] = []
  if (result.tagsCreated > 0) parts.push(`新建 ${result.tagsCreated} 个`)
  if (result.tagsResolved > 0) parts.push(`匹配 ${result.tagsResolved} 个`)
  if (result.tagsSkipped > 0)
    parts.push(`跳过 ${result.tagsSkipped} 个未知/无效标签`)
  return parts.length > 0 ? ` 标签：${parts.join('，')}。` : ''
}

export default function DataPage({
  household,
  userId,
  onClose,
  onImported
}: DataPageProps) {
  const dialogRef = useDialogA11y(onClose)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const csvInputRef = useRef<HTMLInputElement | null>(null)
  const [busy, setBusy] = useState<
    'json-export' | 'csv-export' | 'json-import' | 'csv-import' | null
  >(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const exportJson = async () => {
    setBusy('json-export')
    setError(null)
    setMessage(null)
    try {
      const archive = await exportArchive(household.id)
      const text = JSON.stringify(archive, null, 2)
      const blob = new Blob([text], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `familybudget-backup-${timestamp()}.json`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
      setMessage('JSON 备份已开始下载。')
    } catch (err) {
      setError(userError(err))
    } finally {
      setBusy(null)
    }
  }

  const exportCsv = async () => {
    setBusy('csv-export')
    setError(null)
    setMessage(null)
    try {
      const archive = await exportArchive(household.id)
      if (archive.transactions.length === 0) {
        setMessage('当前没有流水可导出。')
        return
      }
      const text = transactionsToExternalCsv(archive.transactions)
      const blob = new Blob([text], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `familybudget-transactions-${timestamp()}.csv`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
      setMessage(`已导出 ${archive.transactions.length} 条流水（CSV）。`)
    } catch (err) {
      setError(userError(err))
    } finally {
      setBusy(null)
    }
  }

  const importCSV = async (files: File[]) => {
    if (files.length === 0) return
    setBusy('csv-import')
    setError(null)
    setMessage(null)
    try {
      validateImportFileSize(files)
      const documents = await Promise.all(
        files.map(async (file) => ({
          name: file.name,
          text: await file.text()
        }))
      )
      const archive = await archiveFromCSVFiles(documents)
      const result = await importArchive(household.id, userId, archive)
      await onImported()
      setMessage(
        `CSV 导入完成：${result.transactions} 条流水，${result.plans} 条预算计划，${result.periods} 个预算周期。` +
          (result.fallbacks > 0
            ? `其中 ${result.fallbacks} 条无法识别分类，已归入「其他/其他收入」。`
            : '') +
          tagImportSummary(result)
      )
    } catch (err) {
      setError(userError(err))
    } finally {
      setBusy(null)
      if (csvInputRef.current) csvInputRef.current.value = ''
    }
  }

  const importJson = async (file: File) => {
    setBusy('json-import')
    setError(null)
    setMessage(null)
    try {
      validateImportFileSize([file])
      const text = await file.text()
      const archive = JSON.parse(text) as ArchiveJson
      const result = await importArchive(household.id, userId, archive)
      await onImported()
      setMessage(
        `导入完成：${result.transactions} 条流水，${result.plans} 条预算计划，${result.periods} 个预算周期。` +
          (result.fallbacks > 0
            ? `其中 ${result.fallbacks} 条无法识别分类，已归入「其他/其他收入」。`
            : '') +
          tagImportSummary(result)
      )
    } catch (err) {
      setError(userError(err))
    } finally {
      setBusy(null)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <div
      className="modal-page"
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="导入 / 导出数据"
    >
      <div className="modal-header">
        <span className="modal-title">导入 / 导出数据</span>
        <button className="text-button accent" onClick={onClose}>
          关闭
        </button>
      </div>

      <div className="modal-body">
        <section className="panel">
          <h2 className="section-title">完整备份</h2>
          <button
            className="wide-button"
            onClick={() => void exportJson()}
            disabled={busy !== null}
          >
            <DownloadIcon />
            {busy === 'json-export' ? '正在导出…' : '导出 JSON 备份（推荐）'}
          </button>
          <button
            className="wide-button"
            onClick={() => inputRef.current?.click()}
            disabled={busy !== null}
          >
            <UploadIcon />
            {busy === 'json-import' ? '正在导入…' : '导入 iOS JSON 备份'}
          </button>
          <input
            ref={inputRef}
            type="file"
            accept=".json,application/json"
            disabled={busy !== null}
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) void importJson(file)
            }}
          />
          <p className="muted small">
            JSON 与 iOS App 的备份结构一致，包含流水、预算计划和预算周期快照；
            有标签时还包含标签定义和流水标签名。旧备份没有标签也可正常导入。
            导入是合并模式，不会删除云端已有数据；建议导入前先导出一份。
            单个文件最多 {Math.round(MAX_IMPORT_FILE_BYTES / 1024 / 1024)} MB，
            超过上限请拆分后导入；未知标签仅所有者/管理员可自动创建，
            普通成员会跳过并提示数量。
          </p>
        </section>

        <section className="panel">
          <h2 className="section-title">导出 CSV</h2>
          <button
            className="wide-button"
            onClick={() => void exportCsv()}
            disabled={busy !== null}
          >
            <DownloadIcon />
            {busy === 'csv-export' ? '正在导出…' : '导出流水 CSV（通用格式）'}
          </button>
          <p className="muted small">
            导出当前家庭全部流水，表头为 Date / Income Or Expenditure / Amount /
            Type / Remarks； 有标签时增加可选的 Tags 列（分号分隔标签名），
            与外部账单导入格式一致；UTF-8 BOM 保证 Excel 打开中文不乱码。 支出 /
            收入为正数；退款输出为 Expenditure 负数； 转账输出为
            Transfer，不计入支出或收入。
          </p>
        </section>

        <section className="panel">
          <h2 className="section-title">导入 CSV</h2>
          <button
            className="wide-button"
            onClick={() => csvInputRef.current?.click()}
            disabled={busy !== null}
          >
            <UploadIcon />
            {busy === 'csv-import'
              ? '正在导入…'
              : '导入 CSV（外部账单 / 本 App 备份）'}
          </button>
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            multiple
            disabled={busy !== null}
            hidden
            onChange={(event) => {
              const files = Array.from(event.target.files ?? [])
              if (files.length > 0) void importCSV(files)
            }}
          />
          <p className="muted small">
            外部账单表头：Date / Income Or Expenditure / Amount / Type /
            Remarks； 可包含可选的 Tags 列（分号分隔标签名）。 本 App
            备份支持流水、预算计划、预算周期、账户四类 CSV，可一次多选。
            导入是合并模式，外部账单会按文件内容生成稳定 ID 去重； 单个文件最多{' '}
            {Math.round(MAX_IMPORT_FILE_BYTES / 1024 / 1024)} MB， 一次最多{' '}
            {MAX_IMPORT_FILES} 个文件、合计不超过{' '}
            {Math.round(MAX_IMPORT_TOTAL_BYTES / 1024 / 1024)} MB；
            未知标签仅所有者/管理员可自动创建，普通成员会跳过并提示数量。
          </p>
        </section>

        {busy && (
          <div className="alert" role="status">
            正在处理文件，请稍候…
          </div>
        )}
        {message && (
          <div className="alert success" role="status">
            {message}
          </div>
        )}
        {error && (
          <div className="alert error" role="alert">
            {error}
          </div>
        )}

        <section className="panel">
          <h2 className="section-title">云端</h2>
          <p className="muted small">
            数据保存在 Supabase。当前家庭：{household.name}
          </p>
          <p className="muted small">用户 ID：{userId}</p>
        </section>
      </div>
    </div>
  )
}
