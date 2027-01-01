/**
 * Width of text in monospace columns. Used for two matching jobs: turning
 * pixel positions into spaces, and turning those spaces back into x positions
 * in the PDF. Both must use this same function or columns drift.
 */

const MARK_NO_WIDTH = /\p{Mn}|\p{Me}|\p{Cf}/u;
const HALF_FORM = /[\u0915-\u0939\u0958-\u095f]\u094d(?=[\u200d\u0915-\u0939\u0958-\u095f])/gu;

export function displayWidth(text: string): number {
  // A consonant + virama before another consonant merges into a conjunct, so it
  // adds no column of its own.
  let n = 0;
  for (const ch of text.replace(HALF_FORM, '')) if (!MARK_NO_WIDTH.test(ch)) n++;
  return n;
}
