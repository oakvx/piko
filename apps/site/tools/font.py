"""Cut Besley down to what the site and the brand use.

    python tools/font.py node_modules/@fontsource-variable/besley public/fonts

Keeps the weight axis, upright and italic. Letters outside Western Europe go to two more, small files that
browsers fetch only when a page needs them.
Needs: fonttools, brotli. The licence (SIL OFL 1.1) travels with the files.
"""
import shutil
import sys
from pathlib import Path

from fontTools.subset import Options, Subsetter, parse_unicodes
from fontTools.ttLib import TTFont

WEST = "20-7E,A0-FF,152-153,2013-2014,2018-201A,201C-201E,2022,2026,2039-203A,20AC,2212"
FILES = {
    "besley.woff2": ("besley-latin-wght-normal.woff2", WEST),
    "besley-italic.woff2": ("besley-latin-wght-italic.woff2", WEST),
    "besley-ext.woff2": ("besley-latin-ext-wght-normal.woff2", "100-17F"),
    "besley-italic-ext.woff2": ("besley-latin-ext-wght-italic.woff2", "100-17F"),
}


def cut(source: Path, target: Path, letters: str) -> None:
    font = TTFont(source, recalcTimestamp=False)  # same input, same file
    options = Options()
    options.layout_features = ["kern", "mark", "mkmk", "ccmp", "locl", "liga"]
    options.notdef_outline = True
    subsetter = Subsetter(options)
    subsetter.populate(unicodes=parse_unicodes(letters))
    subsetter.subset(font)
    font.flavor = "woff2"
    font.save(target)
    print(target.name, f"{target.stat().st_size / 1024:.0f} KB", len(font.getBestCmap()), "characters")


package, out = map(Path, sys.argv[1:3])
out.mkdir(parents=True, exist_ok=True)
for name, (source, letters) in FILES.items():
    cut(package / "files" / source, out / name, letters)
shutil.copyfile(package / "LICENSE", out / "OFL.txt")
