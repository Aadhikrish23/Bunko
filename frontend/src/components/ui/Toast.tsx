import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';

/** A short confirmation that fades itself out; the thing it reports has already happened. */
export function Toast({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  useEffect(() => {
    const timer = setTimeout(() => dismissRef.current(), 5000);
    return () => clearTimeout(timer);
  }, [message]);

  return (
    <div
      role="status"
      className="fixed bottom-20 left-1/2 z-[70] flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center gap-3 rounded-lg border border-paper-300 bg-paper-50 px-4 py-2.5 text-sm shadow-lg sm:bottom-6"
    >
      <p className="min-w-0 flex-1 break-words text-paper-800">{message}</p>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss"
        className="focus-visible:focus-ring rounded-md p-1.5 text-paper-500 hover:bg-paper-100"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
