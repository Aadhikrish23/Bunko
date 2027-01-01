import { host } from '../../lib/host';
import {
  Bookmark as BookmarkIcon,
  ChevronLeft,
  ChevronRight,
  Highlighter,
  Languages,
  List,
  MapPinOff,
  MoreHorizontal,
  Music,
  NotebookPen,
  Search,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent,
} from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { AssistantDrawer } from '../assistant/AssistantDrawer';
import { AssistantLauncher } from '../assistant/AssistantLauncher';
import { useAssistantPageBook } from '../assistant/AssistantPageContext';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { PageSpinner, Spinner } from '../../components/ui/Spinner';
import { ApiError, api } from '../../lib/api/client';
import { useChapters, useReaderManifest } from '../../lib/api/reader';
import { useEndSession, usePauseActiveSession, useReportProgress } from '../../lib/api/sessions';
import {
  useAnnotations,
  useCreateAnnotation,
  useDeleteAnnotation,
  useUpdateAnnotation,
} from '../../lib/api/annotations';
import { useCreateNote } from '../../lib/api/notes';
import type { NoteScope, ReadingSession } from '../../lib/api/types';
import { useAddBookmark, useBookmarks, useRemoveBookmark } from '../../lib/api/bookmarks';
import { useAiStatus, useTranslations } from '../../lib/api/ai';
import { useUpdateWorkStatus, useWork } from '../../lib/api/works';
import { COLOR_HEX_MAP, type HighlightColor } from '../../lib/annotation-colors';
import { errorMessage } from '../../lib/error-message';
import { isOfflineSessionId } from '../../lib/offline/local-sessions';
import { useDebouncedCallback } from '../../lib/use-debounced-callback';
import { usePrefersReducedMotion } from '../../lib/use-reduced-motion';
import { TranslatePanel } from '../ai/TranslatePanel';
import { applyTranslations, isRtl, translationsKey, usableTranslations } from '../ai/translation-view';
import { NoteComposerModal } from '../notes/NoteComposerModal';
import { ReaderSoundtrack } from '../soundtrack/ReaderSoundtrack';
import { AnnotationsDrawer } from './AnnotationsDrawer';
import { CorrectPositionDialog } from './CorrectPositionDialog';
import { InBookSearchDrawer, type SearchMatch } from './InBookSearchDrawer';
import { ReaderProgressScrubber } from './ReaderProgressScrubber';
import { ReaderSettingsDrawer } from './ReaderSettingsDrawer';
import { ReflectionPrompt } from './ReflectionPrompt';
import { TextSelectionToolbar } from './TextSelectionToolbar';
import {
  loadReaderSettings,
  saveReaderSettings,
  THEME_STYLES,
  type MarginSize,
  type ReaderFontFamily,
  type ReaderSettings,
} from './reader-settings';
import {
  createMeasurer,
  findPassage,
  pageForOffset,
  segmentFragment,
  splitParagraphs,
  type Mark,
  type PageFragment,
} from './flow-layout';
import { showsHeading } from './headings';
import { PageTurner } from './PageTurner';
import { inSlices } from './in-slices';
import { unwrapLines } from './pdf-reflow';

const PROGRESS_DEBOUNCE_MS = 4000;


const FONT_FAMILY_STACK: Record<ReaderFontFamily, string> = {
  serif: "'Lora', Georgia, 'Times New Roman', serif",
  sans: "'Inter', system-ui, -apple-system, sans-serif",
  mono: "'Courier New', Courier, monospace",
};

// Page padding as a fraction of the page's width (CSS resolves a percentage padding on all
// four sides against the width), so the measured text box matches the rendered one.
const MARGIN_SIZE_FRACTION: Record<MarginSize, number> = {
  compact: 0.06,
  standard: 0.08,
  wide: 0.12,
};

// Shared by the rendered page and the offscreen measurer: they must lay out identically.
const HEADING_CLASS = 'mb-4 font-display';
const TRANSLATION_LABEL_CLASS = 'mb-3 text-xs italic opacity-70';
const PARAGRAPH_GAP = '0.7em';

// About 230 words a minute.
const READING_CHARS_PER_MINUTE = 1400;
// Below this width the book is one page at a time, filling the screen.
const SINGLE_PAGE_BELOW_PX = 768;

interface FlowPage {
  chapterOrder: number;
  chapterLabel: string;
  structuralId: string;
  isChapterStart: boolean;
  fragments: PageFragment[];
  /** Chapter offset where the page starts. */
  start: number;
  // True only for the book's very first unit when it has no extractable
  // text — an EPUB's image-only cover/front-matter spine item, almost
  // always. Chapter-text extraction strips all images (see epub-indexer.ts),
  // so that unit's text is always empty; without this, the reader's very
  // first page would just be blank instead of showing the cover art the
  // rest of the app already has (Work.coverImageUrl).
  isCoverPlaceholder: boolean;
  // A machine translation is shown instead of the book's text (Phase 11).
  translated: boolean;
}

function tint(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode: the server-side position still works.
  }
}

// The unified "personalized book" template for reading extracted
// chapter text — the same template and page-turn animation regardless of
// whether the source was a PDF or an EPUB, since both feed it the same
// shape (Chapter[] from GET /editions/:id/chapters). This is the only
// reader: the separate original-file (PdfReader/EpubReader) view was removed.
//
// Position is a chapter (structuralId, what the server and the continuity
// engine key on) plus a character offset inside it (kept on this device),
// so a change of font size or window lands on the same passage.
/** A toolbar button's place in the phone's bottom row. */
const DOCKED = 'max-sm:fixed max-sm:bottom-0 max-sm:z-20 max-sm:flex max-sm:h-14 max-sm:w-1/5 max-sm:flex-col max-sm:items-center max-sm:justify-center max-sm:gap-0.5 max-sm:text-[10px]';

