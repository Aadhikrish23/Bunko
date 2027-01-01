import { host } from '../../lib/host';
import { ArrowLeft, Clock, FileText, ImagePlus, Layers, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAssistantPageBook } from '../assistant/AssistantPageContext';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { Modal } from '../../components/ui/Modal';
import { PageSpinner } from '../../components/ui/Spinner';
import type { Work } from '../../lib/api/types';
import { useDeleteEdition, useDeleteWork, useUpdateWorkCover, useUpdateWorkStatus, useWork } from '../../lib/api/works';
import { errorMessage } from '../../lib/error-message';
import { BookSummaryPanel } from '../ai/BookSummaryPanel';
import { BookHighlights } from '../notes/BookHighlights';
import { NotesPanel } from '../notes/NotesPanel';
import { ReviewPanel } from '../reviews/ReviewPanel';
import { BookSoundtrackPanel } from '../soundtrack/BookSoundtrackPanel';
import { OfflineDownloadButton } from '../sync/OfflineDownloadButton';
import { Toast } from '../../components/ui/Toast';
import { LogSessionDialog } from '../journal/LogSessionDialog';
import { AddEditionDialog } from './AddEditionDialog';
import { BookCover } from './BookCover';
import { CombineVolumesDialog } from './CombineVolumesDialog';
import { ContinueReadingButton } from './ContinueReadingButton';
import { EditDetailsDialog } from './EditDetailsDialog';
import { VolumesPanel } from './VolumesPanel';
import { BookPhotos } from './photos/BookPhotos';
import { PhysicalSessionPanel } from './PhysicalSessionPanel';
import { BuyLinks } from './BuyLinks';
import { SeriesPanel } from './SeriesPanel';
import { ShelfAssignmentPanel } from './ShelfAssignmentPanel';
import { STATUS_OPTIONS } from './StatusBadge';
import { cleanSynopsis } from './synopsis';

const SYNOPSIS_COLLAPSE_LENGTH = 320;

function Synopsis({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const isLong = text.length > SYNOPSIS_COLLAPSE_LENGTH;
  const shown = expanded || !isLong ? text : `${text.slice(0, SYNOPSIS_COLLAPSE_LENGTH).trimEnd()}…`;

  return (
    <p className="whitespace-pre-line text-sm leading-relaxed text-paper-700">
      {shown}{' '}
      {isLong && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="focus-visible:focus-ring font-medium text-moss-600 hover:underline"
        >
          {expanded ? 'Show less' : 'Read more'}
        </button>
      )}
    </p>
  );
}

const FORMAT_LABELS = { PHYSICAL: 'Physical', EPUB: 'EPUB', PDF: 'PDF' } as const;

