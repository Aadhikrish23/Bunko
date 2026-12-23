import { useLayoutEffect, useState, type ReactNode } from 'react';
import { spreadAt, turnDirection } from './page-turn';

interface Props {
  index: number;
  count: number;
  perView: 1 | 2;
  hasCover: boolean;
  width: number;
  height: number;
  /** No animation: Paginated mode, or the reader asked for less motion. */
  instant: boolean;
  renderPage: (i: number) => ReactNode;
}

/** The most the pile of pages beside each side of the book can show, in pixels. */
const EDGE_PX = 14;

/**
 * An open book that builds only the pages in view and the two sides of the leaf being turned,
 * however long the book is.
 */
export function PageTurner({ index, count, perView, hasCover, width, height, instant, renderPage }: Props) {
  const [turn, setTurn] = useState<{ from: number; to: number }>({ from: index, to: index });
  // Before paint, so the new pages never flash up ahead of the leaf that uncovers them.
  useLayoutEffect(() => {
    setTurn((t) => (t.to === index ? t : { from: t.to, to: index }));
  }, [index]);
  const direction = instant ? null : turnDirection(turn.from, turn.to, perView);
  const settle = () => setTurn((t) => ({ from: t.to, to: t.to }));

  const now = spreadAt(index, perView, count, hasCover);
  const old = direction ? spreadAt(turn.from, perView, count, hasCover) : now;
  const page = (i: number | null) => (i === null || i < 0 || i >= count ? null : renderPage(i));
  const forward = direction === 'forward';

  // While a leaf is in the air, the side it left shows the new page and the side it has yet to reach the old.
  const left = direction ? (forward ? old.left : now.left) : now.left;
  const right = direction ? (forward ? now.right : old.right) : now.right;

  let leaf: { front: number | null; back: number | null } | null = null;
  if (direction && perView === 2) leaf = forward ? { front: old.right, back: now.left } : { front: old.left, back: now.right };
  else if (direction) leaf = { front: forward ? old.right : now.right, back: null };

  const read = count > 1 ? index / (count - 1) : 0;
  const bookWidth = width * perView;

  return (
    <div className="relative" style={{ width: bookWidth, height }}>
      {perView === 2 && (
        <>
          <div aria-hidden="true" className="page-stack" style={{ right: '100%', width: Math.round(read * EDGE_PX) }} />
          <div aria-hidden="true" className="page-stack" style={{ left: '100%', width: Math.round((1 - read) * EDGE_PX) }} />
        </>
      )}
      <div className="book-spread relative h-full w-full shadow-[0_25px_60px_rgba(0,0,0,0.35)]">
        {perView === 2 && (
          <div className="absolute inset-y-0 left-0 overflow-hidden" style={{ width }} data-side="left">
            {page(left)}
          </div>
        )}
        <div className="absolute inset-y-0 right-0 overflow-hidden" style={{ width }} data-side="right">
          {page(perView === 1 && direction === 'back' ? old.right : right)}
        </div>
        {leaf && (
          <div
            key={`${turn.from}-${turn.to}`}
            aria-hidden="true"
            className={`turning-leaf turning-leaf-${perView === 2 ? 'spread' : 'single'}-${direction}`}
            style={{ width, left: perView === 2 && forward ? width : 0 }}
            onAnimationEnd={(e) => e.target === e.currentTarget && settle()}
          >
            <div className="turning-face">{page(leaf.front)}</div>
            {perView === 2 && <div className="turning-face turning-face-back">{page(leaf.back)}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
