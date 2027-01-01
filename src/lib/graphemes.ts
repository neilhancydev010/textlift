/** Splits text into user-perceived characters, without depending on Intl.Segmenter. */

const MARK = /\p{M}/u;
const VIRAMA = '\u094d';
const JOINERS = new Set(['\u200c', '\u200d']);

const isDevanagariLetter = (ch: string): boolean => {
  const c = ch.codePointAt(0)!;
  return (c >= 0x0904 && c <= 0x0939) || (c >= 0x0958 && c <= 0x0961) || (c >= 0x0972 && c <= 0x097f);
};

export function graphemes(text: string): string[] {
  const out: string[] = [];
  let joinNext = false;
  for (const ch of text) {
    const last = out.length - 1;
    const attaches = MARK.test(ch) || JOINERS.has(ch) || (joinNext && isDevanagariLetter(ch));
    if (attaches && last >= 0 && !/\s/.test(out[last]!)) out[last] += ch;
    else out.push(ch);
    joinNext = ch === VIRAMA || (joinNext && JOINERS.has(ch));
  }
  return out;
}
