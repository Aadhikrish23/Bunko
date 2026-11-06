import { FileText, Languages, Quote, X, Check } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Spinner } from '../../components/ui/Spinner';
import { useTranslatePassage } from '../../lib/api/ai';
import { errorMessage } from '../../lib/error-message';
import { useElapsedFlag } from '../../lib/use-elapsed-flag';
import type { HighlightColor } from '../../lib/annotation-colors';
import { COLOR_HEX_MAP } from '../../lib/annotation-colors';

// What the toolbar needs to offer a translation of the selected text (SRS §20.5).
export interface SelectionTranslation {
  editionId: string;
  /** off: consent not given; unavailable: no provider on this server. */
  state: 'ready' | 'off' | 'unavailable';
  languages: { code: string; name: string; rtl?: boolean }[];
  language: string | null;
  onLanguageChange: (code: string | null) => void;
}

const MAX_TRANSLATABLE_SELECTION = 3_000;

/** Above the selected text when there is room, below it when there isn't; never over it. */
function popupTop(top: number, bottom: number, height: number): { top: number; above: boolean } {
  const above = top - height - 12;
  if (above >= 10) return { top: above, above: true };
  const below = bottom + 12;
  return { top: Math.min(below, Math.max(10, window.innerHeight - height - 10)), above: false };
}

const POPUP_WIDTH = 344;

interface TextSelectionToolbarProps {
  selectedText: string;
  x: number;
  /** Top and bottom of the selected text on screen: the popup sits clear of both. */
  y: number;
  bottom?: number;
  onSaveHighlight: (color: HighlightColor, note?: string, isQuote?: boolean) => void;
  onClose: () => void;
  translation?: SelectionTranslation;
}

