// What stands in a shelf's spare room: a plant, a mug, a few books, a candle, a lamp or a globe.
// Picked by the shelf's first book, so it stays put between visits.
//
// Each one is built as a real solid out of CSS 3D (cylinders from many narrow faces, boxes from
// flat ones), lit from the upper left and seen with the same eye-level view the books use, so it
// stands on the plank like they do instead of being a picture laid over the shelf.

import type { CSSProperties, ReactNode } from 'react';

const rad = (deg: number) => (deg * Math.PI) / 180;
const FILL: CSSProperties = { position: 'absolute', left: 0, top: 0 };

/** How much of the light a face gets: the lamp is up and to the left of the shelf. */
function darkness(faceDeg: number): number {
  const lit = Math.max(0, Math.cos(rad(faceDeg + 40)));
  return 0.04 + 0.46 * (1 - lit);
}

const shaded = (color: string, alpha: number) => `linear-gradient(rgba(10,5,0,${alpha.toFixed(2)}),rgba(10,5,0,${alpha.toFixed(2)})),${color}`;

interface Place {
  x?: number;
  /** Height above the plank. */
  y?: number;
  z?: number;
  spin?: number;
}

const place = ({ x = 0, y = 0, z = 0, spin = 0 }: Place): CSSProperties => ({
  position: 'absolute',
  left: 0,
  top: 0,
  width: 0,
  height: 0,
  transformStyle: 'preserve-3d',
  transform: `translate3d(${x}px, ${-y}px, ${z}px) rotateY(${spin}deg)`,
});

/** A round solid, narrower at the top when r1 < r0. */
function Cyl({
  r0,
  r1 = r0,
  h,
  color,
  cap,
  segs = 22,
  round = false,
  opacity = 1,
  ...at
}: {
  r0: number;
  r1?: number;
  h: number;
  color: string;
  /** What the top is painted with (a CSS background); none leaves it open. */
  cap?: string;
  segs?: number;
  /** Draw the far side too, for something you can see into. */
  round?: boolean;
  opacity?: number;
} & Place) {
  const mid = (r0 + r1) / 2;
  const lean = Math.atan2(r0 - r1, h);
  const length = h / Math.cos(lean);
  const width = 2 * mid * Math.tan(Math.PI / segs) * 1.08;
  const faces: ReactNode[] = [];
  for (let i = 0; i < segs; i++) {
    let a = (i * 360) / segs;
    if (a > 180) a -= 360;
    if (!round && Math.abs(a) > 100) continue;
    const away = Math.abs(a) > 90;
    faces.push(
      <div
        key={i}
        style={{
          position: 'absolute',
          left: -width / 2,
          top: -h / 2 - length / 2,
          width,
          height: length,
          background: shaded(color, away ? 0.6 : darkness(a)),
          opacity,
          transform: `rotateY(${a}deg) translateZ(${mid}px) rotateX(${(lean * 180) / Math.PI}deg)`,
        }}
      />,
    );
  }
  return (
    <div style={place(at)}>
      {faces}
      {cap && (
        <div
          style={{
            position: 'absolute',
            left: -r1,
            top: -h - r1,
            width: r1 * 2,
            height: r1 * 2,
            borderRadius: '50%',
            background: cap,
            opacity,
            transform: 'rotateX(90deg)',
          }}
        />
      )}
    </div>
  );
}

/** A flat box standing on the plank: front, right, left and top faces. */
function Box({
  w,
  h,
  d,
  front,
  side,
  left,
  top,
  ...at
}: {
  w: number;
  h: number;
  d: number;
  front: string;
  side: string;
  left: string;
  top: string;
} & Place) {
  const face = (css: CSSProperties, background: string) => (
    <div style={{ position: 'absolute', background, ...css }} />
  );
  return (
    <div style={place(at)}>
      {face({ left: -w / 2, top: -h, width: w, height: h, transform: `translateZ(${d / 2}px)` }, front)}
      {face({ left: -d / 2, top: -h, width: d, height: h, transform: `rotateY(90deg) translateZ(${w / 2}px)` }, side)}
      {face({ left: -d / 2, top: -h, width: d, height: h, transform: `rotateY(-90deg) translateZ(${w / 2}px)` }, left)}
      {face({ left: -w / 2, top: -h - d / 2, width: w, height: d, transform: 'rotateX(90deg)' }, top)}
    </div>
  );
}

/** Its shadow on the plank, where it meets it. */
function Contact({ r, x = 0, z = 0, soft = 0.55 }: { r: number; x?: number; z?: number; soft?: number }) {
  return (
    <div
      style={{
        position: 'absolute',
        left: x - r * 1.25,
        top: -r * 1.25 + z * 0,
        width: r * 2.5,
        height: r * 2.5,
        borderRadius: '50%',
        background: `radial-gradient(rgba(0,0,0,${soft}) 0 45%, transparent 72%)`,
        filter: 'blur(1.5px)',
        transform: `rotateX(90deg) translateZ(-0.5px) translateY(${-z}px)`,
      }}
    />
  );
}

