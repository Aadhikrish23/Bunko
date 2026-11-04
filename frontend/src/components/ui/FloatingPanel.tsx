import { GripHorizontal, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';

interface Point {
  x: number;
  y: number;
}

const EDGE = 8;
// Enough of the header always stays on screen to grab it again.
const HEADER_REACH = 44;

function loadPosition(storageKey: string): Point | null {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Point>;
    return typeof parsed.x === 'number' && typeof parsed.y === 'number' ? { x: parsed.x, y: parsed.y } : null;
  } catch {
    return null;
  }
}

function savePosition(storageKey: string, point: Point) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(point));
  } catch {
    // the spot just won't be remembered
  }
}

/**
 * A small panel that floats over the page and can be dragged anywhere by its title bar, like a
 * tool palette. It remembers where it was left, never leaves the screen, and on a phone (where
 * dragging a panel around is awkward) becomes a sheet along the bottom edge instead.
 */
export function FloatingPanel({
  title,
  onClose,
  storageKey,
  width = 320,
  children,
}: {
  title: string;
  onClose: () => void;
  /** Where the panel's position is remembered on this device. */
  storageKey: string;
  width?: number;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);
  const [isPhone, setIsPhone] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640);
  const [position, setPosition] = useState<Point | null>(() => loadPosition(storageKey));
  const [viewport, setViewport] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));

  const clamp = useCallback(
    (point: Point): Point => {
      const w = Math.min(width, viewport.w - 2 * EDGE);
      return {
        x: Math.max(EDGE, Math.min(point.x, viewport.w - w - EDGE)),
        y: Math.max(EDGE, Math.min(point.y, viewport.h - HEADER_REACH)),
      };
    },
    [width, viewport],
  );

  useEffect(() => {
    function onResize() {
      setIsPhone(window.innerWidth < 640);
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    }
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // First open: just below the top bar, at the right edge, out of the way of the page itself.
  const placed = clamp(position ?? { x: viewport.w - width - 16, y: 64 });

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (isPhone || (event.target as HTMLElement).closest('button')) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { dx: event.clientX - placed.x, dy: event.clientY - placed.y };
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const grab = dragRef.current;
    if (!grab) return;
    setPosition(clamp({ x: event.clientX - grab.dx, y: event.clientY - grab.dy }));
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return;
    dragRef.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    savePosition(storageKey, placed);
  }

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={title}
      style={
        isPhone
          ? undefined
          : { left: placed.x, top: placed.y, width: Math.min(width, viewport.w - 2 * EDGE), maxHeight: viewport.h - placed.y - EDGE }
      }
      className={`fixed z-50 flex flex-col border border-paper-300 bg-paper-50 shadow-2xl ${
        isPhone ? 'inset-x-0 bottom-0 max-h-[75dvh] rounded-t-2xl' : 'rounded-xl'
      }`}
    >
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        title={isPhone ? undefined : 'Drag to move'}
        className={`flex select-none items-center justify-between gap-2 border-b border-paper-200 px-4 py-2.5 touch-none ${
          isPhone ? '' : 'cursor-grab active:cursor-grabbing'
        }`}
      >
        <div className="flex items-center gap-2">
          {!isPhone && <GripHorizontal className="h-4 w-4 text-paper-500" aria-hidden="true" />}
          <h3 className="whitespace-nowrap text-xs font-bold uppercase tracking-wider text-paper-800">{title}</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={`Close ${title.toLowerCase()}`}
          className="focus-visible:focus-ring rounded-md p-1.5 text-paper-700 hover:bg-paper-100 hover:text-paper-900"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">{children}</div>
    </div>
  );
}
