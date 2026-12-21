import { userError } from './errors'

export const PAGE_SIZE = 1000

type PageResponse<T> = {
  data: T[] | null
  error: unknown
}

/**
 * Reads every page from a PostgREST query using deterministic range paging.
 * Supabase caps a single response (1000 rows by default); without paging,
 * large annual ranges and full exports are silently truncated.
 */
export const fetchAllPages = async <T>(
  fetchPage: (from: number, to: number) => PromiseLike<PageResponse<T>>,
  pageSize = PAGE_SIZE
): Promise<T[]> => {
  const rows: T[] = []
  const size = Math.max(1, Math.floor(pageSize))
  let from = 0
  while (true) {
    const { data, error } = await fetchPage(from, from + size - 1)
    if (error) throw new Error(userError(error))
    const batch = Array.isArray(data) ? data : []
    rows.push(...batch)
    if (batch.length < size) break
    from += size
  }
  return rows
}
