import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { api } from '../../lib/api/client';
import { errorMessage } from '../../lib/error-message';

interface GoodreadsReport {
  total: number;
  newBooks: number;
  alreadyInLibrary: number;
  added?: number;
  failed?: number;
  shelves?: string[];
}

interface KindleReport {
  highlights: number;
  books: { title: string; highlights: number; inLibrary: boolean }[];
  notesAdded?: number;
  booksAdded?: number;
}

interface UndoReport {
  booksRemoved: number;
  notesRemoved: number;
}

/** Takes back the latest import (books, ratings, notes and shelves it added); kept for a day on the server. */
function UndoImport({ onUndone }: { onUndone: () => void }) {
  const queryClient = useQueryClient();
  const [removed, setRemoved] = useState<UndoReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const undo = useMutation({
    mutationFn: () => api.post<UndoReport>('/imports/undo'),
    onSuccess: (r) => {
      setRemoved(r);
      onUndone();
      for (const key of ['works', 'notes', 'shelves', 'review', 'imports']) queryClient.invalidateQueries({ queryKey: [key] });
    },
    onError: (err) => setError(errorMessage(err, 'Could not undo that import.')),
  });
  if (removed) {
    return (
      <p className="text-sm text-paper-800" role="status">
        Undone: {removed.booksRemoved ? `${removed.booksRemoved} ${removed.booksRemoved === 1 ? 'book' : 'books'} removed` : ''}
        {removed.booksRemoved && removed.notesRemoved ? ' and ' : ''}
        {removed.notesRemoved ? `${removed.notesRemoved} ${removed.notesRemoved === 1 ? 'note' : 'notes'} removed` : ''}
        {!removed.booksRemoved && !removed.notesRemoved ? 'nothing was left to remove' : ''}.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      {error && <ErrorBanner message={error} />}
      <div>
        <Button variant="ghost" size="sm" isLoading={undo.isPending} onClick={() => undo.mutate()}>
          Undo this import
        </Button>
      </div>
    </div>
  );
}

/** An import from earlier (kept a day on the server) can still be taken back after a reload. */
function EarlierImport({ kind, hidden, onUndone }: { kind: 'goodreads' | 'kindle'; hidden: boolean; onUndone: () => void }) {
  const last = useQuery({ queryKey: ['imports', 'last'], queryFn: () => api.get<{ last: { kind: string; at: number } | null }>('/imports/last') });
  // Once offered, it stays (to show "Undone: ...") even after the server record is gone.
  const [offered, setOffered] = useState(false);
  const available = last.data?.last?.kind === kind;
  useEffect(() => {
    if (available) setOffered(true);
  }, [available]);
  if (hidden || !(available || offered)) return null;
  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm text-paper-700">Your last {kind === 'goodreads' ? 'Goodreads' : 'Kindle'} import can still be undone.</p>
      <UndoImport onUndone={onUndone} />
    </div>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Reads a file in the browser; the server only ever gets its text. */
function useFileText(onText: (text: string) => void) {
  const input = useRef<HTMLInputElement>(null);
  return {
    input,
    open: () => input.current?.click(),
    onChange: async (file: File | undefined) => {
      if (!file) return;
      onText(await file.text());
      if (input.current) input.current.value = '';
    },
  };
}

function GoodreadsImport() {
  const queryClient = useQueryClient();
  const [csv, setCsv] = useState<string | null>(null);
  const [report, setReport] = useState<GoodreadsReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: ({ text, commit }: { text: string; commit: boolean }) => api.post<GoodreadsReport>('/imports/goodreads', { csv: text, commit }),
    onSuccess: (r, v) => {
      setReport(r);
      if (v.commit) {
        setCsv(null);
        queryClient.invalidateQueries({ queryKey: ['works'] });
      }
    },
    onError: (err) => setError(errorMessage(err, 'Could not read that file.')),
  });
  const file = useFileText((text) => {
    setError(null);
    setReport(null);
    setCsv(text);
    run.mutate({ text, commit: false });
  });
  const done = report?.added !== undefined;

  return (
    <div className="flex flex-col gap-2">
      <div>
        <h3 className="font-medium text-paper-900">Goodreads</h3>
        <p className="text-sm text-paper-600">
          On Goodreads, open My Books, then Import and export, then Export Library. Choose the downloaded .csv here.
        </p>
      </div>
      {error && <ErrorBanner message={error} />}
      {report && (
        <p className="text-sm text-paper-800" role="status">
          {done
            ? `Added ${plural(report.added ?? 0, 'book')}${report.failed ? `; ${report.failed} could not be added` : ''}.`
            : report.newBooks === 0
              ? `All ${plural(report.total, 'book')} are already in your library.`
              : `${plural(report.newBooks, 'new book')} to add${report.alreadyInLibrary ? `, ${report.alreadyInLibrary} already in your library` : ''}. Ratings, reviews and finish dates come along${report.shelves?.length ? `, and ${plural(report.shelves.length, 'shelf', 'shelves')} of your own` : ''}.`}
        </p>
      )}
      {done && (report?.added ?? 0) > 0 && <UndoImport onUndone={() => undefined} />}
      <EarlierImport kind="goodreads" hidden={Boolean(report)} onUndone={() => undefined} />
      <div className="flex gap-2">
        <input ref={file.input} type="file" accept=".csv,text/csv" className="sr-only" aria-label="Goodreads export file" onChange={(e) => void file.onChange(e.target.files?.[0])} />
        <Button variant="secondary" size="sm" onClick={file.open} isLoading={run.isPending && !csv}>
          Choose file
        </Button>
        {csv && report && !done && report.newBooks > 0 && (
          <Button size="sm" isLoading={run.isPending} onClick={() => run.mutate({ text: csv, commit: true })}>
            Import {plural(report.newBooks, 'book')}
          </Button>
        )}
      </div>
    </div>
  );
}

