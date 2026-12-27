// What stands in a shelf's spare room: a potted plant, a mug or a few books laid flat. Picked by
// the shelf's first book, so it stays put between visits.

const PLANT = (
  <svg viewBox="0 0 60 84" width="56" height="78">
    <path d="M30 46C10 40 6 22 8 14c14 2 24 14 22 32Z" fill="#4f7a5c" />
    <path d="M30 46c18-4 24-20 22-30-14 2-24 14-22 30Z" fill="#6f9575" />
    <path d="M30 46C24 28 28 10 34 2c10 12 8 32-4 44Z" fill="#3e6249" />
    <path d="M14 46h32l-5 36H19Z" fill="#b35f2e" />
    <path d="M12 44h36v8H12Z" fill="#c97b4a" />
  </svg>
);

const MUG = (
  <svg viewBox="0 0 56 56" width="48" height="48">
    <path d="M18 4c-6 7 6 9 0 16M30 4c-6 7 6 9 0 16" stroke="#e8dfcf" strokeWidth="2" fill="none" opacity=".45" />
    <path d="M8 24h34v26a6 6 0 0 1-6 6H14a6 6 0 0 1-6-6Z" fill="#e8dfcf" />
    <path d="M42 30h4a8 8 0 0 1 0 16h-4v-5h3a3 3 0 0 0 0-6h-3Z" fill="#e8dfcf" />
    <path d="M8 34h34v7H8Z" fill="#4f7a5c" />
  </svg>
);

const STACK = (
  <svg viewBox="0 0 92 46" width="88" height="44">
    <path d="M6 32h80v14H6Z" fill="#7c2f2f" />
    <path d="M14 18h70v14H14Z" fill="#2f4b38" />
    <path d="M2 4h76v14H2Z" fill="#8a6a2f" />
    <path d="M10 35h72v8H10ZM18 21h62v8H18ZM6 7h68v8H6Z" fill="#f4eee3" />
    <path d="M6 32h12v14H6ZM14 18h12v14H14ZM2 4h12v14H2Z" fill="#000" opacity=".25" />
  </svg>
);

const CANDLE = (
  <svg viewBox="0 0 40 84" width="34" height="72">
    <path d="M20 4c8 9 8 16 0 22c-8-6-8-13 0-22Z" fill="#ffc15a" />
    <path d="M20 12c4 5 4 9 0 12c-4-3-4-7 0-12Z" fill="#fff1b8" />
    <path d="M11 30h18v46a4 4 0 0 1-4 4H15a4 4 0 0 1-4-4Z" fill="#efe6d2" />
    <path d="M11 30h18v6H11Z" fill="#cdbf9f" />
    <path d="M6 78h28v6H6Z" fill="#8a6a2f" />
  </svg>
);

const LAMP = (
  <svg viewBox="0 0 64 84" width="58" height="76">
    <path d="M14 8h36l10 30H4Z" fill="#e9b45a" />
    <path d="M14 8h36l10 30H4Z" fill="#fff3c4" opacity=".35" />
    <path d="M30 38h4v34h-4Z" fill="#8a6a2f" />
    <ellipse cx="32" cy="76" rx="18" ry="6" fill="#6b4a1f" />
  </svg>
);

const GLOBE = (
  <svg viewBox="0 0 64 72" width="56" height="64">
    <circle cx="32" cy="28" r="24" fill="#3f6f8f" />
    <path d="M18 20c8-6 14-2 12 6c-4 4-10 2-12-6ZM36 30c8-2 12 4 8 10c-6 2-10-2-8-10Z" fill="#7fae7a" />
    <path d="M32 4v48" stroke="#e8dfcf" strokeWidth="1.5" opacity=".4" />
    <path d="M28 52h8v10h-8Z" fill="#8a6a2f" />
    <path d="M16 62h32v6H16Z" fill="#6b4a1f" />
  </svg>
);

const ORNAMENTS = [PLANT, MUG, STACK, CANDLE, LAMP, GLOBE];

export function Ornament({ seed }: { seed: string }) {
  const pick = [...seed].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 7) % ORNAMENTS.length;
  return (
    <span aria-hidden="true" className="ornament pointer-events-none mr-4 shrink-0 drop-shadow-[0_3px_3px_rgba(0,0,0,0.5)]">
      {ORNAMENTS[pick]}
    </span>
  );
}
