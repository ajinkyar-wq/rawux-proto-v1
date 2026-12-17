import type { Album } from '../types'
import { sampleSetCover } from '@/components/aftershoot/cull-data'

// Bundled albums, each built from one sample photo set (see cull-data.ts).
const ALBUM_SHAPES: Array<Pick<Album, 'name' | 'photoCount' | 'action' | 'sampleSet' | 'genre'>> = [
	{ name: 'Hong Kong & New Zealand', photoCount: 140, action: 'cull', sampleSet: 1, genre: 'Other' },
	{ name: 'Sample Album', photoCount: 232, action: 'cull', sampleSet: 0, genre: 'Weddings' },
]

/** Albums in newest-first order, so the array index doubles as the "Date Created" sort. */
export function buildMockAlbums(): Album[] {
	return ALBUM_SHAPES.map((shape, i) => ({
		...shape,
		id: `album-${i}`,
		coverUrl: shape.photoCount > 0 ? sampleSetCover(shape.sampleSet ?? 0) : null,
	}))
}
