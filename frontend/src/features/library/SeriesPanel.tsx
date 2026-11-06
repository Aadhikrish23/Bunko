import { Plus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { useCreateWork } from '../../lib/api/works';
import type { SeriesSibling } from '../../lib/api/types';
import { BookCover } from './BookCover';

// "Other books from that collection" — the honest version of the
// series-parts request: Open Library's search API has no reliable
// series-linking data (confirmed by hand — searching a known 5-part
// series returns inconsistent, unlinked duplicate entries, not clean
// parts), so this is built on Bunko's own Series grouping instead: once
// two books share a seriesName, each one's page lists the others here.
const MAX_SIBLINGS = 8;

// The catalogue lists one book under several entries; show each title once (the copy already held wins), a few at a time.
function distinctSiblings(siblings: SeriesSibling[], currentTitle: string, seriesName: string): SeriesSibling[] {
  const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/ series$/, '').trim();
  const byTitle = new Map<string, SeriesSibling>();
  for (const sibling of siblings) {
    const key = plain(sibling.title);
    // The book being looked at, and the series' own entry ("Dune series"), are not "more in the series".
    if (key === plain(currentTitle) || key === plain(seriesName)) continue;
    const kept = byTitle.get(key);
    if (!kept || (!kept.inLibrary && sibling.inLibrary)) byTitle.set(key, sibling);
  }
  return [...byTitle.values()]
    .sort((a, b) => Number(b.inLibrary) - Number(a.inLibrary))
    .slice(0, MAX_SIBLINGS);
}

export function SeriesPanel({ seriesName, currentTitle, siblings: allSiblings }: { seriesName: string; currentTitle: string; siblings: SeriesSibling[] }) {
  const navigate = useNavigate();
  const createWork = useCreateWork();
  const siblings = distinctSiblings(allSiblings, currentTitle, seriesName);

  if (siblings.length === 0) return null;

  return (
    <Card className="p-5">
      <h2 className="mb-1 font-display text-lg text-paper-900">More in {seriesName}</h2>
      <p className="mb-4 text-sm text-paper-700">Other books from this collection.</p>
      <div className="flex flex-wrap gap-4">
        {siblings.map((sibling) => (
          <div key={sibling.workId} className="w-28 flex-shrink-0">
            <button
              type="button"
              disabled={!sibling.inLibrary}
              onClick={() => sibling.inLibrary && navigate(`/library/${sibling.workId}`)}
              className="focus-visible:focus-ring w-full disabled:cursor-default"
            >
              <BookCover title={sibling.title} coverImageUrl={sibling.coverImageUrl} workId={sibling.workId} />
            </button>
            <p className="mt-1.5 line-clamp-2 text-xs font-medium text-paper-800">{sibling.title}</p>
            {sibling.inLibrary ? (
              <p className="text-xs text-moss-600">In your library</p>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                className="mt-1 w-full"
                isLoading={createWork.isPending}
                onClick={() => createWork.mutate({ workId: sibling.workId })}
              >
                <Plus className="h-3 w-3" /> Add
              </Button>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}
