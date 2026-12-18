import { useCallback, useRef, useState } from 'react'
import type React from 'react'

// Mirrors the DS labs `SliderValueDisplay` (design-system-labs-v2/src/SliderValueDisplay.tsx):
// a slider's value as text; `editable` turns it into a number field on click
// (Enter / blur commits, clamped to min–max; Esc cancels). `boxed` is the DS's
// 44px filled box.

export type SliderValueDisplayVariant = 'default' | 'boxed'

export interface SliderValueDisplayProps {
	value: number
	valueFormat?: (val: number) => React.ReactNode
	onValueChange?: (val: number) => void
	editable?: boolean
	min?: number
	max?: number
	disabled?: boolean
	variant?: SliderValueDisplayVariant
}

const BASE: React.CSSProperties = {
	fontFamily: 'Geist, var(--ui-font-family)',
	display: 'flex',
	height: '100%',
	alignItems: 'center',
	justifyContent: 'flex-end',
	boxSizing: 'border-box',
	fontSize: '12px',
	fontWeight: 500,
	lineHeight: '16px',
	transition: 'all 150ms',
}

export function SliderValueDisplay({
	value,
	valueFormat,
	onValueChange,
	editable = false,
	min,
	max,
	disabled = false,
	variant = 'default',
}: SliderValueDisplayProps) {
	const [isEditing, setIsEditing] = useState(false)
	const inputRef = useRef<HTMLInputElement>(null)

	const handleClick = useCallback(() => {
		if (!editable || disabled) return
		setIsEditing(true)
		setTimeout(() => inputRef.current?.select(), 0)
	}, [editable, disabled])

	const handleCommit = useCallback(
		(inputValue: string) => {
			const parsed = Number(inputValue)
			if (inputValue.trim() !== '' && !isNaN(parsed)) {
				onValueChange?.(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, parsed)))
			}
			setIsEditing(false)
		},
		[min, max, onValueChange],
	)

	const containerStyle: React.CSSProperties =
		variant === 'boxed'
			? {
					...BASE,
					width: '44px',
					borderRadius: '2px',
					padding: '0 4px',
					background: 'var(--ui-surface-2)',
					color: 'var(--ui-type-1)',
					opacity: disabled ? 0.5 : 1,
					cursor: editable && !disabled ? 'default' : undefined,
					justifyContent: 'center',
					textAlign: 'center',
				}
			: {
					...BASE,
					width: '100%',
					borderBottom: '1px solid transparent',
					padding: '4px',
					color: 'var(--ui-type-3)',
					opacity: disabled ? 0.5 : 1,
					cursor: editable && !disabled ? 'default' : undefined,
				}

	if (isEditing) {
		return (
			<input
				ref={inputRef}
				type="number"
				defaultValue={String(value)}
				min={min}
				max={max}
				style={{
					...containerStyle,
					background: variant === 'boxed' ? containerStyle.background : 'transparent',
					border: 'none',
					outline: 'none',
					textAlign: variant === 'boxed' ? 'center' : 'right',
					MozAppearance: 'textfield',
					WebkitAppearance: 'none',
				}}
				onBlur={(e) => handleCommit(e.currentTarget.value)}
				onKeyDown={(e) => {
					if (e.key === 'Enter') handleCommit(e.currentTarget.value)
					else if (e.key === 'Escape') setIsEditing(false)
					e.stopPropagation()
				}}
				autoFocus
			/>
		)
	}

	return (
		<div style={containerStyle} onClick={handleClick}>
			{valueFormat ? valueFormat(value) : value}
		</div>
	)
}