/** An ISO time as the reader's local yyyy-mm-dd, for a date input. */
function toDateInput(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** First published, pages, publisher, genres, languages: only what is known, nothing filled in. */
function BookFacts({ work }: { work: Work }) {
  const facts: [string, string][] = [
    work.firstPublishYear ? ['First published', String(work.firstPublishYear)] : null,
    work.pageCount ? ['Pages', work.pageCount.toLocaleString()] : null,
    work.publisher ? ['Publisher', work.publisher] : null,
    work.genres.length > 0 ? ['Genres', work.genres.join(', ')] : null,
    work.originalLanguage ? ['Written in', work.originalLanguage] : null,
    work.language && work.language !== work.originalLanguage ? ['Your copy in', work.language] : null,
    work.partsCount ? ['Parts', String(work.partsCount)] : null,
    work.chaptersCount ? ['Chapters', String(work.chaptersCount)] : null,
  ].filter((fact): fact is [string, string] => fact !== null);
  if (facts.length === 0) return null;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      {facts.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-paper-600">{label}</dt>
          <dd className="text-paper-900">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function BookDetailPage() {
  const { workId } = useParams<{ workId: string }>();
  const navigate = useNavigate();
  const work = useWork(workId);
  // "Summarize this book" in the Assistant means this one while its page is open.
  useAssistantPageBook(workId);
  const updateStatus = useUpdateWorkStatus();
  const updateCover = useUpdateWorkCover();
  const deleteWork = useDeleteWork();
  const [isAddEditionOpen, setIsAddEditionOpen] = useState(false);
  const [attachTo, setAttachTo] = useState<{ editionId: string; format: 'EPUB' | 'PDF' } | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const deleteEdition = useDeleteEdition();
  const [removingEdition, setRemovingEdition] = useState<string | null>(null);
  const [logging, setLogging] = useState(false);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const [isEditingCover, setIsEditingCover] = useState(false);
  const [isEditingDetails, setIsEditingDetails] = useState(false);
  const [isCombining, setIsCombining] = useState(false);

  if (work.isLoading) return <PageSpinner />;
  if (work.isError || !work.data) {
    return <ErrorBanner message={errorMessage(work.error, 'This book could not be found.')} />;
  }

  const { data } = work;

  return (
    <div className="flex flex-col gap-6">
      <button
        type="button"
        onClick={() => navigate('/shelves')}
        className="focus-visible:focus-ring flex items-center gap-1.5 self-start text-sm text-paper-600 hover:text-paper-900"
      >
        <ArrowLeft className="h-4 w-4" /> Back to shelves
      </button>

      <div className="flex flex-col sm:flex-row items-center sm:items-start gap-6">
        {/* On a phone the book stands on a shelf across the top of its page. */}
        <div className="relative w-full flex-shrink-0 sm:w-36 max-sm:flex max-sm:justify-center max-sm:rounded-xl max-sm:border-b-[10px] max-sm:border-wood-700 max-sm:bg-[#3b2112] max-sm:pt-6">
          <button
            type="button"
            onClick={() => setIsEditingCover(true)}
            className="focus-visible:focus-ring absolute right-2 top-2 flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-2 text-xs font-medium text-white sm:hidden"
          >
            <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" /> Photos
          </button>
          <div className="w-32 sm:w-full">
          <BookCover title={data.title} coverImageUrl={data.coverImageUrl} workId={data.id} authors={data.authors} />
          <button
            type="button"
            onClick={() => setIsEditingCover(true)}
            className="focus-visible:focus-ring mt-2 flex w-full items-center justify-center gap-1.5 rounded-md border border-paper-300 py-1.5 text-xs font-medium text-paper-700 hover:bg-paper-100 max-sm:hidden"
          >
            <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
            Change cover
          </button>
          </div>
        </div>
        <div className="flex flex-1 flex-col gap-3 w-full">
          <div>
            <h1 className="font-display text-2xl text-paper-900">{data.title}</h1>
            <p className="mt-1 text-paper-600">{data.authors.join(', ') || 'Unknown author'}</p>
            {data.seriesName && (
              <p className="text-sm italic text-paper-700">
                {data.seriesName}
                {data.seriesPosition ? `, ${data.volumeSet ? 'volume' : 'book'} ${data.seriesPosition}` : ''}
              </p>
            )}
            <BuyLinks workId={data.id} />
            <button
              type="button"
              onClick={() => setIsEditingDetails(true)}
              className="focus-visible:focus-ring mt-1 flex items-center gap-1.5 text-sm font-medium text-moss-700 hover:underline max-sm:py-2"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit details
            </button>
            <button
              type="button"
              onClick={() => setIsCombining(true)}
              className="focus-visible:focus-ring mt-1 flex items-center gap-1.5 text-sm font-medium text-moss-700 hover:underline max-sm:py-2"
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" /> Combine into volumes
            </button>
          </div>

          {data.description && <Synopsis text={cleanSynopsis(data.description)} />}

          <BookFacts work={data} />

          <fieldset className="sm:hidden">
            <legend className="sr-only">Status</legend>
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-paper-100 p-1">
              {STATUS_OPTIONS.map((option) => (
                <label key={option.value} className="relative">
                  <input
                    type="radio"
                    name="status-segment"
                    checked={data.status === option.value}
                    onChange={() => updateStatus.mutate({ workId: data.id, status: option.value })}
                    className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  />
                  <span className="pointer-events-none block rounded-lg px-2 py-2.5 text-center text-xs font-medium text-paper-700 peer-checked:bg-moss-600 peer-checked:text-paper-50 peer-focus-visible:focus-ring">
                    {option.label}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <label htmlFor={`status-${data.id}`} className="text-sm text-paper-700 max-sm:hidden">
              Status
            </label>
            <select
              id={`status-${data.id}`}
              value={data.status}
              onChange={(e) =>
                updateStatus.mutate({ workId: data.id, status: e.target.value as (typeof STATUS_OPTIONS)[number]['value'] })
              }
              className="focus-visible:focus-ring rounded-md border border-paper-300 bg-paper-50 px-2 py-1 text-sm text-paper-700 max-sm:hidden"
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            {data.status === 'FINISHED' && (
              // Editable: moving a backlog over means books finished long ago (R4-05).
              <label className="flex items-center gap-2 text-sm text-paper-700">
                {data.finishedAt ? 'Finished on' : 'Finished on (add the date)'}
                <input
                  type="date"
                  value={data.finishedAt ? toDateInput(data.finishedAt) : ''}
                  max={toDateInput(new Date().toISOString())}
                  onChange={(e) =>
                    updateStatus.mutate({ workId: data.id, finishedAt: e.target.value ? new Date(`${e.target.value}T12:00:00`).toISOString() : null })
                  }
                  className="focus-visible:focus-ring rounded-md border border-paper-300 bg-paper-50 px-2 py-1 text-sm text-paper-800"
                />
              </label>
            )}
          </div>
          {(data.earlierFinishes?.length ?? 0) > 0 && (
            <ul aria-label="Earlier finishes" className="flex flex-col gap-1 text-sm text-paper-700">
              {data.earlierFinishes!.map((date) => (
                <li key={date} className="flex items-center gap-2">
                  Also finished on {new Date(date).toLocaleDateString()}
                  <button
                    type="button"
                    aria-label={`Remove the finish on ${new Date(date).toLocaleDateString()}`}
                    onClick={() => updateStatus.mutate({ workId: data.id, removeEarlierFinish: date })}
                    className="focus-visible:focus-ring rounded text-xs underline underline-offset-4 hover:text-ember-600"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}

          <button
            type="button"
            onClick={() => setConfirmRemove(true)}
            className="focus-visible:focus-ring flex items-center gap-1.5 self-start text-sm text-paper-700 hover:text-ember-600"
          >
            <Trash2 className="h-3.5 w-3.5" /> Remove from library
          </button>
        </div>
      </div>

      {isCombining && <CombineVolumesDialog work={data} onClose={() => setIsCombining(false)} />}

      {isEditingDetails && <EditDetailsDialog work={data} onClose={() => setIsEditingDetails(false)} />}

      {isEditingCover && (
        <Modal title="Book photos" onClose={() => setIsEditingCover(false)}>
          <BookPhotos
            title={data.title}
            author={data.authors[0]}
            pageCount={data.pageCount}
            description={data.description}
            workId={data.id}
            urls={{ cover: data.coverImageUrl, spine: data.spineImageUrl, back: data.backImageUrl ?? null }}
            removable={data.ownPhotos}
            onChange={(slot, url) => updateCover.mutate({ workId: data.id, [`${slot}ImageUrl`]: url })}
          />
        </Modal>
      )}

      <Card className="p-5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="font-display text-lg text-paper-900">Editions</h2>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={() => setLogging(true)}>
              <Clock className="h-4 w-4" /> Log reading
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setIsAddEditionOpen(true)}>
              <Plus className="h-4 w-4" /> Add edition
            </Button>
          </div>
        </div>

        {data.editions.length === 0 ? (
          <p className="text-sm text-paper-700">No editions yet — add a physical copy or import a digital file.</p>
        ) : (
          <ul className="flex flex-col gap-4">
            {data.editions.map((edition) => (
              <li key={edition.id} className="flex flex-col gap-2 border-b border-paper-200 pb-4 last:border-0 last:pb-0">
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-paper-400" />
                  <span className="text-sm font-medium text-paper-800">{FORMAT_LABELS[edition.format]}</span>
                  {edition.publisher && <span className="text-xs text-paper-700">· {edition.publisher}</span>}
                  <button
                    type="button"
                    onClick={() => setRemovingEdition(edition.id)}
                    className="focus-visible:focus-ring ml-auto rounded p-1.5 text-paper-600 hover:text-ember-600"
                    aria-label={`Remove this ${FORMAT_LABELS[edition.format]} edition`}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
                {edition.format === 'PHYSICAL' && edition.copyId && (
                  <PhysicalSessionPanel copyId={edition.copyId} workId={data.id} />
                )}
                {edition.format !== 'PHYSICAL' && edition.copyId && (
                  <div className="flex flex-wrap items-center gap-3">
                    <ContinueReadingButton journeyId={data.journeyId} edition={edition} coverImageUrl={data.coverImageUrl} finished={data.status === 'FINISHED'} />
                    {!host.hosted && <OfflineDownloadButton editionId={edition.id} title={data.title} />}
                  </div>
                )}
                {edition.format !== 'PHYSICAL' && !edition.copyId && (
                  <div className="flex flex-wrap items-center gap-3">
                    <p className="text-sm text-paper-700">No file yet. Upload your {FORMAT_LABELS[edition.format]} to read it here.</p>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setAttachTo({ editionId: edition.id, format: edition.format as 'EPUB' | 'PDF' })}
                    >
                      <Upload className="h-4 w-4" /> Upload file
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="p-5">
        <h2 className="mb-3 font-display text-lg text-paper-900">Shelves</h2>
        <ShelfAssignmentPanel workId={data.id} shelfIds={data.shelfIds} />
      </Card>

      <Card className="p-5">
        <h2 className="mb-3 font-display text-lg text-paper-900">Your review</h2>
        <ReviewPanel workId={data.id} />
      </Card>

      <Card className="p-5">
        <h2 className="mb-3 font-display text-lg text-paper-900">Notes</h2>
        <NotesPanel workId={data.id} />
        <BookSummaryPanel workId={data.id} />
      </Card>

      <Card className="p-5">
        <h2 className="mb-3 font-display text-lg text-paper-900">Highlights &amp; quotes</h2>
        <BookHighlights
          editionIds={data.editions.filter((e) => e.format !== 'PHYSICAL' && e.copyId).map((e) => e.id)}
        />
      </Card>

      <Card className="p-5">
        <h2 className="mb-3 font-display text-lg text-paper-900">Soundtrack</h2>
        {!host.hosted && <BookSoundtrackPanel workId={data.id} />}
      </Card>

      {data.seriesName && data.volumeSet && <VolumesPanel work={{ ...data, seriesName: data.seriesName }} />}

      {data.seriesName && !data.volumeSet && <SeriesPanel seriesName={data.seriesName} currentTitle={data.title} siblings={data.seriesWorks} />}

      {logging && <LogSessionDialog workId={data.id} onSaved={setSavedNote} onClose={() => setLogging(false)} />}
      {savedNote && <Toast message={savedNote} onDismiss={() => setSavedNote(null)} />}

      {attachTo && (
        <AddEditionDialog workId={data.id} attachTo={attachTo} onClose={() => setAttachTo(null)} onAdded={() => setAttachTo(null)} />
      )}

      {confirmRemove && (
        <ConfirmDialog
          title={`Remove ${data.title}?`}
          message="It comes off your shelves too. Your reading history, notes and review are kept, and you can add it back any time. Your own photos, edited details and finish dates for it are removed."
          confirmLabel="Remove from library"
          isConfirming={deleteWork.isPending}
          onConfirm={async () => {
            await deleteWork.mutateAsync(data.id);
            setConfirmRemove(false);
            navigate('/shelves');
          }}
          onClose={() => setConfirmRemove(false)}
        />
      )}

      {removingEdition && (
        <ConfirmDialog
          title="Remove this edition?"
          message={deleteEdition.isError ? errorMessage(deleteEdition.error, 'This edition could not be removed.') : 'Its uploaded file is deleted too. An edition with reading history or notes is kept.'}
          confirmLabel="Remove edition"
          isConfirming={deleteEdition.isPending}
          onConfirm={async () => {
            await deleteEdition.mutateAsync(removingEdition).then(() => setRemovingEdition(null), () => undefined);
          }}
          onClose={() => {
            deleteEdition.reset();
            setRemovingEdition(null);
          }}
        />
      )}

      {isAddEditionOpen && (
        <AddEditionDialog
          workId={data.id}
          onClose={() => setIsAddEditionOpen(false)}
          onAdded={() => setIsAddEditionOpen(false)}
        />
      )}
    </div>
  );
}
