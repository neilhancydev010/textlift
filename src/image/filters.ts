/** Pixel work on plain arrays: no canvas, so it runs in a worker and in tests. */
export interface Gray {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export function toGray(rgba: Uint8ClampedArray, width: number, height: number): Gray {
  const data = new Uint8ClampedArray(width * height);
  for (let i = 0, j = 0; i < data.length; i++, j += 4) {
    data[i] = (rgba[j]! * 77 + rgba[j + 1]! * 150 + rgba[j + 2]! * 29) >> 8;
  }
  return { data, width, height };
}

const histogram = (data: Uint8ClampedArray): Uint32Array => {
  const h = new Uint32Array(256);
  for (let i = 0; i < data.length; i++) h[data[i]!]!++;
  return h;
};

function percentile(h: Uint32Array, total: number, p: number): number {
  let left = total * p;
  for (let v = 0; v < 256; v++) if ((left -= h[v]!) <= 0) return v;
  return 255;
}

/**
 * Evens out shadows, then stretches what's left to full range. The paper's
 * brightness is sampled on a coarse grid and divided out, so a photo that's
 * dark on one side ends up white all over. Mostly dark pictures are left
 * alone, since there is no paper to measure.
 */
export function improveContrast(g: Gray): void {
  const { data, width, height } = g;
  const all = histogram(data);
  if (percentile(all, data.length, 0.5) > 90) {
    const tile = Math.max(16, Math.ceil(Math.max(width, height) / 40));
    const cols = Math.ceil(width / tile);
    const rows = Math.ceil(height / tile);
    const paper = new Float32Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const h = new Uint32Array(256);
        let n = 0;
        for (let y = r * tile; y < Math.min(height, (r + 1) * tile); y += 2) {
          for (let x = c * tile; x < Math.min(width, (c + 1) * tile); x += 2, n++) h[data[y * width + x]!]!++;
        }
        paper[r * cols + c] = percentile(h, n, 0.85);
      }
    }
    // A tile covered in ink borrows brightness from its neighbours.
    const smooth = paper.map((_, i) => {
      const r = Math.floor(i / cols);
      const c = i % cols;
      const near: number[] = [];
      for (let y = Math.max(0, r - 1); y <= Math.min(rows - 1, r + 1); y++) {
        for (let x = Math.max(0, c - 1); x <= Math.min(cols - 1, c + 1); x++) near.push(paper[y * cols + x]!);
      }
      near.sort((a, b) => a - b);
      return Math.max(60, near[Math.floor(near.length * 0.7)]!);
    });
    for (let y = 0; y < height; y++) {
      const fy = Math.min(rows - 1, Math.max(0, y / tile - 0.5));
      const r0 = Math.floor(fy);
      const r1 = Math.min(rows - 1, r0 + 1);
      for (let x = 0; x < width; x++) {
        const fx = Math.min(cols - 1, Math.max(0, x / tile - 0.5));
        const c0 = Math.floor(fx);
        const c1 = Math.min(cols - 1, c0 + 1);
        const top = smooth[r0 * cols + c0]! + (smooth[r0 * cols + c1]! - smooth[r0 * cols + c0]!) * (fx - c0);
        const low = smooth[r1 * cols + c0]! + (smooth[r1 * cols + c1]! - smooth[r1 * cols + c0]!) * (fx - c0);
        const i = y * width + x;
        data[i] = (data[i]! * 245) / (top + (low - top) * (fy - r0));
      }
    }
  }
  const h = histogram(data);
  const lo = percentile(h, data.length, 0.005);
  const hi = percentile(h, data.length, 0.98);
  if (hi - lo < 20) return; // blank page: stretching would only amplify noise
  const map = new Uint8ClampedArray(256).map((_, v) => ((v - lo) * 255) / (hi - lo));
  for (let i = 0; i < data.length; i++) data[i] = map[data[i]!]!;
}

/** Otsu's method: the level that best separates ink from paper. */
export function otsu(data: Uint8ClampedArray): number {
  const h = histogram(data);
  let sum = 0;
  for (let v = 0; v < 256; v++) sum += v * h[v]!;
  let below = 0;
  let sumBelow = 0;
  let best = 0;
  let first = 127;
  let last = 127;
  for (let v = 0; v < 256; v++) {
    below += h[v]!;
    const above = data.length - below;
    if (!below) continue;
    if (!above) break;
    sumBelow += v * h[v]!;
    const spread = below * above * (sumBelow / below - (sum - sumBelow) / above) ** 2;
    if (spread > best) {
      best = spread;
      first = v;
    }
    if (spread >= best) last = v;
  }
  return Math.round((first + last) / 2); // middle of an empty valley, not its edge
}

export function blackAndWhite(g: Gray): void {
  const t = otsu(g.data);
  for (let i = 0; i < g.data.length; i++) g.data[i] = g.data[i]! > t ? 255 : 0;
}

const MAX_SKEW = 8;

/**
 * Angle of the text lines in degrees; positive means they run downhill. Ink is
 * projected along each candidate angle: at the right one, lines and the gaps
 * between them separate most sharply. Returns 0 if no angle clearly wins.
 */
export function estimateSkew(g: Gray): number {
  const { data, width, height } = g;
  const t = otsu(data);
  const xs: number[] = [];
  const ys: number[] = [];
  // Skip the border, where a photo often shows the desk.
  const mx = Math.round(width * 0.04);
  const my = Math.round(height * 0.04);
  let dark = 0;
  for (let y = my; y < height - my; y++) for (let x = mx; x < width - mx; x++) if (data[y * width + x]! <= t) dark++;
  const area = (width - 2 * mx) * (height - 2 * my);
  const inkIsDark = dark < area / 2;
  const ink = inkIsDark ? dark : area - dark;
  if (ink < 60 || ink > area * 0.35) return 0;
  const every = Math.max(1, Math.floor(ink / 60000));
  let n = 0;
  for (let y = my; y < height - my; y++) {
    for (let x = mx; x < width - mx; x++) {
      if (data[y * width + x]! <= t === inkIsDark && n++ % every === 0) {
        xs.push(x);
        ys.push(y);
      }
    }
  }
  const reach = Math.ceil(width * Math.tan((MAX_SKEW * Math.PI) / 180));
  const score = (deg: number): number => {
    const slope = Math.tan((deg * Math.PI) / 180);
    const bins = new Float64Array(height + 2 * reach + 2);
    for (let i = 0; i < xs.length; i++) bins[Math.round(ys[i]! - xs[i]! * slope) + reach]!++;
    let s = 0;
    for (let i = 1; i < bins.length; i++) s += (bins[i]! - bins[i - 1]!) ** 2;
    return s;
  };
  const search = (from: number, to: number, step: number): number => {
    let best = 0;
    let bestScore = -1;
    for (let d = from; d <= to + 1e-9; d += step) {
      const s = score(d);
      if (s > bestScore) {
        bestScore = s;
        best = d;
      }
    }
    return best;
  };
  const coarse = search(-MAX_SKEW, MAX_SKEW, 0.5);
  if (Math.abs(coarse) >= MAX_SKEW) return 0; // the peak is outside the range, if there is one
  const fine = search(coarse - 0.5, coarse + 0.5, 0.1);
  return Math.abs(fine) >= 0.25 && score(fine) > score(0) * 1.08 ? Math.round(fine * 10) / 10 : 0;
}
