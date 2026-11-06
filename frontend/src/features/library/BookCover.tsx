import { useEffect, useState } from 'react';
import { getSpineStyle } from '../shelves/spine-style';

interface BookCoverProps {
  title: string;
  coverImageUrl?: string | null;
  className?: string;
  /** With the book's id the stand-in is the very cover its shelf shows (same colour, title and author). */
  workId?: string;
  authors?: string[];
}

const PLACEHOLDER_PALETTE = ['bg-moss-500', 'bg-ember-500', 'bg-paper-700'];

function paletteIndex(title: string): number {
  let sum = 0;
  for (let i = 0; i < title.length; i += 1) sum += title.charCodeAt(i);
  return sum % PLACEHOLDER_PALETTE.length;
}

export function BookCover({ title, coverImageUrl, className = '', workId, authors }: BookCoverProps) {
  // An image that will not load shows the stand-in instead of a broken-picture icon.
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [coverImageUrl]);
  if (coverImageUrl && !failed) {
    return (
      <img
        src={coverImageUrl}
        alt={`Cover of ${title}`}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        // A warm paper tint while the image arrives, rather than a blank grey tile.
        className={`aspect-[2/3] w-full rounded-md bg-paper-200 object-cover shadow-card ${className}`}
      />
    );
  }

  if (workId) {
    // The same stand-in as on the bookcase (shelves/BookSpine): one book, one look.
    return (
      <div
        className={`flex aspect-[2/3] w-full flex-col items-center justify-between overflow-hidden rounded-md p-2 text-center shadow-card ${className}`}
        style={{ backgroundColor: getSpineStyle(workId).color }}
      >
        <span className="line-clamp-5 font-display text-sm font-medium leading-snug tracking-wide text-paper-50/95">{title}</span>
        {authors?.[0] && <span className="line-clamp-1 font-serif text-xs italic text-paper-100/75">{authors[0]}</span>}
      </div>
    );
  }

  return (
    <div
      className={`flex aspect-[2/3] w-full items-center justify-center rounded-md shadow-card ${PLACEHOLDER_PALETTE[paletteIndex(title)]} ${className}`}
    >
      <span className="font-display text-3xl text-paper-50/90">{title.charAt(0).toUpperCase()}</span>
    </div>
  );
}
