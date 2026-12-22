import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { Book3D } from './Book3D';
import { shelfBook } from './rack-layout';
import { showDragGhost } from './drag-ghost';
import { getSpineStyle } from './spine-style';
import { languageCode } from '../../lib/language-code';

interface BookSpineProps {
  workId: string;
  /** How many volumes stand here as one book. */
  volumes?: number;
  title: string;
  coverImageUrl?: string | null;
  /** Uploaded or NVIDIA-generated spine art (T-109); shown in spine mode in place of the generated placeholder. */
  spineImageUrl?: string | null;
  backImageUrl?: string | null;
  description?: string | null;
  pageCount?: number | null;
  authors?: string[];
  originalLanguage?: string | null;
  language?: string | null;
  partsCount?: number | null;
  chaptersCount?: number | null;
  viewMode?: 'cover' | 'spine';
  /** How far to lean aside for the book picked out beside this one (-1 to 1). */
  lean?: number;
  /** Leaning to make room for a dragged book, which takes more than a glance aside. */
  parting?: boolean;
  onActiveChange?: (active: boolean) => void;
  isDragging?: boolean;
  onDragStart?: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragOver?: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragLeave?: (e: React.DragEvent<HTMLDivElement>) => void;
  onDrop?: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragEnd?: (e: React.DragEvent<HTMLDivElement>) => void;
  // Keyboard/touch equivalent of dragging this book one slot over.
  // Undefined at a shelf boundary (nothing to swap with that side).
  onMoveLeft?: () => void;
  onMoveRight?: () => void;
  onOpen: (workId: string) => void;
  onRemove?: (workId: string) => void;
}

// Small on-hover/on-focus move buttons — the keyboard- and touch-operable
// path for reordering, since native HTML5 drag-and-drop (onDragStart etc.
// above) has neither: Tab reaches them, Enter/Space activates them, and a
// tap works where a drag gesture may not.
function MoveButtons({
  onMoveLeft,
  onMoveRight,
  title,
}: {
  onMoveLeft?: () => void;
  onMoveRight?: () => void;
  title: string;
}) {
  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-1 z-10 hidden items-center justify-center gap-0.5 group-has-[:focus-visible]:flex"
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onMoveLeft?.();
        }}
        disabled={!onMoveLeft}
        aria-label={`Move "${title}" earlier on the shelf`}
        className="focus-visible:focus-ring pointer-events-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-paper-900/90 text-paper-50 shadow-card hover:bg-paper-900 disabled:pointer-events-none disabled:opacity-0"
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onMoveRight?.();
        }}
        disabled={!onMoveRight}
        aria-label={`Move "${title}" later on the shelf`}
        className="focus-visible:focus-ring pointer-events-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-paper-900/90 text-paper-50 shadow-card hover:bg-paper-900 disabled:pointer-events-none disabled:opacity-0"
      >
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}

