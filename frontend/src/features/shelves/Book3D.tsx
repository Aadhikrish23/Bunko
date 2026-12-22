import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';

export interface Book3DProps {
  width: number;
  height: number;
  depth: number;
  /** rotateY in degrees: 0 is front on, 90 is spine on. */
  angle: number;
  /** Tips the top of the book toward the reader, in degrees. */
  tip?: number;
  title: string;
  author?: string | null;
  color: string;
  front?: string | null;
  spine?: string | null;
  back?: string | null;
  backText?: string | null;
  /** Extra marks on the generated spine and on the front cover. */
  spineHead?: ReactNode;
  spineFoot?: ReactNode;
  badge?: ReactNode;
  onSpineRatio?: (ratio: number) => void;
}

/** A photo that fails to load counts as no photo, so the face is drawn instead. */
function useImage(url: string | null | undefined) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [url]);
  return { src: url && !failed ? url : null, onError: () => setFailed(true) };
}

const FACE = 'absolute overflow-hidden [backface-visibility:hidden]';
const PHOTO = 'h-full w-full object-cover';
// Pages seen edge on: fine cream and shadow lines.
const PAGES_SIDE = 'repeating-linear-gradient(to right, #f4ecdc 0 1px, #d9cdb4 1px 2px)';
const PAGES_TOP = 'repeating-linear-gradient(to bottom, #f4ecdc 0 1px, #d9cdb4 1px 2px)';

/** The book as a box of five faces. Presentational: the caller owns clicks, focus and the slot it stands in. */
export function Book3D({
  width,
  height,
  depth,
  angle,
  tip = 0,
  title,
  author,
  color,
  front,
  spine,
  back,
  backText,
  spineHead,
  spineFoot,
  badge,
  onSpineRatio,
}: Book3DProps) {
  const frontImage = useImage(front);
  const spineImage = useImage(spine);
  const backImage = useImage(back);
  const half = depth / 2;
  const side: CSSProperties = { width: depth, height, left: (width - depth) / 2, top: 0 };

  return (
    <div className="pointer-events-none" style={{ width, height, perspective: 1200 }}>
      <div
        className="relative h-full w-full [transform-style:preserve-3d] motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-out"
        style={{ transform: `rotateX(${-tip}deg) rotateY(${angle}deg)` }}
      >
        <div className={`${FACE} inset-0 rounded-r-[3px]`} style={{ transform: `translateZ(${half}px)`, backgroundColor: color }}>
          {frontImage.src ? (
            <img src={frontImage.src} onError={frontImage.onError} alt={`Cover of ${title}`} loading="lazy" className={PHOTO} />
          ) : (
            <div className="m-[5%] flex h-[90%] flex-col items-center justify-between border border-cream/25 p-[6%] text-center">
              <span className="line-clamp-4 font-display font-medium leading-snug text-cream/95" style={{ fontSize: width * 0.11 }}>
                {title}
              </span>
              {author && (
                <span className="line-clamp-2 font-serif italic text-cream-dim/75" style={{ fontSize: width * 0.095 }}>
                  {author}
                </span>
              )}
            </div>
          )}
          {/* The hinge crease beside the spine. */}
          <span className="absolute inset-y-0 left-0 w-[9%] bg-gradient-to-r from-black/35 via-white/15 to-transparent" />
          {badge}
        </div>

        <div className={`${FACE} inset-0 rounded-l-[3px]`} style={{ transform: `rotateY(180deg) translateZ(${half}px)`, backgroundColor: color }}>
          {backImage.src ? (
            <img src={backImage.src} onError={backImage.onError} alt={`Back of ${title}`} loading="lazy" className={PHOTO} />
          ) : (
            <div className="flex h-full flex-col gap-[4%] p-[9%] text-cream/90" style={{ fontSize: width * 0.08 }}>
              <span className="font-display font-medium">{title}</span>
              {backText && <span className="line-clamp-[9] leading-snug text-cream-dim/75">{backText.slice(0, 200)}</span>}
            </div>
          )}
        </div>

        <div className={FACE} style={{ ...side, transform: `rotateY(-90deg) translateZ(${width / 2}px)`, backgroundColor: color }}>
          {spineImage.src ? (
            <img
              src={spineImage.src}
              onError={spineImage.onError}
              onLoad={(e) => onSpineRatio?.(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
              alt={`Spine of ${title}`}
              loading="lazy"
              className="h-full w-full object-fill"
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-between py-[5%]">
              <div className="flex w-full flex-col items-center border-y border-amber-300/40 bg-black/25 py-0.5">{spineHead}</div>
              <span
                className="min-h-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap py-1 text-center font-serif font-bold text-amber-50 [writing-mode:vertical-rl]"
                style={{ fontSize: Math.min(height * 0.07, depth * 0.45) }}
              >
                {title}
              </span>
              <div className="flex w-full flex-col items-center border-y border-amber-300/40 bg-black/25 py-0.5">{spineFoot}</div>
            </div>
          )}
          {/* The round of the spine. */}
          <span className="absolute inset-0 bg-gradient-to-r from-black/30 via-white/10 to-black/30" />
        </div>

        <div className={FACE} style={{ ...side, transform: `rotateY(90deg) translateZ(${width / 2}px)`, background: PAGES_SIDE }} />
        <div
          className={FACE}
          style={{ width, height: depth, left: 0, top: (height - depth) / 2, transform: `rotateX(90deg) translateZ(${height / 2}px)`, background: PAGES_TOP }}
        />
      </div>
    </div>
  );
}
