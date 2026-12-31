#!/usr/bin/env python3
"""Serve the offline copy. Page folders use percent-encoded names so Windows can store characters like | and :."""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from urllib.parse import unquote, quote
import os

ROOT = Path(__file__).resolve().parent / 'site'

class Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        path = path.split('?', 1)[0].split('#', 1)[0]
        decoded = unquote(path)
        parts = [p for p in decoded.split('/') if p and p not in ('.', '..')]
        encoded = [quote(p, safe='-._~[]') for p in parts]
        candidate = ROOT.joinpath(*encoded) if encoded else ROOT
        if candidate.is_dir():
            index = candidate / 'index.html'
            if index.exists():
                return str(index)
        if candidate.exists():
            return str(candidate)
        # fallback to default decoding
        return super().translate_path(path)

    def log_message(self, fmt, *args):
        pass

if __name__ == '__main__':
    os.chdir(ROOT)
    port = 8877
    print(f'Serving {ROOT} at http://127.0.0.1:{port}/zh/')
    ThreadingHTTPServer(('127.0.0.1', port), Handler).serve_forever()
