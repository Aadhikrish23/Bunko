import type { ReactNode } from 'react';
import { Ornament } from './Ornament';

/** A rack no shelf has taken yet, waiting to be named. */
export function EmptyRack({ boards, children }: { boards: number; children: ReactNode }) {
  return (
    <div className="bookcase bg-wood-frame flex min-w-0 flex-col">
      <div className="h-[30px]" />
      {Array.from({ length: boards }, (_, index) => (
        <div key={index}>
          <div className="bg-shelf-back ornament-space flex h-[164px] items-center justify-center pb-1.5">
            {index === 0 ? children : <Ornament seed={`new-${index}`} />}
          </div>
          <div className="bg-wood-plank relative z-[1] h-[26px] w-full shadow-plank" />
        </div>
      ))}
    </div>
  );
}
