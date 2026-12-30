import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

/**
 * The page may only load its own scripts and styles and talk to its own server. Shop pictures
 * are data URLs, hence `img-src data:`.
 */
const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

/** Answers every plain HTTP request with a file from `root`, or a 404. */
export function serveStaticFiles(root: string) {
  const absoluteRoot = resolve(root);

  return async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    for (const [header, value] of Object.entries(SECURITY_HEADERS)) {
      response.setHeader(header, value);
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      respond(response, 405, 'Only GET is supported here.');
      return;
    }

    const file = await findFile(absoluteRoot, request.url ?? '/');
    if (file === null) {
      respond(response, 404, 'Not found.');
      return;
    }
    response.writeHead(200, {
      'Content-Type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
    });
    if (request.method === 'HEAD') response.end();
    else createReadStream(file).pipe(response);
  };
}

/** Resolves a request to a real file inside `root`. Anything that would escape it is not found. */
async function findFile(root: string, url: string): Promise<string | null> {
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(url, 'http://localhost').pathname);
  } catch {
    return null;
  }

  const requested = normalize(join(root, pathname === '/' ? 'index.html' : pathname));
  if (!requested.startsWith(root + sep)) return null;
  try {
    return (await stat(requested)).isFile() ? requested : null;
  } catch {
    return null;
  }
}

function respond(response: ServerResponse, status: number, message: string): void {
  response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  response.end(message);
}
