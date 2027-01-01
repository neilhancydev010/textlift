import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { reconstruct } from '../../src/layout/reconstruct.ts';
import type { Word } from '../../src/layout/types.ts';
import { displayWidth } from '../../src/layout/width.ts';
import { toWords, type OcrBlock } from '../../src/ocr/words.ts';
import { Page } from './page.ts';

const fixture = (name: string): Word[] => JSON.parse(readFileSync(new URL(`../fixtures/ocr/${name}.json`, import.meta.url), 'utf8'));
const truth = (name: string): string => readFileSync(new URL(`../fixtures/images/${name}.txt`, import.meta.url), 'utf8').trimEnd();
/** Same words and lines, and the same nesting, whatever the exact indent size. */
const outline = (text: string): string => {
  const widths = [...new Set(text.split('\n').filter(Boolean).map((l) => l.length - l.trimStart().length))].sort((a, b) => a - b);
  return text.split('\n').map((l) => (l ? `${widths.indexOf(l.length - l.trimStart().length)}|${l.trim()}` : '')).join('\n');
};

describe('real OCR output of known pages', () => {
  it.each(['bullets', 'questions', 'columns'])('%s matches the page', (name) => {
    expect(outline(reconstruct(fixture(name)).text)).toBe(outline(truth(name)));
  });
  it('nepali matches the page, apart from one vowel sign OCR misreads', () => {
    expect(outline(reconstruct(fixture('nepali')).text).replace('काठमाडौँ', 'काठमाडौं')).toBe(outline(truth('nepali')));
  });
  it('a page skewed by 3 degrees gives the same outline', () => {
    expect(outline(reconstruct(fixture('skewed')).text).replace('class,', 'class.')).toBe(outline(truth('bullets')));
  });
  it('keeps a table whole, with each column aligned', () => {
    const r = reconstruct(fixture('table'));
    expect(r.blocks).toBe(1);
    const rows = r.text.split('\n').slice(2);
    expect(rows.map((l) => l.replace(/ +/g, ' '))).toEqual(truth('table').split('\n').slice(2));
    for (const starts of [1, 2, 3].map((c) => rows.map((l) => [...l.matchAll(/\S+/g)][c]!.index))) expect(new Set(starts).size).toBe(1);
  });
});

describe('lines and spacing', () => {
  it('returns nothing for no words', () => {
    expect(reconstruct([])).toEqual({ text: '', blocks: 0 });
    expect(reconstruct([{ text: '  ', x0: 0, y0: 0, x1: 5, y1: 5, confidence: 90 }]).text).toBe('');
  });
  it('copes with one word and with zero-size boxes', () => {
    expect(reconstruct([{ text: 'Hi', x0: 400, y0: 300, x1: 430, y1: 320, confidence: 90 }]).text).toBe('Hi');
    expect(reconstruct([{ text: 'Hi', x0: 4, y0: 3, x1: 4, y1: 3, confidence: 90 }]).text).toBe('');
  });
  it('does not depend on input order', () => {
    const p = new Page();
    p.text('first line of text', 100, 0);
    p.text('second line here', 148, 1);
    expect(reconstruct([...p.words].reverse()).text).toBe('first line of text\n    second line here');
  });
  it('measures indents from the text edge, not the image edge', () => {
    const p = new Page();
    p.text('left edge line', 700, 0);
    p.text('indented line', 748, 1);
    expect(reconstruct(p.words).text).toBe('left edge line\n    indented line');
  });
  it('adds one blank line at a paragraph gap and none at normal spacing', () => {
    const p = new Page();
    p.text('one two three', 100, 0);
    p.text('four five six', 100, 1);
    p.text('seven eight nine', 100, 3);
    p.text('ten eleven twelve', 100, 4);
    expect(reconstruct(p.words).text).toBe('one two three\nfour five six\n\nseven eight nine\nten eleven twelve');
    expect(reconstruct(p.words, { paragraphGap: 2.5 }).text).not.toContain('\n\n');
  });
  it('does not add blank lines to an evenly double-spaced page', () => {
    const p = new Page();
    ['alpha beta gamma', 'delta epsilon', 'zeta eta theta'].forEach((t, i) => p.text(t, 100, i * 1.25));
    expect(reconstruct(p.words).text.split('\n')).toHaveLength(3);
  });
  it('never joins or overlaps words when boxes touch or overlap', () => {
    const words: Word[] = ['WIDE', 'WORDS', 'HERE'].map((text, i) => ({ text, x0: 100 + i * 50, x1: 158 + i * 50, y0: 80, y1: 100, confidence: 90 }));
    expect(reconstruct(words).text).toBe('WIDE WORDS HERE');
  });
  it('pushes a table column right when a cell is too long, for every row', () => {
    const p = new Page();
    p.word('IIIIIIIIIIIIIIII', 100, 0, { x1: 180 });
    p.word('12', 260, 0);
    p.word('ab', 100, 1);
    p.word('34', 260, 1);
    p.word('cd', 100, 2);
    p.word('56', 261, 2);
    const at = reconstruct(p.words).text.split('\n').map((l) => l.search(/\d/));
    expect(new Set(at).size).toBe(1);
    expect(at[0]).toBeGreaterThanOrEqual(18);
  });
  it.each([-4, -1.5, 1.5, 4])('straightens %d degrees of skew', (deg) => {
    const p = new Page();
    p.text('Heading of the whole page goes here', 100, 0);
    p.text('indented text that runs along the line', 148, 1);
    p.text('indented again with more words in it', 148, 2);
    p.text('back at the left edge of the page now', 100, 3);
    p.text('last paragraph after an empty line', 100, 5);
    expect(reconstruct(p.skew(deg)).text).toBe(reconstruct(p.words).text);
  });
  it('can drop low-confidence words, and keeps them by default', () => {
    const p = new Page();
    p.text('good words', 100, 0);
    p.word('xx', 400, 0, { confidence: 12 });
    expect(reconstruct(p.words).text).toContain('xx');
    expect(reconstruct(p.words, { minConfidence: 30 }).text).toBe('good words');
  });
  it('ignores a speck in the margin when finding the text edge', () => {
    const p = new Page();
    p.word('.', 10, 4, { confidence: 9 });
    p.text('real text starts here', 200, 0);
    p.text('and carries on', 200, 1);
    expect(reconstruct(p.words).text).toMatch(/^real text starts here\nand carries on/);
  });
});

