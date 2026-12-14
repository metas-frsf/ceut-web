// Servidor Node para correr la web fuera de Vercel (por ejemplo en Railway).
// Sirve el build de Angular (dist/browser) y monta las mismas funciones de /api
// que Vercel ejecuta como serverless, compiladas en dist-api.
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import getActive from './dist-api/cards/active.js';
import getFixed from './dist-api/cards/fixed.js';
import getById from './dist-api/cards/[id].js';
import getElectives from './dist-api/courses/elective.js';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), 'dist', 'browser');
const PORT = Number(process.env.PORT) || 3000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf',
  '.map': 'application/json; charset=utf-8',
};

// Rutas de la API, igual que el ruteo por archivos de Vercel.
const apiRoutes = [
  { pattern: /^\/api\/cards\/active\/?$/, handler: getActive },
  { pattern: /^\/api\/cards\/fixed\/?$/, handler: getFixed },
  { pattern: /^\/api\/cards\/([^/]+)\/?$/, handler: getById, param: 'id' },
  { pattern: /^\/api\/courses\/elective\/?$/, handler: getElectives },
];

// Agrega a req/res lo mínimo que usan los handlers de Vercel.
function adapt(req, res, url, extraQuery) {
  const query = Object.fromEntries(url.searchParams.entries());
  Object.assign(query, extraQuery);
  req.query = query;
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body) => {
    if (!res.headersSent) res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(body));
    return res;
  };
}

async function sendFile(res, filePath, isIndex) {
  const type = MIME[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
  res.setHeader('Content-Type', type);
  // Los bundles llevan hash en el nombre; el index no se cachea.
  res.setHeader('Cache-Control', isIndex ? 'no-cache' : 'public, max-age=31536000, immutable');
  createReadStream(filePath).pipe(res);
}

async function serveStatic(req, res, pathname) {
  const decoded = decodeURIComponent(pathname);
  const filePath = normalize(join(ROOT, decoded));
  if (filePath !== ROOT && !filePath.startsWith(ROOT + sep)) {
    res.statusCode = 400;
    return res.end();
  }
  try {
    const info = await stat(filePath);
    if (info.isFile()) return sendFile(res, filePath, filePath.endsWith('index.html'));
  } catch {
    // no existe: cae al index para que lo resuelva el router de Angular
  }
  // Un archivo con extensión que no existe es un 404 de verdad.
  if (extname(decoded)) {
    res.statusCode = 404;
    return res.end('Not found');
  }
  return sendFile(res, join(ROOT, 'index.html'), true);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const { pathname } = url;

  if (pathname === '/healthz') {
    res.setHeader('Content-Type', 'text/plain');
    return res.end('ok');
  }

  if (pathname.startsWith('/api/')) {
    for (const route of apiRoutes) {
      const match = pathname.match(route.pattern);
      if (!match) continue;
      adapt(req, res, url, route.param ? { [route.param]: decodeURIComponent(match[1]) } : {});
      try {
        await route.handler(req, res);
      } catch (error) {
        console.error(`Error en ${pathname}:`, error);
        if (!res.headersSent) res.status(500).json({ error: 'Internal Server Error' });
        else res.end();
      }
      return;
    }
    res.statusCode = 404;
    return res.end('Not found');
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    return res.end();
  }
  return serveStatic(req, res, pathname);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`ceut-frsf escuchando en el puerto ${PORT}`);
});
