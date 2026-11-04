import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { FloatingPanel } from '../../components/ui/FloatingPanel';
import { Spinner } from '../../components/ui/Spinner';
import { useAiStatus, useRequestTranslation, useTranslatePages } from '../../lib/api/ai';
import type { ChapterTranslation } from '../../lib/api/types';
import { errorMessage } from '../../lib/error-message';
import { useElapsedFlag } from '../../lib/use-elapsed-flag';
import { chapterTranslationState, isRtl, progressLabel } from './translation-view';

interface TranslatePanelProps {
  editionId: string;
  /** The text of each page on screen (one, or two in a spread); null when the view has no pages (scroll mode, cover). */
  pageTexts: string[] | null;
  chapter: { structuralId: string; label: string; length: number } | null;
  language: string | null;
  onLanguageChange: (code: string | null) => void;
  showTranslated: boolean;
  onShowTranslatedChange: (show: boolean) => void;
  translations: ChapterTranslation[] | undefined;
  onClose: () => void;
}

// The reader's translation controls (SRS §20.5): pick a language, translate the page you are on
// (small, quick, and kept so turning back is free), or the whole chapter, and switch between the
// original and a translated chapter. Selected text is translated from the selection popup.
// Sending text happens only on a button press.
export function TranslatePanel({
  editionId,
  pageTexts,
  chapter,
  language,
  onLanguageChange,
  showTranslated,
  onShowTranslatedChange,
  translations,
  onClose,
}: TranslatePanelProps) {
  const status = useAiStatus();
  const request = useRequestTranslation(editionId);
  const passage = useTranslatePages(editionId);
  const state = chapterTranslationState(translations, chapter?.structuralId ?? null);
  const slow = useElapsedFlag(passage.isPending, 12_000);

  // A translation belongs to the page it was made for; turning the page (or changing language) clears it.
  const resetPassage = passage.reset;
  const pageKey = pageTexts ? JSON.stringify(pageTexts) : null;
  useEffect(() => {
    resetPassage();
  }, [pageKey, language, resetPassage]);
  const pageLength = pageTexts?.reduce((total, text) => total + text.length, 0) ?? 0;

  function translateChapter() {
    if (!chapter || !language) return;
    request.mutate({ structuralId: chapter.structuralId, targetLanguage: language });
  }

  function translatePage() {
    if (!pageTexts || !language) return;
    passage.mutate({ texts: pageTexts, targetLanguage: language });
  }

  let body: ReactNode;
  if (status.isLoading) {
    body = <Spinner className="mx-auto my-4 h-5 w-5" />;
  } else if (status.isError || !status.data) {
    body = <ErrorBanner message={errorMessage(status.error, 'Could not load translation settings.')} />;
  } else if (!status.data.consent.translation) {
    body = (
      <p className="text-sm text-paper-700">
        Translation is off. It sends the text of the page, selection or chapter you ask about to NVIDIA’s AI service,
        so it needs your go-ahead first.{' '}
        <Link to="/settings" className="font-medium text-moss-700 underline">
          Turn it on in Settings
        </Link>
      </p>
    );
  } else if (!status.data.available.translation) {
    body = <p className="text-sm text-paper-700">Translation isn’t set up on this server yet.</p>;
  } else {
    const languageName = status.data.translationLanguages.find((l) => l.code === language)?.name;
    const rtl = isRtl(status.data.translationLanguages, language);
    body = (
      <div className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-xs font-medium text-paper-700">
          Translate into
          <select
            value={language ?? ''}
            onChange={(e) => onLanguageChange(e.target.value || null)}
            className="focus-visible:focus-ring rounded-md border border-paper-300 bg-paper-50 px-2 py-1.5 text-sm text-paper-900"
          >
            <option value="">— Original only —</option>
            {status.data.translationLanguages.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
        </label>

        {language && (
          <section aria-label="This page" className="rounded-md border border-paper-200 bg-paper-100/60 p-3 text-sm text-paper-800">
            <p className="mb-1 font-medium">This page</p>
            {pageTexts === null ? (
              <p className="text-xs text-paper-600">
                Page translation works in the page views. In scroll mode, select a passage and choose Translate.
              </p>
            ) : (
              <>
                {!passage.data && !passage.isPending && (
                  <p className="mb-2 text-xs text-paper-600">
                    Sends this page’s text ({pageLength.toLocaleString()} characters) to NVIDIA to translate into{' '}
                    {languageName}.
                  </p>
                )}
                {passage.isPending && (
                  <p className="flex items-center gap-2 text-xs text-paper-700" role="status">
                    <Spinner className="h-3.5 w-3.5" /> Translating this page…
                  </p>
                )}
                {passage.isPending && slow && (
                  <p className="mt-1 text-xs text-paper-600">
                    {languageName} can take longer than other languages.{' '}
                    <button type="button" onClick={() => passage.reset()} className="font-medium text-moss-700 underline">
                      Cancel
                    </button>
                  </p>
                )}
                {passage.data && (
                  <p dir={rtl ? 'rtl' : undefined} className="max-h-64 select-text overflow-y-auto whitespace-pre-line text-sm leading-relaxed text-paper-900">
                    {passage.data.text}
                  </p>
                )}
                {passage.isError && (
                  <p role="alert" className="mb-2 text-xs text-ember-600">
                    {errorMessage(passage.error, 'Could not translate this page.')}
                  </p>
                )}
                {!passage.isPending && !passage.data && (
                  <Button size="sm" onClick={translatePage} disabled={pageLength === 0}>
                    {passage.isError ? 'Try again' : 'Translate this page'}
                  </Button>
                )}
              </>
            )}
          </section>
        )}

        {language && chapter && (
          <section aria-label="This chapter" className="rounded-md border border-paper-200 bg-paper-100/60 p-3 text-sm text-paper-800">
            <p className="mb-2 truncate font-medium" title={chapter.label}>
              {chapter.label}
            </p>
            {state.kind === 'none' && (
              <>
                <p className="mb-2 text-xs text-paper-600">
                  Or translate the whole chapter ({chapter.length.toLocaleString()} characters) to read it here in{' '}
                  {languageName}. This takes longer.
                </p>
                <Button size="sm" variant="secondary" onClick={translateChapter} isLoading={request.isPending} disabled={chapter.length === 0}>
                  Translate this chapter
                </Button>
              </>
            )}
            {state.kind === 'pending' && (
              <p className="flex items-center gap-2 text-xs text-paper-700" role="status">
                <Spinner className="h-3.5 w-3.5" /> {progressLabel(state)}
              </p>
            )}
            {state.kind === 'ready' && (
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={showTranslated} onChange={(e) => onShowTranslatedChange(e.target.checked)} />
                Show the translation
              </label>
            )}
            {state.kind === 'stale' && (
              <>
                <p className="mb-2 text-xs text-paper-600">This chapter’s text has changed since it was translated.</p>
                <Button size="sm" variant="secondary" onClick={translateChapter} isLoading={request.isPending}>
                  Translate again
                </Button>
              </>
            )}
            {state.kind === 'failed' && (
              <>
                <p className="mb-2 text-xs text-ember-600">{state.message}</p>
                <Button size="sm" variant="secondary" onClick={translateChapter} isLoading={request.isPending}>
                  Try again
                </Button>
              </>
            )}
          </section>
        )}

        {request.isError && <ErrorBanner message={errorMessage(request.error, 'Could not start the translation.')} />}

        <p className="text-xs leading-relaxed text-paper-600">
          Machine translation by AI. It can contain mistakes, and highlights and quotes are saved from the original
          text.
        </p>
      </div>
    );
  }

  return (
    <FloatingPanel title="Translate" onClose={onClose} storageKey="bunko:reader-translate-position" width={340}>
      {body}
    </FloatingPanel>
  );
}
