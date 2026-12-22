import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { Work } from '../../lib/api/types';
import { BookSpine } from './BookSpine';
import { leanFor } from './lean';
import { Ornament } from './Ornament';

interface ShelfRowProps {
  label?: string;
  works: Work[];
  viewMode?: 'cover' | 'spine';
  draggedWorkId?: string | null;
  dragOverTarget?: { workId: string; position: 'before' | 'after' } | null;
  onDragStartBook?: (workId: string) => void;
  onDragOverBook?: (workId: string, position: 'before' | 'after') => void;
  onDragLeaveBook?: (workId: string) => void;
  onDropBook?: (targetWorkId: string, position: 'before' | 'after') => void;
  onDropEndZone?: () => void;
  onDragEndBook?: () => void;
  onMoveBook: (workId: string, direction: 'left' | 'right') => void;
  orderedWorkIds: string[];
  onOpen: (workId: string) => void;
  onRemove?: (workId: string) => void;
  onDeleteShelf?: () => void;
  /** Shown on an empty rack; defaults to the plain shelf wording. */
  emptyMessage?: string;
}

// One tier/rack of the bookcase: an optional label plaque,
// a row of upright books standing on a solid wood plank, with a dark
// recessed "shelf back" behind them for depth. Several of these stack
// inside each shelf's section of the one bookcase.
export function ShelfRow({
  label,
  works,
  viewMode = 'cover',
  draggedWorkId,
  dragOverTarget,
  onDragStartBook,
  onDragOverBook,
  onDragLeaveBook,
  onDropBook,
  onDropEndZone,
  onDragEndBook,
  onMoveBook,
  orderedWorkIds,
  onOpen,
  onRemove,
  onDeleteShelf,
  emptyMessage = 'No books on this shelf yet. Drag books here.',
}: ShelfRowProps) {
  // Which book is pulled out, so that the others can lean aside for it.
  const [activeId, setActiveId] = useState<string | null>(null);
  const activeIndex = works.findIndex((work) => work.id === activeId);
  return (
    <div className="flex flex-col">
      {label && (
        <div className="mb-1 flex items-center justify-between px-3">
          <p className="font-display text-sm italic text-wood-200">{label}</p>
          {onDeleteShelf && (
            <button
              type="button"
              onClick={onDeleteShelf}
              aria-label={`Delete ${label} shelf`}
              className="focus-visible:focus-ring rounded p-1 text-wood-200 hover:bg-black/20 hover:text-cream"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
      <div
        onDragOver={(e) => {
          if (onDropEndZone) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
          }
        }}
        onDrop={(e) => {
          if (onDropEndZone) {
            e.preventDefault();
            // The shelf's own section also takes drops (its plaque); this one is handled here.
            e.stopPropagation();
            onDropEndZone();
          }
        }}
        className={`bg-shelf-back relative flex items-end pb-2 overflow-x-auto overflow-y-hidden [scrollbar-color:theme(colors.wood.700)_transparent] [scrollbar-width:thin] ${
          works.length === 0 ? 'min-h-[88px] px-4 pt-3' : viewMode === 'cover' ? 'min-h-[190px] gap-3.5 px-4 pt-10' : 'min-h-[276px] gap-2 px-10 pt-10'
        }`}
      >
        {works.length === 0 ? (
          <div className="flex h-24 w-full items-center justify-center">
            <p className="font-display italic text-xs text-wood-200/85">{emptyMessage}</p>
          </div>
        ) : (
          works.map((work, index) => (
            <BookSpine
              key={work.id}
              workId={work.id}
              title={work.title}
              coverImageUrl={work.coverImageUrl}
              spineImageUrl={work.spineImageUrl}
              backImageUrl={work.backImageUrl}
              description={work.description}
              pageCount={work.pageCount}
              authors={work.authors}
              originalLanguage={work.originalLanguage}
              language={work.language}
              partsCount={work.partsCount}
              chaptersCount={work.chaptersCount}
              viewMode={viewMode}
              lean={draggedWorkId ? 0 : leanFor(index, activeIndex < 0 ? null : activeIndex)}
              onActiveChange={(on) => setActiveId((current) => (on ? work.id : current === work.id ? null : current))}
              isDragging={draggedWorkId === work.id}
              dragOverPosition={dragOverTarget?.workId === work.id ? dragOverTarget.position : null}
              onDragStart={(e) => {
                // Firefox won't start a drag without some data on it.
                e.dataTransfer.setData('text/plain', work.id);
                e.dataTransfer.effectAllowed = 'move';
                onDragStartBook?.(work.id);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = 'move';
                const rect = e.currentTarget.getBoundingClientRect();
                const position = e.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
                onDragOverBook?.(work.id, position);
              }}
              onDragLeave={(e) => {
                e.stopPropagation();
                onDragLeaveBook?.(work.id);
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onDropBook?.(work.id, dragOverTarget?.position ?? 'before');
              }}
              onDragEnd={() => onDragEndBook?.()}
              onMoveLeft={
                orderedWorkIds.indexOf(work.id) > 0 ? () => onMoveBook(work.id, 'left') : undefined
              }
              onMoveRight={
                orderedWorkIds.indexOf(work.id) < orderedWorkIds.length - 1
                  ? () => onMoveBook(work.id, 'right')
                  : undefined
              }
              onOpen={onOpen}
              onRemove={onRemove}
            />
          ))
        )}

        {/* Empty shelf trailing drop zone */}
        {works.length > 0 && onDropEndZone && (
          <div
            className="ornament-space relative flex min-w-[24px] flex-1 items-end justify-end self-stretch"
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onDropEndZone();
            }}
          >
            <Ornament seed={works[0]!.id} />
          </div>
        )}
      </div>
      <div className="bg-wood-plank relative h-5 w-full shadow-plank" />
    </div>
  );
}
