import { useState } from 'react'
import type { ComponentProps } from 'react'
import { displayRate } from '../lib/rate'

type Props = Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'onFocus' | 'onBlur'> & {
  value: string
  onValueChange: (value: string) => void
}

export function RateInput({ value, onValueChange, ...props }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      {...props}
      inputMode="decimal"
      value={draft ?? displayRate(value)}
      onFocus={() => setDraft(displayRate(value))}
      onChange={(event) => {
        setDraft(event.target.value)
        onValueChange(event.target.value)
      }}
      onBlur={() => setDraft(null)}
    />
  )
}
