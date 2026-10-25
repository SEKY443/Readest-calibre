#!/usr/bin/env python3
"""Give the bundled Huiwen Mincho font proper vertical punctuation.

The font draws ， 。 、 centered (Taiwan style), has no `vert` rules, lacks most of
Unicode's vertical presentation forms (U+FE10..FE19, FE30..FE48) and draws the
ones it has (FE17/18, FE35..FE46) as blank or tiny fragments. In vertical text
that showed mid-cell marks and vanishing brackets.

This builds the missing forms from the font's own horizontal glyphs, puts them at
their Unicode code points, and adds a GSUB `vert` / `vrt2` feature that swaps the
horizontal characters for them. Horizontal text is untouched: `vert` only applies
in vertical writing mode. Placement follows mainland vertical typesetting:

  * ， 、 。 ： ； ！ ？ sit right of center, below the previous character,
  * dashes, ellipsis, wave dashes, hyphens and the single angle brackets are centered,
  * brackets are turned 90 degrees clockwise,
  * curly double quotes show as 『』, single quotes as 「」,
  * every vertical form is one em wide, so shrinking a mark never shrinks its cell,
  * the middle dot · (U+00B7) and ‧ (U+2027) are full-width with the dot centered in
    the cell. This also changes horizontal text, where · is otherwise a narrow
    Latin-style dot, and it must: a lone · in vertical text is turned sideways, so
    no vert rule can reach it.

Usage (needs `fonttools` and `brotli`):
  vertical-punctuation.py build SOURCE.ttf OUT.woff2
  vertical-punctuation.py check FONT.(woff2|ttf)
"""

import copy
import math
import sys

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.basePen import decomposeQuadraticSegment
from fontTools.pens.recordingPen import RecordingPen
from fontTools.pens.reverseContourPen import ReverseContourPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables import otTables

# Placement kinds.
CORNER = 'corner'  # small, upper-right of the cell
RIGHT = 'right'  # right of center, high in the cell
TURN = 'turn'  # turned 90 degrees clockwise about the cell center
TURN_CENTER = 'turn-center'  # turned, then centered in the cell

