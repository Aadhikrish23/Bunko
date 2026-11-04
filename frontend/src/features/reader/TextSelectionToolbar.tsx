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
function popupTop(top: number, bottom: number, height: number): number {
  const above = top - height - 10;
  if (above >= 10) return above;
  const below = bottom + 10;
  return Math.min(below, Math.max(10, window.innerHeight - height - 10));
}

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

  return (
    <div
      ref={ref}
      data-selection-toolbar
      style={{ left: Math.max(10, Math.min(x - 144, window.innerWidth - 298)), top: popupTop(y, bottom ?? y, height) }}
      className="fixed z-50 flex flex-col rounded-xl border border-paper-300 bg-paper-50/95 p-2 shadow-2xl backdrop-blur transition-all w-72"
    >
      <div className="flex items-center justify-between border-b border-paper-200 pb-1.5 mb-1.5 px-1">
        <span className="text-[11px] font-bold text-paper-700 truncate max-w-[180px]">
          &quot;{selectedText}&quot;
        </span>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-0.5 text-paper-400 hover:text-paper-700 hover:bg-paper-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex items-center justify-between gap-2 px-1">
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
              className="h-6 w-6 rounded-full border-2 transition-transform hover:scale-110 focus:outline-none shadow-sm flex items-center justify-center"
              title={`Highlight ${c}`}
            >
              {selectedColor === c && <Check className="h-3 w-3 text-paper-900" />}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1">
          {/* Toggle Margin Note Input */}
          <button
            type="button"
            onClick={() => {
              setShowNoteInput((v) => !v);
              setShowTranslation(false);
            }}
            className={`rounded-lg p-1.5 text-xs transition-colors ${
              showNoteInput ? 'bg-moss-100 text-moss-900 font-bold' : 'text-paper-600 hover:bg-paper-100'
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
              className={`flex items-center gap-1 rounded-lg px-1.5 py-1.5 text-xs transition-colors ${
                showTranslation ? 'bg-moss-100 font-bold text-moss-900' : 'text-paper-600 hover:bg-paper-100'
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
            className="flex items-center gap-1 rounded-lg bg-moss-700 px-2 py-1 text-xs font-semibold text-paper-50 hover:bg-moss-800 transition-colors"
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
