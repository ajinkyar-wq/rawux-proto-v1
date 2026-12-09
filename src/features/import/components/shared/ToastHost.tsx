import { Toast } from '../../ui-kit'
import { useCullStore } from '../../store/useCullStore'

/** Renders the app's current toast message, if any. */
export function ToastHost() {
	const message = useCullStore((s) => s.toast)
	const action = useCullStore((s) => s.toastAction)
	const dismiss = useCullStore((s) => s.dismissToast)
	return message ? (
		<Toast
			message={message}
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
