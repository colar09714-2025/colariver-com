#!/usr/bin/env python3
"""Serve the offline copy. Page folders use percent-encoded names so Windows can store characters like | and :."""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from urllib.parse import unquote, quote
import mimetypes
import os
import re

ROOT = Path(__file__).resolve().parent / 'site'
ASSETS_ROOT = ROOT / '__cursor' / 'assets'
HOST = os.environ.get('HOST', '127.0.0.1')
PORT = int(os.environ.get('PORT', '8877'))

mimetypes.add_type('text/html', '.html')
mimetypes.add_type('text/css', '.css')
mimetypes.add_type('text/javascript', '.js')
mimetypes.add_type('application/json', '.json')
mimetypes.add_type('application/json', '.map')
mimetypes.add_type('image/webp', '.webp')
mimetypes.add_type('image/avif', '.avif')
mimetypes.add_type('font/woff', '.woff')
mimetypes.add_type('font/woff2', '.woff2')
mimetypes.add_type('font/ttf', '.ttf')
mimetypes.add_type('image/svg+xml', '.svg')
mimetypes.add_type('application/xml', '.xml')


def encode_part(part: str) -> str:
    return quote(part, safe='-._~[]')


def candidate_paths(url_path: str):
    raw = url_path.split('?', 1)[0].split('#', 1)[0]
    try:
        decoded = unquote(raw)
    except Exception:
        decoded = raw
    raw_parts = [p for p in decoded.split('/') if p and p != '.']
    if any(p == '..' for p in raw_parts):
        return []
    encoded_parts = [encode_part(p) for p in raw_parts]
    original_parts = [p for p in raw.split('/') if p and p not in ('.', '..')]
    seen = []
    for parts in (encoded_parts, raw_parts, original_parts):
        key = tuple(parts)
        if key not in seen:
            seen.append(key)
    return seen


MOBILE_UA = re.compile(
    r'iPhone|iPod|Android.+Mobile|Mobile.+Android|Windows Phone|IEMobile|Opera Mini|webOS|BlackBerry',
    re.I,
)


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        '.html': 'text/html; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.map': 'application/json; charset=utf-8',
        '.xml': 'application/xml; charset=utf-8',
        '.webp': 'image/webp',
        '.avif': 'image/avif',
        '.woff': 'font/woff',
        '.woff2': 'font/woff2',
        '.ttf': 'font/ttf',
        '.svg': 'image/svg+xml',
        '.jpg%26quot': 'image/jpeg',
        '.jpeg%26quot': 'image/jpeg',
    }

    def is_mobile(self):
        return bool(MOBILE_UA.search(self.headers.get('User-Agent', '')))

    def end_headers(self):
        self.send_header('Vary', 'User-Agent')
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def wix_fallback(self, parts):
        # Mobile pages request resized Wix URLs. If that crop was not copied,
        # serve the original media file saved beside the transform folder.
        if len(parts) >= 4 and parts[0] == '_assets' and parts[1] == 'static.wixstatic.com' and parts[2] == 'media':
            uri = parts[3]
            for root in (ASSETS_ROOT, ROOT):
                candidate = root / '_assets' / 'static.wixstatic.com' / 'media' / ('_orig_' + uri)
                if root == ROOT:
                    candidate = ROOT / '_assets' / 'static.wixstatic.com' / 'media' / ('_orig_' + uri)
                if candidate.is_file():
                    return str(candidate)
        return None

    def directory_index(self, directory: Path) -> Path:
        if self.is_mobile():
            mobile = directory / 'index.mobile.html'
            if mobile.exists():
                return mobile
        return directory / 'index.html'

    def translate_path(self, path):
        for parts in candidate_paths(path):
            roots = [ROOT]
            lookup = parts
            if len(parts) >= 2 and parts[0] == '__cursor' and parts[1] == 'assets':
                roots = [ASSETS_ROOT, ROOT]
                lookup = parts[2:]
            for root in roots:
                candidate = root.joinpath(*lookup) if lookup else root
                try:
                    candidate.resolve().relative_to(root.resolve())
                except ValueError:
                    continue
                if candidate.is_dir():
                    index = self.directory_index(candidate)
                    if index.exists():
                        return str(index)
                if candidate.exists():
                    if (
                        self.is_mobile()
                        and candidate.name == 'index.html'
                        and (candidate.parent / 'index.mobile.html').exists()
                    ):
                        return str(candidate.parent / 'index.mobile.html')
                    return str(candidate)
            fallback = self.wix_fallback(parts)
            if fallback:
                return fallback
            # Bulky portfolio images live in the gitignored assets folder for publish.
            if parts and parts[0] == '_assets':
                asset_candidate = ASSETS_ROOT.joinpath(*parts)
                try:
                    asset_candidate.resolve().relative_to(ASSETS_ROOT.resolve())
                except ValueError:
                    continue
                if asset_candidate.is_dir():
                    index = asset_candidate / 'index.html'
                    if index.exists():
                        return str(index)
                if asset_candidate.exists():
                    return str(asset_candidate)
        return super().translate_path(path)

    def guess_type(self, path):
        lower = path.lower()
        if lower.endswith('.jpg%26quot') or lower.endswith('.jpeg%26quot'):
            return 'image/jpeg'
        if 'fonts-cache' in lower or '/css__q_' in lower:
            return 'text/css; charset=utf-8'
        if 'thunderbolt__q_' in lower:
            return 'application/json; charset=utf-8'
        guessed = super().guess_type(path)
        if guessed == 'application/octet-stream':
            mime, _ = mimetypes.guess_type(path)
            return mime or guessed
        return guessed

    def log_message(self, fmt, *args):
        pass


if __name__ == '__main__':
    os.chdir(ROOT)
    print(f'Serving {ROOT} at http://{HOST}:{PORT}/')
    print(f'  EN  http://127.0.0.1:{PORT}/')
    print(f'  ZH  http://127.0.0.1:{PORT}/zh/')
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
