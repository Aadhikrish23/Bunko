import { RotateCw } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { ErrorBanner } from '../../../components/ui/ErrorBanner';
import { Modal } from '../../../components/ui/Modal';
import { brighten } from './enhance';
import { fitWithin, isUsableQuad, outputSize, rotateQuad, warp, type PhotoKind, type Point, type Quad } from './homography';

const NAMES = ['Top left corner', 'Top right corner', 'Bottom right corner', 'Bottom left corner'];
const PREVIEW_HEIGHT = 220;

function insetQuad(width: number, height: number, inset = 0.05): Quad {
  const [l, t, r, b] = [width * inset, height * inset, width * (1 - inset), height * (1 - inset)];
  return [
    { x: l, y: t },
    { x: r, y: t },
    { x: r, y: b },
    { x: l, y: b },
  ];
}

function canvas(width: number, height: number): HTMLCanvasElement {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return element;
}

/** Draws the straightened photo at the given size into `target`. */
function straighten(source: HTMLCanvasElement, quad: Quad, width: number, height: number, target: HTMLCanvasElement, lift: boolean) {
  const pixels = source.getContext('2d')!.getImageData(0, 0, source.width, source.height);
  const flat = warp(pixels, quad, width, height);
  if (lift) brighten(flat.data);
  target.width = width;
  target.height = height;
  target.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(flat.data), width, height), 0, 0);
}

interface CornerEditorProps {
  file: File;
  kind: PhotoKind;
  title: string;
  busy: boolean;
  /** The file is already cropped to the book: start the corners at its edges. */
  whole?: boolean;
  onCancel: () => void;
  onDone: (flat: File) => void;
}

