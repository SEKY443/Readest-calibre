#!/usr/bin/env python3
"""Give the bundled Huiwen Mincho font Japanese-style punctuation in vertical text.

The font draws ，。、 centered (Taiwan style) and has no `vert` rules, so vertical
text shows them mid-cell and leaves 「」 unrotated. This adds a GSUB `vert` /
`vrt2` feature that

  * swaps brackets for copies turned 90 degrees clockwise (the font's own vertical
    presentation forms U+FE35..FE44 are broken: blank or tiny fragments),
  * swaps ，。、 for smaller copies placed in the upper-right of the cell.

Horizontal text is untouched: `vert` only applies in vertical writing mode.

Usage (needs `fonttools` and `brotli`):
  vertical-punctuation.py build SOURCE.ttf OUT.woff2
  vertical-punctuation.py check FONT.(woff2|ttf)
"""

import sys

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont, newTable
from fontTools.ttLib.tables import otTables

# Brackets that stand upright in vertical text once turned 90 degrees clockwise.
BRACKETS = [
    0x300C, 0x300D, 0x300E, 0x300F,  # 「 」 『 』
    0xFF08, 0xFF09, 0xFF5B, 0xFF5D,  # （ ） ｛ ｝
    0x3014, 0x3015, 0x3010, 0x3011,  # 〔 〕 【 】
    0x300A, 0x300B, 0x3008, 0x3009,  # 《 》 〈 〉
]
# ， 。 、: moved to the upper-right and shrunk.
CORNER = [0xFF0C, 0x3002, 0x3001]
SCALE = 0.8
CENTER_X = 0.72  # of the em, from the left
CENTER_Y = 0.76  # of the cell height, from the bottom of the vertical cell
FEATURES = ('vert', 'vrt2')


def moved_glyph(font, name, matrix):
    """Copy glyph `name` with `matrix` applied; keeps lsb equal to xMin."""
    glyph_set = font.getGlyphSet()
    pen = TTGlyphPen(glyph_set)
    glyph_set[name].draw(TransformPen(pen, matrix))
    glyph = pen.glyph()
    new = f'{name}.vert'
    font['glyf'][new] = glyph
    glyph.recalcBounds(font['glyf'])
    # The rasterizer shifts an outline by (xMin - lsb): keep them equal.
    font['hmtx'][new] = (font['hmtx'][name][0], glyph.xMin)
    return new


def corner_matrix(font, name):
    """Scale glyph `name` down and put its box in the upper-right of the cell."""
    upm = font['head'].unitsPerEm
    glyph_set = font.getGlyphSet()
    bounds = BoundsPen(glyph_set)
    glyph_set[name].draw(bounds)
    x0, y0, x1, y1 = bounds.bounds
    cell_bottom = font['hhea'].descent  # negative: the cell reaches below the baseline
    cell_height = font['hhea'].ascent - font['hhea'].descent
    cx = CENTER_X * upm
    cy = cell_bottom + CENTER_Y * cell_height
    return (SCALE, 0, 0, SCALE, cx - SCALE * (x0 + x1) / 2, cy - SCALE * (y0 + y1) / 2)


def turn_matrix(font):
    """Turn 90 degrees clockwise about the middle of the vertical cell."""
    upm = font['head'].unitsPerEm
    cx = upm / 2
    cy = font['hhea'].descent + (font['hhea'].ascent - font['hhea'].descent) / 2
    return (0, -1, 1, 0, cx - cy, cx + cy)