export function FlowReaderPage() {
  const { editionId } = useParams<{ editionId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const routerState = location.state as
    | { journeyId?: string | null; coverImageUrl?: string | null; annotationId?: string | null; startOver?: boolean }
    | null;
  const journeyId = routerState?.journeyId ?? null;
  const coverImageUrl = routerState?.coverImageUrl ?? null;

  const manifest = useReaderManifest(editionId);
  const chapters = useChapters(editionId);
  const reportProgress = useReportProgress();
  const endSession = useEndSession();
  const pauseActiveSession = usePauseActiveSession();

  const settingsInitial = useMemo(() => loadReaderSettings(), []);
  const [settings, setSettings] = useState<ReaderSettings>(settingsInitial);
  const theme = THEME_STYLES[settings.theme];
  // The bars around the book follow its paper, and the app's colour names with them (data-theme on the root),
  // so hover states and panels never mix a light reader with dark controls.
  const chrome = theme;
  const isContinuous = settings.pageTurnMode === 'continuous';
  // SRS §31 — OS reduce-motion preference. Treated the same as Paginated
  // mode everywhere a page turn would otherwise animate: instant index
  // jump instead of an animated turn.
  const reducedMotion = usePrefersReducedMotion();
  const useInstantPageTurns = isContinuous ? false : settings.pageTurnMode === 'paginated' || reducedMotion;

  const currentPositionRef = useRef<string | null>(null);
  const currentOffsetRef = useRef(0);
  const hasResolvedInitialPosition = useRef(false);
  const [positionResolved, setPositionResolved] = useState(false);

  // The live session can change under the page: a tab left in the background is paused and
  // resumed (or replaced, once the grace window has passed).
  const sessionIdRef = useRef<string | null>(null);
  const closedRef = useRef(false);
  useEffect(() => {
    if (manifest.data) sessionIdRef.current = manifest.data.sessionId;
  }, [manifest.data?.sessionId]); // eslint-disable-line react-hooks/exhaustive-deps

  const [showSettingsDrawer, setShowSettingsDrawer] = useState(false);
  const [showSearchDrawer, setShowSearchDrawer] = useState(false);
  const [showAnnotationsDrawer, setShowAnnotationsDrawer] = useState(false);
  const [showChapterList, setShowChapterList] = useState(false);
  const [showBookmarks, setShowBookmarks] = useState(false);
  const [showCorrection, setShowCorrection] = useState(false);
  const [showNoteComposer, setShowNoteComposer] = useState(false);
  const [showSoundtrack, setShowSoundtrack] = useState(false);
  const [showTranslatePanel, setShowTranslatePanel] = useState(false);
  const [showMore, setShowMore] = useState(false);
  // One panel at a time over the book: opening one closes the others (the one that just opened stays).
  const panelFlags = [showSettingsDrawer, showSearchDrawer, showAnnotationsDrawer, showChapterList, showBookmarks, showTranslatePanel, showSoundtrack];
  const previousPanelFlags = useRef(panelFlags);
  useEffect(() => {
    const previous = previousPanelFlags.current;
    previousPanelFlags.current = panelFlags;
    const justOpened = panelFlags.findIndex((open, i) => open && !previous[i]);
    if (justOpened < 0) return;
    const closers = [setShowSettingsDrawer, setShowSearchDrawer, setShowAnnotationsDrawer, setShowChapterList, setShowBookmarks, setShowTranslatePanel, setShowSoundtrack];
    closers.forEach((close, i) => {
      if (i !== justOpened && panelFlags[i]) close(false);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, panelFlags);
  // A search match marked for a moment after jumping to it.
  const [flash, setFlash] = useState<{ structuralId: string; start: number; end: number } | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const work = useWork(manifest.data?.workId);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const updateStatus = useUpdateWorkStatus();
  const [currentStructuralId, setCurrentStructuralId] = useState<string | null>(null);
  // The Assistant knows which book, and which chapter, is open: "this chapter" means something to it.
  useAssistantPageBook(manifest.data?.workId, currentStructuralId ?? undefined);

  // Chapter translation (SRS §20.5, T-091): the chosen language is
  // remembered per edition on this device; the translations themselves
  // come from the server.
  const [translationLanguage, setTranslationLanguage] = useState<string | null>(() =>
    editionId ? readLocal(`bunko_translate_lang_${editionId}`) : null,
  );
  const [showTranslated, setShowTranslated] = useState(true);
  const aiStatus = useAiStatus();
  const translations = useTranslations(editionId, translationLanguage);
  const usable = usableTranslations(translations.data);
  const usableKey = translationsKey(usable);
  const translationRtl = isRtl(aiStatus.data?.translationLanguages, translationLanguage);
  const translationLanguageName = aiStatus.data?.translationLanguages.find((l) => l.code === translationLanguage)?.name;
  const translationLabelText = `Machine translation${translationLanguageName ? ` into ${translationLanguageName}` : ''} — may contain mistakes.`;

  function changeTranslationLanguage(code: string | null) {
    setTranslationLanguage(code);
    setShowTranslated(true);
    if (!editionId) return;
    try {
      if (code) localStorage.setItem(`bunko_translate_lang_${editionId}`, code);
      else localStorage.removeItem(`bunko_translate_lang_${editionId}`);
    } catch {
      // ignore
    }
  }
  const annotationsQuery = useAnnotations(editionId);
  const annotations = useMemo(() => annotationsQuery.data ?? [], [annotationsQuery.data]);
  const createAnnotation = useCreateAnnotation(editionId);
  const updateAnnotation = useUpdateAnnotation(editionId);
  const deleteAnnotation = useDeleteAnnotation(editionId);
  const createNote = useCreateNote(manifest.data?.workId);
  const bookmarks = useBookmarks(editionId).data ?? [];
  const addBookmark = useAddBookmark(editionId);
  const removeBookmark = useRemoveBookmark(editionId);
  const [activeSelection, setActiveSelection] = useState<{ text: string; x: number; y: number; bottom: number; position: string } | null>(
    null
  );
  const [endedSession, setEndedSession] = useState<{ durationSeconds: number | null; endPosition?: string } | null>(null);
  const [reflectionError, setReflectionError] = useState<string | null>(null);

  const [containerSize, setContainerSize] = useState({ width: 600, height: 800 });
  const committedSizeRef = useRef({ width: 600, height: 800 });
  // The book isn't laid out until the container has been measured once: mounting the flipbook
  // at the placeholder size above made it initialise as a single portrait page, which then
  // stayed that way after the real size arrived (R12-07) — most visibly on coming back from
  // the original-file view, where everything else is already cached and the first render
  // happens before any measurement.
  const sizeMeasuredRef = useRef(false);
  const [sizeMeasured, setSizeMeasured] = useState(false);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const [currentPageIndex, setCurrentPageIndex] = useState(0);

  // The cover is shown as its own full-bleed "closed book" screen rather
  // than inside the flipbook's two-page spread; coverOpened flips true once
  // the reader taps through it.
  const [coverOpened, setCoverOpened] = useState(false);

  // Continuous ("Scroll") mode renders every chapter's full text in one
  // scrollable column instead of the flipbook.
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const chapterSectionRefs = useRef<Map<string, HTMLElement>>(new Map());
  // A timer, not requestAnimationFrame: frames don't run in a background tab, which would
  // leave the throttle stuck and position tracking dead (R4-03).
  const scrollTimerRef = useRef<number | null>(null);
  // False while the only scrolling is the app's own (opening at a place): reading the place back from those
  // pixels would land a page or so earlier. A wheel, touch, click or key from the reader makes it theirs.
  const readerScrolledRef = useRef(false);
  const [scrollProgressPercent, setScrollProgressPercent] = useState(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  // Pages are measured with the real fonts; re-measure once they've loaded.
  const [fontsVersion, setFontsVersion] = useState(0);
  useEffect(() => {
    const fonts = document.fonts;
    if (!fonts) return;
    let alive = true;
    const bump = () => {
      if (alive) setFontsVersion((v) => v + 1);
    };
    void fonts.ready.then(bump);
    fonts.addEventListener?.('loadingdone', bump);
    return () => {
      alive = false;
      fonts.removeEventListener?.('loadingdone', bump);
    };
  }, []);

  const debouncedReportProgress = useDebouncedCallback((sessionId: string, position: string) => {
    reportProgress.mutate({ sessionId, position });
  }, PROGRESS_DEBOUNCE_MS);

  function handlePositionChange(structuralId: string, offset = 0) {
    currentPositionRef.current = structuralId;
    currentOffsetRef.current = offset;
    setCurrentStructuralId(structuralId);
    if (editionId) {
      writeLocal(`bunko_flow_pos_${editionId}`, structuralId);
      writeLocal(`bunko_flow_off_${editionId}`, String(offset));
    }
    if (sessionIdRef.current) debouncedReportProgress(sessionIdRef.current, structuralId);
  }

  // A callback ref, because the container only mounts after the loading
  // renders; a plain ref + mount effect would never see it.
  const containerCallbackRef = useCallback((el: HTMLDivElement | null) => {
    resizeObserverRef.current?.disconnect();
    resizeObserverRef.current = null;
    if (!el) return;
    let settle: number | undefined;
    const commit = (width: number, height: number) => {
      sizeMeasuredRef.current = true;
      setSizeMeasured(true);
      committedSizeRef.current = { width, height };
      setContainerSize({ width: Math.max(200, width), height: Math.max(200, height) });
    };
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      // The first real measurement is taken at once, and is what lets the book render at all (R12-07).
      if (!sizeMeasuredRef.current) return commit(width, height);
      // Later ones once the window has stopped moving, and exactly: a size left a few pixels stale breaks the
      // pages in other places, and the reader comes back to a different spread.
      clearTimeout(settle);
      settle = window.setTimeout(() => {
        const committed = committedSizeRef.current;
        if (Math.abs(width - committed.width) >= 2 || Math.abs(height - committed.height) >= 2) commit(width, height);
      }, 150);
    });
    observer.observe(el);
    resizeObserverRef.current = observer;
  }, []);

  // No separate unmount effect to disconnect the observer: the callback ref above already does
  // when React detaches it, and an extra cleanup effect also fired during StrictMode's
  // mount/unmount/mount check, disconnecting an observer nothing re-created (R12-07).

  useEffect(
    () => () => {
      if (scrollTimerRef.current != null) clearTimeout(scrollTimerRef.current);
    },
    []
  );

  // Time away from the book isn't reading time (SRS §12.8): a hidden tab pauses the session
  // and coming back resumes it. Leaving the reader without closing it pauses it too, so it
  // never blocks a session on another book.
  const copyId = manifest.data?.copyId;
  useEffect(() => {
    if (!copyId) return;
    const live = () => {
      const id = sessionIdRef.current;
      return id && !isOfflineSessionId(id) && !closedRef.current ? id : null;
    };
    function onVisibility() {
      const id = live();
      if (!id) return;
      if (document.visibilityState === 'hidden') {
        api.post(`/reading-sessions/${id}/pause`).catch(() => undefined);
      } else {
        api
          .post<ReadingSession>('/reading-sessions', { copyId })
          .then((session) => {
            sessionIdRef.current = session.id;
          })
          .catch(() => undefined);
      }
    }
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      const id = live();
      if (id) api.post(`/reading-sessions/${id}/pause`).catch(() => undefined);
    };
  }, [copyId]);

  // Two pages side by side in A4 proportions on a wide screen; one page
  // filling the screen on a phone.
  const isSinglePage = containerSize.width < SINGLE_PAGE_BELOW_PX;
  const CANVAS_MARGIN = isSinglePage ? 8 : 48;
  const availW = Math.max(200, containerSize.width - CANVAS_MARGIN * 2);
  const availH = Math.max(200, containerSize.height - CANVAS_MARGIN * 2);

  function fitA4(maxWidth: number): { width: number; height: number } {
    let width = maxWidth;
    let height = width * Math.SQRT2;
    if (height > availH) {
      height = availH;
      width = height / Math.SQRT2;
    }
    return { width: Math.round(width), height: Math.round(height) };
  }

  const spreadFit = isSinglePage
    ? { width: Math.round(Math.min(availW, 640)), height: Math.round(availH) }
    : fitA4(Math.min(availW / 2, 560));
  const bookWidth = Math.max(200, spreadFit.width);
  const bookHeight = Math.max(300, spreadFit.height);

  const coverFit = fitA4(Math.min(availW, 640));
  const coverWidth = Math.max(220, coverFit.width);
  const coverHeight = Math.max(320, coverFit.height);

  const brightnessFilter = `brightness(${settings.brightness}%)`;
  const warmthFilter = settings.temperature > 0 ? ` sepia(${(settings.temperature / 100) * 0.5})` : '';
  const pageFilterStyle = { filter: `${brightnessFilter}${warmthFilter}` };

  // Chapter titles sit a step above the body text at every font size (R4-16).
  const headingStyle = {
    fontFamily: FONT_FAMILY_STACK[settings.fontFamily],
    fontSize: `${1.3 * settings.fontScale}rem`,
    lineHeight: '1.3',
  };

  const pageTextStyle: CSSProperties = {
    fontSize: `${0.95 * settings.fontScale}rem`,
    fontFamily: FONT_FAMILY_STACK[settings.fontFamily],
    lineHeight: settings.lineHeight,
  };

  // Keyed on usableKey, not the query data: progress polling returns new
  // objects every few seconds, and re-paginating on each would keep
  // throwing the reader back to the chapter start.
  const displayChapters = useMemo(
    () =>
      applyTranslations(chapters.data?.chapters ?? [], usable, showTranslated && translationLanguage !== null)
        .map((ch) => (chapters.data?.format === 'PDF' && !ch.translated ? { ...ch, text: unwrapLines(ch.text) } : ch))
        .sort((a, b) => a.order - b.order),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chapters.data, usableKey, showTranslated, translationLanguage],
  );

  // Laid out in short turns: a book of thousands of pages opens at the reader's place while the rest follows.
  const [pages, setPages] = useState<FlowPage[]>([]);
  const [laidOut, setLaidOut] = useState(1);
  useEffect(() => {
    if (displayChapters.length === 0 || manifest.isLoading) return;
    const pad = bookWidth * MARGIN_SIZE_FRACTION[settings.marginSize];
    const measurer = createMeasurer({
      width: bookWidth - 2 * pad,
      height: bookHeight - 2 * pad - 1,
      fontFamily: FONT_FAMILY_STACK[settings.fontFamily],
      fontSize: `${0.95 * settings.fontScale}rem`,
      lineHeight: settings.lineHeight,
      gap: PARAGRAPH_GAP,
    });
    const result: FlowPage[] = [];
    const wanted = currentPositionRef.current ?? (editionId ? readLocal(`bunko_flow_pos_${editionId}`) : null) ?? manifest.data?.startPosition;
    const stop = inSlices({
      count: displayChapters.length,
      needed: displayChapters.findIndex((ch) => ch.structuralId === wanted),
      step: (chapterIndex) => {
        const chapter = displayChapters[chapterIndex]!;
        const isCoverPlaceholder = chapterIndex === 0 && chapter.text.trim().length === 0;
        const heading = () => {
          const h = document.createElement('h2');
          h.className = HEADING_CLASS;
          Object.assign(h.style, headingStyle);
          h.textContent = chapter.label;
          const title = showsHeading(chapter.label) ? [h] : [];
          if (!chapter.translated) return title;
          const label = document.createElement('p');
          label.className = TRANSLATION_LABEL_CLASS;
          label.textContent = translationLabelText;
          return [...title, label];
        };
        const chapterLayout = isCoverPlaceholder ? [{ fragments: [], start: 0 }] : measurer.layoutChapter(chapter.text, heading);
        chapterLayout.forEach((page, i) => {
          result.push({
            chapterOrder: chapter.order,
            chapterLabel: chapter.label,
            structuralId: chapter.structuralId,
            isChapterStart: i === 0,
            fragments: page.fragments,
            start: page.start,
            isCoverPlaceholder,
            translated: chapter.translated,
          });
        });
      },
      publish: (done) => {
        setPages(result.slice());
        setLaidOut(done / displayChapters.length);
      },
    });
    return () => {
      stop();
      measurer.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manifest.isLoading, displayChapters, bookWidth, bookHeight, settings.fontScale, settings.lineHeight, settings.marginSize, settings.fontFamily, fontsVersion, translationLabelText]);

  const pendingJumpRef = useRef<{ structuralId: string; offset: number } | null>(null);
  const pagesRef = useRef<FlowPage[]>([]);
  pagesRef.current = pages;

  // Each chapter's first page index and where each of its pages starts.
  const chapterPages = useMemo(() => {
    const map = new Map<string, { first: number; starts: number[] }>();
    pages.forEach((page, i) => {
      const entry = map.get(page.structuralId);
      if (entry) entry.starts.push(page.start);
      else map.set(page.structuralId, { first: i, starts: [page.start] });
    });
    return map;
  }, [pages]);

  function pageIndexFor(structuralId: string, offset: number): number | null {
    const entry = chapterPages.get(structuralId);
    return entry ? entry.first + pageForOffset(entry.starts, offset) : null;
  }

  // Character totals behind the progress bar and the time-left estimate, so neither depends
  // on font size or window size (R2-16).
  const charIndex = useMemo(() => {
    const before = new Map<string, number>();
    let total = 0;
    for (const chapter of displayChapters) {
      before.set(chapter.structuralId, total);
      total += chapter.text.length;
    }
    return { before, total };
  }, [displayChapters]);

  // Highlights and quotes, located in their chapter's text (R2-01).
  const marksByChapter = useMemo(() => {
    const texts = new Map((chapters.data?.chapters ?? []).map((c) => [c.structuralId, c.text]));
    const map = new Map<string, Mark[]>();
    for (const annotation of annotations) {
      const text = texts.get(annotation.position);
      const range = text ? findPassage(text, annotation.text) : null;
      if (!range) continue;
      const mark = { ...range, color: annotation.color ?? 'yellow', id: annotation.id, note: Boolean(annotation.note), quote: annotation.kind === 'QUOTE' };
      map.set(annotation.position, [...(map.get(annotation.position) ?? []), mark]);
    }
    return map;
  }, [annotations, chapters.data]);

  const hasCoverPage = Boolean(pages[0]?.isCoverPlaceholder);
  const showCoverSplash = positionResolved && !coverOpened && !isContinuous && hasCoverPage && currentPageIndex === 0;
  const pagesPerView = isSinglePage ? 1 : 2;

  // The first page index of the view (spread) holding page i.
  function viewStart(i: number): number {
    if (pagesPerView === 1) return i;
    if (hasCoverPage) return i === 0 ? 0 : i - ((i - 1) % 2);
    return i - (i % 2);
  }

  function adjacentView(delta: 1 | -1): number {
    const start = viewStart(currentPageIndex);
    if (pagesPerView === 1) return start + delta;
    if (delta === 1) return hasCoverPage && start === 0 ? 1 : start + 2;
    return hasCoverPage && start <= 1 ? 0 : start - 2;
  }

  // A section's distance from the top of the scrolled content.
  const sectionTop = (container: HTMLElement, section: HTMLElement) =>
    section.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;

  // Scroll mode renders after the position is resolved, so the jump to it happens once the
  // chapters are on screen (R4-03).
  useEffect(() => {
    if (!positionResolved || !isContinuous) return;
    const sid = currentPositionRef.current;
    if (!sid) return;
    const timer = setTimeout(() => scrollToChapter(sid, currentOffsetRef.current, false), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [positionResolved, isContinuous]);

  // In scroll mode a position is a chapter plus how far into its text; that maps to a point
  // inside the chapter's section.
  function scrollToChapter(structuralId: string, offset = 0, smooth = true) {
    const container = scrollContainerRef.current;
    const section = chapterSectionRefs.current.get(structuralId);
    const length = displayChapters.find((c) => c.structuralId === structuralId)?.text.length ?? 0;
    if (container && section) {
      const fraction = length > 0 ? Math.min(1, offset / length) : 0;
      const top = sectionTop(container, section) + fraction * section.offsetHeight - 16;
      container.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' });
      readerScrolledRef.current = false;
    }
    handlePositionChange(structuralId, offset);
  }

  function showPage(target: number) {
    if (target !== 0) setCoverOpened(true);
    setCurrentPageIndex(target);
    const page = pagesRef.current[target];
    if (page) handlePositionChange(page.structuralId, page.start);
  }

  // Not memoized: it closes over handlePositionChange and the current pages.
  function jumpToStructuralId(structuralId: string, offset = 0) {
    if (isContinuous) {
      scrollToChapter(structuralId, offset);
      return;
    }
    const target = pageIndexFor(structuralId, offset);
    // Not laid out yet (a long book is done in turns): gone to when it is.
    pendingJumpRef.current = target == null && laidOut < 1 ? { structuralId, offset } : null;
    if (target == null) return;
    if (target !== 0) setCoverOpened(true);
    setCurrentPageIndex(target);
    // A jump never fires onFlip, so position tracking is updated here.
    handlePositionChange(structuralId, offset);
  }

  // Where to open: this device's saved chapter and offset, else the
  // server-resolved startPosition (last session, or a continuity mapping).
  useEffect(() => {
    if (hasResolvedInitialPosition.current) return;
    if (pages.length === 0 || !chapters.data || manifest.isLoading) return;
    if (routerState?.annotationId && annotationsQuery.isLoading) return;
    // The highlight may be further on than the part laid out so far.
    if (routerState?.annotationId && laidOut < 1) return;
    hasResolvedInitialPosition.current = true;

    const saved = editionId ? readLocal(`bunko_flow_pos_${editionId}`) : null;
    const savedOffset = editionId ? Number(readLocal(`bunko_flow_off_${editionId}`)) || 0 : 0;
    // Opened from a highlight on the book page: at that highlight (R4-10).
    const fromHighlight = routerState?.annotationId ? annotations.find((a) => a.id === routerState.annotationId) : undefined;
    if (fromHighlight) {
      jumpToAnnotation(fromHighlight.position, fromHighlight.id);
    } else {
      // "Read again" on a finished book opens at the beginning.
      const target = routerState?.startOver ? null : (saved ?? manifest.data?.startPosition ?? null);
      if (target) jumpToStructuralId(target, saved ? savedOffset : 0);
    }
    setPositionResolved(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages, laidOut, chapters.data, manifest.isLoading, manifest.data, editionId, annotationsQuery.isLoading]);

  useEffect(() => {
    const pending = pendingJumpRef.current;
    if (pending) jumpToStructuralId(pending.structuralId, pending.offset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages]);

  // A re-layout (font size, margins, window size, fonts loading, a
  // translation) changes every page's contents: stay on the page holding
  // the same passage (R2-12).
  useEffect(() => {
    if (!positionResolved || pages.length === 0) return;
    const sid = currentPositionRef.current;
    const target = sid ? pageIndexFor(sid, currentOffsetRef.current) : null;
    setCurrentPageIndex((idx) => target ?? Math.min(idx, pages.length - 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages]);

  // Switching between the book and continuous scroll mid-session.
  const prevModeRef = useRef(settings.pageTurnMode);
  useEffect(() => {
    if (prevModeRef.current === settings.pageTurnMode) return;
    prevModeRef.current = settings.pageTurnMode;
    if (!positionResolved) return;
    const pos = currentPositionRef.current ?? pages[currentPageIndex]?.structuralId;
    if (!pos) return;
    const offset = currentOffsetRef.current;
    const timer = setTimeout(() => jumpToStructuralId(pos, offset), 50);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.pageTurnMode]);

  const canGoBack = viewStart(currentPageIndex) > 0;
  const canGoForward = adjacentView(1) < pages.length;

  function handlePrevPage() {
    if (canGoBack) showPage(Math.max(0, adjacentView(-1)));
  }

  function handleNextPage() {
    if (canGoForward) showPage(adjacentView(1));
  }

  // Dragging the page's own corner to turn it (T-114, R2-08 follow-up): clicking and dragging
  // through the text selects it instead of turning — but a reader expects to still be able to grab the page
  // corner itself and pull it over, so these two small hotzones (bottom-right next, bottom-left
  // prev) get their own pointer handling, independent of the library's useMouseEvents flag.
  const CORNER_DRAG_COMMIT_PX = 28;
  const cornerDragRef = useRef<{ x: number; corner: 'next' | 'prev' } | null>(null);

  function handleCornerPointerDown(corner: 'next' | 'prev') {
    return (event: ReactPointerEvent<HTMLDivElement>) => {
      // Grabbing the corner is not the start of selecting text.
      event.preventDefault();
      window.getSelection()?.removeAllRanges();
      event.currentTarget.setPointerCapture(event.pointerId);
      cornerDragRef.current = { x: event.clientX, corner };
    };
  }

  function handleCornerPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const start = cornerDragRef.current;
    if (!start) return;
    const dx = event.clientX - start.x;
    // The next-page corner sits at the free (right) edge, so pulling it toward the spine is a
    // leftward drag; the prev-page corner is the mirror image.
    const committed = start.corner === 'next' ? dx < -CORNER_DRAG_COMMIT_PX : dx > CORNER_DRAG_COMMIT_PX;
    if (!committed) return;
    cornerDragRef.current = null;
    if (start.corner === 'next') handleNextPage();
    else handlePrevPage();
  }

  function handleCornerPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    cornerDragRef.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  }

  // Arrow keys and Page Up/Down turn pages (R2-17) unless something else has the keyboard.
  const turnRef = useRef({ prev: handlePrevPage, next: handleNextPage });
  turnRef.current = { prev: handlePrevPage, next: handleNextPage };
  // Escape closes whichever menu is open (R4-13); a click outside closes the dropdowns.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setShowBookmarks(false);
      setShowMore(false);
      setShowChapterList(false);
      setShowTranslatePanel(false);
      setActiveSelection(null); // the highlight popup too (R11-09)
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Scrolling by keyboard is the reader's too.
  useEffect(() => {
    if (!isContinuous) return;
    const mine = () => (readerScrolledRef.current = true);
    window.addEventListener('keydown', mine);
    return () => window.removeEventListener('keydown', mine);
  }, [isContinuous]);

  const keysEnabled = !isContinuous && !showCoverSplash && !showNoteComposer && !endedSession && !activeSelection;
  useEffect(() => {
    if (!keysEnabled) return;
    function onKey(event: KeyboardEvent) {
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'ArrowRight' || event.key === 'PageDown') {
        event.preventDefault();
        turnRef.current.next();
      } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault();
        turnRef.current.prev();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [keysEnabled]);

  function handleOpenCover() {
    showPage(pages.length > 1 ? 1 : 0);
    setCoverOpened(true);
  }

  function handleScrollContainerScroll() {
    if (scrollTimerRef.current != null) return;
    scrollTimerRef.current = window.setTimeout(() => {
      scrollTimerRef.current = null;
      const container = scrollContainerRef.current;
      if (!container) return;
      const { scrollTop, scrollHeight, clientHeight } = container;
      const percent = scrollHeight > clientHeight ? (scrollTop / (scrollHeight - clientHeight)) * 100 : 0;
      setScrollProgressPercent(Math.max(0, Math.min(100, percent)));
      if (!readerScrolledRef.current) return;

      // "Current" section is whichever one's heading has scrolled past the
      // top edge most recently.
      const containerTop = container.getBoundingClientRect().top;
      let currentId: string | null = null;
      let bestTop = -Infinity;
      let earliestId: string | null = null;
      let earliestTop = Infinity;
      chapterSectionRefs.current.forEach((el, id) => {
        const top = el.getBoundingClientRect().top - containerTop;
        if (top <= 16 && top > bestTop) {
          bestTop = top;
          currentId = id;
        }
        if (top < earliestTop) {
          earliestTop = top;
          earliestId = id;
        }
      });
      const targetId: string | null = currentId ?? earliestId;
      if (!targetId) return;
      // How far into that chapter the top of the view is, as a character offset.
      const section = chapterSectionRefs.current.get(targetId);
      const length = displayChapters.find((c) => c.structuralId === targetId)?.text.length ?? 0;
      const into = section ? (container.scrollTop - sectionTop(container, section)) / Math.max(1, section.offsetHeight) : 0;
      handlePositionChange(targetId, Math.round(Math.max(0, Math.min(1, into)) * length));
    }, 100);
  }

  const bookPath = manifest.data?.workId ? `/library/${manifest.data.workId}` : '/shelves';

  async function handleClose() {
    const sessionId = sessionIdRef.current;
    if (!manifest.data || !sessionId) {
      navigate(bookPath);
      return;
    }
    closedRef.current = true;
    // Captured once here and reused for the reflection save below -- the position can keep
    // moving in the background for a moment after close (a late-firing scroll/progress
    // update), and the server only accepts a reflection added after the fact when the
    // position still matches exactly what the session ended at (R5-02).
    const endPosition = currentPositionRef.current ?? undefined;
    try {
      const session = await endSession.mutateAsync({ sessionId, endPosition });
      // Opening a book for a few seconds isn't a reading session: it leaves no journal entry.
      if ((session.durationSeconds ?? 0) < 60 && !isOfflineSessionId(sessionId)) {
        await api.delete(`/reading-sessions/${sessionId}`).catch(() => undefined);
        navigate(bookPath);
        return;
      }
      setEndedSession({ durationSeconds: session.durationSeconds, endPosition });
    } catch {
      navigate(bookPath);
    }
  }

  // The reflection is added to the session that just ended (SRS §12.10), then back to the book.
  async function handleReflectionSubmit(reflection: string | null) {
    const sessionId = sessionIdRef.current;
    if (sessionId && reflection) {
      setReflectionError(null);
      try {
        await endSession.mutateAsync({ sessionId, endPosition: endedSession?.endPosition, reflection });
      } catch (err) {
        setReflectionError(errorMessage(err, 'Your reflection could not be saved.'));
        return;
      }
    }
    navigate(bookPath, { replace: true });
  }

  function handleAddBookmark() {
    if (!editionId || !currentPositionRef.current) return;
    const chapter = chapters.data?.chapters.find((c) => c.structuralId === currentPositionRef.current);
    addBookmark.mutate({ position: currentPositionRef.current, label: chapter?.label ?? 'Bookmark' });
  }

  function handleRemoveBookmark(bookmarkId: string) {
    removeBookmark.mutate(bookmarkId);
  }

  function handleSaveHighlight(color: HighlightColor, note?: string, isQuote?: boolean) {
    if (!editionId || !activeSelection) return;
    createAnnotation.mutate(
      {
        kind: isQuote ? 'QUOTE' : 'HIGHLIGHT',
        position: activeSelection.position,
        text: activeSelection.text,
        color,
        note,
        sessionId: sessionIdRef.current ?? undefined,
      },
      { onSuccess: () => showSaved(isQuote ? 'Quote saved' : 'Highlight saved') },
    );
  }

  function showSaved(message: string) {
    setSavedNotice(message);
    window.setTimeout(() => setSavedNotice(null), 2500);
  }

  function handleSaveNote(body: string, scope: NoteScope) {
    if (!manifest.data) return;
    const position = currentPositionRef.current ?? pagesRef.current[currentPageIndex]?.structuralId;
    createNote.mutate(
      {
        scope,
        body,
        position: scope === 'CHAPTER' ? position ?? undefined : undefined,
        copyId: scope === 'CHAPTER' ? manifest.data.copyId : undefined,
        sessionId: sessionIdRef.current ?? undefined,
      },
      { onSuccess: () => setShowNoteComposer(false) },
    );
  }

  // The popup belongs to the selection: when the selection goes (a click elsewhere), so does it, unless the reader is
  // working inside the popup itself. A new layout moves the text out from under it, so it goes too.
  useEffect(() => {
    function onSelectionChange() {
      if (window.getSelection()?.toString().trim()) return;
      if (document.activeElement?.closest('[data-selection-toolbar]')) return;
      setActiveSelection(null);
    }
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, []);
  useEffect(() => {
    setActiveSelection(null);
  }, [settings, bookWidth, bookHeight]);

  // Opening a panel or the assistant leaves the selection popup behind otherwise.
  useEffect(() => {
    if (showSettingsDrawer || showTranslatePanel || assistantOpen) setActiveSelection(null);
  }, [showSettingsDrawer, showTranslatePanel, assistantOpen]);
  // Going to another chapter leaves the old chapter's selection popup behind otherwise.
  useEffect(() => {
    setActiveSelection(null);
  }, [currentStructuralId]);

  // A drag can end anywhere (below the page, over the counter); the selection is the page's all the same.
  const mouseUpRef = useRef<(event: MouseEvent) => void>(() => undefined);
  useEffect(() => {
    function onMouseUp(event: MouseEvent) {
      mouseUpRef.current(event);
    }
    document.addEventListener('mouseup', onMouseUp);
    return () => document.removeEventListener('mouseup', onMouseUp);
  }, []);

  function handleMouseUp(event?: MouseEvent) {
    // Working inside the popup (its own text, its translation) isn't a new selection.
    if (event?.target instanceof Element && event.target.closest('[data-selection-toolbar]')) return;
    const selection = window.getSelection();
    const text = selection?.toString()?.trim();
    if (!selection || !text) return;
    // Only text in the book is the book's to highlight: not what was typed in a search box or a note.
    const anchor = selection.anchorNode instanceof Element ? selection.anchorNode : selection.anchorNode?.parentElement;
    if (!anchor?.closest('.reader-pages')) return;
    const range = selection.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    const lines = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
    const firstLine = lines[0] ?? rect;
    const lastLine = lines[lines.length - 1] ?? rect;
    // The chapter the selection is in (on a spread the two pages can be different chapters).
    const node = selection.anchorNode;
    const element = node instanceof Element ? node : node?.parentElement;
    const position =
      element?.closest('[data-sid]')?.getAttribute('data-sid') ??
      currentPositionRef.current ??
      pagesRef.current[currentPageIndex]?.structuralId ??
      '';
    if (!position) return;
    // Highlights and quotes anchor to the book's own text; a selection in a
    // translated chapter would save words that aren't in the book.
    if (displayChapters.find((c) => c.structuralId === position)?.translated) return;
    setActiveSelection({
      text,
      x: firstLine.left + firstLine.width / 2,
      y: firstLine.top,
      bottom: lastLine.bottom,
      position,
    });
  }

  mouseUpRef.current = handleMouseUp;

  // Swipe to turn on touch screens; the flipbook's own drag is off so text can be selected.
  function handleTouchStart(event: TouchEvent) {
    const touch = event.touches[0];
    touchStartRef.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
  }

  function handleTouchEnd(event: TouchEvent) {
    const start = touchStartRef.current;
    const touch = event.changedTouches[0];
    touchStartRef.current = null;
    if (!start || !touch || window.getSelection()?.toString()) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (dx < 0) handleNextPage();
    else handlePrevPage();
  }

  async function handleSearch(query: string): Promise<SearchMatch[]> {
    const q = query.toLowerCase();
    const results: SearchMatch[] = [];
    for (const chapter of chapters.data?.chapters ?? []) {
      const text = chapter.text || '';
      let pos = text.toLowerCase().indexOf(q);
      let count = 0;
      while (pos !== -1 && count < 5) {
        const start = Math.max(0, pos - 40);
        const end = Math.min(text.length, pos + q.length + 40);
        const snippet = text.slice(start, end).replace(/\s+/g, ' ');
        results.push({
          id: `${chapter.structuralId}-${pos}`,
          // The chapter and the match's offset, so the jump lands on the right page.
          target: `${chapter.structuralId}#${pos}:${q.length}`,
          snippet: `...${snippet}...`,
          chapterLabel: chapter.label,
        });
        pos = text.toLowerCase().indexOf(q, pos + q.length);
        count += 1;
      }
    }
    return results;
  }

  function jumpToSearchResult(target: string, length = 0) {
    const cut = target.lastIndexOf('#');
    if (cut === -1) {
      jumpToStructuralId(target);
      return;
    }
    const sid = target.slice(0, cut);
    const [at = '0', len = String(length)] = target.slice(cut + 1).split(':');
    const start = Number(at) || 0;
    length = Number(len) || 0;
    jumpToStructuralId(sid, start);
    // The match is marked for a few seconds so the eye finds it (R4-06).
    if (length > 0) flashPassage(sid, start, start + length);
  }

  function flashPassage(structuralId: string, start: number, end: number) {
    if (flashTimerRef.current != null) clearTimeout(flashTimerRef.current);
    setFlash({ structuralId, start, end });
    flashTimerRef.current = window.setTimeout(() => setFlash(null), 4000);
  }

  function jumpToAnnotation(position: string, annotationId?: string) {
    const annotation = annotations.find((a) => a.id === annotationId) ?? annotations.find((a) => a.position === position);
    const text = chapters.data?.chapters.find((c) => c.structuralId === position)?.text;
    const found = annotation && text ? findPassage(text, annotation.text) : null;
    jumpToStructuralId(position, found?.start ?? 0);
  }

  function handleSettingsChange(newSettings: ReaderSettings) {
    setSettings(newSettings);
    saveReaderSettings(newSettings);
  }

  const currentPage = pages[currentPageIndex];
  const charsRead = isContinuous
    ? (scrollProgressPercent / 100) * charIndex.total
    : currentPage
      ? (charIndex.before.get(currentPage.structuralId) ?? 0) + currentPage.start
      : 0;
  const atLastView = !isContinuous && pages.length > 0 && !canGoForward;
  const currentProgressPercent = atLastView
    ? 100
    : isContinuous
      ? scrollProgressPercent
      : charIndex.total > 0
        ? (charsRead / charIndex.total) * 100
        : 0;
  const minutesLeft =
    charIndex.total === 0 ? null : atLastView ? 0 : Math.max(1, Math.ceil((charIndex.total - charsRead) / READING_CHARS_PER_MINUTE));

  function seekPercent(pct: number) {
    if (isContinuous) {
      const container = scrollContainerRef.current;
      if (!container) return;
      container.scrollTo({ top: (pct / 100) * (container.scrollHeight - container.clientHeight), behavior: 'smooth' });
      return;
    }
    const targetChar = (pct / 100) * charIndex.total;
    let chosen = displayChapters[0];
    for (const chapter of displayChapters) {
      if ((charIndex.before.get(chapter.structuralId) ?? 0) <= targetChar) chosen = chapter;
    }
    if (!chosen) return;
    const offset = Math.max(0, targetChar - (charIndex.before.get(chosen.structuralId) ?? 0));
    const target = pageIndexFor(chosen.structuralId, offset);
    if (target != null) showPage(target);
  }

  const isLoading = manifest.isLoading || chapters.isLoading;

  if (!editionId) return <ErrorBanner message="No edition specified." />;
  if (isLoading) return <PageSpinner />;

  if (manifest.isError || !manifest.data) {
    const errorMsg = errorMessage(manifest.error, 'This book could not be opened.');
    const isConflict = manifest.error instanceof ApiError && manifest.error.status === 409;

    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-black p-6 text-center">
        <div className="w-full max-w-md">
          <ErrorBanner message={errorMsg} />
          {isConflict ? (
            <div className="mt-4 flex flex-col gap-3">
              <Button
                variant="primary"
                onClick={async () => {
                  await pauseActiveSession.mutateAsync();
                  manifest.refetch();
                }}
                isLoading={pauseActiveSession.isPending}
              >
                Pause that session and read here
              </Button>
              <button type="button" onClick={() => navigate(-1)} className="text-sm text-paper-300 hover:text-cream-dim underline">
                Go back
              </button>
            </div>
          ) : (
            <div className="mt-4">
              <button type="button" onClick={() => navigate(-1)} className="text-sm text-paper-200 hover:text-cream underline">
                Go back
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (chapters.isError || !chapters.data) {
    return <ErrorBanner message="Could not load this book's chapters." />;
  }

  if (pages.length === 0) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-black p-6 text-center text-cream-dim">
        <p>No extractable text was found for this edition yet.</p>
        <button type="button" onClick={() => navigate(-1)} className="underline">
          Go back
        </button>
      </div>
    );
  }

  const currentChapter = chapters.data.chapters.find((c) => c.structuralId === currentStructuralId) ?? null;
  const isBookmarkedHere = currentStructuralId !== null && bookmarks.some((b) => b.position === currentStructuralId);
  const view = viewStart(currentPageIndex);
  const pageCountLabel =
    pagesPerView === 2 && view + 1 < pages.length && !(hasCoverPage && view === 0)
      ? `Pages ${view + 1}–${view + 2} of ${pages.length}${laidOut < 1 ? '+' : ''}`
      : `Page ${view + 1} of ${pages.length}${laidOut < 1 ? '+' : ''}`;

  // The text of what's on screen, page by page, for translating it (null where there are no pages).
  const spread = isContinuous || showCoverSplash ? [] : [pages[view], pagesPerView === 2 && !(hasCoverPage && view === 0) ? pages[view + 1] : undefined];
  const onScreen = spread.filter((p): p is FlowPage => p !== undefined);
  const pageTexts =
    onScreen.length > 0 && !onScreen.some((p) => p.isCoverPlaceholder || p.translated)
      ? onScreen.map((p) => p.fragments.map((f) => f.text).join('\n\n')).filter((t) => t.trim().length > 0)
      : null;

  const toolbarButton =
    'focus-visible:focus-ring flex items-center gap-1 rounded-md px-1.5 py-1.5 text-xs font-medium hover:bg-paper-100 sm:px-2';
  // On a phone these live in the "More" menu so the toolbar fits.
  const wideOnlyButton = toolbarButton.replace('focus-ring flex', 'focus-ring hidden sm:flex');

  // Strong enough to see on cream and sepia paper; gentler on a dark page, where light text sits on it.
  const isDarkPage = parseInt(theme.paperBg.slice(1, 3), 16) < 0x80;
  const highlightAlpha = isDarkPage ? 0.35 : 0.9;

  function withFlash(structuralId: string, marks: Mark[]): Mark[] {
    return flash && flash.structuralId === structuralId
      ? [...marks.filter((m) => m.end <= flash.start || m.start >= flash.end), { ...flash, color: 'search', id: 'search' }]
      : marks;
  }

  function renderRuns(fragment: PageFragment, marks: Mark[]) {
    return segmentFragment(fragment, marks).map((run, j) => {
      if (!run.mark) return <Fragment key={j}>{run.text}</Fragment>;
      if (run.mark.id === 'search') {
        return (
          <mark key={j} style={{ backgroundColor: 'transparent', color: 'inherit', boxShadow: `inset 0 -0.45em 0 ${tint('#C97B4A', 0.45)}` }}>
            {run.text}
          </mark>
        );
      }
      const hex = COLOR_HEX_MAP[run.mark.color as HighlightColor]?.bg ?? COLOR_HEX_MAP.yellow.bg;
      return (
        // Tapping a highlight opens your highlights, where it can be edited or removed (R4-11).
        <mark
          key={j}
          onClick={() => {
            if (window.getSelection()?.toString()) return;
            setShowAnnotationsDrawer(true);
          }}
          title="Your highlight: open highlights"
          style={{
            backgroundColor: tint(hex, highlightAlpha),
            color: 'inherit',
            borderRadius: 2,
            boxDecorationBreak: 'clone',
            WebkitBoxDecorationBreak: 'clone',
            cursor: 'pointer',
            // A note shows as a thick dotted underline, a saved quote as a double one; a plain highlight has neither.
            ...(run.mark.note
              ? { textDecoration: 'underline dotted', textDecorationSkipInk: 'none', textDecorationThickness: 2, textUnderlineOffset: 3 }
              : run.mark.quote
                ? { textDecoration: 'underline double', textDecorationSkipInk: 'none', textUnderlineOffset: 3 }
                : {}),
          }}
        >
          {run.text}
        </mark>
      );
    });
  }

  // In a spread the page on the left is the odd one when there is a cover, the even one when there isn't.
  const isLeftPage = (i: number) => (hasCoverPage ? i % 2 === 1 : i % 2 === 0);

  // The pagination measured a text width of the book width less twice the margin, so the two
  // horizontal margins must still add up to that. In a spread, give the outer edge a little more
  // and the gutter in the middle a little less, so the two pages read as one open book.
  function pagePadding(i: number) {
    const pad = MARGIN_SIZE_FRACTION[settings.marginSize] * 100;
    const outer = pagesPerView === 2 ? pad * 1.25 : pad;
    const inner = pagesPerView === 2 ? pad * 0.75 : pad;
    return {
      paddingTop: `${pad}%`,
      paddingBottom: `${pad}%`,
      paddingLeft: `${isLeftPage(i) ? outer : inner}%`,
      paddingRight: `${isLeftPage(i) ? inner : outer}%`,
    };
  }

  function renderPage(i: number) {
    const page = pages[i];
    if (!page) return null;
    if (page.isCoverPlaceholder) {
      return (
        <div
          style={{ backgroundColor: theme.paperBg, ...pageFilterStyle }}
          className="flex h-full w-full items-center justify-center overflow-hidden p-6 text-center"
        >
          {coverImageUrl ? (
            <img src={coverImageUrl} alt={page.chapterLabel} className="h-full w-full object-cover" />
          ) : (
            <span className="font-display text-lg" style={{ color: theme.text }}>
              {page.chapterLabel}
            </span>
          )}
        </div>
      );
    }
    return (
      <div
        style={{ backgroundColor: theme.paperBg, color: theme.text, ...pagePadding(i), ...pageFilterStyle }}
        className="reader-pages relative flex h-full w-full select-text flex-col overflow-hidden"
      >
        {renderPageText(page)}
        {pagesPerView === 2 && (
          <div
            aria-hidden="true"
            style={{
              [isLeftPage(i) ? 'right' : 'left']: 0,
              background: `linear-gradient(to ${isLeftPage(i) ? 'left' : 'right'}, rgba(0, 0, 0, ${isDarkPage ? 0.45 : 0.13}), transparent)`,
            }}
            className="pointer-events-none absolute inset-y-0 w-8"
          />
        )}
      </div>
    );
  }

  function renderPageText(page: FlowPage) {
    const marks = page.translated ? [] : withFlash(page.structuralId, marksByChapter.get(page.structuralId) ?? []);
    return (
      <div data-sid={page.structuralId} className="flex flex-col" style={{ ...pageTextStyle, gap: PARAGRAPH_GAP }}>
        {page.isChapterStart && (
          <h2 className={HEADING_CLASS} style={{ ...headingStyle, color: theme.text }}>
            {page.chapterLabel}
          </h2>
        )}
        {page.isChapterStart && page.translated && <p className={TRANSLATION_LABEL_CLASS}>{translationLabelText}</p>}
        {page.fragments.map((fragment) => (
          <p key={fragment.start} className="whitespace-pre-line" dir={page.translated && translationRtl ? 'rtl' : undefined}>
            {renderRuns(fragment, marks)}
          </p>
        ))}
      </div>
    );
  }

  return (
    <div
      data-theme={parseInt(theme.paperBg.slice(1, 3), 16) < 0x80 ? 'dark' : 'light'}
      style={{ backgroundColor: chrome.bg }}
      className="flex h-dvh select-none flex-col max-sm:pb-14"
    >
      {/* Selected text has to show on every reading theme, dark ones included. */}
      <style>{`.reader-pages ::selection { background: ${isDarkPage ? 'rgba(140, 170, 255, 0.5)' : 'rgba(70, 120, 200, 0.3)'}; color: ${theme.text}; }`}</style>
      {/* On a phone the reading tools sit in a row under the thumb, on this strip. */}
      <div aria-hidden="true" style={{ backgroundColor: chrome.paperBg, borderColor: chrome.border }} className="fixed inset-x-0 bottom-0 h-14 border-t sm:hidden" />
      <header
        style={{ backgroundColor: chrome.paperBg, borderColor: chrome.border, color: chrome.text }}
        className="flex items-center justify-between gap-1 border-b px-2 py-2 sm:px-4"
      >
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close the book"
          title="Close the book"
          className="focus-visible:focus-ring flex items-center gap-1.5 rounded-md p-2 text-sm hover:bg-paper-100"
        >
          <X className="h-4.5 w-4.5" />
        </button>

        <div className="flex items-center gap-0.5 sm:gap-1">
          <button
            type="button"
            onClick={() => setShowChapterList((v) => !v)}
            aria-label="Chapters"
            aria-expanded={showChapterList}
            className={`${toolbarButton} ${DOCKED} max-sm:left-0`}
          >
            <List className="h-4 w-4" /> <span className="sm:inline">Chapters</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowAnnotationsDrawer((v) => !v);
              setShowSearchDrawer(false);
              setShowSettingsDrawer(false);
              setShowChapterList(false);
              setShowBookmarks(false);
            }}
            aria-label="Highlights & Quotes"
            title="Highlights & Quotes"
            className={`${toolbarButton} ${DOCKED} max-sm:left-[20%]`}
          >
            <Highlighter className="h-4 w-4" />
            <span className="sm:inline">Highlights</span>
          </button>

          <button
            type="button"
            onClick={() => setShowNoteComposer(true)}
            aria-label="Add a note"
            title="Add a note"
            className={wideOnlyButton}
          >
            <NotebookPen className="h-4 w-4" />
            <span className="hidden sm:inline">Note</span>
          </button>

          {!host.hosted && (
            <button
              type="button"
              onClick={() => setShowSoundtrack((v) => !v)}
              aria-label="Reading soundtrack"
              aria-pressed={showSoundtrack}
              title="Soundtrack"
              className={wideOnlyButton}
            >
              <Music className="h-4 w-4" />
              <span className="hidden sm:inline">Music</span>
            </button>
          )}

          {!manifest.data.offline && (
            <div className="relative">
              {!host.hosted && (
                <button
                  type="button"
                  onClick={() => {
                    setShowTranslatePanel((v) => !v);
                    setShowBookmarks(false);
                    setShowChapterList(false);
                  }}
                  aria-label="Translate"
                  aria-expanded={showTranslatePanel}
                  title="Translate"
                  className={wideOnlyButton}
                >
                  <Languages className="h-4 w-4" />
                  <span className="hidden sm:inline">Translate</span>
                </button>
              )}
              {showTranslatePanel && (
                <TranslatePanel
                  editionId={editionId}
                  pageTexts={pageTexts}
                  chapter={
                    currentChapter
                      ? {
                          structuralId: currentChapter.structuralId,
                          label: currentChapter.label,
                          length: currentChapter.text.trim().length,
                        }
                      : null
                  }
                  language={translationLanguage}
                  onLanguageChange={changeTranslationLanguage}
                  showTranslated={showTranslated}
                  onShowTranslatedChange={setShowTranslated}
                  translations={translations.data}
                  onClose={() => setShowTranslatePanel(false)}
                />
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setShowSearchDrawer((v) => !v);
              setShowAnnotationsDrawer(false);
              setShowSettingsDrawer(false);
              setShowChapterList(false);
              setShowBookmarks(false);
            }}
            aria-label="Search in book"
            title="Search in book"
            className={`${toolbarButton} ${DOCKED} max-sm:left-[40%]`}
          >
            <Search className="h-4 w-4" />
            <span className="sm:inline">Search</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowSettingsDrawer((v) => !v);
              setShowAnnotationsDrawer(false);
              setShowSearchDrawer(false);
              setShowChapterList(false);
              setShowBookmarks(false);
            }}
            aria-label="Reader appearance & settings"
            title="Appearance"
            className={`${toolbarButton} ${DOCKED} max-sm:left-[60%]`}
          >
            <Sliders className="h-4 w-4" />
            <span className="sm:inline">Appearance</span>
          </button>

          {journeyId && (
            <button
              type="button"
              onClick={() => setShowCorrection(true)}
              aria-label="Not where you left off?"
              title="Not where you left off?"
              className={wideOnlyButton}
            >
              <MapPinOff className="h-4 w-4" />
            </button>
          )}

          <div className="relative sm:hidden">
            <button
              type="button"
              onClick={() => setShowMore((v) => !v)}
              aria-label="More"
              aria-expanded={showMore}
              className={toolbarButton}
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
            {showMore && (
              <div className="absolute right-0 top-full z-30 mt-1 flex w-56 flex-col rounded-md border border-paper-200 bg-paper-50 p-1 text-paper-800 shadow-lg">
                <button
                  type="button"
                  onClick={() => {
                    setShowNoteComposer(true);
                    setShowMore(false);
                  }}
                  className="focus-visible:focus-ring flex items-center gap-2 rounded px-2 py-2 text-left text-sm hover:bg-paper-100"
                >
                  <NotebookPen className="h-4 w-4" aria-hidden="true" /> Add a note
                </button>
                {!manifest.data.offline && !host.hosted && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowTranslatePanel(true);
                        setShowMore(false);
                      }}
                      className="focus-visible:focus-ring flex items-center gap-2 rounded px-2 py-2 text-left text-sm hover:bg-paper-100"
                    >
                      <Languages className="h-4 w-4" aria-hidden="true" /> Translate
                    </button>
                )}
                {!host.hosted && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowSoundtrack((v) => !v);
                      setShowMore(false);
                    }}
                    className="focus-visible:focus-ring flex items-center gap-2 rounded px-2 py-2 text-left text-sm hover:bg-paper-100"
                  >
                    <Music className="h-4 w-4" aria-hidden="true" /> Reading soundtrack
                  </button>
                )}
                {journeyId && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowCorrection(true);
                      setShowMore(false);
                    }}
                    className="focus-visible:focus-ring flex items-center gap-2 rounded px-2 py-2 text-left text-sm hover:bg-paper-100"
                  >
                    <MapPinOff className="h-4 w-4" aria-hidden="true" /> Not where you left off?
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowBookmarks((v) => !v);
                setShowChapterList(false);
                setShowSettingsDrawer(false);
                setShowSearchDrawer(false);
                setShowAnnotationsDrawer(false);
              }}
              aria-label={isBookmarkedHere ? 'Bookmarks (this chapter is bookmarked)' : 'Bookmarks'}
              aria-expanded={showBookmarks}
              title="Bookmarks"
              className={toolbarButton}
            >
              <BookmarkIcon className={`h-4 w-4 ${isBookmarkedHere ? 'fill-current' : ''}`} />
            </button>

            {showBookmarks && (
              <div className="absolute right-0 top-full z-30 mt-1 w-60 rounded-md border border-paper-200 bg-paper-50 p-2 shadow-lg">
                <button
                  type="button"
                  onClick={() => {
                    handleAddBookmark();
                    setShowBookmarks(false);
                  }}
                  className="focus-visible:focus-ring w-full rounded-md px-2 py-1.5 text-left text-xs font-semibold text-moss-700 hover:bg-moss-50 border border-moss-200/60 mb-1"
                >
                  + Bookmark this spot
                </button>

                {bookmarks.length === 0 ? (
                  <p className="px-2 py-2 text-xs text-paper-700 text-center">No bookmarks yet.</p>
                ) : (
                  <ul className="flex flex-col gap-1 max-h-60 overflow-y-auto">
                    {bookmarks.map((bookmark) => (
                      <li key={bookmark.id} className="flex items-center justify-between gap-1 rounded hover:bg-paper-100 p-1">
                        <button
                          type="button"
                          onClick={() => {
                            jumpToStructuralId(bookmark.position);
                            setShowBookmarks(false);
                          }}
                          className="focus-visible:focus-ring flex-1 text-left text-xs text-paper-700 truncate"
                        >
                          {bookmark.label}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveBookmark(bookmark.id);
                          }}
                          aria-label="Delete bookmark"
                          className="text-paper-400 hover:text-ember-600 p-1 rounded"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* A scanned book has no text until it has been read page by page (OCR); say so, and how far along it is. */}
      {chapters.data?.ocr && chapters.data.ocr.status !== 'done' && (
        <div
          role="status"
          style={{ backgroundColor: chrome.paperBg, borderColor: chrome.border, color: chrome.text }}
          className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b px-4 py-2 text-xs"
        >
          {chapters.data.ocr.status === 'running' ? (
            <>
              <Spinner className="h-3.5 w-3.5" />
              <span>
                This is a scanned book. Bunko is reading its pages into text
                {chapters.data.ocr.pagesDone > 0
                  ? `: ${chapters.data.ocr.pagesDone.toLocaleString()} of ${chapters.data.ocr.totalPages.toLocaleString()} pages so far`
                  : '…'}
                . Pages appear here as they are ready.
              </span>
            </>
          ) : (
            <span>This is a scanned book, and Bunko could not read its pages into text. Open it again later to retry.</span>
          )}
        </div>
      )}


      {(showBookmarks || showMore) && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-20"
          onClick={() => {
            setShowBookmarks(false);
            setShowMore(false);
          }}
        />
      )}

      {showCorrection && journeyId && <CorrectPositionDialog journeyId={journeyId} onClose={() => setShowCorrection(false)} />}

      {showSettingsDrawer && (
        <ReaderSettingsDrawer settings={settings} onChange={handleSettingsChange} onClose={() => setShowSettingsDrawer(false)} />
      )}

      {showSearchDrawer && (
        <InBookSearchDrawer
          onSearch={handleSearch}
          onSelectResult={jumpToSearchResult}
          onClose={() => setShowSearchDrawer(false)}
        />
      )}

      {showAnnotationsDrawer && (
        <AnnotationsDrawer
          editionId={editionId}
          annotations={annotations}
          isLoading={annotationsQuery.isLoading}
          isError={annotationsQuery.isError}
          onSelectAnnotation={jumpToAnnotation}
          onRemoveAnnotation={(id) => deleteAnnotation.mutate(id)}
          onUpdateNote={(id, note) => updateAnnotation.mutate({ id, note })}
          onClose={() => setShowAnnotationsDrawer(false)}
        />
      )}

      {activeSelection && (
        <TextSelectionToolbar
          selectedText={activeSelection.text}
          x={activeSelection.x}
          y={activeSelection.y}
          bottom={activeSelection.bottom}
          onSaveHighlight={handleSaveHighlight}
          onClose={() => setActiveSelection(null)}
          translation={
            editionId && !manifest.data.offline && aiStatus.data
              ? {
                  editionId,
                  state: !aiStatus.data.consent.translation ? 'off' : !aiStatus.data.available.translation ? 'unavailable' : 'ready',
                  languages: aiStatus.data.translationLanguages,
                  language: translationLanguage,
                  onLanguageChange: changeTranslationLanguage,
                }
              : undefined
          }
        />
      )}

      {!(showSettingsDrawer || showSearchDrawer || showAnnotationsDrawer || showSoundtrack) && !host.hosted && (
        <AssistantLauncher compact open={assistantOpen} onToggle={() => setAssistantOpen((v) => !v)} />
      )}
      {assistantOpen && <AssistantDrawer onClose={() => setAssistantOpen(false)} />}

      {!host.hosted && (
        <ReaderSoundtrack
          workId={manifest.data?.workId}
          open={showSoundtrack}
          onOpen={() => setShowSoundtrack(true)}
          onClose={() => setShowSoundtrack(false)}
        />
      )}

      {showNoteComposer && (
        <NoteComposerModal
          title="Add a note"
          scopeOptions={[
            { value: 'CHAPTER', label: 'This chapter' },
            { value: 'BOOK', label: 'Whole book' },
          ]}
          isSaving={createNote.isPending}
          onSave={handleSaveNote}
          onClose={() => setShowNoteComposer(false)}
        />
      )}

      {endedSession && (
        <ReflectionPrompt
          durationSeconds={endedSession.durationSeconds}
          onSubmit={handleReflectionSubmit}
          isSubmitting={endSession.isPending}
          error={reflectionError}
        />
      )}

      {showChapterList && (
        <div className="relative z-30 h-0">
        <div
          role="dialog"
          aria-label="Chapters"
          className="absolute left-2 top-1 max-h-[60vh] w-[min(22rem,calc(100vw-1rem))] overflow-y-auto rounded-xl border border-paper-300 bg-paper-50 p-2 shadow-2xl sm:left-4"
        >
          <p className="px-2 pb-1 pt-1 text-xs font-bold uppercase tracking-wider text-paper-600">Chapters</p>
          <ul className="flex flex-col gap-0.5">
            {displayChapters.map((chapter) => (
              <li key={chapter.structuralId}>
                <button
                  type="button"
                  onClick={() => {
                    jumpToStructuralId(chapter.structuralId);
                    setShowChapterList(false);
                  }}
                  aria-current={chapter.structuralId === currentStructuralId ? 'true' : undefined}
                  className="focus-visible:focus-ring w-full rounded-md px-2 py-1.5 text-left text-sm text-paper-700 hover:bg-paper-100 aria-[current]:bg-moss-50 aria-[current]:font-semibold aria-[current]:text-moss-900"
                >
                  {chapter.label}
                </button>
              </li>
            ))}
          </ul>
        </div>
        </div>
      )}

      <div ref={containerCallbackRef} className="flex flex-1 flex-col overflow-hidden">
      {!positionResolved || !sizeMeasured ? (
        <div className="flex flex-1 items-center justify-center">
          <PageSpinner />
        </div>
      ) : isContinuous ? (
        <div
          ref={scrollContainerRef}
          onScroll={handleScrollContainerScroll}
          onWheel={() => (readerScrolledRef.current = true)}
          onTouchStart={() => (readerScrolledRef.current = true)}
          onPointerDown={() => (readerScrolledRef.current = true)}
          style={{ backgroundColor: theme.bg, ...pageFilterStyle }}
          className="reader-pages flex-1 select-text overflow-y-auto"
        >
          <div className="mx-auto max-w-2xl px-6 py-12 sm:px-10" style={{ color: theme.text }}>
            {displayChapters.map((chapter, chapterIndex) => {
              const isCoverPlaceholder = chapterIndex === 0 && chapter.text.trim().length === 0;
              const marks = chapter.translated ? [] : marksByChapter.get(chapter.structuralId) ?? [];
              return (
                <section
                  key={chapter.structuralId}
                  data-sid={chapter.structuralId}
                  ref={(el) => {
                    if (el) chapterSectionRefs.current.set(chapter.structuralId, el);
                    else chapterSectionRefs.current.delete(chapter.structuralId);
                  }}
                  className="mb-16 scroll-mt-4"
                >
                  {isCoverPlaceholder && coverImageUrl ? (
                    <img
                      src={coverImageUrl}
                      alt={chapter.label}
                      className="mx-auto mb-4 max-h-[70vh] rounded-sm shadow-[0_25px_60px_rgba(0,0,0,0.35)]"
                    />
                  ) : (
                    <>
                      {showsHeading(chapter.label) && (
                        <h2
                          className="mb-6 font-display text-xl"
                          style={{ color: theme.text, fontFamily: FONT_FAMILY_STACK[settings.fontFamily] }}
                        >
                          {chapter.label}
                        </h2>
                      )}
                      {chapter.translated && <p className={TRANSLATION_LABEL_CLASS}>{translationLabelText}</p>}
                      <div
                        dir={chapter.translated && translationRtl ? 'rtl' : undefined}
                        className="flex flex-col"
                        style={{ ...pageTextStyle, fontSize: `${settings.fontScale}rem`, gap: PARAGRAPH_GAP }}
                      >
                        {splitParagraphs(chapter.text).map((para) => (
                          <p key={para.start} className="whitespace-pre-line">
                            {renderRuns({ text: para.text, start: para.start, end: para.start + para.text.length, continued: false }, marks)}
                          </p>
                        ))}
                      </div>
                    </>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      ) : showCoverSplash ? (
        <div
          style={{ backgroundImage: 'radial-gradient(ellipse at center, rgba(0,0,0,0.08) 0%, transparent 70%)' }}
          className="flex flex-1 items-center justify-center overflow-hidden p-2 sm:p-4"
        >
          <button
            type="button"
            onClick={handleOpenCover}
            aria-label="Open book"
            style={{
              width: coverWidth,
              height: coverHeight,
              backgroundColor: coverImageUrl ? undefined : theme.paperBg,
              ...pageFilterStyle,
            }}
            className="group focus-visible:focus-ring relative overflow-hidden rounded-sm shadow-[0_35px_70px_rgba(0,0,0,0.45)] transition-transform hover:-translate-y-1"
          >
            {coverImageUrl ? (
              <img src={coverImageUrl} alt="Book cover — tap to open" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center p-8 text-center">
                <span className="font-display text-xl" style={{ color: theme.text }}>
                  {pages[0]?.chapterLabel}
                </span>
              </div>
            )}
            <div className="pointer-events-none absolute inset-y-0 left-0 w-3 bg-gradient-to-r from-black/40 to-transparent" />
            <div className="pointer-events-none absolute inset-0 flex items-end justify-center bg-gradient-to-t from-black/55 via-transparent to-transparent opacity-0 transition-opacity group-hover:opacity-100">
              <span className="mb-6 rounded-full bg-paper-50/90 px-4 py-1.5 text-xs font-semibold text-paper-900 shadow">Tap to open</span>
            </div>
          </button>
        </div>
      ) : (
        <div
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          style={{ backgroundImage: 'radial-gradient(ellipse at center, rgba(0,0,0,0.06) 0%, transparent 70%)' }}
          className="relative flex flex-1 items-center justify-center overflow-hidden p-2 sm:p-4"
        >
          {/* The drag-to-turn corners belong to the book itself, so they sit on its own corners, not
              the corners of the whole reading area. */}
          <div className="relative">
          <PageTurner
            index={viewStart(currentPageIndex)}
            count={pages.length}
            perView={pagesPerView}
            hasCover={hasCoverPage}
            width={bookWidth}
            height={bookHeight}
            instant={useInstantPageTurns}
            renderPage={renderPage}
          />
          {canGoForward && (
            <div
              role="button"
              tabIndex={-1}
              aria-hidden="true"
              title="Drag to turn the page"
              onPointerDown={handleCornerPointerDown('next')}
              onPointerMove={handleCornerPointerMove}
              onPointerUp={handleCornerPointerUp}
              onPointerCancel={handleCornerPointerUp}
              className="group absolute bottom-0 right-0 z-10 h-16 w-16 cursor-grab touch-none select-none active:cursor-grabbing sm:h-24 sm:w-24"
            >
              <span
                className="absolute bottom-0 right-0 h-6 w-6 transition-all duration-150 group-hover:h-12 group-hover:w-12"
                style={{
                  clipPath: 'polygon(100% 0, 100% 100%, 0 100%)',
                  background: `linear-gradient(135deg, transparent 50%, ${theme.border} 50%)`,
                }}
              />
            </div>
          )}
          {canGoBack && (
            <div
              role="button"
              tabIndex={-1}
              aria-hidden="true"
              title="Drag to turn the page back"
              onPointerDown={handleCornerPointerDown('prev')}
              onPointerMove={handleCornerPointerMove}
              onPointerUp={handleCornerPointerUp}
              onPointerCancel={handleCornerPointerUp}
              className="group absolute bottom-0 left-0 z-10 h-16 w-16 cursor-grab touch-none select-none active:cursor-grabbing sm:h-24 sm:w-24"
            >
              <span
                className="absolute bottom-0 left-0 h-6 w-6 transition-all duration-150 group-hover:h-12 group-hover:w-12"
                style={{
                  clipPath: 'polygon(0 0, 100% 100%, 0 100%)',
                  background: `linear-gradient(225deg, transparent 50%, ${theme.border} 50%)`,
                }}
              />
            </div>
          )}
          </div>
        </div>
      )}
      </div>

      {savedNotice && (
        <p role="status" className="pointer-events-none fixed bottom-24 left-1/2 z-40 -translate-x-1/2 rounded-full bg-paper-900/90 px-4 py-1.5 text-xs text-paper-50 shadow">
          {savedNotice}
        </p>
      )}

      {/* The end of the book (R4-07): offer to mark it finished. */}
      {positionResolved && (atLastView || (isContinuous && scrollProgressPercent >= 99.5)) && work.data && work.data.status !== 'FINISHED' && (
        // Laid over the foot of the book rather than added under it: a bar that takes height from the page area
        // makes the book measure itself again, and the pages and the count change under the reader (R15-11).
        <div className="relative h-0">
        <div
          style={{ backgroundColor: chrome.paperBg, borderColor: chrome.border, color: chrome.text }}
          className="absolute bottom-3 left-1/2 z-20 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-3 rounded-full border px-4 py-1.5 text-sm shadow-lg"
        >
          <span className="font-display">The end. Finished {work.data.title}?</span>
          <Button
            size="sm"
            isLoading={updateStatus.isPending}
            onClick={() => updateStatus.mutate({ workId: work.data!.id, status: 'FINISHED' }, { onSuccess: () => showSaved('Marked as finished') })}
          >
            Mark as finished
          </Button>
        </div>
        </div>
      )}

      {positionResolved && !isContinuous && !showCoverSplash && (
        <div
          style={{ backgroundColor: chrome.paperBg, borderColor: chrome.border, color: chrome.text }}
          className="flex items-center justify-center gap-4 border-t py-1.5 text-xs"
        >
          <button
            type="button"
            onClick={handlePrevPage}
            disabled={!canGoBack}
            aria-label="Previous page"
            className="focus-visible:focus-ring rounded-md p-1.5 hover:bg-paper-100 disabled:opacity-30"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="font-semibold tabular-nums">{pageCountLabel}</span>
          <button
            type="button"
            onClick={handleNextPage}
            disabled={!canGoForward}
            aria-label="Next page"
            className="focus-visible:focus-ring rounded-md p-1.5 hover:bg-paper-100 disabled:opacity-30"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}

      <ReaderProgressScrubber
        currentProgressPercent={currentProgressPercent}
        contentMaxWidth={isContinuous ? undefined : bookWidth * pagesPerView}
        locationLabel={currentChapter?.label ?? pages[0]?.chapterLabel}
        minutesLeft={minutesLeft}
        colors={{ background: chrome.paperBg, text: chrome.text, border: chrome.border }}
        onSeekPercent={seekPercent}
      />
    </div>
  );
}
