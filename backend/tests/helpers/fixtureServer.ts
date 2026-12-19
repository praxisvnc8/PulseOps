import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FixtureServer {
  baseUrl: string;
  port: number;
  redirectTargetHits: number;
  resetHits: () => void;
  close: () => Promise<void>;
}

export async function startFixtureServer(): Promise<FixtureServer> {
  let redirectTargetHits = 0;

  const server = http.createServer((req, res) => {
    const url = req.url ?? '/';

    if (url === '/ok') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (req.method === 'HEAD') {
        res.end();
      } else {
        res.end(JSON.stringify({ status: 'ok' }));
      }
      return;
    }

    if (url === '/no-content') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (url === '/error-404') {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }

    if (url === '/error-500') {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Internal failure');
      return;
    }

    if (url === '/redirect') {
      res.writeHead(302, { Location: '/redirect-target' });
      res.end('Redirecting');
      return;
    }

    if (url === '/redirect-target') {
      redirectTargetHits += 1;
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('Should not be followed');
      return;
    }

    if (url === '/slow') {
      const timer = setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200, { 'Content-Type': 'text/plain' });
          res.end('Finally responded');
        }
      }, 1500);
      req.on('close', () => clearTimeout(timer));
      return;
    }

    if (url === '/medium') {
      const timer = setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200, { 'Content-Type': 'text/plain' });
          res.end('Medium response');
        }
      }, 400);
      req.on('close', () => clearTimeout(timer));
      return;
    }

    if (url === '/large') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('A'.repeat(256 * 1024));
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    port: address.port,
    get redirectTargetHits() {
      return redirectTargetHits;
    },
    resetHits() {
      redirectTargetHits = 0;
    },
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections?.();
        server.close((err) => {
          if (err) {
            reject(err);
            return;
          }
          resolve();
        });
      }),
  };
}
