import { useLayoutEffect, useRef } from "react";
import { cropAspect, orientInnerStyle, photoAspect, type CropRect } from "./crop-config";
import { imageOf } from "../duplicates";
import { useEditedThumb } from "./edited-thumbs";
import { maskKeyFor } from "./mask-store";
import { ThumbRemovedFills } from "./RemovalCanvas";
import { photoUrl } from "../cull-data";
import { EditWashes, type EditLook } from "./edit-preview";

// Shows only the cropped part of a 3:2 photo, filling its box. The box must
// already have the crop's shape (filmstrip / duplicates strip tiles), or use
// FittedCroppedPhoto to fit the crop inside a box of another shape (grid).
export function CroppedPhoto({
  src,
  crop,
  className = "",
  style,
  look,
  image,
  photoId,
  before = false,
  rotation = 0,
  removals = false,
}: {
  src: string;
  crop: CropRect;
  /** Before / After: show the photo as imported (no edit render or look). */
  before?: boolean;
  className?: string;
  style?: React.CSSProperties;
  /** Live edit preview (see edit-preview) — the CSS stand-in until the real render is ready. */
  look?: EditLook | null;
  /** Album image (+ photo id, for its masks): renders the edits for real (WebGL). */
  image?: number;
  photoId?: number | string;
  /**
   * Straightening (degrees): the photo turns about its own centre, as in the
   * loupe. Pass the crop constrained to it (effectiveCropOf) so no empty
   * corners show.
   */
  rotation?: number;
  /** Object Removal: show the photo's removed objects filled in (After only). */
  removals?: boolean;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const editedThumb = useEditedThumb(image, photoId, src, boxRef);
  const edited = before ? null : editedThumb;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Paint the GPU render straight into the canvas (no encode / decode).
  useLayoutEffect(() => {
    const cv = canvasRef.current;
    if (!cv || !edited) return;
    if (cv.width !== edited.width) cv.width = edited.width;
    if (cv.height !== edited.height) cv.height = edited.height;
    cv.getContext("2d")?.drawImage(edited, 0, 0);
    // The canvas stays mounted through Rotate / Flip and Straightening (one
    // layout for all), so only a new render needs a repaint.
  }, [edited]);
  // The whole photo, placed so the box shows the crop and turned by
  // Straightening about its own centre (like the loupe).
  const place: React.CSSProperties = {
    width: `${(100 / crop.w) * 100}%`,
    height: `${(100 / crop.h) * 100}%`,
    left: `${(-crop.x / crop.w) * 100}%`,
    top: `${(-crop.y / crop.h) * 100}%`,
    transform: rotation ? `rotate(${rotation}deg)` : undefined,
  };
  const filter = edited || before ? undefined : look?.filter;
  const pa = photoAspect(imageOf(image ?? 0));
  // Removed objects are drawn by the loupe's 1600px render: reuse its fills.
  const fullSrc = image === undefined ? "" : photoUrl(image, 1600);
  const showRemovals = removals && !before && image !== undefined;
  return (
    <div ref={boxRef} className={`relative overflow-hidden ${className}`} style={style}>
      <div className="absolute" style={place}>
        {/* Rotate 90° / Flip: the photo as shot is turned / flipped inside the oriented box. */}
        <div className="absolute inset-0" style={orientInnerStyle(crop.o, pa)}>
          <img
            src={src}
            alt=""
            draggable={false}
            loading="lazy"
            className="absolute inset-0 h-full w-full max-w-none"
            style={{ filter }}
          />
          {edited && <canvas ref={canvasRef} aria-hidden className="absolute inset-0 h-full w-full max-w-none" />}
          {showRemovals && (
            <ThumbRemovedFills photo={maskKeyFor(fullSrc, photoId ?? image!)} src={fullSrc} aspect={pa} />
          )}
        </div>
      </div>
      {!edited && !before && <EditWashes look={look} />}
    </div>
  );
}

// The cropped photo fitted (contain) and centred inside a 3:2 box: a portrait
// crop shows as a narrow frame with space either side, a wide crop with space
// above and below. The box itself never changes size.
export function FittedCroppedPhoto({
  src,
  crop,
  className = "",
  frameClassName = "",
  image,
  photoId,
  look,
  before,
}: {
  src: string;
  crop: CropRect;
  look?: EditLook | null;
  before?: boolean;
  photoId?: number | string;
  /** The outer 3:2 box. */
  className?: string;
  /** The fitted photo frame (rounding etc.). */
  frameClassName?: string;
  /** Album image id, for the photo's native aspect. */
  image: number;
}) {
  const a = cropAspect(crop, image);
  const BOX = 3 / 2;
  const size =
    a >= BOX
      ? { width: "100%", height: `${(BOX / a) * 100}%` }
      : { width: `${(a / BOX) * 100}%`, height: "100%" };
  return (
    <div className={`flex aspect-[3/2] w-full items-center justify-center ${className}`}>
      <CroppedPhoto
        src={src}
        crop={crop}
        className={frameClassName}
        style={size}
        look={look}
        image={image}
        photoId={photoId}
        before={before}
      />
    </div>
  );
}
