"""Turn the letters p, k, o into outlines, so the wordmark does not need the font.

    python brand/tools/letters.py > brand/tools/letters.json

Needs fonttools and brotli. Reads the same Recursive file the site uses. x-height is 100 units, baseline at 0.
"""
import json
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

FONT = Path(__file__).resolve().parents[2] / "apps/site/public/fonts/recursive.woff2"
font = instantiateVariableFont(TTFont(FONT), {"wght": 1000, "CASL": 1, "MONO": 0})
glyphs, cmap = font.getGlyphSet(), font.getBestCmap()


def box(name):
    pen = BoundsPen(glyphs)
    glyphs[name].draw(pen)
    return pen.bounds


scale = 100 / box(cmap[ord("x")])[3]
letters = {}
for ch in "pko":
    name = cmap[ord(ch)]
    x0, y0, x1, y1 = box(name)
    pen = SVGPathPen(glyphs, ntos=lambda v: f"{v:.1f}".rstrip("0").rstrip("."))
    glyphs[name].draw(TransformPen(pen, (scale, 0, 0, -scale, -x0 * scale, 0)))  # every letter starts at x = 0
    letters[ch] = {"width": round((x1 - x0) * scale, 1), "top": round(-y1 * scale, 1), "bottom": round(-y0 * scale, 1), "d": pen.getCommands()}
print(json.dumps(letters, indent=1))