function KindleImport() {
  const queryClient = useQueryClient();
  const [text, setText] = useState<string | null>(null);
  const [report, setReport] = useState<KindleReport | null>(null);
  const [addMissing, setAddMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: ({ clippings, commit }: { clippings: string; commit: boolean }) =>
      api.post<KindleReport>('/imports/kindle', { clippings, commit, addMissingBooks: addMissing }),
    onSuccess: (r, v) => {
      setReport(r);
      if (v.commit) {
        setText(null);
        queryClient.invalidateQueries({ queryKey: ['works'] });
        queryClient.invalidateQueries({ queryKey: ['notes'] });
      }
    },
    onError: (err) => setError(errorMessage(err, 'Could not read that file.')),
  });
  const file = useFileText((content) => {
    setError(null);
    setReport(null);
    setText(content);
    run.mutate({ clippings: content, commit: false });
  });
  const done = report?.notesAdded !== undefined;
  const matched = report?.books.filter((b) => b.inLibrary) ?? [];
  const missing = report?.books.filter((b) => !b.inLibrary) ?? [];
  const toAdd = matched.reduce((n, b) => n + b.highlights, 0) + (addMissing ? missing.reduce((n, b) => n + b.highlights, 0) : 0);

  return (
    <div className="flex flex-col gap-2">
      <div>
        <h3 className="font-medium text-paper-900">Kindle highlights</h3>
        <p className="text-sm text-paper-600">
          Connect your Kindle by USB and choose <span className="whitespace-nowrap">documents / My Clippings.txt</span>. Highlights become notes on the matching book.
        </p>
      </div>
      {error && <ErrorBanner message={error} />}
      {report && !done && (
        <div className="text-sm text-paper-800" role="status">
          <p>
            {plural(report.highlights, 'highlight')} in {plural(report.books.length, 'book')}; {matched.length} already in your library.
          </p>
          {missing.length > 0 && (
            <label className="mt-1 flex items-center gap-2 text-paper-700">
              <input type="checkbox" checked={addMissing} onChange={(e) => setAddMissing(e.target.checked)} className="h-4 w-4 accent-moss-600" />
              Also add the {plural(missing.length, 'book')} not in your library
            </label>
          )}
        </div>
      )}
      {report && done && (
        <p className="text-sm text-paper-800" role="status">
          Added {plural(report.notesAdded ?? 0, 'note')}
          {report.booksAdded ? ` and ${plural(report.booksAdded, 'book')}` : ''}. Anything already imported was skipped.
        </p>
      )}
      {done && ((report?.notesAdded ?? 0) > 0 || (report?.booksAdded ?? 0) > 0) && <UndoImport onUndone={() => undefined} />}
      <EarlierImport kind="kindle" hidden={Boolean(report)} onUndone={() => undefined} />
      <div className="flex gap-2">
        <input ref={file.input} type="file" accept=".txt,text/plain" className="sr-only" aria-label="My Clippings file" onChange={(e) => void file.onChange(e.target.files?.[0])} />
        <Button variant="secondary" size="sm" onClick={file.open} isLoading={run.isPending && !text}>
          Choose file
        </Button>
        {text && report && !done && toAdd > 0 && (
          <Button size="sm" isLoading={run.isPending} onClick={() => run.mutate({ clippings: text, commit: true })}>
            Import {plural(toAdd, 'highlight')}
          </Button>
        )}
      </div>
    </div>
  );
}

export function ImportCard() {
  return (
    <Card className="flex flex-col gap-5 p-5">
      <div>
        <h2 className="mb-1 font-display text-lg text-paper-900">Bring your books over</h2>
        <p className="text-sm text-paper-600">Nothing is changed until you press Import, and books already in your library are skipped.</p>
      </div>
      <GoodreadsImport />
      <hr className="border-paper-200" />
      <KindleImport />
    </Card>
  );
}
