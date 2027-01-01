import { PenLine, Search, ScanBarcode } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Spinner } from '../../components/ui/Spinner';
import { useCatalogueSearch } from '../../lib/api/metadata';
import type { MetadataCandidate } from '../../lib/api/types';
import { useAllWorks, useCreateWork, type CreateWorkInput } from '../../lib/api/works';
import { useDeleteShelf } from '../../lib/api/shelves';
import { api } from '../../lib/api/client';
import type { Work } from '../../lib/api/types';
import type { ReadingStatus } from '../../lib/api/types';
import { errorMessage } from '../../lib/error-message';
import { BarcodeScanner } from './BarcodeScanner';
import { BookCover } from './BookCover';
import { findDuplicate } from './duplicates';
import { CandidateRow } from './CandidateRow';
import { BookPhotos } from './photos/BookPhotos';
import { ShelfPicker } from './ShelfPicker';
import { MAX_VOLUMES, volumeTitle } from './volumes';

const LANGUAGES = [
  { code: 'all', label: 'All Languages' },
  { code: 'en', label: 'English' },
  { code: 'ja', label: 'Japanese' },
  { code: 'ta', label: 'Tamil' },
  { code: 'hi', label: 'Hindi' },
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
];

export function AddBookDialog({
  onClose: closeDialog,
  onAdded: bookAdded,
  initialQuery = '',
  initialCandidate = null,
  startManual = false,
  initialManualTitle = '',
}: {
  onClose: () => void;
  onAdded: (workId: string, title: string, catalogueAdded?: boolean) => void;
  // Prefilled search, e.g. a recommendation's "title author" (T-085).
  initialQuery?: string;
  // Opens straight on this book's details, e.g. picked from the Shelves search box.
  initialCandidate?: MetadataCandidate | null;
  // Opens straight on the custom-book form.
  startManual?: boolean;
  // What was searched for, carried into the custom-book form's title.
  initialManualTitle?: string;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [scanning, setScanning] = useState(false);
  const [selectedLang, setSelectedLang] = useState('all');
  const [selectedCandidate, setSelectedCandidate] = useState<MetadataCandidate | null>(initialCandidate);
  const [manualTitle, setManualTitle] = useState(initialManualTitle);
  const [manualAuthor, setManualAuthor] = useState('');
  const [manualOriginalLang, setManualOriginalLang] = useState('English');
  const [manualReadingLang, setManualReadingLang] = useState('English');
  const [volumeCount, setVolumeCount] = useState('');
  const [skippedVolumes, setSkippedVolumes] = useState<number[]>([]);
  const [manualPages, setManualPages] = useState('');
  const [manualYear, setManualYear] = useState('');
  const [manualChaptersCount, setManualChaptersCount] = useState('');
  const [manualDescription, setManualDescription] = useState('');
  const [manualCoverUrl, setManualCoverUrl] = useState<string | null>(null);
  const [manualSpineUrl, setManualSpineUrl] = useState<string | null>(null);
  const [manualBackUrl, setManualBackUrl] = useState<string | null>(null);
  const [showManual, setShowManual] = useState(startManual);
  const [error, setError] = useState<string | null>(null);
  const { typed: debouncedQuery, search } = useCatalogueSearch(query, selectedLang);

  // A shelf made here for a book that never gets added is taken back when the dialog is dismissed.
  const madeShelves = useRef<string[]>([]);
  const addedAny = useRef(false);
  const deleteShelf = useDeleteShelf();
  const trackShelf = (id: string) => madeShelves.current.push(id);
  const onAdded = (workId: string, title: string, catalogueAdded?: boolean) => {
    addedAny.current = true;
    bookAdded(workId, title, catalogueAdded);
  };
  const onClose = () => {
    if (!addedAny.current) for (const id of madeShelves.current) deleteShelf.mutate(id);
    closeDialog();
  };

  // A fresh search starts at the top of its list, and marks what is already on the shelves.
  const listRef = useRef<HTMLDivElement>(null);
  const ownedWorks = useAllWorks();
  const ownedKeys = new Set((ownedWorks.data?.items ?? []).map((w) => `${w.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}|${(w.authors?.[0] ?? '').toLowerCase().split(' ').pop()}`));
  const isOwned = (c: MetadataCandidate) => ownedKeys.has(`${c.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}|${(c.authors[0] ?? '').toLowerCase().split(' ').pop()}`);

  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 });
  }, [search.data]);
  const createWork = useCreateWork();
  const [addAs, setAddAs] = useState<ReadingStatus>('WANT_TO_READ');
  const [shelfId, setShelfId] = useState<string | null>(null);

  // Asked once per title: pressing Add again means "yes, another one".
  const [warnedFor, setWarnedFor] = useState<string | null>(null);
  async function isNewToReader(title: string, authors: string[]) {
    if (warnedFor === title) return true;
    // A failed check never blocks adding.
    const owned = await api.getPaginated<Work>('/works', { q: title, page: 1, pageSize: 20 }).catch(() => null);
    const have = owned && findDuplicate(owned.items, title, authors);
    if (!have) return true;
    setWarnedFor(title);
    setError(`You already have “${have.title}”. Press Add again if you want another.`);
    return false;
  }

  // Status and shelf are both decided before this single submit (T-119) — createWork sets both
  // at creation server-side, collapsing what used to be this call plus a follow-up
  // PATCH /works/:id and a separate POST /shelves/:shelfId/works into one request.
  /** One book, or one per volume held: "X, Volume 2", grouped as a set. */
  async function createBook(input: Extract<CreateWorkInput, { title: string }>) {
    const total = parseInt(volumeCount, 10) || 1;
    if (total < 2) return createWork.mutateAsync(input);
    let first: Awaited<ReturnType<typeof createWork.mutateAsync>> | null = null;
    // Volume 1 must end up first: a shelf keeps the order added, the unshelved list shows the newest first.
    const numbers = Array.from({ length: total }, (_, i) => (input.shelfId ? i + 1 : total - i)).filter((n) => !skippedVolumes.includes(n));
    for (const n of numbers) {
      const made = await createWork.mutateAsync({
        ...input,
        title: volumeTitle(input.title, n),
        // A catalogue entry for the whole work: each volume is its own book under it.
        externalId: input.externalId ? `${input.externalId}#v${n}` : input.externalId,
        seriesName: input.title,
        seriesPosition: n,
        volumeSet: true,
        partsCount: null,
        pageCount: null,
      });
      if (!first || n === Math.min(...numbers)) first = made;
    }
    if (!first) throw new Error('Pick at least one volume.');
    return first;
  }

  /** A search result as a new book, in the reader's chosen language, status and shelf. */
  function inputFor(candidate: MetadataCandidate) {
    const selectedLangObj = LANGUAGES.find((l) => l.code === selectedLang);
    const readingLang = selectedLangObj && selectedLangObj.code !== 'all' ? selectedLangObj.label : (candidate.language || 'English');
    return {
      title: candidate.title,
      authors: candidate.authors,
      coverImageUrl: candidate.coverImageUrl,
      externalSource: candidate.externalSource,
      externalId: candidate.externalId,
      description: candidate.description ?? null,
      originalLanguage: candidate.originalLanguage || null,
      language: readingLang,
      partsCount: candidate.partsCount ?? null,
      chaptersCount: candidate.chaptersCount ?? null,
      seriesName: candidate.seriesName || null,
      ...(candidate.seriesPosition
        ? // "Velpaari, Volume 2" is one work in volumes; a numbered book of a series is not.
          { seriesPosition: candidate.seriesPosition, volumeSet: /\bvol(ume)?\.?\s*\d/i.test(candidate.title) }
        : {}),
      genres: candidate.genres ?? [],
      firstPublishYear: candidate.firstPublishYear ?? null,
      pageCount: candidate.pageCount ?? null,
      publisher: candidate.publisher ?? null,
      ...(addAs !== 'WANT_TO_READ' ? { status: addAs, ...(addAs === 'FINISHED' ? { finishedAt: null } : {}) } : {}),
      ...(shelfId ? { shelfId } : {}),
    };
  }

  async function addFromCandidate(candidate: MetadataCandidate) {
    setError(null);
    try {
      if (!(await isNewToReader(candidate.title, candidate.authors))) return;
      const work = await createBook(inputFor(candidate));
      if (work.alreadyInLibrary) setError(`“${work.title}” is already in your library. Nothing was changed.`);
      else onAdded(work.id, work.title, work.catalogueAdded);
    } catch (err) {
      setError(errorMessage(err, 'Could not add this book.'));
    }
  }

  // Several results ticked at once, possibly across searches.
  const [ticked, setTicked] = useState<MetadataCandidate[]>([]);
  const [addingMany, setAddingMany] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const keyOf = (c: MetadataCandidate) => `${c.externalSource}-${c.externalId}`;

  async function addTicked() {
    setError(null);
    setSummary(null);
    setAddingMany(true);
    let added = 0;
    const skipped: string[] = [];
    // A shelf keeps the order added; the unshelved list shows the newest first.
    const queue = shelfId ? [...ticked] : [...ticked].reverse();
    try {
      for (const candidate of queue) {
        const owned = await api.getPaginated<Work>('/works', { q: candidate.title, page: 1, pageSize: 20 }).catch(() => null);
        if (owned && findDuplicate(owned.items, candidate.title, candidate.authors)) skipped.push(candidate.title);
        else {
          const work = await createWork.mutateAsync(inputFor(candidate));
          if (work.alreadyInLibrary) skipped.push(work.title);
          else added += 1;
        }
        setTicked((current) => current.filter((c) => keyOf(c) !== keyOf(candidate)));
      }
      setSummary(
        `Added ${added} ${added === 1 ? 'book' : 'books'}.` + (skipped.length ? ` Already yours: ${skipped.join(', ')}.` : ''),
      );
    } catch (err) {
      setError(`Added ${added}, then stopped: ${errorMessage(err, 'a book could not be added.')}`);
    } finally {
      setAddingMany(false);
    }
  }

  async function handleManualSubmit() {
    if (!manualTitle.trim()) return;
    setError(null);
    try {
      if (!(await isNewToReader(manualTitle.trim(), manualAuthor.trim() ? [manualAuthor.trim()] : []))) return;
      const work = await createBook({
        title: manualTitle.trim(),
        authors: manualAuthor.trim() ? [manualAuthor.trim()] : [],
        description: manualDescription.trim() || null,
        originalLanguage: manualOriginalLang.trim() || null,
        language: manualReadingLang.trim() || 'English',
        pageCount: manualPages && parseInt(manualPages, 10) > 0 ? parseInt(manualPages, 10) : null,
        firstPublishYear: manualYear && parseInt(manualYear, 10) > 0 ? parseInt(manualYear, 10) : null,
        chaptersCount: manualChaptersCount ? parseInt(manualChaptersCount, 10) : null,
        coverImageUrl: manualCoverUrl,
        coverImageSource: manualCoverUrl ? 'upload' : undefined,
        spineImageUrl: manualSpineUrl,
        backImageUrl: manualBackUrl,
        ...(addAs !== 'WANT_TO_READ' ? { status: addAs, ...(addAs === 'FINISHED' ? { finishedAt: null } : {}) } : {}),
        ...(shelfId ? { shelfId } : {}),
      });
      onAdded(work.id, work.title, work.catalogueAdded);
    } catch (err) {
      setError(errorMessage(err, 'Could not add this book.'));
    }
  }

  return (
    <Modal title={selectedCandidate ? "Book Details" : "Add a book"} onClose={onClose}>
      <div className="flex flex-col gap-4">
        {error && <ErrorBanner message={error} />}

        {selectedCandidate ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row gap-4 items-start">
              <div className="w-28 sm:w-32 flex-shrink-0 self-center sm:self-start shadow-md rounded-md overflow-hidden">
                <BookCover title={selectedCandidate.title} coverImageUrl={selectedCandidate.coverImageUrl} />
              </div>
              <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-serif text-lg font-bold text-paper-900 leading-snug">{selectedCandidate.title}</h3>
                </div>
                <p className="text-sm font-medium text-paper-700">
                  {selectedCandidate.authors.join(', ') || 'Unknown author'}
                  {selectedCandidate.firstPublishYear ? ` · ${selectedCandidate.firstPublishYear}` : ''}
                </p>

                <p className="text-xs text-paper-700">
                  {[
                    selectedCandidate.originalLanguage ? `Written in ${selectedCandidate.originalLanguage}` : null,
                    selectedLang !== 'all' ? `your copy in ${LANGUAGES.find((l) => l.code === selectedLang)?.label}` : null,
                    selectedCandidate.partsCount ? `${selectedCandidate.partsCount} parts` : null,
                    selectedCandidate.chaptersCount ? `${selectedCandidate.chaptersCount} chapters` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>

                {selectedCandidate.description && (
                  <div className="mt-2 max-h-48 overflow-y-auto rounded-md bg-paper-100/60 p-3 border border-paper-200/60">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-paper-600 mb-1">Book Summary</h4>
                    <p className="text-xs text-paper-700 leading-relaxed whitespace-pre-line">{selectedCandidate.description}</p>
                  </div>
                )}
              </div>
            </div>

            <VolumeChooser count={volumeCount} onCount={setVolumeCount} skipped={skippedVolumes} onSkipped={setSkippedVolumes} />
            <AddAsChooser value={addAs} onChange={setAddAs} />
            <ShelfPicker value={shelfId} onChange={setShelfId} onCreated={trackShelf} />

            <div className="flex gap-2 pt-2 border-t border-paper-200">
              <Button variant="secondary" onClick={() => setSelectedCandidate(null)}>
                Back to search
              </Button>
              <Button onClick={() => addFromCandidate(selectedCandidate)} isLoading={createWork.isPending}>
                Add to library
              </Button>
            </div>
          </div>
        ) : !showManual ? (
          <>
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-paper-400" />
                <input
                  autoFocus
                  placeholder="Search by title, author, or keyword…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="focus-visible:focus-ring w-full rounded-md border border-paper-300 bg-paper-50 py-2 pl-9 pr-3 text-sm text-paper-900 placeholder:text-paper-400"
                />
              </div>
              {debouncedQuery.trim() && <button
                type="button"
                onClick={() => setScanning((on) => !on)}
                aria-pressed={scanning}
                className="focus-visible:focus-ring flex items-center justify-center gap-2 rounded-md border border-paper-300 bg-paper-50 px-3 py-2 text-xs font-medium text-paper-800"
              >
                <ScanBarcode className="h-4 w-4" />
                Scan barcode
              </button>}
              <select
                value={selectedLang}
                onChange={(e) => setSelectedLang(e.target.value)}
                className="focus-visible:focus-ring rounded-md border border-paper-300 bg-paper-50 px-3 py-2 text-xs font-medium text-paper-800"
                aria-label="Target language filter"
              >
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>

            {scanning && (
              <BarcodeScanner
                onFound={(isbn) => {
                  setQuery(isbn);
                  setScanning(false);
                }}
                onClose={() => setScanning(false)}
              />
            )}

            {summary && (
              <p role="status" className="rounded-md bg-moss-100 px-3 py-2 text-sm text-moss-800">
                {summary}
              </p>
            )}

            {!debouncedQuery.trim() ? (
              <div className="flex flex-col gap-3">
                <Button onClick={() => setScanning((on) => !on)} aria-pressed={scanning}>
                  <ScanBarcode className="h-4 w-4" aria-hidden="true" /> Scan barcode
                </Button>
                <h3 className="text-xs font-semibold text-paper-600">Other ways</h3>
                <button
                  type="button"
                  onClick={() => setShowManual(true)}
                  className="focus-visible:focus-ring flex items-center gap-3 rounded-lg border border-paper-200 p-3 text-left hover:border-moss-400"
                >
                  <PenLine className="h-5 w-5 shrink-0 text-moss-700" aria-hidden="true" />
                  <span>
                    <span className="block text-sm font-medium text-paper-900">Add it yourself</span>
                    <span className="block text-xs text-paper-600">Can&rsquo;t find your book? Add custom book manually</span>
                  </span>
                </button>
              </div>
            ) : (
              <>
                <div ref={listRef} className="max-h-96 overflow-y-auto overflow-x-hidden">
                  {search.isFetching && (
                    <div role="status" className="flex flex-col items-center gap-2 py-6">
                      <Spinner />
                      <p className="text-center text-xs text-paper-600">
                        Searching the catalogues and the web. Books in other languages can take up to 15 seconds.
                      </p>
                    </div>
                  )}
                  {!search.isFetching && search.isError && (
                    <p className="py-6 text-center text-sm text-paper-700">{errorMessage(search.error, 'The book catalogues are not answering.')}</p>
                  )}
                  {!search.isFetching && search.data?.length === 0 && (
                    <p className="py-6 text-center text-sm text-paper-700">No matches found. Try selecting another language or adding manually.</p>
                  )}
                  <ul className="flex flex-col gap-2.5">
                    {search.data?.map((candidate) => (
                      <li key={keyOf(candidate)} className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          aria-label={`Select ${candidate.title}`}
                          checked={ticked.some((c) => keyOf(c) === keyOf(candidate))}
                          disabled={addingMany}
                          onChange={(e) =>
                            setTicked((current) =>
                              e.target.checked ? [...current, candidate] : current.filter((c) => keyOf(c) !== keyOf(candidate)),
                            )
                          }
                          className="h-5 w-5 shrink-0"
                        />
                        <CandidateRow candidate={candidate} disabled={createWork.isPending} onSelect={setSelectedCandidate} inLibrary={isOwned(candidate)} />
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => setShowManual(true)}
                  className="focus-visible:focus-ring self-start text-xs font-medium text-moss-700 hover:underline"
                >
                  Can&rsquo;t find your book? Add custom book manually
                </button>
              </>
            )}

            {ticked.length > 0 && (
              <div className="flex flex-col gap-3 border-t border-paper-200 pt-3">
                <AddAsChooser value={addAs} onChange={setAddAs} />
                <ShelfPicker value={shelfId} onChange={setShelfId} onCreated={trackShelf} />
                <Button onClick={addTicked} isLoading={addingMany}>
                  Add {ticked.length} {ticked.length === 1 ? 'book' : 'books'}
                </Button>
              </div>
            )}
          </>
        ) : (
          <div className="flex flex-col gap-3">
            <Input
              autoFocus
              label="Book Title"
              value={manualTitle}
              onChange={(e) => setManualTitle(e.target.value)}
              placeholder="e.g. Days at the Morisaki Bookshop"
            />
            <Input
              label="Author(s)"
              value={manualAuthor}
              onChange={(e) => setManualAuthor(e.target.value)}
              placeholder="e.g. Satoshi Yagisawa"
            />
            <BookPhotos
              title={manualTitle.trim() || 'Your book'}
              author={manualAuthor.trim() || undefined}
              urls={{ cover: manualCoverUrl, spine: manualSpineUrl, back: manualBackUrl }}
              onChange={(slot, url) => ({ cover: setManualCoverUrl, spine: setManualSpineUrl, back: setManualBackUrl })[slot](url)}
            />
            <p className="-mt-2 text-xs text-paper-600">
              No photos? Bunko generates a spine for your shelf once the book is added.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Input
                label="Original language"
                value={manualOriginalLang}
                onChange={(e) => setManualOriginalLang(e.target.value)}
                placeholder="e.g. Japanese"
              />
              <Input
                label="Language you read it in"
                value={manualReadingLang}
                onChange={(e) => setManualReadingLang(e.target.value)}
                placeholder="e.g. English"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input
                label="Pages (optional)"
                type="number"
                min={1}
                value={manualPages}
                onChange={(e) => setManualPages(e.target.value)}
                placeholder="e.g. 320"
              />
              <Input
                label="First published (optional)"
                type="number"
                min={0}
                value={manualYear}
                onChange={(e) => setManualYear(e.target.value)}
                placeholder="e.g. 1999"
              />
            </div>
            <VolumeChooser count={volumeCount} onCount={setVolumeCount} skipped={skippedVolumes} onSkipped={setSkippedVolumes} />
            <div>
              <Input
                label="Chapters (optional)"
                type="number"
                value={manualChaptersCount}
                onChange={(e) => setManualChaptersCount(e.target.value)}
                placeholder="e.g. 14"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-paper-700 mb-1">Summary (optional)</label>
              <textarea
                value={manualDescription}
                onChange={(e) => setManualDescription(e.target.value)}
                placeholder="Enter a brief synopsis or summary of the book..."
                rows={3}
                className="focus-visible:focus-ring w-full rounded-md border border-paper-300 bg-paper-50 p-2 text-xs text-paper-900 placeholder:text-paper-400"
              />
            </div>
            <AddAsChooser value={addAs} onChange={setAddAs} />
            <ShelfPicker value={shelfId} onChange={setShelfId} onCreated={trackShelf} />
            <div className="flex gap-2 pt-2">
              <Button variant="secondary" onClick={() => setShowManual(false)}>
                Back to search
              </Button>
              <Button onClick={handleManualSubmit} isLoading={createWork.isPending} disabled={!manualTitle.trim()}>
                Add book
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

/** For a work printed in volumes: how many there are, and which the reader has. */
function VolumeChooser({
  count,
  onCount,
  skipped,
  onSkipped,
}: {
  count: string;
  onCount: (value: string) => void;
  skipped: number[];
  onSkipped: (value: number[]) => void;
}) {
  const total = Math.min(parseInt(count, 10) || 1, MAX_VOLUMES);
  return (
    <div className="flex flex-col gap-2">
      <Input
        label="Number of volumes (leave empty for a single book)"
        type="number"
        min={1}
        max={MAX_VOLUMES}
        value={count}
        onChange={(e) => onCount(e.target.value && String(Math.min(Number(e.target.value), MAX_VOLUMES)))}
        placeholder="e.g. 2"
      />
      {total > 1 && (
        <fieldset className="flex flex-wrap gap-2">
          <legend className="mb-1 text-xs font-medium text-paper-700">Which volumes do you have?</legend>
          {Array.from({ length: total }, (_, i) => i + 1).map((n) => (
            <label key={n} className="flex items-center gap-1.5 rounded-full border border-paper-300 px-3 py-1.5 text-sm text-paper-800">
              <input
                type="checkbox"
                checked={!skipped.includes(n)}
                onChange={(e) => onSkipped(e.target.checked ? skipped.filter((s) => s !== n) : [...skipped, n])}
              />
              Volume {n}
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}

/** Which status a new book starts with: added and set in one step. */
function AddAsChooser({ value, onChange }: { value: ReadingStatus; onChange: (status: ReadingStatus) => void }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium text-paper-800">Add it as</legend>
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['WANT_TO_READ', 'Want to read'],
            ['READING', 'Reading now'],
            ['FINISHED', 'Already read'],
          ] as const
        ).map(([status, label]) => (
          <label
            key={status}
            // Chosen the moment it is pressed: a dialog that settles (cover, summary) between press and release cannot swallow the click.
            onPointerDown={(e) => {
              if (e.button === 0) onChange(status);
            }}
            className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-moss-500 ${
              value === status ? 'border-moss-600 bg-moss-100 text-moss-800' : 'border-paper-300 text-paper-700 hover:bg-paper-100'
            }`}
          >
            <input type="radio" name="add-as" value={status} checked={value === status} onChange={() => onChange(status)} className="sr-only" />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
