// What stands in a shelf's spare room: a plant, a mug, a few books, a candle, a lamp or a globe.
// Picked by the shelf's first book, so it stays put between visits. Each one is drawn with
// gradients, elliptical rims and a contact shadow so it reads as an object with depth, not a flat icon.

const PLANT = (
  <svg viewBox="0 0 64 90" width="60" height="84">
    <defs>
      <linearGradient id="orn-pot" x1="0" x2="1">
        <stop offset="0" stopColor="#7f3a18" />
        <stop offset=".35" stopColor="#d9895a" />
        <stop offset="1" stopColor="#8c4420" />
      </linearGradient>
      <linearGradient id="orn-leaf-a" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#7fb089" />
        <stop offset="1" stopColor="#2f5a3d" />
      </linearGradient>
      <linearGradient id="orn-leaf-b" x1="1" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#a4cfa0" />
        <stop offset="1" stopColor="#3f7050" />
      </linearGradient>
    </defs>
    <ellipse cx="32" cy="86" rx="22" ry="3.5" fill="#000" opacity=".35" />
    <path d="M32 52C10 46 6 26 8 16c15 2 26 15 24 36Z" fill="url(#orn-leaf-a)" />
    <path d="M32 52c20-4 26-22 24-33-15 2-26 15-24 33Z" fill="url(#orn-leaf-b)" />
    <path d="M32 52C25 32 29 12 36 2c11 13 9 35-4 50Z" fill="#3e6249" />
    <path d="M36 2c-4 14-4 32-4 50" stroke="#a4cfa0" strokeWidth="1" opacity=".5" fill="none" />
    <path d="M15 52h34l-5 32a4 4 0 0 1-4 3H24a4 4 0 0 1-4-3Z" fill="url(#orn-pot)" />
    <ellipse cx="32" cy="52" rx="19" ry="4.5" fill="#e6a273" />
    <ellipse cx="32" cy="52.5" rx="15" ry="3" fill="#2d1c10" />
    <path d="M22 60c0 8 1 16 3 22" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" opacity=".18" fill="none" />
  </svg>
);

const MUG = (
  <svg viewBox="0 0 64 60" width="56" height="52">
    <defs>
      <linearGradient id="orn-mug" x1="0" x2="1">
        <stop offset="0" stopColor="#b9ad96" />
        <stop offset=".3" stopColor="#f6efe0" />
        <stop offset="1" stopColor="#a89c85" />
      </linearGradient>
    </defs>
    <ellipse cx="26" cy="56" rx="22" ry="3.5" fill="#000" opacity=".35" />
    <path d="M20 4c-5 6 5 8 0 14M30 4c-5 6 5 8 0 14" stroke="#f6efe0" strokeWidth="2" fill="none" opacity=".4" strokeLinecap="round" />
    <path d="M44 28h3a8 8 0 0 1 0 16h-4.5v-4H47a4 4 0 0 0 0-8h-3Z" fill="#cfc4ad" />
    <path d="M6 24h40v26c0 3.5-3 6-7 6H13c-4 0-7-2.500-7-6Z" fill="url(#orn-mug)" />
    <path d="M6 36h40v7H6Z" fill="#4f7a5c" />
    <path d="M6 36h40v2.500H6Z" fill="#fff" opacity=".18" />
    <ellipse cx="26" cy="24" rx="20" ry="5" fill="#fbf6ea" />
    <ellipse cx="26" cy="24.500" rx="16.500" ry="3.600" fill="#4a2c19" />
    <ellipse cx="22" cy="24" rx="6" ry="1.200" fill="#fff" opacity=".18" />
  </svg>
);

