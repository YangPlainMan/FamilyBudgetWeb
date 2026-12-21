export type UpdateCheckStatus =
  'idle' | 'checking' | 'applying' | 'latest' | 'available' | 'error'

export interface UpdateCheckState {
  status: UpdateCheckStatus
  message: string | null
}
