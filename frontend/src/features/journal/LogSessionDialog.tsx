import { useMemo, useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { Modal } from '../../components/ui/Modal';
import { useCreateCopy, useCreateEdition } from '../../lib/api/editions';
import { useEditSession } from '../../lib/api/journal';
import { useLogSession } from '../../lib/api/sessions';
import type { JournalEntry } from '../../lib/api/types';
import { useAllWorks } from '../../lib/api/works';
import { errorMessage } from '../../lib/error-message';
import { chooseEndedAt, toDateKey } from './log-session-date';

const field = 'focus-visible:focus-ring w-full rounded-md border border-paper-300 bg-paper-50 px-3 py-2 text-sm text-paper-900';
const label = 'flex flex-col gap-1.5 text-sm font-medium text-paper-800';

function today(): string {
  return toDateKey(new Date());
}

/** Strips a "p. " prefix so an existing endPosition/startPosition round-trips back into the page inputs. */
function pageNumber(position: string | null): string {
  if (!position) return '';
  const match = /^p\.\s*(\d+)$/.exec(position);
  return match?.[1] ?? '';
}

/**
 * Logs reading that already happened (SRS §6.3, manual override always available): which book,
 * when, how long, and the pages, so time and pages count without running a timer. A book with
 * no copy yet gets a paper copy, since that's the reading being logged.
 *
 * Passing `session` switches to editing that already-logged entry (T-113) instead of creating a
 * new one — the book and copy are fixed, so only the session's own fields are shown.
 */
export function LogSessionDialog({
  workId,
  session,
  onSaved,
  onClose,
}: {
  workId?: string;
  session?: JournalEntry;
  /** Told what was saved, so the page can confirm it without another popup. */
  onSaved?: (message: string) => void;
  onClose: () => void;
}) {
  const isEditing = Boolean(session);
  const works = useAllWorks();
  const logSession = useLogSession();
  const editSession = useEditSession();
  const createEdition = useCreateEdition();
  const createCopy = useCreateCopy();
  const [bookId, setBookId] = useState(session?.book.workId ?? workId ?? '');
  const [date, setDate] = useState(session ? toDateKey(new Date(session.startTime)) : today());
  const [minutes, setMinutes] = useState(
    session ? String(Math.max(1, Math.round((session.durationSeconds ?? 0) / 60))) : '30',
  );
  // A session logged from a free-running reading session (as opposed to this dialog) can carry
  // a free-text position like "Chapter 5" that doesn't fit the "p. N" shape this form edits —
  // initialFromPage/initialToPage track what the page inputs started at, so leaving them
  // untouched sends no change for that field instead of silently blanking a label this form
  // can't represent.
  const initialFromPage = session ? pageNumber(session.startPosition) : '';
  const initialToPage = session ? pageNumber(session.endPosition) : '';
  const [fromPage, setFromPage] = useState(initialFromPage);
  const [toPage, setToPage] = useState(initialToPage);
  const [reflection, setReflection] = useState(session?.reflection ?? '');
  const [error, setError] = useState<string | null>(null);

  const books = useMemo(() => {
    const items = works.data?.items ?? [];
    const rank = (s: string) => (s === 'READING' ? 0 : s === 'WANT_TO_READ' ? 1 : 2);
    return [...items].sort((a, b) => rank(a.status) - rank(b.status) || a.title.localeCompare(b.title));
  }, [works.data]);
  const chosen = books.find((b) => b.id === bookId);
  const busy = logSession.isPending || editSession.isPending || createEdition.isPending || createCopy.isPending;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const mins = Number(minutes);
    if (!isEditing && !chosen) return setError('Choose the book you read.');
    if (!Number.isInteger(mins) || mins < 1 || mins > 720) return setError('Minutes should be a whole number between 1 and 720.');
    if (fromPage && toPage && Number(toPage) < Number(fromPage)) return setError('The last page should come after the first one.');
    try {
      if (isEditing && session) {
        const endedAt = chooseEndedAt(date, mins, new Date());
        await editSession.mutateAsync({
          sessionId: session.id,
          endedAt: endedAt.toISOString(),
          minutes: mins,
          startPosition: fromPage === initialFromPage ? undefined : fromPage ? `p. ${fromPage}` : null,
          endPosition: toPage === initialToPage ? undefined : toPage ? `p. ${toPage}` : null,
          reflection: reflection.trim() || null,
        });
        const pages = fromPage && toPage ? `, pages ${fromPage}–${toPage}` : toPage ? `, up to page ${toPage}` : '';
        onSaved?.(`Updated ${mins} min of ${session.book.title}${pages}.`);
        onClose();
        return;
      }
      if (!chosen) return;
      const existing =
        chosen.editions.find((e) => e.format === 'PHYSICAL' && e.copyId) ?? chosen.editions.find((e) => e.copyId);
      let copyId = existing?.copyId ?? null;
      if (!copyId) {
        const edition = await createEdition.mutateAsync({ workId: chosen.id, format: 'PHYSICAL' });
        copyId = (await createCopy.mutateAsync({ editionId: edition.id })).id;
      }
      const endedAt = chooseEndedAt(date, mins, new Date());
      await logSession.mutateAsync({
        copyId,
        endedAt: endedAt.toISOString(),
        minutes: mins,
        startPosition: fromPage ? `p. ${fromPage}` : null,
        endPosition: toPage ? `p. ${toPage}` : null,
        reflection: reflection.trim() || null,
      });
      const pages = fromPage && toPage ? `, pages ${fromPage}–${toPage}` : toPage ? `, up to page ${toPage}` : '';
      onSaved?.(`Logged ${mins} min of ${chosen.title}${pages}.`);
      onClose();
    } catch (err) {
      setError(errorMessage(err, isEditing ? 'Could not update that session.' : 'Could not log that session.'));
    }
  }

  return (
    <Modal title={isEditing ? 'Edit session' : 'Log reading'} onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {error && <ErrorBanner message={error} />}
        {isEditing ? (
          <p className={label}>
            Book
            <span className="font-normal text-paper-700">{session?.book.title}</span>
          </p>
        ) : (
          <label className={label}>
            Book
            <select value={bookId} onChange={(e) => setBookId(e.target.value)} className={field} required>
              <option value="" disabled>
                {works.isLoading ? 'Loading your books…' : 'Choose a book'}
              </option>
              {books.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                  {b.authors[0] ? ` — ${b.authors[0]}` : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="flex flex-wrap gap-2" role="group" aria-label="Quick lengths">
          {['15', '30', '45', '60'].map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setMinutes(value)}
              aria-pressed={minutes === value}
              className={`focus-visible:focus-ring rounded-full border px-3 py-1.5 text-sm ${
                minutes === value ? 'border-moss-600 bg-moss-100 text-moss-800' : 'border-paper-300 text-paper-700'
              }`}
            >
              {value} min
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className={label}>
            Day
            <input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} className={field} required />
          </label>
          <label className={label}>
            Minutes
            <input type="number" inputMode="numeric" min={1} max={720} value={minutes} onChange={(e) => setMinutes(e.target.value)} className={field} required />
          </label>
          <label className={label}>
            From page <span className="sr-only">(optional)</span>
            <input type="number" inputMode="numeric" min={0} value={fromPage} onChange={(e) => setFromPage(e.target.value)} placeholder="Optional" className={field} />
          </label>
          <label className={label}>
            To page <span className="sr-only">(optional)</span>
            <input type="number" inputMode="numeric" min={0} value={toPage} onChange={(e) => setToPage(e.target.value)} placeholder="Optional" className={field} />
          </label>
        </div>
        <p className="-mt-2 text-xs text-paper-600">With both pages, they count toward your pages read.</p>
        <label className={label}>
          What did you make of it? <span className="font-normal text-paper-600">(optional)</span>
          <textarea value={reflection} onChange={(e) => setReflection(e.target.value)} rows={3} maxLength={5_000} className={field} />
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" isLoading={busy}>
            {isEditing ? 'Save changes' : 'Log reading'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
