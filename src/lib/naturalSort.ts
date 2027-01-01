/** Orders filenames the way people do: 2.jpg before 10.jpg. */
export function compareNatural(a: string, b: string): number {
  const split = (s: string): string[] => s.normalize('NFC').match(/\d+|\D+/g) ?? [];
  const pa = split(a);
  const pb = split(b);
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    const x = pa[i]!;
    const y = pb[i]!;
    if (/^\d/.test(x) && /^\d/.test(y)) {
      // Compare as text after dropping zeros, so very long numbers stay exact.
      const nx = x.replace(/^0+(?=\d)/, '');
      const ny = y.replace(/^0+(?=\d)/, '');
      if (nx.length !== ny.length) return nx.length - ny.length;
      if (nx !== ny) return nx < ny ? -1 : 1;
    } else {
      const c = x.localeCompare(y, undefined, { sensitivity: 'base' });
      if (c !== 0) return c;
    }
  }
  return pa.length - pb.length || (a < b ? -1 : a > b ? 1 : 0);
}