describe('stray marks', () => {
  it('drops an unsure mark alone on a line, but keeps a sure one', () => {
    const p = new Page();
    p.text('some real text', 100, 0);
    p.word('|', 900, 2, { confidence: 30 });
    p.word('*', 300, 4, { confidence: 95 });
    expect(reconstruct(p.words).text).toBe(`some real text\n\n${' '.repeat(17)}*`);
  });
});

describe('bullets', () => {
  const list = (reads: string[]): string => {
    const p = new Page();
    reads.forEach((r, i) => p.bullet(r, `item number ${'abcdefgh'[i]}`, 100, i));
    return reconstruct(p.words).text;
  };
  it.each(['e', '«', '*', '»', '-', 'o', '+', '·', '©', '0', '"'])('a small mark read as "%s" becomes •', (read) => {
    expect(list([read, read, read])).toBe('• item number a\n• item number b\n• item number c');
  });
  it('handles a list whose bullets were each read differently', () => {
    expect(list(['e', '«', '*', '-', 'o'])).toBe('abcde'.split('').map((c) => `• item number ${c}`).join('\n'));
  });
  it('keeps nesting', () => {
    const p = new Page();
    p.bullet('e', 'outer item', 100, 0);
    p.bullet('o', 'inner item', 148, 1);
    p.bullet('*', 'deeper item', 196, 2);
    p.bullet('»', 'outer again', 100, 3);
    expect(reconstruct(p.words).text).toBe('• outer item\n    • inner item\n        • deeper item\n• outer again');
  });
  it('lines up wrapped text under the text of its item', () => {
    const p = new Page();
    p.bullet('e', 'an item that is long', 100, 0);
    p.text('and wraps to here', 131, 1);
    p.bullet('e', 'next item', 100, 2);
    expect(reconstruct(p.words).text).toBe('• an item that is long\n  and wraps to here\n• next item');
  });
  it('splits a glued bullet only inside a list', () => {
    const p = new Page();
    p.text('•First thing', 100, 0);
    p.text('•Second thing', 100, 1);
    p.text('*Terms apply', 100, 4);
    expect(reconstruct(p.words).text).toBe('• First thing\n• Second thing\n\n*Terms apply');
  });
  it('fills in a bullet OCR saw but could not read, only when its neighbours have one there', () => {
    const line = (y: number, x: number, text: string, mark?: string): OcrBlock['paragraphs'][0]['lines'][0] => ({
      bbox: { x0: x, y0: y, x1: 500, y1: y + 28 },
      words: [
        ...(mark ? [{ text: mark, confidence: 30, bbox: { x0: x, y0: y + 9, x1: x + 7, y1: y + 16 } }] : []),
        ...text.split(' ').map((t, i) => ({ text: t, confidence: 90, bbox: { x0: x + 32 + i * 80, y0: y, x1: x + 102 + i * 80, y1: y + 22 } })),
      ],
    });
    const list = toWords([{ paragraphs: [{ lines: [line(0, 100, 'first item', '*'), line(45, 100, 'second item'), line(90, 100, 'third item', 'e')] }] }]);
    expect(reconstruct(list).text).toBe('• first item\n• second item\n• third item');
    const prose = toWords([{ paragraphs: [{ lines: [line(0, 68, 'first line'), line(45, 68, 'second line')] }] }]);
    expect(reconstruct(prose).text).toBe('first line\nsecond line');
    expect(toWords(null)).toEqual([]);
  });
  it('can be turned off', () => {
    const p = new Page();
    p.bullet('*', 'an item', 100, 0);
    expect(reconstruct(p.words, { normaliseBullets: false }).text).toMatch(/^\* +an item$/);
  });
});

