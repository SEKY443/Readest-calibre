// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import * as CFI from 'foliate-js/epubcfi.js';
import {
  applyTateChuYoko,
  findTateChuYoko,
  pairsToCharacters,
  prepareZhuyinRuby,
  removeTateChuYoko,
  spokenPairs,
  splitZhuyin,
} from '@/utils/verticalText';

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const wrapped = (doc: Document) =>
  Array.from(doc.querySelectorAll('span[data-tcy]')).map((el) => [
    el.getAttribute('data-tcy'),
    el.textContent,
  ]);

describe('findTateChuYoko', () => {
  it('combines two digits into one cell, and the exclamation pairs into one cell set to the right', () => {
    expect(findTateChuYoko('民國99年，真的!!還是!?')).toEqual([
      { start: 2, end: 4, kind: 'combine' },
      { start: 8, end: 10, kind: 'pair' },
      { start: 12, end: 14, kind: 'pair' },
    ]);
    expect(findTateChuYoko('怎麼?!可能??').map((r) => r.kind)).toEqual(['pair', 'pair']);
  });

  it('combines two or three digits, stands a lone digit upright and leaves four or more to turn', () => {
    expect(findTateChuYoko('第5章')).toEqual([{ start: 1, end: 2, kind: 'upright' }]);
    expect(findTateChuYoko('共123人')).toEqual([{ start: 1, end: 4, kind: 'combine' }]);
    expect(findTateChuYoko('西元2024年')).toEqual([]);
  });

  it('leaves numbers that belong to a longer token to the browser', () => {
    for (const text of ['3.14', '1,000', '10:30', 'A4', 'No.5', '50%', '2024-01-02', 'x86']) {
      expect(findTateChuYoko(text), text).toEqual([]);
    }
  });

  it('stands capital acronyms and single letters upright, one per cell', () => {
    expect(findTateChuYoko('GDP成長')).toEqual([{ start: 0, end: 3, kind: 'upright' }]);
    expect(findTateChuYoko('用USB線')).toEqual([{ start: 1, end: 4, kind: 'upright' }]);
    expect(findTateChuYoko('A型血')).toEqual([{ start: 0, end: 1, kind: 'upright' }]);
  });

  it('combines a short lowercase unit or mixed-case abbreviation into one cell', () => {
    expect(findTateChuYoko('跑了 km、kg')).toEqual([
      { start: 3, end: 5, kind: 'combine' },
      { start: 6, end: 8, kind: 'combine' },
    ]);
  });

  it('leaves longer words to lie on their side, as Latin words are set in vertical text', () => {
    for (const text of ['iPhone', 'hello', 'Windows 11']) {
      expect(
        findTateChuYoko(text).filter((r) => /[A-Za-z]/.test(text.slice(r.start, r.end))),
        text,
      ).toEqual([]);
    }
  });

  it('does not pick two- or three-letter words out of an English phrase', () => {
    for (const text of ['他說 I love you', 'to be or not to be', 'Hello to you']) {
      expect(findTateChuYoko(text), text).toEqual([]);
    }
    expect(findTateChuYoko('接 TV 看')).toEqual([{ start: 2, end: 4, kind: 'upright' }]);
  });

  it('leaves a number with its unit alone, as it is one token for the browser', () => {
    expect(findTateChuYoko('跑了50km，重3kg')).toEqual([]);
  });

  it('leaves a single letter and longer words to the browser, which turns them sideways', () => {
    for (const text of ['hello world', 'e.g.', "it's", 'don’t', 'x86', 'A4']) {
      expect(
        findTateChuYoko(text).filter((r) => /[A-Za-z]/.test(text.slice(r.start, r.end))),
        text,
      ).toEqual([]);
    }
  });

  it('does not touch full-width digits or full-width punctuation, which are upright already', () => {
    expect(findTateChuYoko('１２３！？')).toEqual([]);
  });
});