/** Light a flame or a bulb throws on the wall behind it. */
function Glow({ y, size, alpha = 0.5 }: { y: number; size: number; alpha?: number }) {
  return (
    <div
      style={{
        position: 'absolute',
        left: -size / 2,
        top: -y - size / 2,
        width: size,
        height: size,
        borderRadius: '50%',
        background: `radial-gradient(rgba(255,205,120,${alpha}) 0, rgba(255,190,90,${alpha * 0.4}) 40%, transparent 70%)`,
        mixBlendMode: 'screen',
        transform: 'translateZ(-14px)',
      }}
    />
  );
}

const ring = (inner: string, innerR: number, rim: string) => `radial-gradient(circle, ${inner} 0 ${innerR}%, ${rim} ${innerR + 2}%)`;

const BRASS = '#b88a45';
const BRASS_CAP = ring('#8f6a2a', 78, '#e0be7a');

function Plant() {
  const leaves = [
    { a: -75, tilt: 52, h: 40, c: '#4d7f5b' },
    { a: -20, tilt: 30, h: 50, c: '#5f9269' },
    { a: 35, tilt: 38, h: 46, c: '#447451' },
    { a: 85, tilt: 56, h: 38, c: '#5a8c64' },
    { a: 140, tilt: 44, h: 42, c: '#3f6c4b' },
    { a: 200, tilt: 40, h: 44, c: '#548663' },
    { a: 260, tilt: 50, h: 36, c: '#4b7a58' },
  ];
  return (
    <>
      <Contact r={16} />
      <Cyl r0={10.5} r1={14.5} h={22} color="#c0643a" cap={ring('#2b1b11', 80, '#c0643a')} />
      <Cyl r0={16} h={6} y={20} color="#d3764a" cap={ring('#2b1b11', 76, '#dd8658')} />
      <div style={place({ y: 24 })}>
        {leaves.map((leaf) => (
          <div
            key={leaf.a}
            style={{
              position: 'absolute',
              left: -7,
              top: -leaf.h,
              width: 14,
              height: leaf.h,
              borderRadius: '50% 50% 50% 50% / 85% 85% 15% 15%',
              background: `linear-gradient(90deg, rgba(0,0,0,.28), rgba(255,255,255,.14) 45%, rgba(0,0,0,.2)), ${leaf.c}`,
              transformOrigin: '50% 100%',
              transform: `rotateY(${leaf.a}deg) rotateX(${leaf.tilt}deg)`,
            }}
          />
        ))}
      </div>
    </>
  );
}

function Mug() {
  const cream = '#efe6d2';
  return (
    <>
      <Contact r={19} />
      <Cyl r0={14} h={27} color={cream} cap={ring('#3b2314', 80, '#f8f1e2')} />
      <Cyl r0={14.4} h={5} y={9} color="#4f7a5c" />
      <div style={place({ x: 14, y: 9 })}>
        {[-2.4, -0.8, 0.8, 2.4].map((z) => (
          <div
            key={z}
            style={{
              position: 'absolute',
              left: -3,
              top: -19,
              width: 13,
              height: 16,
              border: '3.4px solid #d9cfb9',
              borderLeft: 'none',
              borderRadius: '0 9px 9px 0',
              background: 'transparent',
              transform: `translateZ(${z}px)`,
            }}
          />
        ))}
      </div>
    </>
  );
}

function Stack() {
  const book = (y: number, w: number, spin: number, x: number, cover: string) => {
    const pages = `linear-gradient(${cover} 0 2px, transparent 2px calc(100% - 2px), ${cover} calc(100% - 2px)), repeating-linear-gradient(0deg, #f4ecdc 0 1px, #d3c6aa 1px 2px)`;
    return (
    <Box
      key={y}
      y={y}
      x={x}
      spin={spin}
      w={w}
      d={40}
      h={9}
      front={pages}
      side={shaded(pages, 0.4)}
      left={shaded(cover, 0.1)}
      top={shaded(cover, 0.04)}
    />
    );
  };
  return (
    <>
      <Contact r={30} soft={0.6} />
      {book(0, 60, 4, 0, '#8a2f2f')}
      {book(9, 54, -7, 2, '#2f5b40')}
      {book(18, 46, 6, -3, '#a07a30')}
    </>
  );
}

