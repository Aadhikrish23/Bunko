import { Check, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import {
  conflictFromError,
  useAssignWorkToShelf,
  useCreateShelf,
  useRemoveWorkFromShelf,
  useShelves,
  type ShelfMoveConflict,
} from '../../lib/api/shelves';
import { errorMessage } from '../../lib/error-message';

// The other half of the shelf-assignment UI (T-016) — from a book's own
// page, choose which shelf it belongs to. A book is on at most one custom
// shelf at a time (T-115): these chips are single-select, not independent
// toggles — picking a different shelf than the one it's already on asks to
// confirm the move rather than adding it to both. The Shelves page itself
// (features/shelves/ShelvesPage.tsx) is where those shelves are browsed as
// bookcases.
export function ShelfAssignmentPanel({ workId, shelfIds }: { workId: string; shelfIds: string[] }) {
  const shelves = useShelves();
  const assign = useAssignWorkToShelf();
  const remove = useRemoveWorkFromShelf();
  const createShelf = useCreateShelf();
  const [newShelfName, setNewShelfName] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<(ShelfMoveConflict & { targetShelfId: string; targetShelfName: string }) | null>(null);

  // The chip ticks the moment it is clicked; the book list behind it catches up a moment later.
  const [chosen, setChosen] = useState<string | null | undefined>(undefined);
  const shelfKey = shelfIds.join(',');
  useEffect(() => setChosen(undefined), [shelfKey]);
  const currentShelfId = chosen !== undefined ? chosen : (shelfIds[0] ?? null);

  async function selectShelf(shelfId: string, shelfName: string, confirmMove = false) {
    setError(null);
    setChosen(shelfId);
    try {
      await assign.mutateAsync({ shelfId, workId, confirmMove });
      setConflict(null);
    } catch (err) {
      setChosen(undefined);
      const found = conflictFromError(err);
      if (found) {
        setConflict({ ...found, targetShelfId: shelfId, targetShelfName: shelfName });
      } else {
        setError(errorMessage(err, 'Could not move this book.'));
      }
    }
  }

  function toggle(shelfId: string, shelfName: string, isOn: boolean) {
    if (isOn) {
      setChosen(null);
      remove.mutate({ shelfId, workId }, { onError: () => setChosen(undefined) });
    } else {
      selectShelf(shelfId, shelfName);
    }
  }

  async function handleCreateAndAssign() {
    if (!newShelfName.trim()) return;
    const shelf = await createShelf.mutateAsync(newShelfName.trim());
    await selectShelf(shelf.id, shelf.name);
    setNewShelfName('');
    setIsCreating(false);
  }

  if (shelves.isLoading || !shelves.data) return null;

  return (
    <div className="flex flex-col gap-2">
      {error && <ErrorBanner message={error} />}
      <div className="flex flex-wrap items-center gap-1.5">
        {shelves.data.map((shelf) => {
          const isOn = shelf.id === currentShelfId;
          return (
            <button
              key={shelf.id}
              type="button"
              onClick={() => toggle(shelf.id, shelf.name, isOn)}
              disabled={assign.isPending || remove.isPending}
              className={`focus-visible:focus-ring flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-60 ${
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
          <span className="flex items-center gap-1">
            <input
              autoFocus
              value={newShelfName}
              onChange={(e) => setNewShelfName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleCreateAndAssign()}
              placeholder="New shelf…"
              className="focus-visible:focus-ring w-28 rounded-full border border-paper-300 bg-paper-50 px-2.5 py-1 text-xs"
            />
          </span>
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

      {conflict && (
        <ConfirmDialog
          title={`Already on "${conflict.shelfName}"`}
          message={`Move it to "${conflict.targetShelfName}" instead? It'll come off "${conflict.shelfName}".`}
          confirmLabel="Move it"
          isDanger={false}
          isConfirming={assign.isPending}
          onConfirm={() => selectShelf(conflict.targetShelfId, conflict.targetShelfName, true)}
          onClose={() => setConflict(null)}
        />
      )}
    </div>
  );
}
