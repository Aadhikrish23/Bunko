import type { ReactNode } from 'react';
import { Ornament } from './Ornament';

/** A board no shelf has taken yet. The case is furniture: it stands whole, not just where books are. */
export function EmptyBoard({ seed, children }: { seed?: string; children?: ReactNode }) {
  return (
    <div className="bay flex min-w-0 flex-col">
      <div className="bg-shelf-back ornament-space flex h-[164px] items-end justify-center pb-1.5">
        {children ?? (seed && <Ornament seed={seed} />)}
      </div>
      <div className="bg-wood-plank relative z-[1] h-[26px] w-full shadow-plank" />
    </div>
  );
}
