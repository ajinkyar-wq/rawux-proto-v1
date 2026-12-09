import { useLayoutEffect, useRef } from "react";
import { cropAspect, hasOrient, orientInnerStyle, photoAspect, type CropRect } from "./crop-config";
import { imageOf } from "../duplicates";
import { useEditedThumb } from "./edited-thumbs";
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
    // Re-paint when the canvas is remounted (turning on / off Rotate / Flip).
  }, [edited, hasOrient(crop.o)]);
  const place: React.CSSProperties = {
    width: `${(100 / crop.w) * 100}%`,
    height: `${(100 / crop.h) * 100}%`,
    left: `${(-crop.x / crop.w) * 100}%`,
    top: `${(-crop.y / crop.h) * 100}%`,
  };
  const filter = edited || before ? undefined : look?.filter;
  if (hasOrient(crop.o)) {
    // Rotate 90° / Flip: the oriented photo is placed by the crop, and the
    // photo as shot is turned / flipped inside it.
    return (
      <div ref={boxRef} className={`relative overflow-hidden ${className}`} style={style}>
        <div className="absolute" style={place}>
          <div style={orientInnerStyle(crop.o, photoAspect(imageOf(image ?? 0)))}>
            <img
              src={src}
              alt=""
              draggable={false}
              loading="lazy"
              className="absolute inset-0 h-full w-full max-w-none"
              style={{ filter }}
            />
            {edited && <canvas ref={canvasRef} aria-hidden className="absolute inset-0 h-full w-full max-w-none" />}
          </div>
        </div>
        {!edited && !before && <EditWashes look={look} />}
      </div>
    );
  }
  return (
    <div ref={boxRef} className={`relative overflow-hidden ${className}`} style={style}>
      <img
        src={src}
        alt=""
        draggable={false}
        loading="lazy"
        className="absolute max-w-none"
        style={{ ...place, filter }}
      />
      {!edited && !before && <EditWashes look={look} />}
      {edited && <canvas ref={canvasRef} aria-hidden className="absolute max-w-none" style={place} />}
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