const STACK = (
  <svg viewBox="0 0 96 54" width="92" height="52">
    <defs>
      <linearGradient id="orn-b1" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#a04040" />
        <stop offset="1" stopColor="#5e2020" />
      </linearGradient>
      <linearGradient id="orn-b2" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#3f6a4d" />
        <stop offset="1" stopColor="#24402f" />
      </linearGradient>
      <linearGradient id="orn-b3" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#b48a3d" />
        <stop offset="1" stopColor="#6e5222" />
      </linearGradient>
    </defs>
    <ellipse cx="48" cy="50" rx="44" ry="3.5" fill="#000" opacity=".35" />
    {/* bottom book: spine on the left, pages to the right, top face in perspective */}
    <path d="M6 34h78v13H6Z" fill="url(#orn-b1)" />
    <path d="M14 36h70v9H14Z" fill="#f4eee3" />
    <path d="M14 38h70M14 41h70M14 44h70" stroke="#cdbf9f" strokeWidth=".6" />
    <path d="M6 34l6-3h78l-6 3Z" fill="#c25a5a" />
    {/* middle book */}
    <path d="M16 20h66v14H16Z" fill="url(#orn-b2)" />
    <path d="M24 22h58v10H24Z" fill="#f4eee3" />
    <path d="M24 25h58M24 28h58M24 31h58" stroke="#cdbf9f" strokeWidth=".6" />
    <path d="M16 20l6-3h66l-6 3Z" fill="#5d8f6e" />
    {/* top book */}
    <path d="M4 6h72v14H4Z" fill="url(#orn-b3)" />
    <path d="M12 8h64v10H12Z" fill="#f4eee3" />
    <path d="M12 11h64M12 14h64M12 17h64" stroke="#cdbf9f" strokeWidth=".6" />
    <path d="M4 6l6-3h72l-6 3Z" fill="#d8b15f" />
    <path d="M6 34h8v13H6ZM16 20h8v14h-8ZM4 6h8v14H4Z" fill="#000" opacity=".22" />
  </svg>
);

const CANDLE = (
  <svg viewBox="0 0 48 92" width="40" height="78">
    <defs>
      <linearGradient id="orn-wax" x1="0" x2="1">
        <stop offset="0" stopColor="#c9bb9a" />
        <stop offset=".35" stopColor="#fbf4e2" />
        <stop offset="1" stopColor="#b8aa88" />
      </linearGradient>
      <radialGradient id="orn-glow" cx=".5" cy=".5" r=".5">
        <stop offset="0" stopColor="#ffd37a" stopOpacity=".55" />
        <stop offset="1" stopColor="#ffd37a" stopOpacity="0" />
      </radialGradient>
      <radialGradient id="orn-flame" cx=".5" cy=".75" r=".6">
        <stop offset="0" stopColor="#fff6c8" />
        <stop offset=".6" stopColor="#ffc15a" />
        <stop offset="1" stopColor="#e8782a" />
      </radialGradient>
    </defs>
    <circle cx="24" cy="17" r="17" fill="url(#orn-glow)" />
    <ellipse cx="24" cy="88" rx="20" ry="3" fill="#000" opacity=".35" />
    <path d="M24 4c8 9 8 17 0 23c-8-6-8-14 0-23Z" fill="url(#orn-flame)" className="ornament-flame" />
    <path d="M24 29v7" stroke="#2a1d14" strokeWidth="1.600" strokeLinecap="round" />
    <path d="M13 36h22v46a4 4 0 0 1-4 4H17a4 4 0 0 1-4-4Z" fill="url(#orn-wax)" />
    <path d="M13 36c0 6 3 7 5 5c2 4 4 3 5 0c2 3 5 4 7 0c2 2 5 2 5-5Z" fill="#fffaf0" opacity=".8" />
    <ellipse cx="24" cy="36" rx="11" ry="3" fill="#fffaf0" />
    <ellipse cx="24" cy="36.500" rx="6" ry="1.500" fill="#ffe7a8" />
    <ellipse cx="24" cy="82" rx="16" ry="4.500" fill="#8a6a2f" />
    <ellipse cx="24" cy="80" rx="16" ry="4.500" fill="#c49a4a" />
    <ellipse cx="24" cy="79" rx="11" ry="2.800" fill="#e6c477" />
  </svg>
);

