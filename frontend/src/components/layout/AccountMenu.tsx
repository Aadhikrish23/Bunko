import { LogOut, Settings } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ThemePicker } from './ThemePicker';

/** The badge at the end of the top bar: who is signed in, the theme, Settings and Sign out. */
export function AccountMenu({ name, email, onSignOut }: { name: string; email: string; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const badge = useRef<HTMLButtonElement>(null);
  const { pathname } = useLocation();

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return undefined;
    const outside = (event: Event) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      badge.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const item = 'focus-visible:focus-ring flex min-h-[40px] w-full items-center gap-2 rounded-md px-3 text-sm text-paper-800 hover:bg-paper-200';

  return (
    <div ref={box} className="relative shrink-0">
      <button
        ref={badge}
        type="button"
        aria-label={`Account: ${name}`}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="focus-visible:focus-ring flex h-10 w-10 items-center justify-center rounded-full bg-moss-600 font-display text-base font-semibold text-paper-50"
      >
        <span aria-hidden="true">{(name.trim()[0] ?? '?').toUpperCase()}</span>
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 flex w-64 flex-col gap-1 rounded-xl border border-paper-300 bg-paper-100 p-2 shadow-card">
          <div className="px-3 py-1">
            <p className="truncate text-sm font-semibold text-paper-900">{name}</p>
            <p className="truncate text-xs text-paper-600">{email}</p>
          </div>
          <div className="px-3 py-2">
            <ThemePicker />
          </div>
          <Link to="/settings" onClick={() => setOpen(false)} className={item}>
            <Settings aria-hidden="true" className="h-4 w-4" /> Settings
          </Link>
          <button type="button" onClick={onSignOut} className={item}>
            <LogOut aria-hidden="true" className="h-4 w-4" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}