describe('text that only looks like a bullet', () => {
  const same = (build: (p: Page) => void, expected: string): void => {
    const p = new Page();
    build(p);
    expect(reconstruct(p.words).text).toBe(expected);
  };
  it('a line starting with the word "o"', () => {
    same((p) => {
      p.text('o menino foi para casa', 100, 0);
      p.text('o livro ficou na mesa', 100, 1);
      p.text('e depois voltou', 100, 2);
    }, 'o menino foi para casa\no livro ficou na mesa\ne depois voltou');
  });
  it('a dash inside a sentence, and one that wrapped to a new line', () => {
    same((p) => {
      p.text('the plan - if it works', 100, 0);
      p.text('- will save a whole day', 100, 1);
      p.text('for each of the teams', 100, 2);
    }, 'the plan - if it works\n- will save a whole day\nfor each of the teams');
  });
  it('negative numbers, joined or spaced', () => {
    same((p) => {
      p.text('-5 degrees at night', 100, 0);
      p.lead('-', '12 degrees at dawn', 100, 1, 8);
      p.lead('-', '7 degrees at noon', 100, 2, 8);
    }, '-5 degrees at night\n- 12 degrees at dawn\n- 7 degrees at noon');
  });
  it('a column of negative numbers with wide gaps', () => {
    same((p) => {
      p.lead('-', '12', 100, 0, 22);
      p.lead('-', '15', 100, 1, 22);
    }, '- 12\n- 15');
  });
  it('a sum starting with 0 and a French quotation', () => {
    same((p) => {
      p.text('0 is the first number', 100, 0);
      p.text('« Bonjour » dit-il', 100, 1);
    }, '0 is the first number\n« Bonjour » dit-il');
  });
  it('a bullet character in the middle of a line stays where it is', () => {
    same((p) => p.text('tea * coffee e milk', 100, 0), 'tea * coffee e milk');
  });
});

describe('numbered items', () => {
  it('keeps every numbering style on its own line', () => {
    const items = ['1. one thing', '2) two things', 'Q1. a question', '(a) an option', '१. पहिलो प्रश्न', '(क) पहिलो विकल्प', '(iv) fourth part'];
    const p = new Page();
    items.forEach((t, i) => p.text(t, 100, i));
    expect(reconstruct(p.words).text).toBe(items.join('\n'));
  });
  it('treats the wide gap after a number as one space', () => {
    const p = new Page();
    p.lead('1.', 'first item', 100, 0, 36);
    p.lead('2.', 'second item', 100, 1, 36);
    expect(reconstruct(p.words).text).toBe('1. first item\n2. second item');
  });
  it('repairs a list letter from its place in the sequence, and only there', () => {
    const p = new Page();
    ['(a) one', '(0) two', '(0 three', '(d) four', 'plain text', '(0) zero'].forEach((t, i) => p.text(t, i === 5 ? 300 : 148, i));
    p.text('left edge', 100, 7);
    expect(reconstruct(p.words).text.split('\n').map((l) => l.trim()).slice(0, 6)).toEqual(['(a) one', '(b) two', '(c) three', '(d) four', 'plain text', '(0) zero']);
    const q = new Page();
    ['(1) one', '(0) two'].forEach((t, i) => q.text(t, 100, i));
    expect(reconstruct(q.words).text).toBe('(1) one\n(0) two');
  });
  it('repairs Ql. and (©), which are only ever list numbers', () => {
    const p = new Page();
    p.text('Ql. What is it?', 100, 0);
    p.text('(©) the third', 148, 1);
    expect(reconstruct(p.words).text).toBe('Q1. What is it?\n    (c) the third');
  });
});

