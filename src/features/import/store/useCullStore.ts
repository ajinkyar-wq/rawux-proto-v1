import { create } from 'zustand'
import { buildMockAlbums } from '../data/mockAlbums'
import { SAMPLE_COUNT, setSampleSet } from '@/components/aftershoot/cull-data'
import { setTetherShots, type TetherShot } from '@/components/aftershoot/tether-shots'
import type { Album } from '../types'

// The Home and import screens come from aftershoot-web-prototype, where this store also ran that
// prototype's own album screen. Here the album is the rawux Workspace (routes/index.tsx), so only
// what Home and the import flow read is kept. The name and exports match the original so the
// copied components and useImportStore work unchanged.

export type AppSection = 'cull' | 'edit' | 'retouch'
/** Home, the import copy screen, the import preview screen, or an open album. */
export type AppScreen = 'start' | 'home' | 'copy' | 'preview' | 'album'
export type DesignOption = 1 | 2 | 3

interface CullState {
	albumName: string
	screen: AppScreen
	/** Fixed at 3, the option the web prototype is taking forward. */
	designOption: DesignOption
	albums: Album[]
	toast: string | null
	/** Optional button on the toast (e.g. Undo). */
	toastAction: ToastAction | null
	/** Where the toast sits: the screen's bottom centre, or the loupe canvas's. */
	toastAt: ToastAt
	/** The section the open album was opened on, or last switched to. */
	activeSection: AppSection
	/** The One Click Workflow dialog, and the genre it opens on. */
	oneClick: { isOpen: boolean; genre: string | null }
	/** Names of albums created in this session: they open with nothing culled or edited yet. */
	newAlbumNames: Set<string>
	/** Whether the open album is one created in this session. */
	isAlbumNew: boolean
	/** Goes up each time an album is opened, so the workspace starts over for it. */
	albumSession: number
	/** Albums started from the import flow's Tethered Shooting card. */
	tetheredAlbumNames: Set<string>
	/** Whether the open album is a tethered one (shows the Tethering tool). */
	isAlbumTethered: boolean
	/** The tethered-shoot setup dialog; shown the first time tethering starts in a session. */
	isTetherSetupOpen: boolean
	hasSeenTetherSetup: boolean
	closeTetherSetup: () => void
	/** Each tethered album's captured photos, by album name. */
	tetherShots: Record<string, TetherShot[]>
	/** Tethering panel → Camera → Import: which files a capture brings in. */
	tetherImport: { raw: boolean; jpeg: boolean }
	setTetherImport: (v: Partial<{ raw: boolean; jpeg: boolean }>) => void
	/** Tethering panel → Auto Advance to Next: jump to each new capture. */
	tetherAutoAdvance: boolean
	setTetherAutoAdvance: (v: boolean) => void
	/** The latest capture (index of its first photo); `at` changes every time. */
	lastCapture: { index: number; at: number } | null
	/** Capture (floating button): one photo, or a CR3 + JPG pair with both imports on. */
	captureTether: () => void

	setAlbumName: (name: string) => void
	setActiveSection: (section: AppSection) => void
	openAlbum: (name: string, section: AppSection) => void
	/** Tethered Shooting from the import flow: marks the album tethered and opens it. */
	startTethered: (name: string) => void
	openOneClick: (genre?: string | null) => void
	closeOneClick: () => void
	goHome: () => void
	setScreen: (screen: AppScreen) => void
	/** Puts a new album first, or, when one with this name exists, adds to its photo count. */
	addAlbum: (album: Album) => void
	removeAlbum: (id: string) => void
	showToast: (message: string, action?: ToastAction, at?: ToastAt) => void
	dismissToast: () => void
}

export type ToastAction = { label: string; onClick: () => void }
/** 'canvas': bottom centre of the loupe photo area (e.g. Retouch), where it isn't lost. */
export type ToastAt = 'screen' | 'canvas'

const EMPTY_SHOTS: TetherShot[] = []
const TOAST_DURATION_MS = 2600
/** A toast with a button stays a little longer, so there's time to press it. */
const ACTION_TOAST_DURATION_MS = 5000
let toastTimer: ReturnType<typeof setTimeout> | undefined

