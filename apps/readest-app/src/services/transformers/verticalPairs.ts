import { charactersToPairs, pairsToCharacters } from '@/utils/verticalText';
import type { Transformer } from './types';

// In vertical text, `!!` `??` `?!` `!?` are set in one cell. Unicode has a character for each
// (‼ ⁇ ⁈ ⁉), so the section is rewritten before it is parsed, the way the punctuation
// transformer turns quotation marks into their vertical forms. Doing it here rather than on
// the page keeps the page, the text read aloud and the CFIs of notes the same text.
export const verticalPairsTransformer: Transformer = {
  name: 'verticalPairs',

  transform: async (ctx) => {
    if (!ctx.viewSettings.vertical || ctx.viewSettings.verticalTateChuYoko === false) {
      return ctx.content;
    }
    return ctx.reversePunctuationTransform
      ? charactersToPairs(ctx.content)
      : pairsToCharacters(ctx.content);
  },
};