export function TextSelectionToolbar({ selectedText, x, y, bottom, onSaveHighlight, onClose, translation }: TextSelectionToolbarProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(120);
  // The note box and a translation make it taller, so it is measured as it changes.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    setHeight(el.offsetHeight);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => setHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const [showNoteInput, setShowNoteInput] = useState(false);
  const [showTranslation, setShowTranslation] = useState(false);
  const translate = useTranslatePassage(translation?.editionId);
  const language = translation?.language ?? null;
  const slow = useElapsedFlag(translate.isPending, 12_000);
  const rtl = Boolean(language && translation?.languages.find((l) => l.code === language)?.rtl);

  function runTranslation(code: string) {
    translate.mutate({ text: selectedText, targetLanguage: code });
  }

  function toggleTranslation() {
    const opening = !showTranslation;
    setShowTranslation(opening);
    setShowNoteInput(false);
    // With a language already chosen, asking to translate is the whole request.
    if (opening && translation?.state === 'ready' && language && selectedText.length <= MAX_TRANSLATABLE_SELECTION && !translate.data) {
      runTranslation(language);
    }
  }
  const [noteText, setNoteText] = useState('');
  const [selectedColor, setSelectedColor] = useState<HighlightColor>('yellow');

  const colors: HighlightColor[] = ['yellow', 'green', 'blue', 'pink', 'orange'];

  function handleHighlight(color: HighlightColor) {
    onSaveHighlight(color, noteText.trim() || undefined, false);
    onClose();
  }

  function handleSaveQuote() {
    onSaveHighlight(selectedColor, noteText.trim() || undefined, true);
    onClose();
  }

  // Wide enough for the swatches, both icons and the Quote button on one row; on a narrow screen, the screen.
  const width = Math.min(POPUP_WIDTH, window.innerWidth - 20);
  const left = Math.max(10, Math.min(x - width / 2, window.innerWidth - width - 10));
  const place = popupTop(y, bottom ?? y, height);
  // A small arrow points at the selected words, wherever the popup had to sit.
  const arrowLeft = Math.max(16, Math.min(x - left, width - 16));

  return (
    <div
      ref={ref}
      data-selection-toolbar
      // Pressing a button here must not clear the text selection it acts on (that closed the popup before the click landed).
      onMouseDown={(e) => {
        if (!(e.target instanceof HTMLElement && e.target.closest('input, textarea, select'))) e.preventDefault();
      }}
      style={{ left, top: place.top, width }}
      className="fixed z-50 flex flex-col rounded-xl border border-paper-300 bg-paper-50 p-2 shadow-2xl"
    >
      <span
        aria-hidden="true"
        style={{ left: arrowLeft - 6, [place.above ? 'bottom' : 'top']: -7 }}
        className={`absolute h-3 w-3 rotate-45 bg-paper-50 ${place.above ? 'border-b border-r border-paper-300' : 'border-l border-t border-paper-300'}`}
      />
      <div className="flex items-center justify-between border-b border-paper-200 pb-1.5 mb-1.5 px-1">
        <span className="min-w-0 flex-1 truncate pr-2 text-[11px] font-bold text-paper-700">
          &quot;{selectedText}&quot;
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-paper-500 hover:bg-paper-100 hover:text-paper-800"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex min-w-0 items-center justify-between gap-2 px-1">
        {/* Highlight Color Swatches */}
        <div className="flex items-center gap-1.5">
          {colors.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => {
                setSelectedColor(c);
                // With the note box open, a colour only picks the colour — "Save Highlight & Note"
                // saves, so a half-written note isn't thrown away by a stray tap (R12-06).
                if (!showNoteInput) handleHighlight(c);
              }}
              style={{ backgroundColor: COLOR_HEX_MAP[c].bg, borderColor: COLOR_HEX_MAP[c].border }}
              className="flex h-6 w-6 items-center justify-center rounded-full border-2 shadow-sm transition-transform hover:scale-110 focus:outline-none"
              title={`Highlight ${c}`}
            >
              {selectedColor === c && <Check className="h-3 w-3 text-paper-900" />}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          {/* Toggle Margin Note Input */}
          <button
            type="button"
            onClick={() => {
              setShowNoteInput((v) => !v);
              setShowTranslation(false);
            }}
            aria-label="Add margin note"
            className={`flex h-7 w-7 items-center justify-center rounded-lg border text-xs transition-colors ${
              showNoteInput ? 'border-moss-300 bg-moss-100 text-moss-900' : 'border-paper-200 text-paper-700 hover:bg-paper-100'
            }`}
            title="Add margin note"
          >
            <FileText className="h-4 w-4" />
          </button>

          {translation && (
            <button
              type="button"
              onClick={toggleTranslation}
              aria-expanded={showTranslation}
              aria-label="Translate the selected text"
              className={`flex h-7 w-7 items-center justify-center rounded-lg border text-xs transition-colors ${
                showTranslation ? 'border-moss-300 bg-moss-100 text-moss-900' : 'border-paper-200 text-paper-700 hover:bg-paper-100'
              }`}
              title="Translate the selected text"
            >
              <Languages className="h-4 w-4" />
            </button>
          )}

          {/* Save Quote Button */}
          <button
            type="button"
            onClick={handleSaveQuote}
            className="flex h-7 shrink-0 items-center gap-1 rounded-lg bg-moss-700 px-2.5 text-xs font-semibold text-paper-50 transition-colors hover:bg-moss-800"
            title="Save as quote"
          >
            <Quote className="h-3.5 w-3.5" />
            <span>Quote</span>
          </button>
        </div>
      </div>

      {showTranslation && translation && (
        <div className="mt-2 flex flex-col gap-1.5 border-t border-paper-200 px-1 pt-2 text-xs text-paper-800">
          {translation.state === 'off' && (
            <p>
              Translation is off.{' '}
              <Link to="/settings" className="font-medium text-moss-700 underline">
                Turn it on in Settings
              </Link>
            </p>
          )}
          {translation.state === 'unavailable' && <p>Translation isn’t set up on this server yet.</p>}
          {translation.state === 'ready' && selectedText.length > MAX_TRANSLATABLE_SELECTION && (
            <p>That is a lot of text at once. Select up to {MAX_TRANSLATABLE_SELECTION.toLocaleString()} characters.</p>
          )}
          {translation.state === 'ready' && selectedText.length <= MAX_TRANSLATABLE_SELECTION && (
            <>
              <label className="flex items-center gap-2">
                <span className="shrink-0 font-medium">Into</span>
                <select
                  value={language ?? ''}
                  onChange={(e) => {
                    const code = e.target.value || null;
                    translation.onLanguageChange(code);
                    translate.reset();
                    if (code) runTranslation(code);
                  }}
                  className="focus-visible:focus-ring w-full rounded-md border border-paper-300 bg-paper-50 px-1.5 py-1 text-xs text-paper-900"
                >
                  <option value="">Choose a language…</option>
                  {translation.languages.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
              {translate.isPending && (
                <p role="status" className="flex items-center gap-2 text-paper-700">
                  <Spinner className="h-3.5 w-3.5" /> Translating…
                  {slow && (
                    <button type="button" onClick={() => translate.reset()} className="font-medium text-moss-700 underline">
                      Taking a while — cancel
                    </button>
                  )}
                </p>
              )}
              {translate.data && (
                <p dir={rtl ? 'rtl' : undefined} className="max-h-40 select-text overflow-y-auto whitespace-pre-line text-sm leading-relaxed text-paper-900">
                  {translate.data.text}
                </p>
              )}
              {translate.isError && (
                <p role="alert" className="text-ember-600">
                  {errorMessage(translate.error, 'Could not translate this.')}{' '}
                  {language && (
                    <button type="button" onClick={() => runTranslation(language)} className="font-medium underline">
                      Try again
                    </button>
                  )}
                </p>
              )}
              {translate.data && <p className="text-[11px] text-paper-600">Machine translation by AI. It can contain mistakes.</p>}
            </>
          )}
        </div>
      )}

      {showNoteInput && (
        <div className="mt-2 flex flex-col gap-1.5 border-t border-paper-200 pt-2 px-1">
          <textarea
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            placeholder="Write your thoughts or note..."
            rows={2}
            className="w-full rounded-md border border-paper-300 bg-paper-100 p-1.5 text-xs text-paper-900 focus:border-moss-600 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => handleHighlight(selectedColor)}
            className="self-end rounded-md bg-moss-700 px-2.5 py-1 text-[11px] font-semibold text-paper-50 hover:bg-moss-800"
          >
            Save Highlight &amp; Note
          </button>
        </div>
      )}
    </div>
  );
}
