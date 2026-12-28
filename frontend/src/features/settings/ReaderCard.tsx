import { Link } from 'react-router-dom';
import { useStatistics } from '../../lib/api/statistics';
import { useAllWorks } from '../../lib/api/works';
import { Book3D } from '../shelves/Book3D';
import { shelfBook } from '../shelves/rack-layout';
import { getSpineStyle } from '../shelves/spine-style';
import { hoursRead } from './hours-read';

/** The reader's library card: who they are, what they are reading and how far they have come. */
export function ReaderCard({ name, email }: { name: string; email: string }) {
  const statistics = useStatistics();
  const works = useAllWorks();
  const reading = works.data?.items.find((work) => work.status === 'READING');
  const book = reading && shelfBook(reading, 'cover');
  const figures = [
    ['Books finished', statistics.data?.booksCompleted],
    ['Day streak', statistics.data?.currentStreakDays],
    ['Hours read', statistics.data && hoursRead(statistics.data.totalMinutesRead)],
  ] as const;

  return (
    <aside aria-label="Your reader card" className="self-start rounded-2xl border border-paper-200 bg-paper-100 p-4 shadow-card lg:p-5 lg:sticky lg:top-24">
      <p className="truncate font-display text-xl text-paper-900">{name}</p>
      <p className="truncate text-xs text-paper-600">{email}</p>

      {reading && book && (
        <Link to={`/library/${reading.id}`} className="focus-visible:focus-ring mt-3 flex items-center gap-3 rounded-lg lg:mt-5 lg:gap-4">
          {/* A small flat cover on a phone, so the settings themselves are on the first screen. */}
          <span
            aria-hidden="true"
            className="flex h-12 w-8 shrink-0 items-center justify-center overflow-hidden rounded-sm font-display text-sm text-white shadow-card lg:hidden"
            style={{ backgroundColor: getSpineStyle(reading.id).color }}
          >
            {reading.coverImageUrl ? <img src={reading.coverImageUrl} alt="" className="h-full w-full object-cover" /> : Array.from(reading.title)[0]}
          </span>
          <div className="hidden pl-2 lg:block">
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

      <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-dashed border-paper-300 pt-3 lg:mt-5 lg:pt-4">
        {figures.map(([label, value]) => (
          <div key={label}>
            <dt className="text-[11px] leading-tight text-paper-600">{label}</dt>
            <dd className="font-display text-xl text-paper-900 lg:text-2xl">{value ?? '–'}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}
