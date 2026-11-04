import { useState, type FormEvent } from 'react';
import { ShelfRow } from './ShelfRow';

// A new, mostly-empty rack at the bottom of the bookcase (T-117) — "New Shelf" appends one of
// these rather than opening a form at the top of the page. The name goes directly into an edit
// box at the top of the rack, styled like the existing "Filter this rack…" search input; on
// success this row is simply gone (the real ShelfSection for it mounts once the shelves list
// refetches), with no forced navigation since there's no "active tab" to jump to anymore.
export function NewShelfRow({
  onCreate,
  onCancel,
  isCreating,
  error,
}: {
  onCreate: (name: string) => void;
  onCancel: () => void;
  isCreating: boolean;
  /** Why the last attempt failed (e.g. a shelf by that name exists) — shown beside the field, where the reader is looking (R12-01). */
  error?: string | null;
}) {
  const [name, setName] = useState('');
  const [submittedName, setSubmittedName] = useState<string | null>(null);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    setSubmittedName(name.trim());
    onCreate(name.trim());
  }

  // The refusal is about the name that was submitted; once it's edited the message is stale (R13-07).
  const visibleError = error && name.trim() === submittedName ? error : null;

  return (
    <div className="bg-wood-frame flex flex-col gap-5 rounded-xl border border-wood-900/40 p-4 shadow-card">
      <form
        onSubmit={handleSubmit}
        className="flex flex-col gap-3 rounded-lg border border-wood-900/30 bg-[#342214]/80 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex w-full flex-col gap-1.5 sm:max-w-xs">
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name this shelf…"
            aria-label="New shelf name"
            aria-invalid={visibleError ? true : undefined}
            disabled={isCreating}
            className="focus-visible:focus-ring w-full rounded-md border border-wood-900/60 bg-[#25180f] px-3 py-1.5 font-display text-sm italic text-paper-50 placeholder:text-wood-200/80 placeholder:not-italic"
          />
          {visibleError && (
            <p role="alert" className="text-xs font-medium text-ember-400">
              {visibleError}
            </p>
          )}
        </div>
        <div className="flex shrink-0 justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={isCreating}
            className="focus-visible:focus-ring rounded-md px-2.5 py-1 text-xs font-medium text-wood-200/85 hover:bg-white/10 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isCreating || !name.trim()}
            className="focus-visible:focus-ring inline-flex items-center gap-1.5 rounded-md border border-wood-400/60 px-2.5 py-1 text-xs font-medium text-paper-100 hover:bg-white/10 disabled:opacity-50"
          >
            {isCreating ? 'Creating…' : 'Create'}
          </button>
        </div>
      </form>

      <ShelfRow works={[]} onMoveBook={() => undefined} orderedWorkIds={[]} onOpen={() => undefined} />
    </div>
  );
}
