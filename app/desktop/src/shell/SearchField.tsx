import type { KeyboardEvent, ReactNode, Ref } from 'react'
import { Search } from 'lucide-react'

/**
 * The search box every list, flyout and dialog uses: the magnifier inside the field
 * (`.search-field` in styles.css). `label` names it for assistive tech and defaults to the
 * placeholder. Escape clears a typed query and stops there; on an empty field it passes on, so the
 * dialog or flyout around it closes.
 * `onKeyDown` sees every key first; `trailing` sits at the field's right end (a shortcut hint).
 */
export function SearchField({
  value,
  onChange,
  placeholder,
  label = placeholder,
  className,
  autoFocus,
  inputRef,
  onKeyDown,
  trailing,
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  label?: string
  className?: string
  autoFocus?: boolean
  inputRef?: Ref<HTMLInputElement>
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void
  trailing?: ReactNode
}) {
  return (
    <label className={className ? `input search-field ${className}` : 'input search-field'}>
      <Search aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        placeholder={placeholder}
        aria-label={label}
        value={value}
        autoFocus={autoFocus}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          onKeyDown?.(event)
          if (event.key !== 'Escape' || value === '') return
          event.preventDefault()
          event.stopPropagation()
          onChange('')
        }}
      />
      {trailing}
    </label>
  )
}
