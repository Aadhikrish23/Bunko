import { Sparkles, X } from 'lucide-react';

/**
 * Persistent bottom-right launcher for the floating Assistant (Phase 13,
 * T-112). Mounted once in AppShell, so it follows the reader across
 * Shelves/Journal/Statistics/Settings. The reader renders outside AppShell
 * (SRS §29.4), so it mounts its own, `compact` so it stays out of the page's way (SRS §20.6).
 */
export function AssistantLauncher({ open, onToggle, compact = false }: { open: boolean; onToggle: () => void; compact?: boolean }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={open ? 'Close the assistant' : 'Open the assistant'}
      aria-expanded={open}
      className={`focus-visible:focus-ring fixed z-50 flex items-center justify-center rounded-full bg-moss-700 text-paper-50 shadow-xl transition-transform duration-150 hover:scale-105 hover:bg-moss-800 active:scale-95 ${
        compact ? 'bottom-24 right-3 h-11 w-11 opacity-90 hover:opacity-100 max-sm:bottom-1.5 max-sm:right-[calc(10%-22px)] max-sm:opacity-100' : 'bottom-20 right-4 h-14 w-14 md:bottom-6 md:right-6'
      }`}
    >
      {open ? (
        <X aria-hidden="true" className={compact ? 'h-5 w-5' : 'h-6 w-6'} strokeWidth={1.75} />
      ) : (
        <Sparkles aria-hidden="true" className={compact ? 'h-5 w-5' : 'h-6 w-6'} strokeWidth={1.75} />
      )}
    </button>
  );
}