export const useCullStore = create<CullState>((set) => ({
	albumName: '',
	screen: 'home',
	designOption: 3,
	albums: buildMockAlbums(),
	toast: null,
	toastAction: null,
	toastAt: 'screen',
	activeSection: 'cull',
	oneClick: { isOpen: false, genre: null },
	newAlbumNames: new Set(),
	isAlbumNew: false,
	albumSession: 0,
	tetheredAlbumNames: new Set(),
	isAlbumTethered: false,
	isTetherSetupOpen: false,
	hasSeenTetherSetup: false,
	closeTetherSetup: () => set({ isTetherSetupOpen: false }),
	tetherShots: {},
	tetherImport: { raw: true, jpeg: true },
	setTetherImport: (v) => set((s) => ({ tetherImport: { ...s.tetherImport, ...v } })),
	tetherAutoAdvance: true,
	setTetherAutoAdvance: (v) => set({ tetherAutoAdvance: v }),
	lastCapture: null,
	captureTether: () =>
		set((s) => {
			if (!s.isAlbumTethered) return {}
			const shots = s.tetherShots[s.albumName] ?? []
			const n = (shots.at(-1)?.n ?? 0) + 1
			const sample = (n - 1) % SAMPLE_COUNT
			const { raw, jpeg } = s.tetherImport
			const exts: TetherShot['ext'][] = raw && jpeg ? ['CR3', 'JPG'] : jpeg ? ['JPG'] : ['CR3']
			const next = [...shots, ...exts.map((ext) => ({ n, sample, ext }))]
			return {
				tetherShots: { ...s.tetherShots, [s.albumName]: next },
				lastCapture: { index: shots.length, at: Date.now() },
			}
		}),

	setAlbumName: (name) => set({ albumName: name }),
	setActiveSection: (section) => set({ activeSection: section }),
	openAlbum: (name, section) => set((s) => {
		setSampleSet(s.albums.find((a) => a.name === name)?.sampleSet ?? 0)
		// A tethered album is always in Edit & Retouch, however it is opened.
		const isAlbumTethered = s.tetheredAlbumNames.has(name)
		return { screen: 'album', albumName: name, activeSection: isAlbumTethered && section === 'cull' ? 'edit' : section, isAlbumNew: s.newAlbumNames.has(name), isAlbumTethered, albumSession: s.albumSession + 1 }
	}),
	startTethered: (name) => {
		const s = useCullStore.getState()
		if (!s.albums.some((a) => a.name === name)) s.addAlbum({ id: `album-${Date.now()}`, name, photoCount: 1, coverUrl: null, action: 'edit' })
		set((st) => ({
			tetheredAlbumNames: new Set([...st.tetheredAlbumNames, name]),
			// First tethered shoot this session: set it up before shooting.
			...(st.hasSeenTetherSetup ? {} : { isTetherSetupOpen: true, hasSeenTetherSetup: true }),
		}))
		useCullStore.getState().openAlbum(name, 'edit')
	},
	openOneClick: (genre = null) => set({ oneClick: { isOpen: true, genre } }),
	closeOneClick: () => set({ oneClick: { isOpen: false, genre: null } }),
	goHome: () => set({ screen: 'home' }),
	setScreen: (screen) => set({ screen }),
	removeAlbum: (id) => set((s) => ({ albums: s.albums.filter((album) => album.id !== id) })),
	addAlbum: (album) =>
		set((s) => {
			// An album with no photos has nothing to show or open, so it never gets a card.
			if (album.photoCount <= 0) return {}
			const existing = s.albums.find((a) => a.name === album.name)
			if (!existing) return { albums: [album, ...s.albums], newAlbumNames: new Set([...s.newAlbumNames, album.name]) }
			return { albums: s.albums.map((a) => (a === existing ? { ...a, photoCount: a.photoCount + album.photoCount, coverUrl: a.coverUrl ?? album.coverUrl, sampleSet: a.sampleSet ?? album.sampleSet } : a)) }
		}),
	dismissToast: () => {
		clearTimeout(toastTimer)
		set({ toast: null, toastAction: null })
	},
	showToast: (message, action, at = 'screen') => {
		set({ toast: message, toastAction: action ?? null, toastAt: at })
		clearTimeout(toastTimer)
		toastTimer = setTimeout(
			() => set({ toast: null, toastAction: null }),
			action ? ACTION_TOAST_DURATION_MS : TOAST_DURATION_MS,
		)
	},
}))

// Photo lookups (photoUrl, photoName, album size) read the open tethered
// album's captures outside React; keep them in step before anything renders.
useCullStore.subscribe((s) =>
	setTetherShots(s.screen === 'album' && s.isAlbumTethered ? (s.tetherShots[s.albumName] ?? EMPTY_SHOTS) : null),
)