# (vertical form, horizontal character, placement)
FORMS = [
    (0xFE10, 0xFF0C, CORNER),  # ︐ ，
    (0xFE11, 0x3001, CORNER),  # ︑ 、
    (0xFE12, 0x3002, CORNER),  # ︒ 。
    (0xFE13, 0xFF1A, RIGHT),  # ︓ ：
    (0xFE14, 0xFF1B, RIGHT),  # ︔ ；
    (0xFE15, 0xFF01, RIGHT),  # ︕ ！
    (0xFE16, 0xFF1F, RIGHT),  # ︖ ？
    (0xFE17, 0x3016, TURN),  # ︗ 〖
    (0xFE18, 0x3017, TURN),  # ︘ 〗
    (0xFE19, 0x2026, TURN_CENTER),  # ︙ …
    (0xFE30, 0x2025, TURN_CENTER),  # ︰ ‥
    (0xFE31, 0x2014, TURN_CENTER),  # ︱ —
    (0xFE32, 0x2013, TURN_CENTER),  # ︲ –
    (0xFE33, 0xFF3F, TURN_CENTER),  # ︳ ＿
    (0xFE35, 0xFF08, TURN),  # ︵ （
    (0xFE36, 0xFF09, TURN),  # ︶ ）
    (0xFE37, 0xFF5B, TURN),  # ︷ ｛
    (0xFE38, 0xFF5D, TURN),  # ︸ ｝
    (0xFE39, 0x3014, TURN),  # ︹ 〔
    (0xFE3A, 0x3015, TURN),  # ︺ 〕
    (0xFE3B, 0x3010, TURN),  # ︻ 【
    (0xFE3C, 0x3011, TURN),  # ︼ 】
    (0xFE3D, 0x300A, TURN),  # ︽ 《
    (0xFE3E, 0x300B, TURN),  # ︾ 》
    (0xFE3F, 0x3008, TURN_CENTER),  # ︿ 〈 (drawn off-center, so center it)
    (0xFE40, 0x3009, TURN_CENTER),  # ﹀ 〉
    (0xFE41, 0x300C, TURN),  # ﹁ 「
    (0xFE42, 0x300D, TURN),  # ﹂ 」
    (0xFE43, 0x300E, TURN),  # ﹃ 『
    (0xFE44, 0x300F, TURN),  # ﹄ 』
    (0xFE47, 0xFF3B, TURN),  # ﹇ ［
    (0xFE48, 0xFF3D, TURN),  # ﹈ ］
    # No Unicode vertical form exists for these; the vertical glyph is `<name>.vert`.
    (None, 0x301C, TURN_CENTER),  # 〜
    (None, 0xFF5E, TURN_CENTER),  # ～
    (None, 0xFF0D, TURN_CENTER),  # －
    (None, 0x2010, TURN_CENTER),  # ‐
    (None, 0x2016, TURN_CENTER),  # ‖
    (None, 0x3018, TURN),  # 〘
    (None, 0x3019, TURN),  # 〙
    (None, 0xFF5F, TURN),  # ｟
    (None, 0xFF60, TURN),  # ｠
    (None, 0xFF61, CORNER),  # ｡
    (None, 0xFF64, CORNER),  # ､
]
# Horizontal character -> vertical form of another character that looks the same.
ALIASES = {0x2015: 0xFE31, 0x22EF: 0xFE19}  # ― as ︱, ⋯ as ︙
# Curly quote -> vertical form it is shown as (Chinese vertical books use 『』 for
# double quotes and 「」 for single quotes).
QUOTES = {0x201C: 0xFE43, 0x201D: 0xFE44, 0x2018: 0xFE41, 0x2019: 0xFE42}
# The glyph the font draws each curly quote with in horizontal text (it differs from
# the vertical form: “ looks like 「 but is shown as 『 in vertical text).
QUOTE_LOOKS = {0x201C: 0x300C, 0x201D: 0x300D, 0x2018: 0x300E, 0x2019: 0x300F}

SCALE, CORNER_X, CORNER_Y = 0.8, 0.72, 0.76  # em from the left, share of the cell height
RIGHT_SCALE, RIGHT_X, RIGHT_Y = 0.85, 0.66, 0.64
FEATURES = ('vert', 'vrt2')
# White brackets. The font's own 〖〗〘〙｟｠ are clean geometric shapes from another
# font; these are redrawn from its hand-drawn brackets instead.
# 〖〗: the solid 【】 with a hole whose wall is as thick as the font's other bracket
# strokes, all the way round.
WALL = 0.06  # em
HOLLOW = {0x3016: 0x3010, 0x3017: 0x3011}  # white bracket -> the solid one it is cut from
# 〘〙｟｠: two copies of 〔〕（）. (source, offsets of the two copies in em)
GAP = 0.08  # em, distance between the two strokes
DOUBLE = {
    0x3018: (0x3014, (-GAP, 0)),
    0x3019: (0x3015, (0, GAP)),
    0xFF5F: (0xFF08, (-GAP / 2, GAP / 2)),
    0xFF60: (0xFF09, (-GAP / 2, GAP / 2)),
}
# Paired marks hug the text they enclose: in vertical text an opening mark sits at the
# bottom of its cell and a closing mark at the top.
OPEN = {0xFF08, 0xFF5B, 0x3014, 0x3010, 0x300A, 0x3008, 0x300C, 0x300E, 0x3016, 0x3018, 0xFF5F, 0xFF3B}
CLOSE = {0xFF09, 0xFF5D, 0x3015, 0x3011, 0x300B, 0x3009, 0x300D, 0x300F, 0x3017, 0x3019, 0xFF60, 0xFF3D}
EDGE = 0.06  # em left between a paired mark's ink and the edge of its cell
# 《》 are two 〈〉 stacked in vertical text, the second one mirrored left to right so the
# two hand-drawn marks are not identical: vertical form -> (character, its single mark).
STACKED = {0xFE3D: (0x300A, 0x3008), 0xFE3E: (0x300B, 0x3009)}
PAIR_STEP = 0.24  # em between the centers of the two stacked marks (they nest)
# Middle dots made full-width and centered; the outline is the font's own U+30FB.
DOTS = [0x00B7, 0x2027]
DOT_SOURCE = 0x30FB


