import { BookOpen, Check, NotebookPen, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { Input } from '../../components/ui/Input';
import { useDeleteSession } from '../../lib/api/journal';
import { useCreateNote } from '../../lib/api/notes';
import { useEndSession, useOpenSession, usePauseActiveSession, useStartSession } from '../../lib/api/sessions';
import { ApiError } from '../../lib/api/client';
import { errorMessage } from '../../lib/error-message';
import { SessionConflict } from './SessionConflict';
import { NoteComposerModal } from '../notes/NoteComposerModal';

// Manual start/end flow for a physical copy (SRS §12.9, T-039) — Bunko
// can't detect physical page-turns, so the user drives the whole
// lifecycle explicitly.
export function PhysicalSessionPanel({ copyId, workId }: { copyId: string; workId: string }) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<Date | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // A session started before a refresh (or on another page) is still running (R3-06).
  const openSession = useOpenSession(copyId);
  useEffect(() => {
    const open = openSession.data;
    if (open && !sessionId && !summary) {
      setSessionId(open.id);
      setStartedAt(new Date(open.startTime));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSession.data]);
  useEffect(() => {
    if (!sessionId) return;
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [sessionId]);
  const [isEnding, setIsEnding] = useState(false);
  const [endPosition, setEndPosition] = useState('');
  const [reflection, setReflection] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<{ durationSeconds: number | null } | null>(null);
  const [showNoteComposer, setShowNoteComposer] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [noteSaved, setNoteSaved] = useState(false);
  useEffect(() => {
    if (!noteSaved) return;
    const timer = setTimeout(() => setNoteSaved(false), 4000);
    return () => clearTimeout(timer);
  }, [noteSaved]);
  // The "saved" line is a confirmation, not a state: after a few seconds the Start button is back.
  useEffect(() => {
    if (!summary) return;
    const timer = setTimeout(() => setSummary(null), 6000);
    return () => clearTimeout(timer);
  }, [summary]);

  const startSession = useStartSession();
  const pauseActiveSession = usePauseActiveSession();
  const [conflict, setConflict] = useState<string | null>(null);
  const endSession = useEndSession();
  const deleteSession = useDeleteSession();
  const createNote = useCreateNote(workId);

  async function handleStart(takeOver = false) {
    setError(null);
    setConflict(null);
    try {
      if (takeOver) await pauseActiveSession.mutateAsync();
      const session = await startSession.mutateAsync({ copyId });
      setSessionId(session.id);
      setStartedAt(new Date(session.startTime));
      setNow(Date.now());
      setSummary(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setConflict(err.message);
      else setError(errorMessage(err, 'Could not start a reading session.'));
    }
  }

  // Discards an accidentally-started session outright (T-113) — nothing is saved, unlike
  // "End Session" which always writes a logged entry.
  async function handleCancel() {
    if (!sessionId) return;
    setError(null);
    try {
      await deleteSession.mutateAsync(sessionId);
      setSessionId(null);
      setStartedAt(null);
      setConfirmCancel(false);
    } catch (err) {
      setError(errorMessage(err, 'Could not cancel the session.'));
    }
  }

  async function handleEnd() {
    if (!sessionId || !endPosition.trim()) return;
    setError(null);
    try {
      const session = await endSession.mutateAsync({
        sessionId,
        endPosition: endPosition.trim(),
        reflection: reflection.trim() || undefined,
      });
      setSummary({ durationSeconds: session.durationSeconds });
      setSessionId(null);
      setStartedAt(null);
      setIsEnding(false);
      setEndPosition('');
      setReflection('');
    } catch (err) {
      setError(errorMessage(err, 'Could not end the session.'));
    }
  }

  if (summary) {
    const minutes = summary.durationSeconds ? Math.round(summary.durationSeconds / 60) : 0;
    return (
      <div role="status" className="flex items-center gap-2 rounded-md border border-moss-200 bg-moss-50 px-3 py-2.5 text-sm text-moss-700">
        <Check className="h-4 w-4" />
        Session saved — {minutes < 1 ? 'under a minute' : `${minutes} min`}. Nice reading.
      </div>
    );
  }

  if (!sessionId) {
    return (
      <div className="flex flex-col gap-2">
        {error && <ErrorBanner message={error} />}
        {conflict ? (
          <SessionConflict message={conflict} onTakeOver={() => handleStart(true)} isLoading={pauseActiveSession.isPending || startSession.isPending} />
        ) : (
          <Button onClick={() => handleStart()} isLoading={startSession.isPending}>
            <BookOpen className="h-4 w-4" /> Start a reading session
          </Button>
        )}
      </div>
    );
  }

  if (!isEnding) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-sm text-paper-700" role="status">
          {startedAt
            ? `${Math.round((now - startedAt.getTime()) / 60_000) < 1 ? 'Just started' : `Reading for ${Math.round((now - startedAt.getTime()) / 60_000)} min`} · started ${startedAt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
            : 'Session in progress…'}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setIsEnding(true)}>
            End Session
          </Button>
          <Button variant="ghost" onClick={() => setShowNoteComposer(true)}>
            <NotebookPen className="h-4 w-4" /> Add a note
          </Button>
          <Button variant="danger" onClick={() => setConfirmCancel(true)}>
            <X className="h-4 w-4" /> Cancel session
          </Button>
        </div>
        {noteSaved && (
          <p role="status" className="flex items-center gap-1.5 text-sm text-moss-700">
            <Check className="h-4 w-4" /> Note saved to this session.
          </p>
        )}
        {showNoteComposer && (
          <NoteComposerModal
            title="Add a session note"
            scopeOptions={[{ value: 'SESSION', label: 'Session' }]}
            isSaving={createNote.isPending}
            onSave={(body, scope) => {
              createNote.mutate({ scope, body, sessionId }, { onSuccess: () => { setShowNoteComposer(false); setNoteSaved(true); } });
            }}
            onClose={() => setShowNoteComposer(false)}
          />
        )}
        {confirmCancel && (
          <ConfirmDialog
            title="Cancel this session?"
            message="This session won't be saved — any notes you added stay."
            confirmLabel="Cancel session"
            isConfirming={deleteSession.isPending}
            onConfirm={handleCancel}
            onClose={() => setConfirmCancel(false)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-md border border-paper-200 p-3">
      {error && <ErrorBanner message={error} />}
      <Input
        label="Ending chapter / page (required)"
        placeholder="e.g. Chapter 10"
        required
        value={endPosition}
        onChange={(e) => setEndPosition(e.target.value)}
        autoFocus
      />
      {/* The same line either way, so the form below it does not jump as soon as something is typed. */}
      <p className="-mt-2 text-xs text-paper-600">{endPosition.trim() ? 'Saved with your session.' : 'Say where you stopped to save this session.'}</p>
      <Input
        label="Reflection (optional)"
        placeholder="Add a quick reflection…"
        value={reflection}
        onChange={(e) => setReflection(e.target.value)}
      />
      <div className="flex gap-2">
        <Button variant="ghost" onClick={() => setIsEnding(false)}>
          Cancel
        </Button>
        <Button onClick={handleEnd} isLoading={endSession.isPending} disabled={!endPosition.trim()}>
          Save session
        </Button>
      </div>
    </div>
  );
}
