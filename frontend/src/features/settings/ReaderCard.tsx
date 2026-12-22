import { Link } from 'react-router-dom';
import { useStatistics } from '../../lib/api/statistics';
import { useWorks } from '../../lib/api/works';
import { Book3D } from '../shelves/Book3D';
import { shelfBook } from '../shelves/rack-layout';
import { getSpineStyle } from '../shelves/spine-style';

/** The reader's library card: who they are, what they are reading and how far they have come. */
export function ReaderCard({ name, email }: { name: string; email: string }) {
  const statistics = useStatistics();
  const works = useWorks({ pageSize: 100 });
  const reading = works.data?.items.find((work) => work.status === 'READING');
  const book = reading && shelfBook(reading, 'cover');
  const figures = [
    ['Books finished', statistics.data?.booksCompleted],
    ['Day streak', statistics.data?.currentStreakDays],
    ['Hours read', statistics.data && Math.round(statistics.data.totalMinutesRead / 60)],
  ] as const;

  return (
    <aside aria-label="Your reader card" className="self-start rounded-2xl border border-paper-200 bg-paper-100 p-5 shadow-card lg:sticky lg:top-24">
      <p className="truncate font-display text-xl text-paper-900">{name}</p>
      <p className="truncate text-xs text-paper-600">{email}</p>

      {reading && book && (
        <Link to={`/library/${reading.id}`} className="focus-visible:focus-ring mt-5 flex items-center gap-4 rounded-lg">
          <div className="pl-2">
            <Book3D
              width={book.width}
              height={book.height}
              depth={book.depth}
              angle={book.angle}
              title={reading.title}
              author={reading.authors[0]}
              color={getSpineStyle(reading.id).color}
              front={reading.coverImageUrl}
              spine={reading.spineImageUrl}
              back={reading.backImageUrl}
            />
          </div>
          <span className="min-w-0">
            <span className="block text-xs text-paper-600">Reading now</span>
            <span className="block font-display text-sm text-paper-900">{reading.title}</span>
          </span>
        </Link>
      )}

      <dl className="mt-5 grid grid-cols-3 gap-2 border-t border-dashed border-paper-300 pt-4">
        {figures.map(([label, value]) => (
          <div key={label}>
            <dt className="text-[11px] leading-tight text-paper-600">{label}</dt>
            <dd className="font-display text-2xl text-paper-900">{value ?? '–'}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}