/** The reader drags four corners onto the book in their photo; what's inside comes out flat. */
export function CornerEditor({ file, kind, title, busy, whole, onCancel, onDone }: CornerEditorProps) {
  const [source, setSource] = useState<HTMLCanvasElement | null>(null);
  const [quad, setQuad] = useState<Quad | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lift, setLift] = useState(true);
  const shownRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const dragging = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    // 'from-image' turns a sideways phone photo the way the camera held it.
    createImageBitmap(file, { imageOrientation: 'from-image' }).then(
      (bitmap) => {
        if (cancelled) return;
        const size = fitWithin(bitmap.width, bitmap.height);
        const drawn = canvas(size.width, size.height);
        drawn.getContext('2d')!.drawImage(bitmap, 0, 0, size.width, size.height);
        setSource(drawn);
        setQuad(insetQuad(size.width, size.height, whole ? 0 : 0.05));
      },
      () => !cancelled && setError("Couldn't read that image. Try a JPEG, PNG or WebP photo."),
    );
    return () => {
      cancelled = true;
    };
  }, [file, whole]);

  useEffect(() => {
    const shown = shownRef.current;
    if (!shown || !source) return;
    shown.width = source.width;
    shown.height = source.height;
    shown.getContext('2d')!.drawImage(source, 0, 0);
  }, [source]);

  const usable = quad !== null && isUsableQuad(quad);

  useEffect(() => {
    if (!source || !quad || !previewRef.current || !isUsableQuad(quad)) return;
    const full = outputSize(quad, kind);
    const width = Math.max(1, Math.round((full.width * PREVIEW_HEIGHT) / full.height));
    straighten(source, quad, width, PREVIEW_HEIGHT, previewRef.current, lift);
  }, [source, quad, kind, lift]);

  function move(index: number, to: Point) {
    if (!source) return;
    const point = {
      x: Math.min(source.width, Math.max(0, to.x)),
      y: Math.min(source.height, Math.max(0, to.y)),
    };
    setQuad((current) => current && (current.map((p, i) => (i === index ? point : p)) as Quad));
  }

  function handlePointerMove(event: PointerEvent) {
    const box = boxRef.current?.getBoundingClientRect();
    if (dragging.current === null || !box || !source) return;
    move(dragging.current, {
      x: ((event.clientX - box.left) / box.width) * source.width,
      y: ((event.clientY - box.top) / box.height) * source.height,
    });
  }

  function handleKeyDown(index: number, event: KeyboardEvent) {
    const step = event.shiftKey ? 10 : 1;
    const by: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const delta = by[event.key];
    if (!delta || !quad) return;
    event.preventDefault();
    move(index, { x: quad[index]!.x + delta[0], y: quad[index]!.y + delta[1] });
  }

  function rotate() {
    if (!source || !quad) return;
    const turned = canvas(source.height, source.width);
    const context = turned.getContext('2d')!;
    context.translate(source.height, 0);
    context.rotate(Math.PI / 2);
    context.drawImage(source, 0, 0);
    setQuad(rotateQuad(quad, source.width, source.height));
    setSource(turned);
  }

  function done() {
    if (!source || !quad) return;
    const size = outputSize(quad, kind);
    const flat = canvas(size.width, size.height);
    straighten(source, quad, size.width, size.height, flat, lift);
    flat.toBlob(
      (blob) => {
        if (blob) onDone(new File([blob], `${kind}.jpg`, { type: 'image/jpeg' }));
        else setError("Couldn't prepare that photo.");
      },
      'image/jpeg',
      0.92,
    );
  }

  const percent = (p: Point) => ({ left: `${(p.x / source!.width) * 100}%`, top: `${(p.y / source!.height) * 100}%` });

  return (
    <Modal title={title} onClose={onCancel}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-paper-700">Drag the four corners onto the edges of the book.</p>
        {error && <ErrorBanner message={error} />}
        {source && quad && (
          <div className="flex items-start justify-center gap-4 px-3">
            <div
              ref={boxRef}
              className="relative max-w-full touch-none select-none"
              onPointerMove={handlePointerMove}
              onPointerUp={() => (dragging.current = null)}
              onPointerCancel={() => (dragging.current = null)}
            >
              <canvas ref={shownRef} className="block max-h-[45vh] max-w-full" />
              <svg
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 h-full w-full"
                viewBox={`0 0 ${source.width} ${source.height}`}
                preserveAspectRatio="none"
              >
                <polygon
                  points={quad.map((p) => `${p.x},${p.y}`).join(' ')}
                  className={usable ? 'fill-moss-500/20 stroke-moss-500' : 'fill-ember-500/20 stroke-ember-500'}
                  strokeWidth={2}
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
              {quad.map((point, i) => (
                <button
                  key={NAMES[i]}
                  type="button"
                  aria-label={NAMES[i]}
                  style={percent(point)}
                  onPointerDown={(event) => {
                    dragging.current = i;
                    boxRef.current?.setPointerCapture(event.pointerId);
                  }}
                  onKeyDown={(event) => handleKeyDown(i, event)}
                  className="focus-visible:focus-ring absolute h-7 w-7 -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-full border-2 border-paper-50 bg-moss-600/80 shadow-card"
                />
              ))}
            </div>
            <figure className="flex shrink-0 flex-col items-center gap-1">
              <canvas ref={previewRef} aria-label="How it will look" className={`max-h-[45vh] max-w-[30vw] rounded-sm shadow-card ${usable ? '' : 'opacity-30'}`} />
              <figcaption className="text-xs text-paper-600">Result</figcaption>
            </figure>
          </div>
        )}
        {quad && !usable && <p className="text-xs text-ember-600">The corners cross over. Move them so they outline the book.</p>}
        <label className="flex items-center gap-2 text-sm text-paper-900">
          <input type="checkbox" checked={lift} onChange={(e) => setLift(e.target.checked)} />
          Brighten colours
        </label>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="secondary" size="sm" onClick={rotate} disabled={!source || busy}>
            <RotateCw className="h-4 w-4" aria-hidden="true" /> Rotate
          </Button>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={onCancel} disabled={busy}>
              Cancel
            </Button>
            <Button size="sm" onClick={done} disabled={!usable} isLoading={busy}>
              Use this photo
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
