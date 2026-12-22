import { useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import type { Work } from '../../lib/api/types';
import { useAllWorks, useUpdateDetails } from '../../lib/api/works';
import { errorMessage } from '../../lib/error-message';
import { parseVolume } from './volumes';
import { droppedFromSet } from './combine';

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Books already in the library, made into one work in volumes: tick them once, number them, done. */
export function CombineVolumesDialog({ work, onClose }: { work: Work; onClose: () => void }) {
  const works = useAllWorks();
  const update = useUpdateDetails();
  const [name, setName] = useState(work.volumeSet && work.seriesName ? work.seriesName : parseVolume(work.title).base);
  const [filter, setFilter] = useState('');
  // Only what the reader changed; the rest follows the titles.
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [numbers, setNumbers] = useState<Record<string, string>>({});

  const belongs = (w: Work) => w.id === work.id || (w.volumeSet && same(w.seriesName ?? '', name)) || same(parseVolume(w.title).base, name);
  const isPicked = (w: Work) => picked[w.id] ?? belongs(w);
  const numberOf = (w: Work) => numbers[w.id] ?? String(w.seriesPosition ?? parseVolume(w.title).number ?? '');
  const all = works.data?.items ?? [];
  const query = filter.trim().toLowerCase();
  const shown = all
    .filter((w) => isPicked(w) || (query && w.title.toLowerCase().includes(query)))
    .sort((a, b) => Number(numberOf(a) || 99) - Number(numberOf(b) || 99));
  const chosen = all.filter(isPicked);
  const ready = name.trim() !== '' && chosen.length >= 2 && chosen.every((w) => Number(numberOf(w)) >= 1);

  async function save(event: FormEvent) {
    event.preventDefault();
    for (const w of chosen) {
      await update.mutateAsync({ workId: w.id, details: { seriesName: name.trim(), seriesPosition: Number(numberOf(w)), volumeSet: true } });
    }
    for (const w of droppedFromSet(work, all, isPicked)) {
      await update.mutateAsync({ workId: w.id, details: { volumeSet: false } });
    }
    onClose();
  }

  return (
    <Modal title="Combine into volumes" onClose={onClose}>
      <form onSubmit={(e) => void save(e).catch(() => {})} className="flex flex-col gap-3">
        {update.isError && <ErrorBanner message={errorMessage(update.error, 'Could not combine these books.')} />}
        <p className="text-xs text-paper-600">For one work printed in several books. They stand on your shelf as one; each keeps its own progress, notes and photos.</p>
        <Input label="Name of the whole work" value={name} onChange={(e) => setName(e.target.value)} maxLength={300} />
        <ul className="flex max-h-72 flex-col divide-y divide-paper-200 overflow-y-auto">
          {shown.map((w) => (
            <li key={w.id} className="flex items-center gap-3 py-2">
              <label className="flex min-w-0 flex-1 items-center gap-2 text-sm text-paper-900">
                <input type="checkbox" checked={isPicked(w)} onChange={(e) => setPicked((p) => ({ ...p, [w.id]: e.target.checked }))} />
                <span className="truncate">{w.title}</span>
              </label>
              <label className="flex items-center gap-1 text-xs text-paper-600">
                Vol.
                <input
                  type="number"
                  min={1}
                  max={999}
                  aria-label={`Volume number of ${w.title}`}
                  value={numberOf(w)}
                  onChange={(e) => setNumbers((n) => ({ ...n, [w.id]: e.target.value }))}
                  className="focus-visible:focus-ring w-16 rounded-md border border-paper-300 bg-paper-50 px-2 py-1 text-sm text-paper-900"
                />
              </label>
            </li>
          ))}
        </ul>
        <Input label="Add another book (search your library)" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!ready} isLoading={update.isPending}>
            Combine {chosen.length} books
          </Button>
        </div>
      </form>
    </Modal>
  );
}