def build(source, out):
    font = TTFont(source)
    cmap = font.getBestCmap()
    mapping = {}

    for cp in BRACKETS:
        if cp in cmap:
            mapping[cmap[cp]] = moved_glyph(font, cmap[cp], turn_matrix(font))
    for cp in CORNER:
        mapping[cmap[cp]] = moved_glyph(font, cmap[cp], corner_matrix(font, cmap[cp]))
    font['maxp'].numGlyphs = len(font.getGlyphOrder())

    gsub = font['GSUB'].table
    subst = otTables.SingleSubst()
    subst.mapping = mapping
    lookup = otTables.Lookup()
    lookup.LookupType = 1
    lookup.LookupFlag = 0
    lookup.SubTable = [subst]
    lookup.SubTableCount = 1
    gsub.LookupList.Lookup.append(lookup)
    gsub.LookupList.LookupCount = len(gsub.LookupList.Lookup)
    lookup_index = gsub.LookupList.LookupCount - 1

    new_features = []
    for tag in FEATURES:
        record = otTables.FeatureRecord()
        record.FeatureTag = tag
        record.Feature = otTables.Feature()
        record.Feature.FeatureParams = None
        record.Feature.LookupListIndex = [lookup_index]
        record.Feature.LookupCount = 1
        gsub.FeatureList.FeatureRecord.append(record)
        new_features.append(len(gsub.FeatureList.FeatureRecord) - 1)
    gsub.FeatureList.FeatureCount = len(gsub.FeatureList.FeatureRecord)

    for script in gsub.ScriptList.ScriptRecord:
        systems = [script.Script.DefaultLangSys] if script.Script.DefaultLangSys else []
        systems += [rec.LangSys for rec in script.Script.LangSysRecord]
        for system in systems:
            system.FeatureIndex += new_features
            system.FeatureCount = len(system.FeatureIndex)

    font.flavor = 'woff2' if out.endswith('.woff2') else None
    font.save(out)


def check(path):
    font = TTFont(path)
    gsub = font['GSUB'].table
    tags = {r.FeatureTag for r in gsub.FeatureList.FeatureRecord}
    assert 'vert' in tags, 'no vert feature'
    cmap = font.getBestCmap()
    # Every script that can carry Chinese text must switch the feature on.
    index = {i for i, r in enumerate(gsub.FeatureList.FeatureRecord) if r.FeatureTag == 'vert'}
    for script in gsub.ScriptList.ScriptRecord:
        if script.ScriptTag in ('hani', 'DFLT', 'kana', 'latn'):
            default = script.Script.DefaultLangSys
            assert default and index & set(default.FeatureIndex), f'{script.ScriptTag}: vert off'
    vert = {}
    for i in index:
        for li in gsub.FeatureList.FeatureRecord[i].Feature.LookupListIndex:
            for sub in gsub.LookupList.Lookup[li].SubTable:
                vert.update(sub.mapping)
    upm = font['head'].unitsPerEm
    glyf = font['glyf']

    def box(target):
        glyph = glyf[target]
        glyph.recalcBounds(glyf)
        assert font['hmtx'][target][1] == glyph.xMin, f'{target}: lsb differs from xMin'
        return glyph.xMin, glyph.yMin, glyph.xMax, glyph.yMax

    for cp in BRACKETS:
        if cp not in cmap:
            continue
        target = vert.get(cmap[cp])
        assert target, f'{chr(cp)} has no vertical form'
        x0, y0, x1, y1 = box(target)
        assert x1 - x0 > y1 - y0, f'{chr(cp)} is not turned on its side'
    for cp in CORNER:
        target = vert.get(cmap[cp])
        assert target, f'{chr(cp)} has no vertical form'
        x0, y0, x1, y1 = box(target)
        assert (x0 + x1) / 2 > 0.6 * upm, f'{chr(cp)} is not on the right'
        assert (y0 + y1) / 2 > 0.45 * upm, f'{chr(cp)} is not in the upper half'
    print('ok')


if __name__ == '__main__':
    if len(sys.argv) == 4 and sys.argv[1] == 'build':
        build(sys.argv[2], sys.argv[3])
    elif len(sys.argv) == 3 and sys.argv[1] == 'check':
        check(sys.argv[2])
    else:
        sys.exit(__doc__)