describe('Devanagari', () => {
  it('keeps spacing and indents despite marks that take no width', () => {
    const p = new Page();
    p.text('विद्यार्थीहरूले प्रश्नको उत्तर लेख्नुहोस्।', 100, 0);
    p.text('क्षेत्र, ज्ञान, श्री', 148, 1);
    expect(reconstruct(p.words).text).toBe('विद्यार्थीहरूले प्रश्नको उत्तर लेख्नुहोस्।\n    क्षेत्र, ज्ञान, श्री');
  });
  it('counts width by what is drawn, not by code points', () => {
    expect(displayWidth('कि')).toBe(2);
    expect(displayWidth('क्ष')).toBe(1);
    expect(displayWidth('कुँ')).toBe(1);
    expect(displayWidth('abc')).toBe(3);
  });
  it('bullets work before Devanagari text', () => {
    const p = new Page();
    p.bullet('०', 'पहिलो बुँदा', 100, 0);
    p.bullet('«', 'दोस्रो बुँदा', 100, 1);
    p.bullet('e', 'तेस्रो बुँदा', 100, 2);
    expect(reconstruct(p.words).text).toBe('• पहिलो बुँदा\n• दोस्रो बुँदा\n• तेस्रो बुँदा');
  });
});

describe('columns', () => {
  const L = ['the quick brown fox jumps', 'over the lazy dog and then', 'it runs away to the forest', 'where nobody can find it', 'until the next morning'];
  const R = ['meanwhile in the village', 'people wake up and start', 'their work in the fields', 'before the sun gets hot', 'and the market opens'];
  const two = (p: Page, from: number): void => {
    L.forEach((t, i) => p.text(t, 100, from + i));
    R.forEach((t, i) => p.text(t, 560, from + i + 0.02));
  };
  it('reads left then right', () => {
    const p = new Page();
    two(p, 0);
    const r = reconstruct(p.words);
    expect(r.blocks).toBe(2);
    expect(r.text).toBe([...L, '', ...R].join('\n'));
  });
  it('keeps a title above and a footer below both columns', () => {
    const p = new Page();
    p.text('A title that runs right across the whole width of it', 180, 0);
    two(p, 2);
    p.text('A closing line that also runs across the whole page', 180, 8);
    const t = reconstruct(p.words).text;
    expect(t).toMatch(/^ {5,9}A title/); // still centred, measured from the page edge
    expect(t.indexOf(L[4]!)).toBeLessThan(t.indexOf(R[0]!));
    expect(t.indexOf(R[4]!)).toBeLessThan(t.indexOf('A closing'));
  });
  it('can be turned off', () => {
    const p = new Page();
    two(p, 0);
    expect(reconstruct(p.words, { columns: 'single' }).text.split('\n')[0]).toMatch(/^the quick brown fox jumps {2,}meanwhile in the village$/);
  });
  it('does not split a table of short cells', () => {
    const p = new Page();
    [['Name', 'Class', 'Marks'], ['Sita Rai', 'Nine', '82'], ['Hari Lama', 'Ten', '74'], ['Gita Thapa', 'Nine', '91'], ['Ram Karki', 'Ten', '66'], ['Maya Gurung', 'Nine', '79']].forEach((row, i) =>
      row.forEach((c, j) => p.text(c, 100 + j * 300, i)));
    const r = reconstruct(p.words);
    expect(r.blocks).toBe(1);
    expect(r.text.split('\n')[1]).toMatch(/^Sita Rai {2,}Nine {2,}82$/);
  });
  it('does not split answer options that are read across', () => {
    const p = new Page();
    for (let i = 0; i < 8; i += 2) {
      p.text('(a) the first long answer', 100, i);
      p.text('(b) the second long answer', 560, i);
      p.text('(c) the third long answer', 100, i + 1);
      p.text('(d) the fourth long answer', 560, i + 1);
    }
    expect(reconstruct(p.words).blocks).toBe(1);
  });
  it('does not split an indented list', () => {
    const p = new Page();
    for (let i = 0; i < 8; i++) p.bullet('e', 'a fairly long item with several words', i % 2 ? 100 : 180, i, 60);
    expect(reconstruct(p.words).blocks).toBe(1);
  });
});
