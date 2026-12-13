'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

const CONTENT_SECURITY_POLICY = [
  "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' https: data:", "font-src 'self'", "connect-src 'none'",
  "object-src 'none'", "frame-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ');
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
};

function containedFile(directory, relativePath) {
  const target = path.resolve(directory, relativePath);
  const relative = path.relative(directory, target);
  return relative !== '' && !relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative)
    ? target : null;
}

function createLocalContentHandler(distDirectory) {
  return async (request) => {
    try {
      const url = new URL(request.url);
      if (request.method !== 'GET' || url.protocol !== 'tftgg:' || url.hostname !== 'app'
          || url.port || url.username || url.password) return new Response(null, { status: 403 });
      const pathname = decodeURIComponent(url.pathname);
      if (/[\\\u0000]/u.test(pathname)) return new Response(null, { status: 403 });
      const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const filename = containedFile(distDirectory, relative);
      const contentType = MIME_TYPES[path.extname(relative).toLowerCase()];
      if (!filename || !contentType) return new Response(null, { status: 404 });
      const [rootReal, fileReal] = await Promise.all([fs.realpath(distDirectory), fs.realpath(filename)]);
      if (!containedFile(rootReal, path.relative(rootReal, fileReal))) return new Response(null, { status: 403 });
      const data = await fs.readFile(fileReal);
      return new Response(data, {
        headers: {
          'Content-Type': contentType,
          'Content-Security-Policy': CONTENT_SECURITY_POLICY,
          'X-Content-Type-Options': 'nosniff',
          'Cross-Origin-Resource-Policy': 'same-origin',
          'Cache-Control': 'no-store',
        },
      });
    } catch { return new Response(null, { status: 404 }); }
  };
}

module.exports = { CONTENT_SECURITY_POLICY, createLocalContentHandler, containedFile };
