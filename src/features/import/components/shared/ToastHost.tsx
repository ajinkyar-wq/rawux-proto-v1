import { Toast } from '../../ui-kit'
import { useCullStore } from '../../store/useCullStore'

/** Renders the app's current toast message, if any. */
export function ToastHost() {
	const message = useCullStore((s) => s.toast)
	const action = useCullStore((s) => s.toastAction)
	const dismiss = useCullStore((s) => s.dismissToast)
	const at = useCullStore((s) => s.toastAt)
	// 'canvas': over the loupe's photo area (marked data-toast-anchor), if it's on screen.
	const area = at === 'canvas' && message ? document.querySelector('[data-toast-anchor]')?.getBoundingClientRect() : undefined
	return message ? (
		<Toast
			message={message}
			anchor={area ? { x: area.left + area.width / 2, bottom: area.bottom } : undefined}
			action={
				action
					? {
							label: action.label,
							onClick: () => {
								dismiss()
								action.onClick()
							},
						}
					: undefined
			}
		/>
	) : null
}
