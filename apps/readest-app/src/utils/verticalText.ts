// Vertical-text typesetting that CSS alone cannot do in Chromium: tate-chu-yoko
// (縦中横, digits and exclamation pairs set horizontally inside one cell) and the
// tone marks of Bopomofo (注音) ruby.
//
// Both are done by marking the text, never by changing it: every wrapper carries
// `cfi-skip`, which hides it from CFIs, so reading positions and annotations keep
// pointing at the same text; and `textContent` stays exactly as the book has it, so
// search and read aloud see the same thing.

/** `pair` is a combined !! ?! !? ??, which sits right of center like a single mark. */
export type TcyKind = 'combine' | 'upright' | 'pair';

export interface TcyRun {
  start: number;
  end: number;
  kind: TcyKind;
}

// A run of ASCII digits that is a number on its own. Digits that belong to a longer
// token (3.14, 1,000, 10:30, A4, No.5, 50%, 2024-01-02) stay with the browser.
const DIGITS = /(?<![0-9A-Za-z.,:/%+\-])[0-9]+(?![0-9A-Za-z.,:/%+\-])/g;
// A Latin word of one to five letters on its own, not in an English phrase and not part
// of a longer token. Longer words are left to lie on their side.
const LATIN =
  /(?<![0-9A-Za-z.,:/%+\-'’]|[A-Za-z]\s)[A-Za-z]{1,5}(?![0-9A-Za-z.,:/%+\-'’]|\s[A-Za-z])/g;
// Two ASCII punctuation marks that Chromium would turn sideways.
const PAIRS = /!!|!\?|\?!|\?\?/g;

/**
 * Runs of `text` that need tate-chu-yoko treatment in vertical text. This follows the
 * W3C requirements for Chinese text layout (CLREQ 2.1.3):
 *  - two or three digits share one cell; a lone digit stands upright; four or more
 *    digits are left to the browser, which turns them 90° clockwise;
 *  - a capital acronym (GDP, USB) or a lone letter stands upright, one per cell;
 *  - longer words are left to turn sideways, and so are the words of an English phrase;
 *  - !! !? ?! ?? share one cell, as vertical text is set in Taiwan.
 * A short lowercase or mixed-case abbreviation (km, kg) also shares one cell, as in
 * Japanese typesetting, which CLREQ does not cover.
 */
export const findTateChuYoko = (text: string): TcyRun[] => {
  const runs: TcyRun[] = [];
  for (const m of text.matchAll(DIGITS)) {
    const length = m[0].length;
    if (length > 3) continue;
    runs.push({
      start: m.index,
      end: m.index + length,
      kind: length === 1 ? 'upright' : 'combine',
    });
  }
  for (const m of text.matchAll(LATIN)) {
    const word = m[0];
    if (word.length === 1 || /^[A-Z]+$/.test(word)) {
      runs.push({ start: m.index, end: m.index + word.length, kind: 'upright' });
    } else if (word.length <= 3) {
      runs.push({ start: m.index, end: m.index + word.length, kind: 'combine' });
    }
  }
  for (const m of text.matchAll(PAIRS)) {
    runs.push({ start: m.index, end: m.index + 2, kind: 'pair' });
  }
  return runs.sort((a, b) => a.start - b.start);
};

const SKIP =
  'rt, rp, code, pre, kbd, samp, script, style, textarea, [cfi-inert], ' +
  '[data-tcy], .tcy, .tate-chu-yoko, [style*="text-combine"]';

/** Mark every run of tate-chu-yoko in `doc`. Returns how many were marked. */
export const applyTateChuYoko = (doc: Document): number => {
  const root = doc.body;
  if (!root) return 0;
  const texts: Text[] = [];
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    // Cheapest test first: most text has no digit or exclamation pair at all.
    if (!findTateChuYoko(n.data).length) continue;
    const parent = n.parentElement;
    if (!parent || parent.closest(SKIP)) continue;
    const combine = doc.defaultView
      ?.getComputedStyle(parent)
      .getPropertyValue('text-combine-upright');
    if (combine && combine !== 'none') continue;
    texts.push(n);
  }

  let count = 0;
  for (const node of texts) {
    const runs = findTateChuYoko(node.data);
    // Back to front, so earlier offsets stay valid while the node is cut.
    for (let i = runs.length - 1; i >= 0; i--) {
      const { start, end, kind } = runs[i]!;
      const middle = start > 0 ? node.splitText(start) : node;
      if (end - start < middle.length) middle.splitText(end - start);
      const span = doc.createElement('span');
      span.setAttribute('data-tcy', kind);
      span.setAttribute('cfi-skip', '');
      middle.replaceWith(span);
      span.appendChild(middle);
      count++;
    }
  }
  return count;
};

export interface ZhuyinSyllable {
  letters: string;
  /** ˊ ˇ ˋ ˙ ˉ, or '' for the first tone, which has no mark. */
  tone: string;
  /** The light tone ˙ is written before the letters. */
  lead: boolean;
}

const SYLLABLE = /^(˙)?([ㄅ-ㄯㆠ-ㆿ]+)([ˊˇˋ˙ˉ])?$/;

/** The syllables of a Bopomofo reading, or null when the text is anything else. */
export const splitZhuyin = (text: string): ZhuyinSyllable[] | null => {
  const tokens = text.trim().split(/\s+/);
  const syllables: ZhuyinSyllable[] = [];
  for (const token of tokens) {
    const m = SYLLABLE.exec(token);
    if (!m || (m[1] && m[3])) return null;
    syllables.push({ letters: m[2]!, tone: m[1] ?? m[3] ?? '', lead: !!m[1] });
  }
  return syllables;
};

