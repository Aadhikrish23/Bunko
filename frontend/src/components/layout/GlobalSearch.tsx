import { useNavigate } from 'react-router-dom';
import { LibrarySearchBox } from '../../features/shelves/LibrarySearchBox';
import type { MetadataCandidate } from '../../lib/api/types';
import { useWorks } from '../../lib/api/works';

/** What the top bar's search asks the Shelves page to open once it is there. */
export interface ShelvesIntent {
  openWork?: string;
  add?: { candidate: MetadataCandidate | null; manual: boolean; title?: string; query?: string };
}

export function GlobalSearch() {
  const works = useWorks({ pageSize: 100 });
  const navigate = useNavigate();
  const go = (state: ShelvesIntent) => navigate('/shelves', { state });
  return (
    <LibrarySearchBox
      works={works.data?.items ?? []}
      onOpenWork={(openWork) => go({ openWork })}
      onPickCandidate={(candidate, query) => go({ add: { candidate, manual: false, query } })}
      onAddManually={(title) => go({ add: { candidate: null, manual: true, title } })}
    />
  );
}
