#!/usr/bin/env python3
"""Copy bulky portfolio media into the gitignored Grok Build assets folder."""
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parent
SRC = ROOT / 'site' / '_assets' / 'static.wixstatic.com'
DST = ROOT / 'site' / '__cursor' / 'assets' / '_assets' / 'static.wixstatic.com'

def main():
    if not SRC.exists():
        if DST.exists():
            print(f'Using existing assets at {DST}')
            return
        raise SystemExit(f'Missing source media: {SRC}')
    DST.parent.mkdir(parents=True, exist_ok=True)
    if DST.exists():
        shutil.rmtree(DST)
    shutil.copytree(SRC, DST)
    print(f'Copied {SRC} -> {DST}')

if __name__ == '__main__':
    main()
