import { useState } from 'react'
import { EyeIcon, EyeOffIcon } from './Icons'

interface PasswordInputProps {
  value: string
  onChange: (value: string) => void
  ariaLabel: string
  className?: string
  autoComplete?: string
  placeholder?: string
  minLength?: number
  required?: boolean
  disabled?: boolean
}

export default function PasswordInput({
  value,
  onChange,
  ariaLabel,
  className,
  autoComplete,
  placeholder,
  minLength,
  required,
  disabled = false
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false)
  return (
    <span className="password-field">
      <input
        className={className}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={ariaLabel}
        autoComplete={autoComplete}
        placeholder={placeholder}
        minLength={minLength}
        required={required}
        disabled={disabled}
      />
      <button
        type="button"
        className="password-toggle"
        aria-label={visible ? '隐藏明文' : '显示明文'}
        aria-pressed={visible}
        title={visible ? '隐藏明文' : '显示明文'}
        disabled={disabled}
        onClick={() => setVisible((current) => !current)}
      >
        {visible ? <EyeOffIcon size={18} /> : <EyeIcon size={18} />}
      </button>
    </span>
  )
}
