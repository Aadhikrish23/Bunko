import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api/client';

interface BuyLinksResponse {
  links: { store: string; label: string; url: string }[];
  affiliate: boolean;
}

/** One quiet line under the title: where to get the physical book. */
export function BuyLinks({ workId }: { workId: string }) {
  const { data } = useQuery({
    queryKey: ['buy-links', workId],
    queryFn: () => api.get<BuyLinksResponse>(`/works/${workId}/buy-links`),
    staleTime: 60 * 60 * 1000,
  });
  if (!data || data.links.length === 0) return null;
  return (
    <p className="mt-1 text-sm text-paper-600">
      Get a copy:{' '}
      {data.links.map((link, i) => (
        <span key={link.store}>
          {i > 0 && ' · '}
          <a
            href={link.url}
            target="_blank"
            rel="noopener noreferrer sponsored"
            className="focus-visible:focus-ring rounded font-medium text-moss-700 hover:underline"
          >
            {link.label}
          </a>
        </span>
      ))}
      {data.affiliate && (
        <span className="text-xs text-paper-500" title="Bunko may earn a small commission if you buy through these links. It costs you nothing extra.">
          {' '}
          (affiliate links)
        </span>
      )}
    </p>
  );
}