def cell(font):
    """(bottom, height) of the vertical cell, in font units."""
    return font['hhea'].descent, font['hhea'].ascent - font['hhea'].descent


def ink(font, name):
    glyph_set = font.getGlyphSet()
    bounds = BoundsPen(glyph_set)
    glyph_set[name].draw(bounds)
    return bounds.bounds


def turn(font):
    """Matrix turning 90 degrees clockwise about the middle of the vertical cell."""
    bottom, height = cell(font)
    cx = font['head'].unitsPerEm / 2
    cy = bottom + height / 2
    return (0, -1, 1, 0, cx - cy, cx + cy)


def apply(matrix, box):
    """Bounding box of `box` after `matrix`."""
    a, b, c, d, e, f = matrix
    x0, y0, x1, y1 = box
    pts = [(a * x + c * y + e, b * x + d * y + f) for x in (x0, x1) for y in (y0, y1)]
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return min(xs), min(ys), max(xs), max(ys)


def shift_to(matrix, box, cx, cy):
    """`matrix` followed by the move that puts the transformed box center at (cx, cy)."""
    x0, y0, x1, y1 = apply(matrix, box)
    a, b, c, d, e, f = matrix
    return (a, b, c, d, e + cx - (x0 + x1) / 2, f + cy - (y0 + y1) / 2)


def side_of(horizontal):
    return 'open' if horizontal in OPEN else 'close' if horizontal in CLOSE else None


def placement(font, source, kind, side=None, copies=1):
    """Matrices (one per copy) that draw `source` as its vertical form."""
    upm = font['head'].unitsPerEm
    bottom, height = cell(font)
    box = ink(font, source)
    if kind in (CORNER, RIGHT):
        scale, cx, cy = (SCALE, CORNER_X, CORNER_Y) if kind == CORNER else (RIGHT_SCALE, RIGHT_X, RIGHT_Y)
        return [shift_to((scale, 0, 0, scale, 0, 0), box, cx * upm, bottom + cy * height)]
    base = turn(font)
    if kind == TURN and side is None:
        return [base]
    x0, y0, x1, y1 = apply(base, box)
    offsets = [(i - (copies - 1) / 2) * PAIR_STEP * upm for i in range(copies)]
    top_y, bottom_y = y1 + max(offsets), y0 + min(offsets)
    dx = upm / 2 - (x0 + x1) / 2 if kind == TURN_CENTER else 0
    if side == 'open':
        dy = bottom + EDGE * upm - bottom_y
    elif side == 'close':
        dy = bottom + height - EDGE * upm - top_y
    else:
        dy = bottom + height / 2 - (top_y + bottom_y) / 2
    a, b, c, d, e, f = base
    return [(a, b, c, d, e + dx, f + dy + off) for off in offsets]


def put_glyph(font, name, source, matrices, mirror_last=False):
    """Draw `source` once per matrix as glyph `name`; keeps lsb equal to xMin.

    With `mirror_last` the last copy is mirrored left to right about the cell center.
    """
    upm = font['head'].unitsPerEm
    glyph_set = font.getGlyphSet()
    pen = TTGlyphPen(glyph_set)
    for i, (a, b, c, d, e, f) in enumerate(matrices):
        if mirror_last and i == len(matrices) - 1:
            glyph_set[source].draw(TransformPen(ReverseContourPen(pen), (-a, b, -c, d, upm - e, f)))
        else:
            glyph_set[source].draw(TransformPen(pen, (a, b, c, d, e, f)))
    glyph = pen.glyph()
    font['glyf'][name] = glyph
    glyph.recalcBounds(font['glyf'])
    # Browsers center an upright glyph in a vertical column by its advance, so the
    # advance must be the full em the outline was placed in (〈〉 are half-width).
    font['hmtx'][name] = (upm, glyph.xMin)


