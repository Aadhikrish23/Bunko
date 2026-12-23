import { useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import type { Work } from '../../lib/api/types';
import { useUpdateDetails } from '../../lib/api/works';
import { errorMessage } from '../../lib/error-message';
import { detailsChange, type DetailsForm } from './volumes';

function formOf(work: Work): DetailsForm {
  return {
    title: work.title,
    authors: work.authors.join(', '),
    description: work.description ?? '',
    pageCount: work.pageCount ? String(work.pageCount) : '',
    publisher: work.publisher ?? '',
    firstPublishYear: work.firstPublishYear ? String(work.firstPublishYear) : '',
    seriesName: work.seriesName ?? '',
    seriesPosition: work.seriesPosition ? String(work.seriesPosition) : '',
    volumeSet: work.volumeSet ?? false,
  };
}

/** Correct what the catalogue got wrong, or fill what it didn't have. Only this reader sees the change. */
export function EditDetailsDialog({ work, onClose }: { work: Work; onClose: () => void }) {
  const [before] = useState(() => formOf(work));
  const [form, setForm] = useState(before);
  const update = useUpdateDetails();
  const set = (key: keyof DetailsForm) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function save(event: FormEvent) {
    event.preventDefault();
    const details = detailsChange(before, form);
    if (Object.keys(details).length > 0) await update.mutateAsync({ workId: work.id, details });
    onClose();
  }

  return (
    <Modal title="Edit details" onClose={onClose}>
      <form onSubmit={(e) => void save(e).catch(() => {})} className="flex flex-col gap-3">
        {update.isError && <ErrorBanner message={errorMessage(update.error, 'Could not save.')} />}
        <p className="text-xs text-paper-600">Only you see these changes. Empty a field to go back to the original.</p>
        <Input label="Title" value={form.title} onChange={set('title')} maxLength={300} />
        <Input label="Authors (separate with commas)" value={form.authors} onChange={set('authors')} />
        <div className="grid grid-cols-2 gap-2">
          <Input label="Pages" type="number" min={1} value={form.pageCount} onChange={set('pageCount')} />
          <Input label="First published" type="number" min={0} value={form.firstPublishYear} onChange={set('firstPublishYear')} />
        </div>
        <Input label="Publisher" value={form.publisher} onChange={set('publisher')} />
        <div className="grid grid-cols-[2fr_1fr] gap-2">
          <Input label="Series" value={form.seriesName} onChange={set('seriesName')} />
          <Input label="Number" type="number" min={1} value={form.seriesPosition} onChange={set('seriesPosition')} />
        </div>
        <label className="flex items-center gap-2 text-sm text-paper-800">
          <input type="checkbox" checked={form.volumeSet} onChange={(e) => setForm((f) => ({ ...f, volumeSet: e.target.checked }))} />
          This series is one book printed in volumes
        </label>
        {form.volumeSet && !form.seriesName.trim() && <p className="text-xs text-ember-600">Type the series name, the same on every volume.</p>}
        <label className="flex flex-col gap-1 text-xs font-medium text-paper-700">
          Description
          <textarea
            value={form.description}
            onChange={set('description')}
            rows={5}
            maxLength={5000}
            className="focus-visible:focus-ring rounded-md border border-paper-300 bg-paper-50 p-2 text-sm text-paper-900"
          />
        </label>
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" isLoading={update.isPending} disabled={!form.title.trim() || (form.volumeSet && !form.seriesName.trim())}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
}
