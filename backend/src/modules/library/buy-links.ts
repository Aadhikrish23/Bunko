// "Get a copy": plain search links to places that sell the physical book. A link carries the owner's affiliate tag when
// one is set in .env; without a tag the link is the same, just not tracked. Nothing about the reader is sent anywhere.

export interface BuyLink {
  store: 'amazon' | 'bookshop';
  label: string;
  url: string;
}

export interface BuyLinkConfig {
  amazonTag?: string | undefined;
  amazonDomain: string;
  bookshopId?: string | undefined;
}

export function buildBuyLinks(book: { title: string; authors: string[]; isbn?: string | null }, config: BuyLinkConfig): BuyLink[] {
  const isbn = book.isbn?.replace(/[^0-9Xx]/g, '');
  const query = isbn && (isbn.length === 10 || isbn.length === 13) ? isbn : [book.title, book.authors[0]].filter(Boolean).join(' ');
  const q = encodeURIComponent(query);
  const amazon = `https://${config.amazonDomain}/s?k=${q}&i=stripbooks${config.amazonTag ? `&tag=${encodeURIComponent(config.amazonTag)}` : ''}`;
  const bookshop = `https://bookshop.org/search?keywords=${q}${config.bookshopId ? `&affiliate=${encodeURIComponent(config.bookshopId)}` : ''}`;
  return [
    { store: 'bookshop', label: 'Bookshop.org', url: bookshop },
    { store: 'amazon', label: 'Amazon', url: amazon },
  ];
}
