import { layer, radius, shadow, spacing, surface, type as typeColor } from '../../tokens'
import { textStyle } from '../../tokens/typography'

export interface ToastProps {
	message: string
	/** Optional button after the message (e.g. Undo). */
	action?: { label: string; onClick: () => void }
	/** Centre it over this area instead of the screen (viewport px): its centre x and bottom edge. */
	anchor?: { x: number; bottom: number }
}

/** Short status message pinned to the bottom centre of the screen. It clears itself, so it has no close button. Always light, so it stands apart from the dark app, like a tooltip. */
export function Toast({ message, action, anchor }: ToastProps) {
	return (
		<div
			role="status"
			style={{
				position: 'fixed',
				left: anchor ? anchor.x : '50%',
				bottom: anchor ? `calc(${window.innerHeight - anchor.bottom}px + ${spacing[24]})` : spacing[24],
				transform: 'translateX(-50%)',
				maxWidth: 520,
				display: 'flex',
				alignItems: 'center',
				gap: spacing[8],
				padding: `${spacing[8]} ${spacing[16]}`,
				background: surface.inverse,
				borderRadius: radius.lg,
				boxShadow: shadow.elevated,
				color: typeColor.inverse,
				// Above Modal (100), Menu (110) and the Finder dialog (115).
				zIndex: layer.toast,
				...textStyle('body-13'),
			}}
		>
			<span>{message}</span>
			{action && (
				<button
					type="button"
					onClick={action.onClick}
					style={{
						background: 'none',
						border: 'none',
						padding: 0,
						cursor: 'pointer',
						color: 'inherit',
						fontWeight: 600,
						textDecoration: 'underline',
						...textStyle('body-13'),
					}}
				>
					{action.label}
				</button>
			)}
		</div>
	)
}
