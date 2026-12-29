import { Check, Plus } from 'lucide-react';
import { useState } from 'react';
import { useCreateShelf, useShelves } from '../../lib/api/shelves';

/**
 * Choose which shelf a book not yet in the library will land on (T-119) — same single-select
 * chip styling as ShelfAssignmentPanel, but purely local state: nothing is assigned here, the
 * chosen shelfId just rides along in the same request that creates the book.
 */
export function ShelfPicker({
  value,
  onChange,
  onCreated,
}: {
  value: string | null;
  onChange: (shelfId: string | null) => void;
  /** Told when this picker made a new shelf, so a caller that is cancelled can take it back. */
  onCreated?: (shelfId: string) => void;
}) {
  const shelves = useShelves();
  const createShelf = useCreateShelf();
  const [newShelfName, setNewShelfName] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  async function handleCreateAndSelect() {
    if (!newShelfName.trim()) return;
    const shelf = await createShelf.mutateAsync(newShelfName.trim());
    onCreated?.(shelf.id);
    onChange(shelf.id);
    setNewShelfName('');
    setIsCreating(false);
  }

  if (shelves.isLoading) return null;

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium text-paper-800">
        Shelf <span className="font-normal text-paper-600">(optional)</span>
      </legend>
      <div className="flex flex-wrap items-center gap-1.5">
        {(shelves.data ?? []).map((shelf) => {
          const isOn = shelf.id === value;
          return (
            <button
              key={shelf.id}
              type="button"
              onClick={() => onChange(isOn ? null : shelf.id)}
              className={`focus-visible:focus-ring flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                isOn
                  ? 'border-moss-500 bg-moss-100 text-moss-700'
                  : 'border-paper-300 bg-paper-50 text-paper-600 hover:border-moss-300'
              }`}
            >
              {isOn && <Check className="h-3 w-3" />}
              {shelf.name}
            </button>
          );
        })}

        {isCreating ? (
          <input
            autoFocus
            value={newShelfName}
            onChange={(e) => setNewShelfName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleCreateAndSelect()}
            onBlur={() => {
              if (!newShelfName.trim()) setIsCreating(false);
            }}
            placeholder="New shelf…"
            className="focus-visible:focus-ring w-28 rounded-full border border-paper-300 bg-paper-50 px-2.5 py-1 text-xs"
          />
        ) : (
          <button
            type="button"
            onClick={() => setIsCreating(true)}
            className="focus-visible:focus-ring flex items-center gap-1 rounded-full border border-dashed border-paper-300 px-2.5 py-1 text-xs font-medium text-paper-700 hover:border-moss-300 hover:text-moss-600"
          >
            <Plus className="h-3 w-3" /> New shelf
          </button>
        )}
      </div>
    </fieldset>
  );
}
