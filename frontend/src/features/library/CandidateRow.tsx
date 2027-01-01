import type { MetadataCandidate } from '../../lib/api/types';
import { BookCover } from './BookCover';
import { cleanSynopsis } from './synopsis';

// One external search result, shared between AddBookDialog's "Add a book" search and
// the Shelves search box's "not in your library yet" results (T-118) — a book not yet in the
// library, picked from Bunko's metadata providers rather than the reader's own shelves.
export function CandidateRow({
  candidate,
  disabled,
  onSelect,
  inLibrary = false,
}: {
  candidate: MetadataCandidate;
  disabled?: boolean;
  /** Already on the reader's shelves. */
  inLibrary?: boolean;
  onSelect: (candidate: MetadataCandidate) => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onSelect(candidate)}
      className="focus-visible:focus-ring flex w-full items-start gap-3 rounded-lg border border-paper-200 p-3 text-left transition-all hover:border-moss-400 hover:bg-moss-50/50 disabled:opacity-50"
    >
      <div className="w-12 flex-shrink-0 pt-0.5">
        <BookCover title={candidate.title} coverImageUrl={candidate.coverImageUrl} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p className="min-w-0 break-words font-serif text-sm font-bold text-paper-900 leading-tight">{candidate.title}</p>
        </div>
        <p className="mt-0.5 truncate text-xs font-medium text-paper-600">
          {candidate.authors.join(', ') || 'Unknown author'}
          {candidate.firstPublishYear ? ` · ${candidate.firstPublishYear}` : ''}
        </p>
        {inLibrary && <p className="mt-0.5 text-xs font-medium text-moss-700">In your library</p>}
        {candidate.unconfirmed && !inLibrary && (
          <p className="mt-0.5 text-xs text-paper-600">Found online. Please check the details before adding.</p>
        )}

        {/* One quiet line, not coloured chips (R4-08). */}
        {(candidate.originalLanguage || candidate.partsCount || candidate.chaptersCount) && (
          <p className="mt-1 text-xs text-paper-600">
            {[
              candidate.originalLanguage ? `Originally ${candidate.originalLanguage}` : null,
              candidate.partsCount ? `${candidate.partsCount} parts` : null,
              candidate.chaptersCount ? `${candidate.chaptersCount} chapters` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        )}

        {candidate.description && (
          <p className="mt-1.5 line-clamp-2 text-xs text-paper-700 leading-relaxed">{cleanSynopsis(candidate.description)}</p>
        )}
      </div>
    </button>
  );
}
