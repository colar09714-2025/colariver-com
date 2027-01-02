#!/usr/bin/env node
/**
 * Static server for the offline colariver.com copy.
 * Page folders are stored with percent-encoded names so characters like |, :, and
 * Chinese slugs survive on every filesystem. Request paths are decoded, then
 * re-encoded the same way before lookup.
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

function detectRoot() {
  const starts = [__dirname, process.cwd()];
  const seen = new Set();
  for (const start of starts) {
    let dir = path.resolve(start);
    for (let i = 0; i < 5; i++) {
      if (!seen.has(dir)) {
        seen.add(dir);
        if (
          fs.existsSync(path.join(dir, 'index.html')) &&
          fs.existsSync(path.join(dir, 'zh', 'index.html'))
        ) {
          return dir;
        }
        const nested = path.join(dir, 'site');
        if (
          fs.existsSync(path.join(nested, 'index.html')) &&
          fs.existsSync(path.join(nested, 'zh', 'index.html'))
        ) {
          return nested;
        }
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return path.resolve(__dirname);
}

const ROOT = detectRoot();
const ASSETS_ROOT = path.join(ROOT, '__cursor', 'assets');
const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT || 8877);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.eot': 'application/vnd.ms-fontobject',
  '.otf': 'font/otf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wasm': 'application/wasm',
};

function encodePart(part) {
  // Match the on-disk names produced by urllib.parse.quote(..., safe='-._~[]').
  return encodeURIComponent(part)
    .replace(/[!'()*]/g, (ch) => '%' + ch.charCodeAt(0).toString(16).toUpperCase())
    .replace(/%2D/gi, '-')
    .replace(/%5F/gi, '_')
    .replace(/%2E/gi, '.')
    .replace(/%7E/gi, '~')
    .replace(/%5B/gi, '[')
    .replace(/%5D/gi, ']');
}

function safeJoin(root, parts) {
  const resolved = path.resolve(root, ...parts);
  const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep;
  if (resolved !== root && !resolved.startsWith(rootWithSep)) {
    return null;
  }
  return resolved;
}

function decodePathname(pathname) {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
}

function candidatePaths(urlPath) {
  const decoded = decodePathname(urlPath.split('?')[0].split('#')[0]);
  const rawParts = decoded.split('/').filter((p) => p && p !== '.');
  if (rawParts.some((p) => p === '..')) {
    return [];
  }

  const encodedParts = rawParts.map((part) => encodePart(part));
  const mixed = [];

  const pushUnique = (parts) => {
    const key = parts.join('/');
    if (!mixed.includes(key)) mixed.push(key);
  };

  pushUnique(encodedParts);
  pushUnique(rawParts);

  // Also try the raw request segments, which may already be percent-encoded
  // on disk (for example charcater-art-%7C-gurgle).
  const original = urlPath.split('?')[0].split('#')[0];
  const originalParts = original.split('/').filter((p) => p && p !== '.' && p !== '..');
  pushUnique(originalParts);

  return mixed.map((joined) => joined.split('/').filter(Boolean));
}

function mimeFor(filePath) {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.jpg%26quot') || lower.endsWith('.jpeg%26quot')) {
    return 'image/jpeg';
  }
  const ext = path.extname(filePath).toLowerCase();
  if (MIME[ext]) return MIME[ext];
  if (lower.includes('fonts-cache') || lower.includes('/css__q_')) {
    return 'text/css; charset=utf-8';
  }
  if (lower.includes('thunderbolt__q_') || lower.includes('/pages/pages/')) {
    return 'application/json; charset=utf-8';
  }
  return 'application/octet-stream';
}

function isMediaPath(filePath) {
  return /\.(jpe?g|png|gif|webp|avif|ico|svg|woff2?|ttf|eot|otf|mp4|webm|mp3)(%26quot)?$/i.test(
    filePath
  );
}

function isMobileUA(ua) {
  return /iPhone|iPod|Android.+Mobile|Mobile.+Android|Windows Phone|IEMobile|Opera Mini|webOS|BlackBerry/i.test(
    ua || ''
  );
}

function directoryIndex(candidate, mobile) {
  if (mobile) {
    const mobileIndex = path.join(candidate, 'index.mobile.html');
    if (fs.existsSync(mobileIndex) && fs.statSync(mobileIndex).isFile()) {
      return mobileIndex;
    }
  }
  const index = path.join(candidate, 'index.html');
  if (fs.existsSync(index) && fs.statSync(index).isFile()) {
    return index;
  }
  return null;
}

function wixFallback(urlPath) {
  const decoded = decodePathname(urlPath.split('?')[0]);
  const parts = decoded.split('/').filter(Boolean);
  if (
    parts.length >= 4 &&
    parts[0] === '_assets' &&
    parts[1] === 'static.wixstatic.com' &&
    parts[2] === 'media'
  ) {
    const uri = parts[3];
    const names = ['_orig_' + uri, '_orig_' + encodePart(uri)];
    for (const name of names) {
      for (const root of [ROOT, ASSETS_ROOT]) {
        const candidate = path.join(root, '_assets', 'static.wixstatic.com', 'media', name);
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return { file: candidate, stat: fs.statSync(candidate), directory: null };
        }
      }
    }
  }
  return null;
}

function resolveFile(urlPath, mobile) {
  for (const parts of candidatePaths(urlPath)) {
    const roots = [ROOT];
    if (parts[0] === '__cursor' && parts[1] === 'assets') {
      roots.unshift(ASSETS_ROOT);
    } else if (parts[0] === '_assets') {
      roots.push(ASSETS_ROOT);
    }
    for (const root of roots) {
      const lookupParts =
        root === ASSETS_ROOT && parts[0] === '__cursor' && parts[1] === 'assets'
          ? parts.slice(2)
          : parts;
      const candidate = lookupParts.length ? safeJoin(root, lookupParts) : root;
      if (!candidate) continue;
      try {
        const stat = fs.statSync(candidate);
        if (stat.isDirectory()) {
          const index = directoryIndex(candidate, mobile);
          if (index) {
            return { file: index, stat: fs.statSync(index), directory: candidate };
          }
        } else if (stat.isFile()) {
          if (
            mobile &&
            path.basename(candidate) === 'index.html' &&
            fs.existsSync(path.join(path.dirname(candidate), 'index.mobile.html'))
          ) {
            const mobileIndex = path.join(path.dirname(candidate), 'index.mobile.html');
            return { file: mobileIndex, stat: fs.statSync(mobileIndex), directory: null };
          }
          return { file: candidate, stat, directory: null };
        }
      } catch {
        // try next candidate
      }
    }
  }
  return wixFallback(urlPath);
}

function send(res, status, headers, body) {
  res.writeHead(status, headers);
  res.end(body);
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    send(res, 405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' }, 'Method Not Allowed');
    return;
  }

  let url;
  try {
    url = new URL(req.url, 'http://127.0.0.1');
  } catch {
    send(res, 400, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Bad Request');
    return;
  }

  if (url.pathname === '/healthz' || url.pathname === '/healthz/') {
    const list = (dir) => {
      try {
        return fs.readdirSync(dir).slice(0, 40);
      } catch (err) {
        return [String(err && err.message ? err.message : err)];
      }
    };
    const payload = JSON.stringify({
      root: ROOT,
      index: fs.existsSync(path.join(ROOT, 'index.html')),
      zh: fs.existsSync(path.join(ROOT, 'zh', 'index.html')),
      server: fs.existsSync(path.join(ROOT, 'server.js')),
      pkg: fs.existsSync(path.join(ROOT, 'package.json')),
      cwd: process.cwd(),
      dirname: __dirname,
      rootEntries: list(ROOT),
      cwdEntries: list(process.cwd()),
      dirnameEntries: list(__dirname),
    });
    send(res, 200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' }, payload);
    return;
  }

  const mobile = isMobileUA(req.headers['user-agent']);
  const resolved = resolveFile(url.pathname, mobile);
  if (!resolved) {
    // Published deploys keep bulky media in app storage at /__cursor/assets/.
    if (url.pathname.startsWith('/_assets/')) {
      const location = '/__cursor/assets' + url.pathname + (url.search || '');
      send(res, 302, { Location: location }, '');
      return;
    }
    send(res, 404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Not Found');
    return;
  }

  if (resolved.directory && !url.pathname.endsWith('/')) {
    const location = url.pathname + '/' + (url.search || '');
    send(res, 301, { Location: location }, '');
    return;
  }

  const type = mimeFor(resolved.file);
  const headers = {
    'Content-Type': type,
    'Content-Length': resolved.stat.size,
    'Cache-Control': isMediaPath(resolved.file) ? 'public, max-age=86400' : 'no-cache',
    Vary: 'User-Agent',
  };

  if (req.method === 'HEAD') {
    res.writeHead(200, headers);
    res.end();
    return;
  }

  res.writeHead(200, headers);
  fs.createReadStream(resolved.file).pipe(res);
});

server.listen(PORT, HOST, () => {
  console.log(`Serving ${ROOT} at http://127.0.0.1:${PORT}/`);
  console.log(`cwd=${process.cwd()} dirname=${__dirname} index=${fs.existsSync(path.join(ROOT, 'index.html'))}`);
});
