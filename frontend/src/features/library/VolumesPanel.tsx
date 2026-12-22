import { useNavigate } from 'react-router-dom';
import { Card } from '../../components/ui/Card';
import type { Work } from '../../lib/api/types';
import { useWorks } from '../../lib/api/works';
import { BookCover } from './BookCover';
import { StatusBadge } from './StatusBadge';
import { volumesOf } from './volumes';

/** The other volumes of the same work, each with its own status. */
export function VolumesPanel({ work }: { work: Work & { seriesName: string } }) {
  const navigate = useNavigate();
  const found = useWorks({ q: work.seriesName.slice(0, 100), pageSize: 100 });
  const volumes = volumesOf(found.data?.items ?? [], work.seriesName);
  if (volumes.length < 2) return null;
  return (
    <Card className="p-5">
      <h2 className="mb-3 font-display text-lg text-paper-900">Volumes of {work.seriesName}</h2>
      <ul className="flex flex-col divide-y divide-paper-200">
        {volumes.map((volume) => (
          <li key={volume.id}>
            <button
              type="button"
              onClick={() => navigate(`/library/${volume.id}`)}
              aria-current={volume.id === work.id ? 'page' : undefined}
              className="focus-visible:focus-ring flex w-full items-center gap-3 py-2 text-left"
            >
              <span className="w-10 flex-shrink-0">
                <BookCover title={volume.title} coverImageUrl={volume.coverImageUrl} workId={volume.id} />
              </span>
              <span className={`flex-1 text-sm ${volume.id === work.id ? 'font-semibold text-paper-900' : 'text-paper-800'}`}>
                Volume {volume.seriesPosition ?? '?'}
                {volume.pageCount ? <span className="block text-xs font-normal text-paper-600">{volume.pageCount} pages</span> : null}
              </span>
              <StatusBadge status={volume.status} />
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