def set_cmap(font, cp, name):
    for table in font['cmap'].tables:
        if table.isUnicode() and (cp <= 0xFFFF or table.format >= 12):
            table.cmap[cp] = name


def outline(font, name, steps=6):
    """Contours of glyph `name` as lists of (x, y) points, curves flattened."""
    pen = RecordingPen()
    font.getGlyphSet()[name].draw(pen)
    contours, current = [], []
    for op, args in pen.value:
        if op == 'moveTo':
            current = [args[0]]
        elif op == 'lineTo':
            current.append(args[0])
        elif op == 'qCurveTo':
            start = current[-1]
            for control, end in decomposeQuadraticSegment(args):
                for k in range(1, steps + 1):
                    t = k / steps
                    current.append(
                        tuple(
                            (1 - t) ** 2 * a + 2 * (1 - t) * t * c + t**2 * e
                            for a, c, e in zip(start, control, end)
                        )
                    )
                start = end
        elif op in ('closePath', 'endPath'):
            contours.append(current[:-1] if current[-1] == current[0] else current)
            current = []
    return contours


def inset(points, distance):
    """`points` moved `distance` toward the inside of the closed polygon."""
    n = len(points)
    area = sum(
        points[i][0] * points[(i + 1) % n][1] - points[(i + 1) % n][0] * points[i][1]
        for i in range(n)
    )
    side = 1 if area > 0 else -1  # inward is left of the walking direction when counter-clockwise
    moved = []
    for i in range(n):
        normals = []
        for a, b in ((points[i - 1], points[i]), (points[i], points[(i + 1) % n])):
            dx, dy = b[0] - a[0], b[1] - a[1]
            length = math.hypot(dx, dy) or 1
            normals.append((-dy / length * side, dx / length * side))
        nx, ny = normals[0][0] + normals[1][0], normals[0][1] + normals[1][1]
        length = math.hypot(nx, ny) or 1
        # Longer step on corners keeps the wall the same thickness there.
        scale = distance / max(length / 2, 0.5)
        moved.append((points[i][0] + nx / length * scale, points[i][1] + ny / length * scale))
    return moved


def hollow_glyph(font, name, source):
    """Glyph `name`: the outline of `source` with a hole of even wall thickness."""
    wall = WALL * font['head'].unitsPerEm
    glyph_set = font.getGlyphSet()
    pen = TTGlyphPen(glyph_set)
    glyph_set[source].draw(pen)
    for contour in outline(font, source):
        hole = inset(contour, wall)[::-1]  # opposite direction cuts the hole
        pen.moveTo(hole[0])
        for point in hole[1:]:
            pen.lineTo(point)
        pen.closePath()
    store(font, name, pen.glyph(), font['hmtx'][source][0])


def double_glyph(font, name, source, offsets):
    """Glyph `name`: copies of `source` moved sideways by `offsets` em."""
    upm = font['head'].unitsPerEm
    glyph_set = font.getGlyphSet()
    pen = TTGlyphPen(glyph_set)
    for dx in offsets:
        glyph_set[source].draw(TransformPen(pen, (1, 0, 0, 1, dx * upm, 0)))
    glyph = pen.glyph()
    glyph.recalcBounds(font['glyf'])
    store(font, name, glyph, max(font['hmtx'][source][0], int(glyph.xMax + 0.03 * upm)))


def store(font, name, glyph, advance):
    font['glyf'][name] = glyph
    glyph.recalcBounds(font['glyf'])
    font['hmtx'][name] = (advance, glyph.xMin)


def need(cmap, cp):
    """The glyph name of `cp`, or a clear error when the source font does not have it."""
    if cp not in cmap:
        sys.exit(f'The source font has no glyph for U+{cp:04X} ({chr(cp)}), which this tool builds from.')
    return cmap[cp]


