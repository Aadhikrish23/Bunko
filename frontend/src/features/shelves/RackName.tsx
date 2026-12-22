import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MoreHorizontal, Pencil, Trash2 } from 'lucide-react';

/**
 * The brass plate on a rack, and the shelf's "⋯" menu. Renaming turns the plate into a field: Enter saves,
 * Escape cancels.
 */
export function RackName({
  name,
  onRename,
  onDelete,
  children,
}: {
  name: string;
  onRename?: (name: string) => Promise<unknown>;
  onDelete?: () => void;
  /** Shown between the plate and the menu. */
  children?: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen) return undefined;
    const outside = (event: Event) => {
      if (!menu.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && setMenuOpen(false);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [menuOpen]);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  function close() {
    setDraft(null);
    setError('');
  }

  async function save() {
    const next = (draft ?? '').trim();
    if (!next || next === name) return close();
    setSaving(true);
    try {
      await onRename!(next);
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t rename that shelf.');
    } finally {
      setSaving(false);
    }
  }

  if (draft !== null) {
    return (
      <form
        className="relative min-w-0 flex-1"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <input
          autoFocus
          aria-label={`New name for ${name}`}
          aria-invalid={error !== ''}
          value={draft}
          maxLength={80}
          readOnly={saving}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && close()}
          onBlur={() => !saving && !error && void save()}
          className="bg-brass focus-visible:focus-ring w-full rounded-[2px] px-2 font-display text-xs font-semibold leading-[20px] text-[#3b2417]"
        />
        {error && (
          <p role="alert" className="absolute left-0 right-0 top-full z-20 rounded bg-black/90 px-2 py-1 text-center text-[11px] text-cream">
            {error}
          </p>
        )}
      </form>
    );
  }

  const item = 'focus-visible:focus-ring flex min-h-[40px] w-full items-center gap-2 rounded-md px-3 text-sm text-paper-800 hover:bg-paper-200';
  return (
    <>
      <h2 className="bg-brass truncate rounded-[2px] px-3 font-display text-xs font-semibold leading-[20px] text-[#3b2417]">{name}</h2>
      {children}
      {(onRename || onDelete) && (
        <div ref={menu} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-label={`${name} shelf options`}
            aria-expanded={menuOpen}
            className="focus-visible:focus-ring rounded p-0.5 text-cream/80 hover:bg-black/30 hover:text-cream max-md:p-2"
          >
            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
          </button>
          {menuOpen && (
            <div className="absolute right-0 top-full z-30 flex w-44 flex-col rounded-lg border border-paper-300 bg-paper-100 p-1 shadow-card">
              {onRename && (
                <button
                  type="button"
                  className={item}
                  onClick={() => {
                    setMenuOpen(false);
                    setDraft(name);
                  }}
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" /> Rename shelf
                </button>
              )}
              {onDelete && (
                <button
                  type="button"
                  className={item}
                  onClick={() => {
                    setMenuOpen(false);
                    onDelete();
                  }}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete shelf
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