const LAMP = (
  <svg viewBox="0 0 72 92" width="64" height="82">
    <defs>
      <linearGradient id="orn-shade" x1="0" x2="1">
        <stop offset="0" stopColor="#c98f33" />
        <stop offset=".4" stopColor="#ffe4a0" />
        <stop offset="1" stopColor="#b97f2a" />
      </linearGradient>
      <linearGradient id="orn-stem" x1="0" x2="1">
        <stop offset="0" stopColor="#5a3d17" />
        <stop offset=".4" stopColor="#c49a4a" />
        <stop offset="1" stopColor="#5a3d17" />
      </linearGradient>
      <radialGradient id="orn-lamp-glow" cx=".5" cy=".5" r=".5">
        <stop offset="0" stopColor="#ffd37a" stopOpacity=".5" />
        <stop offset="1" stopColor="#ffd37a" stopOpacity="0" />
      </radialGradient>
    </defs>
    <ellipse cx="36" cy="40" rx="34" ry="30" fill="url(#orn-lamp-glow)" />
    <ellipse cx="36" cy="88" rx="26" ry="3.500" fill="#000" opacity=".35" />
    <path d="M32 42h8v40h-8Z" fill="url(#orn-stem)" />
    <path d="M24 12h24l12 32H12Z" fill="url(#orn-shade)" />
    <ellipse cx="36" cy="44" rx="24" ry="5" fill="#8a5d1c" />
    <ellipse cx="36" cy="43" rx="22" ry="4" fill="#ffe9ae" opacity=".9" />
    <ellipse cx="36" cy="12" rx="12" ry="2.500" fill="#f5cf7a" />
    <ellipse cx="36" cy="84" rx="20" ry="5.500" fill="#4a3012" />
    <ellipse cx="36" cy="82" rx="20" ry="5.500" fill="#8f6a2a" />
    <ellipse cx="36" cy="81" rx="14" ry="3" fill="#c49a4a" />
  </svg>
);

const GLOBE = (
  <svg viewBox="0 0 72 84" width="62" height="74">
    <defs>
      <radialGradient id="orn-sea" cx=".35" cy=".3" r=".85">
        <stop offset="0" stopColor="#8fc2e0" />
        <stop offset=".5" stopColor="#3f7a9f" />
        <stop offset="1" stopColor="#1d3f58" />
      </radialGradient>
      <linearGradient id="orn-wood" x1="0" x2="1">
        <stop offset="0" stopColor="#5a3d17" />
        <stop offset=".4" stopColor="#b88a45" />
        <stop offset="1" stopColor="#5a3d17" />
      </linearGradient>
    </defs>
    <ellipse cx="36" cy="80" rx="26" ry="3.500" fill="#000" opacity=".35" />
    <path d="M10 34a26 26 0 0 0 4 18" stroke="#b88a45" strokeWidth="3" fill="none" strokeLinecap="round" />
    <path d="M62 30a26 26 0 0 1-2 22" stroke="#b88a45" strokeWidth="3" fill="none" strokeLinecap="round" />
    <circle cx="36" cy="32" r="25" fill="url(#orn-sea)" />
    <path d="M18 22c8-7 16-2 13 7c-5 4-11 2-13-7ZM40 34c9-2 14 4 9 11c-7 2-11-2-9-11ZM44 14c5-1 8 2 6 5c-4 1-6-1-6-5Z" fill="#86b87e" />
    <path d="M36 7c-10 12-10 36 0 50M36 7c10 12 10 36 0 50M11 32h50" stroke="#e8dfcf" strokeWidth=".8" opacity=".3" fill="none" />
    <ellipse cx="27" cy="20" rx="8" ry="5" fill="#fff" opacity=".28" transform="rotate(-30 27 20)" />
    <path d="M32 56h8v10h-8Z" fill="url(#orn-wood)" />
    <ellipse cx="36" cy="72" rx="20" ry="5" fill="#3d2810" />
    <ellipse cx="36" cy="70" rx="20" ry="5" fill="url(#orn-wood)" />
    <ellipse cx="36" cy="69" rx="14" ry="3" fill="#d1a763" opacity=".8" />
  </svg>
);

const ORNAMENTS = [PLANT, MUG, STACK, CANDLE, LAMP, GLOBE];

export function Ornament({ seed }: { seed: string }) {
  const pick = [...seed].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 7) % ORNAMENTS.length;
  return (
    <span aria-hidden="true" className="ornament pointer-events-none mr-4 shrink-0">
      {ORNAMENTS[pick]}
    </span>
  );
}
