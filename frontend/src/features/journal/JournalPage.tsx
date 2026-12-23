import { Highlighter, NotebookPen, Pencil, Plus, Quote, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { PageSpinner } from '../../components/ui/Spinner';
import { Toast } from '../../components/ui/Toast';
import { useDeleteSession, useJournal } from '../../lib/api/journal';
import type { JournalEntry } from '../../lib/api/types';
import { errorMessage } from '../../lib/error-message';
import { Book3D } from '../shelves/Book3D';
import { shelfBook } from '../shelves/rack-layout';
import { getSpineStyle } from '../shelves/spine-style';
import { dayHeading, groupByDay, type JournalBook } from './journal-days';
import { LogSessionDialog } from './LogSessionDialog';

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatDuration(seconds: number | null): string {
  if (!seconds) return 'Under a minute';
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return 'Under a minute';
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60 ? `${minutes % 60} min` : ''}`.trim() : `${minutes} min`;
}

const formatTime = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

const FORMAT = { PHYSICAL: 'Paper', EPUB: 'EPUB', PDF: 'PDF' } as const;

const ICON_BUTTON = 'focus-visible:focus-ring h-8 w-8 rounded-md p-2 text-paper-500 hover:bg-paper-200';

function Session({ entry, onEdit, onDelete }: { entry: JournalEntry; onEdit: () => void; onDelete: () => void }) {
  return (
    <li className="relative pl-5">
      {/* The dot and line that tie a day's sittings together. */}
      <span aria-hidden="true" className="absolute left-0 top-2.5 h-2 w-2 rounded-full bg-moss-600" />
      <span aria-hidden="true" className="absolute -bottom-3 left-[3.5px] top-5 w-px bg-paper-300" />

      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 text-sm leading-7 text-paper-800">
          <span className="font-medium text-paper-900">{formatDuration(entry.durationSeconds)}</span>
          <span className="text-paper-600">
            {' '}
            at {formatTime(entry.startTime)} · {FORMAT[entry.book.format]}
            {entry.startLabel && entry.endLabel && entry.startLabel !== entry.endLabel
              ? ` · ${entry.startLabel} → ${entry.endLabel}`
              : entry.endLabel
                ? ` · stopped at ${entry.endLabel}`
                : ''}
          </span>
        </p>
        <div className="flex shrink-0 gap-1">
          <button type="button" onClick={onEdit} aria-label={`Edit this session of ${entry.book.title}`} title="Edit this session" className={`${ICON_BUTTON} hover:text-moss-700`}>
            <Pencil className="h-4 w-4" aria-hidden="true" />
          </button>
          <button type="button" onClick={onDelete} aria-label={`Delete this session of ${entry.book.title}`} title="Delete this session" className={`${ICON_BUTTON} hover:text-ember-600`}>
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {entry.reflection && <p className="mt-1 font-display text-base italic text-paper-700">“{entry.reflection}”</p>}

      {entry.annotations.map((annotation) => (
        <figure key={annotation.id} className="mt-3 border-l-2 border-ember-500 pl-4">
          <blockquote className="font-display text-lg leading-relaxed text-paper-900">&quot;{annotation.text}&quot;</blockquote>
          <figcaption className="mt-1 flex items-start gap-1.5 text-xs text-paper-600">
            {annotation.kind === 'QUOTE' ? <Quote aria-hidden="true" className="h-3.5 w-3.5 shrink-0" /> : <Highlighter aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />}
            <span className="min-w-0 break-words">{annotation.note || (annotation.kind === 'QUOTE' ? 'Saved quote' : 'Highlight')}</span>
          </figcaption>
        </figure>
      ))}

      {entry.notes.map((note) => (
        // A slip of paper tucked into the book: the same cream in both themes.
        <p key={note.id} className="mt-3 max-w-prose -rotate-[0.4deg] break-words rounded-sm bg-cream-dim px-4 py-3 text-sm text-[#26221D] shadow-card">
          {note.body}
        </p>
      ))}
    </li>
  );
}

function BookOfTheDay({
  book,
  onEdit,
  onDelete,
}: {
  book: JournalBook<JournalEntry>;
  onEdit: (entry: JournalEntry) => void;
  onDelete: (entry: JournalEntry) => void;
}) {
  const { title, coverImageUrl, workId } = book.sessions[0]!.book;
  const size = shelfBook({ id: workId, pageCount: null }, 'cover');
  return (
    <article className="flex gap-4 rounded-2xl border border-paper-200 bg-paper-100 p-4 shadow-card sm:gap-6 sm:p-5">
      <Link
        to={`/library/${workId}`}
        aria-hidden="true"
        tabIndex={-1}
        className="hidden shrink-0 self-start transition-transform motion-safe:hover:-translate-y-1 sm:block"
      >
        <Book3D
          width={size.width}
          height={size.height}
          depth={size.depth}
          angle={size.angle}
          title={title}
          color={getSpineStyle(workId).color}
          front={coverImageUrl}
        />
      </Link>
      <div className="min-w-0 flex-1">
        <Link to={`/library/${workId}`} className="focus-visible:focus-ring rounded font-display text-xl text-paper-900 hover:text-moss-700">
          {title}
        </Link>
        {book.sessions.length > 1 && (
          <p className="text-xs text-paper-600">
            {book.sessions.length} sittings, {formatDuration(book.seconds)}
          </p>
        )}
        <ol className="mt-3 flex flex-col gap-4 [&>li:last-child>span:nth-child(2)]:hidden">
          {book.sessions.map((entry) => (
            <Session key={entry.id} entry={entry} onEdit={() => onEdit(entry)} onDelete={() => onDelete(entry)} />
          ))}
        </ol>
      </div>
    </article>
  );
}

export function JournalPage() {
  const journal = useJournal();
  const [logging, setLogging] = useState(false);
  const deleteSession = useDeleteSession();
  const [deleting, setDeleting] = useState<JournalEntry | null>(null);
  const [editing, setEditing] = useState<JournalEntry | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl text-paper-900">Journal</h1>
          <p className="mt-1 text-sm text-paper-600">What you read, day by day.</p>
        </div>
        <Button size="sm" onClick={() => setLogging(true)}>
          <Plus className="h-4 w-4" /> Log reading
        </Button>
      </div>
      {logging && <LogSessionDialog onSaved={setSaved} onClose={() => setLogging(false)} />}
      {editing && <LogSessionDialog session={editing} onSaved={setSaved} onClose={() => setEditing(null)} />}
      {saved && <Toast message={saved} onDismiss={() => setSaved(null)} />}
      {deleteSession.isError && <ErrorBanner message={errorMessage(deleteSession.error, 'Could not delete that session.')} />}
      {deleting && (
        <ConfirmDialog
          title="Delete this session?"
          message={`${formatDuration(deleting.durationSeconds)} of ${deleting.book.title} on ${formatDate(deleting.startTime)} will be removed from your journal and statistics. Highlights and notes from it stay.`}
          confirmLabel="Delete"
          isConfirming={deleteSession.isPending}
          onConfirm={() => deleteSession.mutate(deleting.id, { onSettled: () => setDeleting(null) })}
          onClose={() => setDeleting(null)}
        />
      )}

      {journal.isLoading && <PageSpinner />}
      {journal.isError && <ErrorBanner message={errorMessage(journal.error, 'Could not load your journal.')} />}

      {journal.data && journal.data.items.length === 0 && (
        <EmptyState
          icon={NotebookPen}
          title="Your journal is empty"
          description="It fills itself as you read in Bunko or time a session with a paper book. Read something already? Log it."
          action={
            <Button size="sm" variant="secondary" onClick={() => setLogging(true)}>
              <Plus className="h-4 w-4" /> Log reading
            </Button>
          }
        />
      )}

      {journal.data &&
        groupByDay(journal.data.items).map((day) => (
          <section key={day.date.getTime()} className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between gap-3 border-b border-paper-300 pb-1.5">
              <h2 className="font-display text-lg text-paper-900">{dayHeading(day.date)}</h2>
              <p className="shrink-0 text-xs text-paper-600">{formatDuration(day.seconds)} read</p>
            </div>
            {day.books.map((book) => (
              <BookOfTheDay key={book.workId} book={book} onEdit={setEditing} onDelete={setDeleting} />
            ))}
          </section>
        ))}
    </div>
  );
}