def build(source, out):
    font = TTFont(source)
    cmap = dict(font.getBestCmap())
    mapping = {}

    for cp, src in HOLLOW.items():
        hollow_glyph(font, need(cmap, cp), need(cmap, src))
    for cp, (src, offsets) in DOUBLE.items():
        double_glyph(font, need(cmap, cp), need(cmap, src), offsets)

    # ⋯ is missing: make it from … , raised to the middle of the line.
    bottom, height = cell(font)
    ellipsis = need(cmap, 0x2026)
    put_glyph(
        font,
        'uni22EF',
        ellipsis,
        [
            shift_to(
                (1, 0, 0, 1, 0, 0), ink(font, ellipsis), font['head'].unitsPerEm / 2, bottom + height / 2
            )
        ],
    )
    set_cmap(font, 0x22EF, 'uni22EF')
    cmap[0x22EF] = 'uni22EF'

    for target, horizontal, kind in FORMS:
        if horizontal not in cmap:
            continue
        name = f'uni{target:04X}' if target else f'{cmap[horizontal]}.vert'
        put_glyph(
            font,
            name,
            cmap[horizontal],
            placement(font, cmap[horizontal], kind, side_of(horizontal)),
        )
        if target:
            set_cmap(font, target, name)
        mapping[cmap[horizontal]] = name
    for horizontal, target in ALIASES.items():
        if horizontal in cmap:
            mapping[cmap[horizontal]] = f'uni{target:04X}'
    for target, (horizontal, single) in STACKED.items():
        put_glyph(
            font,
            f'uni{target:04X}',
            cmap[single],
            placement(font, cmap[single], TURN_CENTER, side_of(horizontal), copies=2),
            mirror_last=True,
        )

    # The font draws “ ” ‘ ’ with the glyphs of 「 」 『 』. Give the quotes glyphs of
    # their own (horizontal text keeps looking the same), then show them as vertical
    # 『 』 「 」.
    for quote, target in QUOTES.items():
        name = f'uni{target:04X}'
        if quote not in cmap or name not in font['glyf'].keys():
            continue
        own = f'quote{quote:04X}'
        font['glyf'][own] = copy.deepcopy(font['glyf'][cmap[quote]])
        font['hmtx'][own] = font['hmtx'][cmap[quote]]
        set_cmap(font, quote, own)
        mapping[own] = name

    # Full-width middle dots, centered in the cell.
    bottom, height = cell(font)
    dot = need(cmap, DOT_SOURCE)
    for cp in DOTS:
        name = cmap.get(cp, f'uni{cp:04X}')
        matrix = shift_to(
            (1, 0, 0, 1, 0, 0), ink(font, dot), font['head'].unitsPerEm / 2, bottom + height / 2
        )
        put_glyph(font, name, dot, [matrix])
        set_cmap(font, cp, name)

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
    upm = font['head'].unitsPerEm
    bottom, height = cell(font)
    cell_mid = bottom + height / 2
    cmap = font.getBestCmap()
    glyf = font['glyf']
    gsub = font['GSUB'].table

    index = {i for i, r in enumerate(gsub.FeatureList.FeatureRecord) if r.FeatureTag == 'vert'}
    assert index, 'no vert feature'
    # Every script that can carry Chinese text must switch the feature on.
    for script in gsub.ScriptList.ScriptRecord:
        if script.ScriptTag in ('hani', 'DFLT', 'kana', 'latn'):
            default = script.Script.DefaultLangSys
            assert default and index & set(default.FeatureIndex), f'{script.ScriptTag}: vert off'
    vert = {}
    for i in index:
        for li in gsub.FeatureList.FeatureRecord[i].Feature.LookupListIndex:
            for sub in gsub.LookupList.Lookup[li].SubTable:
                vert.update(sub.mapping)

    def box(name):
        glyph = glyf[name]
        glyph.recalcBounds(glyf)
        assert glyph.numberOfContours != 0, f'{name} is empty'
        assert font['hmtx'][name][1] == glyph.xMin, f'{name}: lsb differs from xMin'
        assert font['hmtx'][name][0] == upm, f'{name}: advance is not one em'
        return glyph.xMin, glyph.yMin, glyph.xMax, glyph.yMax

    for target, horizontal, kind in FORMS:
        if target:
            assert target in cmap, f'U+{target:04X} is missing'
        assert horizontal in cmap, f'U+{horizontal:04X} is missing'
        name = cmap[target] if target else vert.get(cmap[horizontal])
        assert name, f'U+{horizontal:04X} has no vertical form'
        x0, y0, x1, y1 = box(name)
        assert vert.get(cmap[horizontal]) == name, f'U+{horizontal:04X} is not mapped to {name}'
        label = f'U+{target or horizontal:04X}'
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        if kind == CORNER:
            assert cx > 0.6 * upm and cy > cell_mid + 0.1 * height, f'{label}: not upper-right'
        elif kind == RIGHT:
            assert cx > 0.58 * upm and cy > cell_mid, f'{label}: not right of center'
        elif kind == TURN_CENTER:
            assert abs(cx - upm / 2) < 0.03 * upm, f'{label}: not centered across'
            if side_of(horizontal) is None:
                assert abs(cy - cell_mid) < 0.03 * upm, f'{label}: not centered along'
        else:
            # Parentheses are tall arcs even after turning; everything else is wider than tall.
            assert x1 - x0 > y1 - y0 or horizontal in (0xFF08, 0xFF09, 0xFF5F, 0xFF60), (
                f'{label}: not turned'
            )
    for target, horizontal, kind in FORMS:
        side = side_of(horizontal)
        if side:
            cy = (box(cmap[target] if target else vert[cmap[horizontal]])[1] + box(
                cmap[target] if target else vert[cmap[horizontal]]
            )[3]) / 2
            assert (cy < cell_mid) == (side == 'open'), (
                f'U+{horizontal:04X}: {side}ing mark is on the wrong end of its cell'
            )
    for horizontal, target in ALIASES.items():
        assert horizontal in cmap, f'U+{horizontal:04X} is missing'
        assert vert.get(cmap[horizontal]) == cmap[target], (
            f'U+{horizontal:04X} is not shown as U+{target:04X}'
        )
    for quote, target in QUOTES.items():
        assert vert.get(cmap[quote]) == cmap[target], (
            f'U+{quote:04X} is not shown as U+{target:04X}'
        )
        look = QUOTE_LOOKS[quote]
        assert cmap[quote] != cmap[look], f'U+{quote:04X} still shares the glyph of U+{look:04X}'
        # Horizontal text keeps the old look.
        assert glyf[cmap[quote]].coordinates == glyf[cmap[look]].coordinates
    for cp in [*HOLLOW, *DOUBLE]:
        glyph = glyf[cmap[cp]]
        assert glyph.numberOfContours >= 2, f'U+{cp:04X}: white bracket has one line only'
        assert font['hmtx'][cmap[cp]][1] == glyph.xMin, f'U+{cp:04X}: lsb differs from xMin'
        assert glyph.xMin >= 0 and glyph.xMax <= font['hmtx'][cmap[cp]][0], (
            f'U+{cp:04X}: white bracket sticks out of its advance'
        )
    for target, (horizontal, single) in STACKED.items():
        stacked, one = glyf[cmap[target]], glyf[vert[cmap[single]]]
        assert stacked.numberOfContours == 2 * one.numberOfContours, (
            f'U+{horizontal:04X} is not two U+{single:04X}'
        )
    for cp in DOTS:
        name = cmap[cp]
        x0, y0, x1, y1 = box(name)
        assert abs((x0 + x1) / 2 - upm / 2) < 0.02 * upm, f'U+{cp:04X}: dot is not centered across'
        assert abs((y0 + y1) / 2 - cell_mid) < 0.02 * upm, f'U+{cp:04X}: dot is not centered along'
    print('ok')


if __name__ == '__main__':
    if len(sys.argv) == 4 and sys.argv[1] == 'build':
        build(sys.argv[2], sys.argv[3])
    elif len(sys.argv) == 3 and sys.argv[1] == 'check':
        check(sys.argv[2])
    else:
        sys.exit(__doc__)
