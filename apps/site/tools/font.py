"""Cut Recursive down to what the site and the brand use.

    python tools/font.py node_modules/@fontsource-variable/recursive public/fonts

Keeps three axes (weight, casual, mono), drops slant and cursive. Letters outside Western Europe go to a
second, tiny file that browsers fetch only when a page needs them.
Needs: fonttools, brotli. The licence (SIL OFL 1.1) travels with the files.
"""
import shutil
import sys
from pathlib import Path

from fontTools.subset import Options, Subsetter, parse_unicodes
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

FILES = {
    "recursive.woff2": ("recursive-latin-full-normal.woff2", "20-7E,A0-FF,152-153,2013-2014,2018-201A,201C-201E,2022,2026,2039-203A,20AC,2212"),
    "recursive-ext.woff2": ("recursive-latin-ext-full-normal.woff2", "100-17F"),
}


def cut(source: Path, target: Path, letters: str) -> None:
    font = TTFont(source)
    options = Options()
    options.layout_features = ["kern", "mark", "mkmk", "ccmp", "locl", "liga"]
    options.notdef_outline = True
    subsetter = Subsetter(options)
    subsetter.populate(unicodes=parse_unicodes(letters))
    subsetter.subset(font)
    font = instantiateVariableFont(font, {"slnt": 0, "CRSV": 0.5})
    font.flavor = "woff2"
    font.save(target)
    print(target.name, f"{target.stat().st_size / 1024:.0f} KB", len(font.getBestCmap()), "characters")


package, out = map(Path, sys.argv[1:3])
out.mkdir(parents=True, exist_ok=True)
for name, (source, letters) in FILES.items():
    cut(package / "files" / source, out / name, letters)
shutil.copyfile(package / "LICENSE", out / "OFL.txt")
