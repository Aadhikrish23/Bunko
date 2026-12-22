import { X } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';

// The dialogs that are open, the one on top last: Escape closes only that one.
const openDialogs: object[] = [];

interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
}

export function Modal({ title, onClose, children }: ModalProps) {
  // The page behind a dialog stays where it is while the dialog scrolls.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const self = useRef({});
  useEffect(() => {
    const dialog = self.current;
    openDialogs.push(dialog);
    return () => {
      openDialogs.splice(openDialogs.indexOf(dialog), 1);
    };
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && openDialogs[openDialogs.length - 1] === self.current) onClose();
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/55 sm:items-center sm:px-4" role="presentation">
      <div
        // A sheet from the bottom edge on a phone, a centred box on anything wider.
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-paper-200 bg-paper-50 pb-[env(safe-area-inset-bottom)] shadow-card sm:max-h-[85vh] sm:rounded-xl sm:pb-0"
      >
        <div className="flex items-center justify-between border-b border-paper-200 px-5 py-4">
          <h2 className="font-display text-lg text-paper-900">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="focus-visible:focus-ring rounded-md p-1 text-paper-700 hover:bg-paper-100"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
      </div>
    </div>
  );
}
