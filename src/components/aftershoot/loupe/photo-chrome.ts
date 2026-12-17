import { createContext, useContext } from "react";

/**
 * A layer that sits exactly over the photo's own box (same crop offset,
 * straightening and Rotate 90° / Flip as the photo), but is NOT clipped to
 * the photo's frame. Controls portalled into it — e.g. a gradient's lines
 * and handles — stay visible when they run past the photo's edge, as in
 * Lightroom. Null until LoupeImage has mounted it.
 */
export const PhotoChromeContext = createContext<HTMLElement | null>(null);

export const usePhotoChrome = () => useContext(PhotoChromeContext);
