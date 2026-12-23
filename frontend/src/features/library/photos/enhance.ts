// Phone photos of covers come out flat under indoor light. This spreads their tones and lifts their colour.

const LOW = 0.01;
const HIGH = 0.99;
/** Never stretch a narrower range than this: a plain cover must not turn into stark black and white. */
const MIN_RANGE = 128;
const SATURATION = 1.2;

const luma = (data: Uint8ClampedArray, i: number) => 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;

/** Changes RGBA pixels in place. All three channels get the same stretch, so hues stay as printed. */
export function brighten(data: Uint8ClampedArray): void {
  const counts = new Array<number>(256).fill(0);
  for (let i = 0; i < data.length; i += 4) counts[Math.round(luma(data, i))]! += 1;
  const total = data.length / 4;
  const at = (share: number) => {
    let seen = 0;
    for (let v = 0; v < 256; v += 1) {
      seen += counts[v]!;
      if (seen >= total * share) return v;
    }
    return 255;
  };
  let low = at(LOW);
  let high = at(HIGH);
  if (high - low < MIN_RANGE) {
    const spare = MIN_RANGE - (high - low);
    low = Math.max(0, low - spare / 2);
    high = low + MIN_RANGE;
  }
  const scale = 250 / (high - low);
  for (let i = 0; i < data.length; i += 4) {
    const grey = (luma(data, i) - low) * scale;
    for (let k = 0; k < 3; k += 1) data[i + k] = grey + ((data[i + k]! - low) * scale - grey) * SATURATION;
  }
}
