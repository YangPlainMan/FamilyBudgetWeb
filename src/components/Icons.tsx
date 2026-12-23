import type { ReactNode } from 'react'

interface IconProps {
  size?: number
  className?: string
}

const base = (size: number) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  focusable: false
})

const Svg = ({
  size = 20,
  className,
  children
}: IconProps & { children: ReactNode }) => (
  <svg {...base(size)} className={className}>
    {children}
  </svg>
)

export const PlusIcon = (props: IconProps) => (
  <Svg size={props.size ?? 24} className={props.className}>
    <path d="M12 5.5v13M5.5 12h13" />
  </Svg>
)

export const CloseIcon = (props: IconProps) => (
  <Svg size={props.size ?? 22} className={props.className}>
    <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
  </Svg>
)

export const ChevronLeft = (props: IconProps) => (
  <Svg className={props.className}>
    <path d="M14.5 18l-6-6 6-6" />
  </Svg>
)

export const ChevronRight = (props: IconProps) => (
  <Svg className={props.className}>
    <path d="M9.5 18l6-6-6-6" />
  </Svg>
)

export const SettingsIcon = (props: IconProps) => (
  <Svg className={props.className}>
    <circle cx="12" cy="12" r="3.2" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 .6 1.7 1.7 0 0 0-.4 1.1V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.6 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-.6-1 1.7 1.7 0 0 0-1.1-.4H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 8.6a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-.6 1.7 1.7 0 0 0 .4-1.1V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15.4 4.6a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.2.4.6.7 1 .9.3.1.7.2 1.1.2H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51.9z" />
  </Svg>
)

export const DownloadIcon = (props: IconProps) => (
  <Svg className={props.className}>
    <path d="M12 4v10.5M8 11l4 4 4-4M5 19.5h14" />
  </Svg>
)

export const UploadIcon = (props: IconProps) => (
  <Svg className={props.className}>
    <path d="M12 20V9.5M8 13l4-4 4 4M5 4.5h14" />
  </Svg>
)

export const UserIcon = (props: IconProps) => (
  <Svg className={props.className}>
    <circle cx="12" cy="8.5" r="3.8" />
    <path d="M4.5 20c.5-4 3.6-6.4 7.5-6.4s7 2.4 7.5 6.4" />
  </Svg>
)

export const RefreshIcon = (props: IconProps) => (
  <Svg size={props.size ?? 20} className={props.className}>
    <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />
  </Svg>
)

export const TrashIcon = (props: IconProps) => (
  <Svg size={props.size ?? 16} className={props.className}>
    <path d="M3.5 6.5h17M8.5 6.5V4.2h7v2.3M6.5 6.5l1 14h9l1-14M10 10.5v6M14 10.5v6" />
  </Svg>
)

/* ---------- account & settings icons (warm rounded line) ---------- */

export const FamilyIcon = (props: IconProps) => (
  <Svg size={props.size ?? 19} className={props.className}>
    <circle cx="9" cy="8.5" r="3" />
    <path d="M3.5 19c.4-3.4 2.6-5.3 5.5-5.3s5.1 1.9 5.5 5.3" />
    <path d="M15.4 6.1a2.9 2.9 0 0 1 0 5.5" />
    <path d="M17.3 14.3c1.8.6 3 2.3 3.2 4.7" />
  </Svg>
)

export const WalletIcon = (props: IconProps) => (
  <Svg size={props.size ?? 19} className={props.className}>
    <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h11A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5v-8Z" />
    <path d="M4 9h16" />
    <path d="M14.8 12.6H20v3.2h-5.2a1.6 1.6 0 0 1 0-3.2Z" />
  </Svg>
)

export const CategoryIcon = (props: IconProps) => (
  <Svg size={props.size ?? 19} className={props.className}>
    <rect x="4" y="4" width="6.5" height="6.5" rx="2" />
    <rect x="13.5" y="4" width="6.5" height="6.5" rx="2" />
    <rect x="4" y="13.5" width="6.5" height="6.5" rx="2" />
    <circle cx="16.75" cy="16.75" r="3.25" />
  </Svg>
)

export const TagIcon = (props: IconProps) => (
  <Svg size={props.size ?? 19} className={props.className}>
    <path d="M12.6 4H19a1 1 0 0 1 1 1v6.4a1.5 1.5 0 0 1-.44 1.06l-7.1 7.1a1.5 1.5 0 0 1-2.12 0l-6.4-6.4a1.5 1.5 0 0 1 0-2.12l7.1-7.1A1.5 1.5 0 0 1 12.6 4Z" />
    <circle cx="16" cy="8" r="1.3" fill="currentColor" stroke="none" />
  </Svg>
)

