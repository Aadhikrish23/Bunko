import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Button } from '../../components/ui/Button';

/**
 * A book was just added (T-119) — the book already appears in its shelf row behind this; "Add a
 * copy" and "View details" are optional next steps, not a forced detour like the old
 * auto-opened BookQuickActionModal (which this replaces for the add flow specifically —
 * BookQuickActionModal itself is unchanged for clicking a book cover from a shelf).
 */
export function AddedBookToast({
  title,
  catalogueAdded,
  onAddCopy,
  onViewDetails,
  onDismiss,
}: {
  title: string;
  /** The book was new to Bunko&apos;s catalogue and has been added to it: say so. */
  catalogueAdded?: boolean;
  onAddCopy: () => void;
  onViewDetails: () => void;
  onDismiss: () => void;
}) {
  // It has done its job after a few seconds; the book is already on its shelf (R12-02).
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  useEffect(() => {
    const timer = setTimeout(() => dismissRef.current(), 12000);
    return () => clearTimeout(timer);
  }, [title]);

  return (
    <div
      role="status"
      className="fixed bottom-20 left-1/2 z-40 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center gap-3 rounded-lg border border-paper-300 bg-paper-50 px-4 py-2.5 text-sm shadow-lg sm:bottom-6"
    >
      {/* Only the title is clamped, so "added." is always visible however long the title is (R13-03) */}
      <p className="min-w-0 flex-1 break-words text-paper-800">
        <span className="line-clamp-2 font-medium">{title}</span>
        <span>added.</span>
        {catalogueAdded && (
          <span className="mt-0.5 block text-xs text-paper-600">
            It was not in Bunko&apos;s catalogue yet, so we added it there too. Other readers can now find it.
          </span>
        )}
      </p>
      <div className="flex shrink-0 items-center gap-1">
        <Button size="sm" variant="ghost" onClick={onAddCopy}>
          Add a copy
        </Button>
        <Button size="sm" variant="ghost" onClick={onViewDetails}>
          View details
        </Button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="focus-visible:focus-ring rounded-md p-1.5 text-paper-500 hover:bg-paper-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