describe('applyTateChuYoko', () => {
  it('wraps each run in a marked span and keeps the text exactly', () => {
    const doc = parse('<body><p>民國99年第5章共2024字</p></body>');
    const before = doc.body.textContent;
    expect(applyTateChuYoko(doc)).toBe(2);
    expect(wrapped(doc)).toEqual([
      ['combine', '99'],
      ['upright', '5'],
    ]);
    expect(doc.body.textContent).toBe(before);
  });

  it('leaves ruby text, existing combinations, code and injected nodes alone', () => {
    const doc = parse(
      '<body><ruby>日<rt>12</rt></ruby><span class="tcy">34</span><code>56</code>' +
        '<span cfi-inert>78</span><span style="text-combine-upright: all">90</span></body>',
    );
    expect(applyTateChuYoko(doc)).toBe(0);
  });

  it('is idempotent', () => {
    const doc = parse('<body><p>民國99年</p></body>');
    applyTateChuYoko(doc);
    expect(applyTateChuYoko(doc)).toBe(0);
    expect(wrapped(doc)).toEqual([['combine', '99']]);
  });

  it('does not move reading positions or annotations: CFIs stay the same', () => {
    const html = '<body><p id="p">民國99年第5章，共2024字。</p><p>後面</p></body>';
    const plain = parse(html);
    const text = (doc: Document) => doc.getElementById('p')!.firstChild as Text;
    // A range over the paragraph's text between two offsets, wherever the text is split.
    const rangeAt = (doc: Document, from: number, to: number) => {
      const locate = (offset: number): [Text, number] => {
        const walker = doc.createTreeWalker(doc.getElementById('p')!, NodeFilter.SHOW_TEXT);
        let seen = 0;
        for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
          if (offset <= seen + n.length) return [n, offset - seen];
          seen += n.length;
        }
        throw new Error('offset out of range');
      };
      const range = doc.createRange();
      range.setStart(...locate(from));
      range.setEnd(...locate(to));
      return range;
    };
    expect(text(plain).data.length).toBeGreaterThan(10);
    const before = CFI.fromRange(rangeAt(plain, 6, 12));

    const tcy = parse(html);
    applyTateChuYoko(tcy);
    expect(tcy.getElementById('p')!.childNodes.length).toBeGreaterThan(1);
    expect(CFI.fromRange(rangeAt(tcy, 6, 12))).toBe(before);
  });
});

describe('splitZhuyin', () => {
  it('puts a trailing tone mark apart from the letters of its syllable', () => {
    expect(splitZhuyin('ㄋㄧˇ')).toEqual([{ letters: 'ㄋㄧ', tone: 'ˇ', lead: false }]);
    expect(splitZhuyin('ㄏㄠˇ ㄇㄚ˙')).toEqual([
      { letters: 'ㄏㄠ', tone: 'ˇ', lead: false },
      { letters: 'ㄇㄚ', tone: '˙', lead: false },
    ]);
  });

  it('knows the light tone when it comes first, and the first tone that has no mark', () => {
    expect(splitZhuyin('˙ㄇㄚ')).toEqual([{ letters: 'ㄇㄚ', tone: '˙', lead: true }]);
    expect(splitZhuyin('ㄇㄚ')).toEqual([{ letters: 'ㄇㄚ', tone: '', lead: false }]);
  });

  it('refuses anything that is not Bopomofo', () => {
    expect(splitZhuyin('かんじ')).toBeNull();
    expect(splitZhuyin('nǐ')).toBeNull();
    expect(splitZhuyin('')).toBeNull();
    expect(splitZhuyin('ㄋㄧˇ x')).toBeNull();
  });
});