export const RecurringIcon = (props: IconProps) => (
  <Svg size={props.size ?? 19} className={props.className}>
    <path d="M5 12a7 7 0 0 1 11.7-5.2L19 9" />
    <path d="M19 4.5V9h-4.5" />
    <path d="M19 12a7 7 0 0 1-11.7 5.2L5 15" />
    <path d="M5 19.5V15h4.5" />
  </Svg>
)

export const ActivityIcon = (props: IconProps) => (
  <Svg size={props.size ?? 19} className={props.className}>
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="12" cy="12" r="4.5" />
    <circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
  </Svg>
)

export const BellIcon = (props: IconProps) => (
  <Svg size={props.size ?? 19} className={props.className}>
    <path d="M6.5 16.5h11l-1.5-1.8V11a4.7 4.7 0 0 0-9.4 0v3.7l-1 1.8Z" />
    <path d="M10 20a2.2 2.2 0 0 0 4 0" />
    <path d="M12 4v1.5" />
  </Svg>
)

export const DataIcon = (props: IconProps) => (
  <Svg size={props.size ?? 19} className={props.className}>
    <ellipse cx="12" cy="6.5" rx="7" ry="3" />
    <path d="M5 6.5v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5" />
    <path d="M5 11.5v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5" />
  </Svg>
)

export const UpdateIcon = (props: IconProps) => (
  <Svg size={props.size ?? 19} className={props.className}>
    <path d="M7.5 18.5h9a4 4 0 0 0 .7-7.94A5.5 5.5 0 0 0 6.6 9.2 4.8 4.8 0 0 0 7.5 18.5Z" />
    <path d="M12 11.5v5M9.8 14.3 12 16.5l2.2-2.2" />
  </Svg>
)

export const ForceRefreshIcon = (props: IconProps) => (
  <Svg size={props.size ?? 19} className={props.className}>
    <path d="M5.5 12a6.5 6.5 0 1 1 1.9 4.6" />
    <path d="M5 7.5V12h4.5" />
    <path d="M12 8.8l.8 1.9 1.9.8-1.9.8-.8 1.9-.8-1.9-1.9-.8 1.9-.8.8-1.9Z" />
  </Svg>
)

export const LogoutIcon = (props: IconProps) => (
  <Svg size={props.size ?? 19} className={props.className}>
    <path d="M10 4.5H6.5A1.5 1.5 0 0 0 5 6v12a1.5 1.5 0 0 0 1.5 1.5H10" />
    <path d="M14.5 8.5 18 12l-3.5 3.5" />
    <path d="M9 12h9" />
  </Svg>
)

export const AlertIcon = (props: IconProps) => (
  <Svg size={props.size ?? 16} className={props.className}>
    <path d="M12 4.2 20.2 18a1.2 1.2 0 0 1-1 1.8H4.8a1.2 1.2 0 0 1-1-1.8L12 4.2Z" />
    <path d="M12 9.2v4.2" />
    <circle cx="12" cy="16.2" r="0.9" fill="currentColor" stroke="none" />
  </Svg>
)

export const LockIcon = (props: IconProps) => (
  <Svg size={props.size ?? 19} className={props.className}>
    <rect x="5" y="10.5" width="14" height="10" rx="2.5" />
    <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
    <circle cx="12" cy="15.5" r="1.2" fill="currentColor" stroke="none" />
  </Svg>
)

export const MailIcon = (props: IconProps) => (
  <Svg size={props.size ?? 19} className={props.className}>
    <rect x="3.5" y="5.5" width="17" height="13" rx="3" />
    <path d="M4.8 8 12 13.2 19.2 8" />
  </Svg>
)

export const EyeIcon = (props: IconProps) => (
  <Svg size={props.size ?? 18} className={props.className}>
    <path d="M2.8 12s3.4-6 9.2-6 9.2 6 9.2 6-3.4 6-9.2 6-9.2-6-9.2-6Z" />
    <circle cx="12" cy="12" r="2.8" />
  </Svg>
)

export const EyeOffIcon = (props: IconProps) => (
  <Svg size={props.size ?? 18} className={props.className}>
    <path d="M3.2 3.2 20.8 20.8" />
    <path d="M10.5 6.7A9.4 9.4 0 0 1 12 6.5c5.7 0 9.2 5.5 9.2 5.5a16 16 0 0 1-2.9 3.4M6.5 8A15.6 15.6 0 0 0 2.8 12s3.5 5.5 9.2 5.5c1.2 0 2.3-.2 3.3-.6" />
    <path d="M10 10a2.8 2.8 0 0 0 3.9 3.9" />
  </Svg>
)