/**
 * Give every Bopomofo `<rt>` a structure the stylesheet can lay out: each
 * syllable becomes `.zy` holding its letters (`.zy-l`) and its tone mark (`.zy-t`),
 * so the tone can sit beside the last letter, as vertical zhuyin is written.
 * Returns how many annotations were changed.
 */
export const prepareZhuyinRuby = (doc: Document): number => {
  let count = 0;
  for (const rt of Array.from(doc.querySelectorAll('rt:not(.zy-rt)'))) {
    if (rt.closest('[cfi-inert]')) continue;
    const text = rt.textContent ?? '';
    const syllables = splitZhuyin(text);
    if (!syllables) continue;

    const parts = text.trim().split(/\s+/);
    const nodes: Node[] = [];
    syllables.forEach((syllable, i) => {
      if (i > 0) nodes.push(doc.createTextNode(' '));
      const zy = doc.createElement('span');
      zy.className = 'zy';
      const letters = doc.createElement('span');
      letters.className = 'zy-l';
      letters.textContent = syllable.letters;
      if (syllable.tone) {
        const tone = doc.createElement('span');
        tone.className = syllable.lead ? 'zy-t zy-lead' : 'zy-t';
        tone.textContent = syllable.tone;
        zy.append(...(syllable.lead ? [tone, letters] : [letters, tone]));
      } else {
        zy.append(letters);
      }
      zy.setAttribute('data-syllable', parts[i]!);
      nodes.push(zy);
    });
    rt.replaceChildren(...nodes);
    rt.classList.add('zy-rt');
    count++;
  }
  return count;
};

/**
 * The stylesheet that goes with the markup above; only needed in vertical text.
 * Ruby sits to the right of the column (`over` in a vertical line, the browser's
 * default, which a book may change), for furigana and Bopomofo alike. A Bopomofo syllable is its letters stacked in a column with
 * the tone mark beside the last letter, in a strip that every syllable reserves, so
 * the annotation column keeps one width; the light tone ˙ stands above the letters.
 */
export const VERTICAL_TEXT_CSS = `
  [data-tcy='combine'],
  [data-tcy='pair'] {
    text-combine-upright: all;
  }
  [data-tcy='pair'] {
    position: relative;
    left: 0.16em;
  }
  [data-tcy='upright'] {
    text-orientation: upright;
  }
  rt.zy-rt {
    text-orientation: upright;
    line-height: 1;
  }
  rt.zy-rt .zy {
    display: inline-block;
    position: relative;
    white-space: nowrap;
    padding-right: 0.6em;
  }
  rt.zy-rt .zy-t:not(.zy-lead) {
    position: absolute;
    right: -0.1em;
    bottom: 0;
    font-size: 1.2em;
    line-height: 1;
    transform: translateY(0.32em);
  }
`;

/** Undo {@link applyTateChuYoko}: unwrap every marked run and join the text back. Returns how many. */
export const removeTateChuYoko = (doc: Document): number => {
  const spans = Array.from(doc.querySelectorAll('span[data-tcy][cfi-skip]'));
  const parents = new Set<Node>();
  for (const span of spans) {
    if (span.parentNode) parents.add(span.parentNode);
    span.replaceWith(...Array.from(span.childNodes));
  }
  for (const parent of parents) parent.normalize();
  return spans.length;
};

// Unicode has one character for each exclamation and question pair, set in one cell.
const PAIR_TO_CHARACTER: Record<string, string> = { '!!': '‼', '??': '⁇', '?!': '⁈', '!?': '⁉' };
const CHARACTER_TO_PAIR: Record<string, string> = { '‼': '!!', '⁇': '??', '⁈': '?!', '⁉': '!?' };
// One ordinary mark for a speech engine, so the spoken text keeps the length of the page text
// (the word being read is found by character position).
const CHARACTER_TO_SPOKEN: Record<string, string> = { '‼': '!', '⁇': '?', '⁈': '?', '⁉': '!' };

// Markup and text that is not prose: a match of this is copied as it is, the rest is text.
const NOT_TEXT =
  /(<(script|style|pre|code|kbd|samp)\b[\s\S]*?<\/\2>|<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<[^>]*>)|([^<]+)/gi;
const PAIR_IN_TEXT = /(?<![!?])(?:!!|\?\?|\?!|!\?)(?![!?])/g;

/** `!!` `??` `?!` `!?` in the text of an HTML section as ‼ ⁇ ⁈ ⁉; three or more marks stay. */
export const pairsToCharacters = (html: string): string =>
  html.replace(NOT_TEXT, (match, markup: string | undefined, _tag, text: string | undefined) =>
    markup ? match : text!.replace(PAIR_IN_TEXT, (pair) => PAIR_TO_CHARACTER[pair]!),
  );

/** The reverse of {@link pairsToCharacters}, for text copied out of the book. */
export const charactersToPairs = (text: string): string =>
  text.replace(/[‼⁇⁈⁉]/g, (c) => CHARACTER_TO_PAIR[c]!);

/** Pair characters as one ordinary mark each, the same length as the page text. */
export const spokenPairs = (text: string): string =>
  text.replace(/[‼⁇⁈⁉]/g, (c) => CHARACTER_TO_SPOKEN[c]!);
