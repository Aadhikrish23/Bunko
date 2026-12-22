import { useState } from 'react';
import { Pencil } from 'lucide-react';

/** The brass plate on a rack. With onRename, the pencil turns it into a field: Enter saves, Escape cancels. */
export function RackName({ name, onRename }: { name: string; onRename?: (name: string) => Promise<unknown> }) {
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

  return (
    <>
      <h2 className="bg-brass truncate rounded-[2px] px-3 font-display text-xs font-semibold leading-[20px] text-[#3b2417]">{name}</h2>
      {onRename && (
        <button
          type="button"
          onClick={() => setDraft(name)}
          title="Rename shelf"
          aria-label={`Rename ${name} shelf`}
          className="focus-visible:focus-ring shrink-0 rounded p-0.5 text-cream/70 hover:bg-black/30 hover:text-cream max-md:p-2"
        >
          <Pencil className="h-3 w-3" />
        </button>
      )}
    </>
  );
}