// Time for a book to slide out and turn face on before its window opens.
const OPEN_MS = 350;

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Renders an upright book standing on the shelf plank.
// The book is a 3D box (Book3D): in 'cover' mode turned just enough to show its spine, in 'spine'
// mode spine out. Pointing at it or focusing it tips it toward the reader; opening it slides it out.
export function BookSpine({
  workId,
  volumes,
  title,
  coverImageUrl,
  spineImageUrl,
  backImageUrl,
  description,
  pageCount,
  authors,
  originalLanguage,
  language,
  partsCount,
  chaptersCount,
  viewMode = 'cover',
  lean = 0,
  parting = false,
  onActiveChange,
  isDragging,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
  onMoveLeft,
  onMoveRight,
  onOpen,
  onRemove,
}: BookSpineProps) {
  const style = getSpineStyle(workId);
  const [spineRatio, setSpineRatio] = useState<number | null>(null);
  const [active, setActive] = useState(false);
  const [opening, setOpening] = useState(false);
  const openTimer = useRef<number>();
  useEffect(() => () => window.clearTimeout(openTimer.current), []);

  const displayAuthor = authors && authors.length > 0 ? authors[0] : null;
  const book = shelfBook({ id: workId, pageCount }, viewMode, spineRatio);
  const angle = opening ? 0 : active ? (viewMode === 'cover' ? book.angle - 18 : 60) : book.angle;
  const lift = opening ? 'translateY(-16px) scale(1.06)' : active ? 'translateY(-8px)' : 'none';
  const label =
    (volumes ? `${volumes} volumes: ` : '') +
    (viewMode === 'cover'
      ? `${title}${authors?.length ? ` by ${authors.join(', ')}` : ''}${originalLanguage ? ` (Original: ${originalLanguage})` : ''}`
      : `${title}${displayAuthor ? ` by ${displayAuthor}` : ''}${originalLanguage ? ` · Orig: ${originalLanguage}` : ''}`);

  function activate(on: boolean) {
    setActive(on);
    onActiveChange?.(on);
  }

  function open() {
    if (reducedMotion()) return onOpen(workId);
    if (opening) return;
    setOpening(true);
    openTimer.current = window.setTimeout(() => {
      setOpening(false);
      onOpen(workId);
    }, OPEN_MS);
  }

  return (
    <div
      data-book={workId}
      draggable={Boolean(onDragStart)}
      onDragStart={(e) => {
        onDragStart?.(e);
        showDragGhost(e, { title, image: (viewMode === 'cover' ? coverImageUrl : spineImageUrl) ?? coverImageUrl ?? null, color: style.color });
        activate(false);
      }}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      onPointerEnter={() => activate(true)}
      onPointerLeave={() => activate(false)}
      onFocus={() => activate(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && activate(false)}
      className={`group relative flex-shrink-0 cursor-grab select-none self-end active:cursor-grabbing ${
        active || opening ? 'z-20' : ''
      } ${isDragging ? 'opacity-25 grayscale' : ''}`}
    >

      <button
        type="button"
        onClick={open}
        title={label}
        aria-label={label}
        className="focus-visible:focus-ring relative block rounded-sm"
        style={{ width: book.slot, height: book.height }}
      >
        {/* Contact shadow on the plank. */}
        <span className="pointer-events-none absolute -bottom-1 left-0 right-0 h-2 rounded-[50%] bg-black/45 blur-[3px]" />
        {/* Only the button's own slot takes the pointer. The book turning and leaning inside it
            must never cover the next one. */}
        <span
          className="pointer-events-none absolute top-0 block origin-bottom motion-safe:transition-transform motion-safe:duration-300"
          style={{ left: (book.slot - book.width) / 2, transform: lean ? `translateX(${lean * (parting ? 26 : 14)}px) rotate(${lean * (parting ? 3 : 5)}deg)` : lift }}
        >
          <Book3D
            width={book.width}
            height={book.height}
            depth={book.depth}
            angle={angle}
            tip={active && !opening ? 6 : 0}
            title={title}
            author={displayAuthor}
            color={style.color}
            front={coverImageUrl}
            spine={spineImageUrl}
            back={backImageUrl}
            backText={description}
            onSpineRatio={setSpineRatio}
            spineHead={
              <span className="h-3 text-[10px] font-bold uppercase leading-3 text-amber-200/90">{languageCode(originalLanguage)}</span>
            }
            spineFoot={
              <span className="text-[9px] font-semibold uppercase leading-3 text-amber-200/90">
                {partsCount ? `Pt ${partsCount}` : chaptersCount ? `${chaptersCount} Ch` : ''}
              </span>
            }
            badge={
              languageCode(language) && (
                <span
                  title={language ?? undefined}
                  className="absolute bottom-1 right-1 rounded border border-amber-400/30 bg-black/75 px-1 py-0.5 text-[8px] font-semibold uppercase tracking-wider text-amber-300"
                >
                  {languageCode(language)}
                </span>
              )
            }
          />
        </span>
        {/* The brass band that holds a set together. */}
        {volumes && (
          <span className="pointer-events-none absolute inset-x-0 bottom-3 z-10 whitespace-nowrap border-y border-wood-900/60 bg-wood-200 py-0.5 text-center text-[9px] font-bold uppercase text-wood-900 shadow">
            {volumes} vols
          </span>
        )}
      </button>

      {/* Move/Remove come AFTER the open button in DOM order so forward Tab reaches "open" first:
          they're display:none until :focus-within, so placed before it a keyboard reader would
          skip past them. CSS places them, not DOM order. */}
      <MoveButtons onMoveLeft={onMoveLeft} onMoveRight={onMoveRight} title={title} />

      {onRemove && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove(workId);
          }}
          aria-label={`Remove ${title} from this shelf`}
          className="focus-visible:focus-ring absolute -right-1.5 -top-1.5 z-10 hidden h-5 w-5 items-center justify-center rounded-full bg-paper-900 text-paper-50 shadow-card group-has-[:focus-visible]:flex"
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}
