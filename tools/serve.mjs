// Serve the same paths Pages publishes, even in a checkout with private witnesses.
import { createServer } from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const paths = new Set(JSON.parse(readFileSync(join(root, 'desk/kit.json'))).pages);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.webm': 'video/webm',
};
export function createPreview() {
  return createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      const name = pathname === '/' ? 'index.html' : pathname.slice(1),
        parts = name.split('/');
      if (
        !['GET', 'HEAD'].includes(req.method) ||
        parts.some((p) => !/^[-A-Za-z0-9][-.A-Za-z0-9]*$/.test(p)) ||
        !paths.has(parts[0])
      )
        throw Error();
      const file = join(root, name);
      if ((await realpath(file)) !== file || !(await stat(file)).isFile()) throw Error();
      const data = await readFile(file);
      res.writeHead(200, {
        'Content-Type': types[extname(file)] ?? 'text/plain; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Content-Length': data.length,
      });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('File unavailable');
    }
  });
}
if (import.meta.main) {
  const port = Number(process.argv[2] ?? 8080);
  createPreview().listen(port, '127.0.0.1', () =>
    console.log('Evolution Island at http://localhost:' + port + '/'),
  );
}
