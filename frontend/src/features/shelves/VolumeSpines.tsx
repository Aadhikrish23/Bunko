import type { Work } from '../../lib/api/types';
import { getSpineStyle } from './spine-style';

// The other volumes of a set stand beside the first, as they would on a real shelf.
const MOST = 6;
const each = (viewMode: 'cover' | 'spine') => (viewMode === 'cover' ? 15 : 24);

/** The extra room a set of `count` volumes takes on a board. */
export const setWidth = (count: number, viewMode: 'cover' | 'spine') => Math.min(Math.max(count - 1, 0), MOST) * each(viewMode);

export function VolumeSpines({ volumes, height, left, viewMode }: { volumes: Work[]; height: number; left: number; viewMode: 'cover' | 'spine' }) {
  const width = each(viewMode);
  return volumes.slice(1, MOST + 1).map((volume, i) => (
    <span
      key={volume.id}
      aria-hidden="true"
      className="absolute bottom-0 flex flex-col items-center justify-between overflow-hidden rounded-[2px] border-x border-black/35 py-1.5 text-[9px] font-bold text-amber-100 shadow-[1px_0_3px_rgba(0,0,0,0.45)]"
      style={{ left: left + i * width, width: width - 1, height: height - 3, backgroundColor: getSpineStyle(volume.id).color }}
    >
      {volume.spineImageUrl && <img src={volume.spineImageUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />}
      {/* The raised bands a bound set has. */}
      <span className="relative h-1.5 w-full border-y border-amber-200/50" />
      <span className="relative rounded-sm bg-black/45 px-[3px] leading-3">{volume.seriesPosition}</span>
    </span>
  ));
}
