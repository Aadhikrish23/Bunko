import { ImagePlus, X } from 'lucide-react';
import { useState } from 'react';
import { ErrorBanner } from '../../../components/ui/ErrorBanner';
import { useProcessImage, useUploadImage } from '../../../lib/api/images';
import { errorMessage } from '../../../lib/error-message';
import { bookDepth } from '../../shelves/book-geometry';
import { Book3D } from '../../shelves/Book3D';
import { getSpineStyle } from '../../shelves/spine-style';
import { CornerEditor } from './CornerEditor';

export type PhotoSlot = 'cover' | 'spine' | 'back';

const SLOTS: { slot: PhotoSlot; label: string; word: string }[] = [
  { slot: 'cover', label: 'Front', word: 'front' },
  { slot: 'spine', label: 'Spine', word: 'spine' },
  { slot: 'back', label: 'Back', word: 'back' },
];

const PREVIEW_HEIGHT = 240;

interface BookPhotosProps {
  title: string;
  author?: string;
  pageCount?: number | null;
  description?: string | null;
  workId?: string;
  urls: Record<PhotoSlot, string | null>;
  /** The slots holding the reader's own photo; all of them when not given. */
  removable?: PhotoSlot[];
  onChange: (slot: PhotoSlot, url: string | null) => void;
}

/** Front, spine and back photos of one book, with the book they make, turnable. */
export function BookPhotos({ title, author, pageCount, description, workId, urls, removable, onChange }: BookPhotosProps) {
  const [editing, setEditing] = useState<{ slot: PhotoSlot; file: File } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [angle, setAngle] = useState(35);
  const [spineRatio, setSpineRatio] = useState<number | null>(null);
  const uploadImage = useUploadImage();
  const processImage = useProcessImage();
  const busy = uploadImage.isPending || processImage.isPending;

  async function save(slot: PhotoSlot, file: File) {
    setError(null);
    try {
      const uploaded = await uploadImage.mutateAsync({ file });
      const processed = await processImage.mutateAsync({ imageId: uploaded.id, kind: slot });
      onChange(slot, processed.url);
    } catch (err) {
      setError(errorMessage(err, "Couldn't use that photo."));
    } finally {
      setEditing(null);
    }
  }

  return (
    <div className="flex flex-wrap items-start justify-center gap-6 sm:justify-start">
      <div className="flex flex-col gap-2">
        {error && <ErrorBanner message={error} />}
        <div className="flex items-end gap-4">
          {SLOTS.map(({ slot, label, word }) => (
            <div key={slot} className="flex flex-col items-center gap-1">
              <div className="relative">
                <label
                  className={`flex aspect-[2/3] cursor-pointer flex-col items-center justify-center gap-1 overflow-hidden rounded-md border border-dashed border-paper-300 text-paper-600 focus-within:ring-2 focus-within:ring-moss-500 hover:border-moss-400 hover:text-moss-700 ${slot === 'spine' ? 'w-10' : 'w-20'}`}
                >
                  {urls[slot] ? (
                    <img src={urls[slot]!} alt={`${label} photo`} className="h-full w-full object-cover" />
                  ) : (
                    <ImagePlus className="h-4 w-4" aria-hidden="true" />
                  )}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    aria-label={`${label} photo file`}
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) setEditing({ slot, file });
                    }}
                  />
                </label>
                {urls[slot] && (removable?.includes(slot) ?? true) && (
                  <button
                    type="button"
                    onClick={() => onChange(slot, null)}
                    aria-label={`Remove ${word} photo`}
                    className="focus-visible:focus-ring absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full bg-paper-900 text-paper-50 shadow-card"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
              <span className="text-xs text-paper-700">{label}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-col items-center gap-3">
        <div className="px-6 pt-2">
          <Book3D
            width={(PREVIEW_HEIGHT * 2) / 3}
            height={PREVIEW_HEIGHT}
            depth={bookDepth(urls.spine ? spineRatio : null, pageCount, PREVIEW_HEIGHT)}
            angle={angle}
            title={title}
            author={author}
            color={getSpineStyle(workId ?? title).color}
            front={urls.cover}
            spine={urls.spine}
            back={urls.back}
            backText={description}
            onSpineRatio={setSpineRatio}
          />
        </div>
        <input
          type="range"
          min={-180}
          max={180}
          value={angle}
          onChange={(e) => setAngle(Number(e.target.value))}
          aria-label="Turn the book"
          className="w-40 accent-moss-600"
        />
      </div>

      {editing && (
        <CornerEditor
          file={editing.file}
          kind={editing.slot}
          title={`Straighten the ${SLOTS.find((s) => s.slot === editing.slot)!.word}`}
          busy={busy}
          onCancel={() => setEditing(null)}
          onDone={(flat) => void save(editing.slot, flat)}
        />
      )}
    </div>
  );
}
