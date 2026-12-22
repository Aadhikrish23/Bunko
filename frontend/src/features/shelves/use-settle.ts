import { useLayoutEffect, useRef } from 'react';

/**
 * When a rack's books change, each slides from where it stood to where it stands now, and a book
 * new to the rack drops into place.
 */
export function useSettle(order: string) {
  const rack = useRef<HTMLDivElement>(null);
  const before = useRef<Map<string, number> | null>(null);
  useLayoutEffect(() => {
    const books = [...(rack.current?.querySelectorAll<HTMLElement>('[data-book]') ?? [])];
    const now = new Map(books.map((book) => [book.dataset.book!, book.offsetLeft]));
    const then = before.current;
    before.current = now;
    if (!then || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const book of books) {
      const was = then.get(book.dataset.book!);
      const moved = was === undefined ? null : was - now.get(book.dataset.book!)!;
      if (moved === 0) continue;
      const from = moved === null ? { transform: 'translateY(-28px)', opacity: 0 } : { transform: `translateX(${moved}px)` };
      book.animate?.([from, { transform: 'none', opacity: 1 }], { duration: 380, easing: 'cubic-bezier(.2,.9,.3,1.15)' });
    }
  }, [order]);
  return rack;
}