function Candle() {
  return (
    <>
      <Contact r={15} />
      <Glow y={52} size={150} alpha={0.55} />
      <Cyl r0={14} h={4} color="#a87d3a" cap={BRASS_CAP} />
      <Cyl r0={7.5} h={40} y={4} color="#fbf4e2" cap={ring('#fff4d4', 55, '#e9dec5')} />
      <Cyl r0={0.9} h={5} y={44} color="#2a1d14" segs={6} />
      <div style={place({ y: 49 })}>
        <div
          className="ornament-flame"
          style={{
            position: 'absolute',
            left: -4.5,
            top: -17,
            width: 9,
            height: 17,
            borderRadius: '50% 50% 50% 50% / 70% 70% 30% 30%',
            background: 'radial-gradient(ellipse at 50% 75%, #fff8d2 0, #ffcf6a 45%, #f08a2e 85%)',
            boxShadow: '0 0 10px 3px rgba(255,190,90,.7)',
          }}
        />
      </div>
    </>
  );
}

function Lamp() {
  return (
    <>
      <Contact r={19} />
      <Glow y={50} size={170} alpha={0.45} />
      <Cyl r0={13} r1={12} h={5} color="#8f6a2a" cap={BRASS_CAP} />
      <Cyl r0={2.2} h={38} y={5} color={BRASS} segs={10} />
      <Cyl r0={4} h={6} y={34} color="#8f6a2a" segs={10} />
      <Cyl r0={25} r1={11} h={27} y={42} color="#f4cf84" round opacity={0.96} cap={ring('rgba(255,236,170,.95)', 70, '#c99a45')} />
    </>
  );
}

function Globe() {
  const earth =
    'radial-gradient(circle at 30% 30%, rgba(255,255,255,.55) 0 8%, transparent 22%),' +
    'radial-gradient(circle at 66% 70%, rgba(0,0,0,.55), transparent 62%),' +
    'radial-gradient(ellipse 30% 20% at 34% 42%, #78ac72 0 85%, transparent 90%),' +
    'radial-gradient(ellipse 24% 28% at 62% 56%, #7fb078 0 85%, transparent 90%),' +
    'radial-gradient(ellipse 14% 10% at 58% 24%, #8dbb83 0 85%, transparent 90%),' +
    'radial-gradient(circle at 40% 35%, #4d8fb3, #214a66)';
  return (
    <>
      <Contact r={16} />
      <Cyl r0={14} r1={11} h={5} color="#6b4a1f" cap={ring('#8a6330', 74, '#b88a45')} />
      <Cyl r0={2.4} h={10} y={5} color={BRASS} segs={10} />
      <div style={place({ y: 39 })}>
        <div
          style={{
            position: 'absolute',
            left: -24,
            top: -24,
            width: 48,
            height: 48,
            borderRadius: '50%',
            background: earth,
            boxShadow: 'inset -5px -6px 10px rgba(0,0,0,.35)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: -29,
            top: -29,
            width: 58,
            height: 58,
            borderRadius: '50%',
            border: '2.4px solid #c79c52',
            transform: 'rotateZ(18deg) rotateY(68deg)',
          }}
        />
      </div>
    </>
  );
}

// Props are drawn at a small size; this brings them to the scale of the books beside them.
const SCALE = 1.5;

const ORNAMENTS: { scene: ReactNode; width: number; height: number }[] = [
  { scene: <Plant />, width: 70, height: 80 },
  { scene: <Mug />, width: 64, height: 40 },
  { scene: <Stack />, width: 84, height: 40 },
  { scene: <Candle />, width: 48, height: 72 },
  { scene: <Lamp />, width: 60, height: 74 },
  { scene: <Globe />, width: 60, height: 74 },
];

export function Ornament({ seed }: { seed: string }) {
    const pick = [...seed].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 7) % ORNAMENTS.length;
  const { scene, width: w, height: h } = ORNAMENTS[pick]!;
  const width = Math.round(w * SCALE);
  const height = Math.round(h * SCALE);
  return (
    <span
      aria-hidden="true"
      className="ornament pointer-events-none relative mr-8 shrink-0"
      style={{ width, height, perspective: 1200, perspectiveOrigin: '50% 40%' }}
    >
      {/* The same eye-level view as the books, turned a little so the right side shows. */}
      <span
        style={{
          ...FILL,
          left: (width - w) / 2,
          top: height - h,
          width: w,
          height: h,
          transformStyle: 'preserve-3d',
          transformOrigin: '50% 100%',
          transform: `scale(${SCALE}) rotateX(-7deg) rotateY(-16deg)`,
        }}
      >
        <span style={{ position: 'absolute', left: '50%', bottom: 6, width: 0, height: 0, transformStyle: 'preserve-3d' }}>
          <span style={{ position: 'absolute', left: 0, top: 0, transformStyle: 'preserve-3d' }}>{scene}</span>
        </span>
      </span>
    </span>
  );
}
