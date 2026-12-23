import { Highlighter, Quote, Search, StickyNote, Trash2, X, MessageSquare } from 'lucide-react';
import { useState } from 'react';
import { useAiSearch, useAiStatus } from '../../lib/api/ai';
import { useSearchAnnotations } from '../../lib/api/annotations';
import type { Annotation } from '../../lib/api/types';
import { COLOR_HEX_MAP, type HighlightColor } from '../../lib/annotation-colors';
import { useDebouncedCallback } from '../../lib/use-debounced-callback';

interface AnnotationsDrawerProps {
  editionId: string;
  annotations: Annotation[];
  isLoading?: boolean;
  isError?: boolean;
  onSelectAnnotation: (position: string, annotationId?: string) => void;
  onRemoveAnnotation: (id: string) => void;
  onUpdateNote: (id: string, note: string) => void;
  onClose: () => void;
}

// A meaning search ranks everything it holds; the best few are what a reader wants.
const MEANING_RESULTS_SHOWN = 5;

export function AnnotationsDrawer({
  editionId,
  annotations,
  isLoading = false,
  isError = false,
  onSelectAnnotation,
  onRemoveAnnotation,
  onUpdateNote,
  onClose,
}: AnnotationsDrawerProps) {
  const [tab, setTab] = useState<'all' | 'quotes'>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  // Deleting asks once, in place: a quick second click must never land on the next item (R4-01).
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [editNoteText, setEditNoteText] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSetSearchQuery = useDebouncedCallback(setSearchQuery, 300);
  const isSearching = searchQuery.trim().length > 0;
  // Search by meaning (Phase 10, T-081) when the reader has turned it on;
  // otherwise keyword search. Both normalise to one result shape.
  const aiStatus = useAiStatus();
  const canSearchByMeaning = !!aiStatus.data?.consent.semanticSearch && !!aiStatus.data?.available.semanticSearch;
  const [byMeaning, setByMeaning] = useState(false);
  const meaningSearch = byMeaning && canSearchByMeaning;
  const keywordResults = useSearchAnnotations(meaningSearch ? '' : searchQuery);
  const meaningResults = useAiSearch(searchQuery, meaningSearch);
  const searchResults = meaningSearch ? meaningResults : keywordResults;
  const results: Array<{ key: string; id: string; label: string; isNote: boolean; excerpt: string; inThisEdition: boolean }> =
    meaningSearch
      ? (meaningResults.data?.results ?? []).slice(0, MEANING_RESULTS_SHOWN).map((r) => ({
          key: `${r.sourceType}-${r.sourceId}`,
          id: r.sourceId,
          label: `${r.sourceType === 'NOTE' ? 'Note' : r.sourceType === 'REVIEW' ? 'Review' : 'Highlight'} · ${r.title}`,
          isNote: r.sourceType !== 'ANNOTATION',
          excerpt: r.excerpt,
          inThisEdition: r.sourceType === 'ANNOTATION',
        }))
      : (keywordResults.data ?? []).map((r) => ({
          key: `${r.type}-${r.id}`,
          id: r.id,
          label: r.type === 'NOTE' ? 'Note' : 'Highlight',
          isNote: r.type === 'NOTE',
          excerpt: r.excerpt,
          inThisEdition: r.editionId === editionId,
        }));

  const filtered = tab === 'quotes' ? annotations.filter((a) => a.kind === 'QUOTE') : annotations;

  return (
    <div className="fixed bottom-0 right-0 top-12 z-50 flex w-full max-w-sm flex-col border-l border-paper-300 bg-paper-50 p-4 shadow-2xl transition-all sm:rounded-l-2xl">
      <div className="flex items-center justify-between border-b border-paper-200 pb-3">
        <h3 className="text-sm font-bold uppercase tracking-wider text-paper-800">Highlights &amp; Quotes</h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close annotations drawer"
          className="focus-visible:focus-ring rounded-md p-1.5 text-paper-700 hover:bg-paper-100 hover:text-paper-900"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Search */}
      <div className="relative mt-3">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-paper-400" />
        <input
          type="search"
          value={searchInput}
          onChange={(e) => {
            setSearchInput(e.target.value);
            debouncedSetSearchQuery(e.target.value);
          }}
          placeholder="Search your highlights, quotes & notes…"
          className="w-full rounded-lg border border-paper-200 bg-paper-100 py-1.5 pl-8 pr-2 text-xs text-paper-900 focus:border-moss-600 focus:outline-none"
        />
      </div>
      {canSearchByMeaning && (
        <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs text-paper-700">
          <input
            type="checkbox"
            checked={byMeaning}
            onChange={(e) => setByMeaning(e.target.checked)}
            className="h-4 w-4 accent-moss-600"
          />
          Search by meaning, across all your books
        </label>
      )}

      {/* Tabs */}
      {!isSearching && (
        <div className="mt-3 flex rounded-lg border border-paper-200 bg-paper-100 p-1 text-xs">
          <button
            type="button"
            onClick={() => setTab('all')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 font-semibold transition-all ${
              tab === 'all' ? 'bg-paper-50 font-bold text-paper-900 shadow-sm' : 'text-paper-600 hover:text-paper-900'
            }`}
          >
            <Highlighter className="h-3.5 w-3.5" />
            <span>All Highlights ({annotations.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('quotes')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 font-semibold transition-all ${
              tab === 'quotes' ? 'bg-paper-50 font-bold text-paper-900 shadow-sm' : 'text-paper-600 hover:text-paper-900'
            }`}
          >
            <Quote className="h-3.5 w-3.5" />
            <span>Saved Quotes ({annotations.filter((a) => a.kind === 'QUOTE').length})</span>
          </button>
        </div>
      )}

      {/* Content List */}
      <div className="mt-4 flex-1 overflow-y-auto">
        {isSearching ? (
          searchResults.isLoading ? (
            <div className="py-12 text-center text-xs text-paper-700">Searching…</div>
          ) : searchResults.isError ? (
            <div className="py-12 text-center text-xs text-red-700">Search failed. Please try again.</div>
          ) : results.length === 0 ? (
            <div className="py-12 text-center text-xs text-paper-700">
              No results for &quot;{searchQuery}&quot;.
            </div>
          ) : (
            <ul className="flex flex-col gap-3">
              {results.map((result) => {
                const localMatch = result.inThisEdition ? annotations.find((a) => a.id === result.id) : undefined;
                return (
                  <li
                    key={result.key}
                    className="rounded-lg border border-paper-200 bg-paper-100/70 p-3"
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 rounded bg-paper-200 px-1.5 py-0.5 text-[10px] font-bold text-paper-700">
                        {result.isNote ? (
                          <StickyNote className="h-2.5 w-2.5" />
                        ) : (
                          <Highlighter className="h-2.5 w-2.5" />
                        )}
                        {result.label}
                      </span>
                      {localMatch && (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectAnnotation(localMatch.position, localMatch.id);
                            onClose();
                          }}
                          className="text-[11px] font-medium text-moss-700 hover:underline"
                        >
                          Jump to spot
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-paper-900 leading-relaxed">{result.excerpt}</p>
                  </li>
                );
              })}
            </ul>
          )
        ) : isLoading ? (
          <div className="py-12 text-center text-xs text-paper-700">Loading your highlights…</div>
        ) : isError ? (
          <div className="py-12 text-center text-xs text-red-700">
            Couldn&apos;t load highlights. Please try again.
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center text-xs text-paper-700">
            {tab === 'quotes' ? 'No saved quotes yet.' : 'No highlights or notes yet. Select text while reading to add one.'}
          </div>
        ) : (
          <ul className="flex flex-col gap-3">
            {filtered.map((item) => {
              const colorKey = (item.color ?? 'yellow') as HighlightColor;
              const colorInfo = COLOR_HEX_MAP[colorKey] || COLOR_HEX_MAP.yellow;
              const isQuote = item.kind === 'QUOTE';
              const isEditing = editingId === item.id;

              return (
                <li
                  key={item.id}
                  className="group rounded-lg border border-paper-200 bg-paper-100/70 p-3 transition-colors hover:bg-paper-100"
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-paper-700">
                      <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: colorInfo.border }} />
                      {isQuote ? <Quote className="h-2.5 w-2.5" /> : <Highlighter className="h-2.5 w-2.5" />}
                      {isQuote ? 'Quote' : 'Highlight'}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectAnnotation(item.position, item.id);
                          onClose();
                        }}
                        className="text-[11px] font-medium text-moss-700 hover:underline"
                      >
                        Jump to spot
                      </button>
                      {confirmingId === item.id ? (
                        <span className="flex items-center gap-1" role="group" aria-label="Delete this highlight?">
                          <button
                            type="button"
                            autoFocus
                            onClick={() => {
                              setConfirmingId(null);
                              onRemoveAnnotation(item.id);
                            }}
                            className="focus-visible:focus-ring rounded px-1.5 py-0.5 text-[11px] font-semibold text-ember-600 hover:bg-ember-400/10"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmingId(null)}
                            className="focus-visible:focus-ring rounded px-1.5 py-0.5 text-[11px] text-paper-700 hover:bg-paper-200"
                          >
                            Keep
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmingId(item.id)}
                          className="focus-visible:focus-ring rounded p-1 text-paper-600 hover:text-ember-600"
                          aria-label={isQuote ? 'Delete quote' : 'Delete highlight'}
                          title={isQuote ? 'Delete quote' : 'Delete highlight'}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-xs font-serif italic text-paper-900 leading-relaxed bg-paper-50/60 p-2 rounded border border-paper-200/50">
                    &quot;{item.text}&quot;
                  </p>

                  {/* Note Section */}
                  {item.note && !isEditing && (
                    <div className="mt-2 flex items-start gap-1.5 text-xs text-paper-700 bg-moss-50/60 p-2 rounded border border-moss-200/50">
                      <MessageSquare className="h-3.5 w-3.5 shrink-0 text-moss-600 mt-0.5" />
                      <div className="flex-1">
                        <span className="font-semibold text-moss-900 block text-[11px]">Margin Note:</span>
                        <p className="text-paper-800">{item.note}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(item.id);
                          setEditNoteText(item.note || '');
                        }}
                        className="text-[10px] text-moss-700 hover:underline"
                      >
                        Edit
                      </button>
                    </div>
                  )}

                  {!item.note && !isEditing && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(item.id);
                        setEditNoteText('');
                      }}
                      className="mt-2 text-[11px] font-medium text-paper-700 hover:text-moss-700 flex items-center gap-1"
                    >
                      + Add margin note
                    </button>
                  )}

                  {isEditing && (
                    <div className="mt-2 flex flex-col gap-1.5">
                      <textarea
                        autoFocus
                        value={editNoteText}
                        onChange={(e) => setEditNoteText(e.target.value)}
                        placeholder="Write your note..."
                        rows={2}
                        className="w-full rounded border border-paper-300 bg-paper-50 p-1.5 text-xs text-paper-900 focus:outline-none"
                      />
                      <div className="flex justify-end gap-2 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="text-paper-700 hover:text-paper-900"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateNote(item.id, editNoteText.trim());
                            setEditingId(null);
                          }}
                          className="font-semibold text-moss-700 hover:underline"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