describe('prepareZhuyinRuby', () => {
  it('splits the tone mark of each syllable into its own span, keeping the text', () => {
    const doc = parse(
      '<body><ruby>你好<rt>ㄋㄧˇ ㄏㄠˇ</rt></ruby>。<ruby>媽<rt>˙ㄇㄚ</rt></ruby></body>',
    );
    const texts = Array.from(doc.querySelectorAll('rt')).map((rt) => rt.textContent);
    expect(prepareZhuyinRuby(doc)).toBe(2);
    const rts = Array.from(doc.querySelectorAll('rt'));
    expect(rts.map((rt) => rt.textContent)).toEqual(texts);
    expect(rts.every((rt) => rt.classList.contains('zy-rt'))).toBe(true);
    expect(rts[0]!.querySelectorAll('.zy')).toHaveLength(2);
    expect(rts[0]!.querySelector('.zy-t')!.textContent).toBe('ˇ');
    expect(rts[1]!.querySelector('.zy-t')!.classList.contains('zy-lead')).toBe(true);
  });

  it('leaves furigana, pinyin and glosses as they are', () => {
    const doc = parse(
      '<body><ruby>漢字<rt>かんじ</rt></ruby><ruby>你<rt>nǐ</rt></ruby><ruby>a<rt>gloss</rt></ruby></body>',
    );
    expect(prepareZhuyinRuby(doc)).toBe(0);
    expect(doc.querySelector('.zy-rt')).toBeNull();
  });

  it('is idempotent', () => {
    const doc = parse('<body><ruby>你<rt>ㄋㄧˇ</rt></ruby></body>');
    prepareZhuyinRuby(doc);
    expect(prepareZhuyinRuby(doc)).toBe(0);
    expect(doc.querySelectorAll('.zy')).toHaveLength(1);
  });
});

describe('removeTateChuYoko', () => {
  it('puts the text back as the book had it', () => {
    const html = '<body><p id="p">民國99年第5章共2024字TV</p></body>';
    const doc = parse(html);
    applyTateChuYoko(doc);
    expect(doc.querySelectorAll('[data-tcy]').length).toBeGreaterThan(0);
    expect(removeTateChuYoko(doc)).toBeGreaterThan(0);
    expect(doc.querySelector('[data-tcy]')).toBeNull();
    expect(doc.getElementById('p')!.childNodes).toHaveLength(1);
    expect(doc.body.innerHTML).toBe(parse(html).body.innerHTML);
  });

  it('can be applied again afterwards', () => {
    const doc = parse('<body><p>民國99年</p></body>');
    applyTateChuYoko(doc);
    removeTateChuYoko(doc);
    expect(applyTateChuYoko(doc)).toBe(1);
  });
});

describe('pairsToCharacters', () => {
  it('turns the four exclamation and question pairs into their own characters', () => {
    expect(pairsToCharacters('<p>真的!!還是?!對??嗎!?</p>')).toBe('<p>真的‼還是⁈對⁇嗎⁉</p>');
  });

  it('leaves three or more marks in a row alone, which take two cells', () => {
    expect(pairsToCharacters('<p>什麼!!!還有???還?!?</p>')).toBe('<p>什麼!!!還有???還?!?</p>');
  });

  it('only touches text: tags, attributes, scripts, styles, comments, code and CDATA stay as they are', () => {
    const html =
      '<p title="a!!b" data-x="?!">好!!</p><script>if(a?!b){x!!y}</script><style>a{b:c !important;d:e??}</style>' +
      '<!-- ?! --><pre>!!x</pre><code>y??</code><![CDATA[ !! ]]><kbd>?!</kbd>';
    expect(pairsToCharacters(html)).toBe(html.replace('好!!', '好‼'));
  });

  it('can be run twice', () => {
    const once = pairsToCharacters('<p>真的!!</p>');
    expect(pairsToCharacters(once)).toBe(once);
  });
});

describe('spokenPairs', () => {
  it('gives a speech engine one ordinary mark in place of each pair character, same length', () => {
    const text = '真的‼還是⁈對⁇嗎⁉';
    const spoken = spokenPairs(text);
    expect(spoken).toBe('真的!還是?對?嗎!');
    expect(spoken).toHaveLength(text.length);
  });
});
