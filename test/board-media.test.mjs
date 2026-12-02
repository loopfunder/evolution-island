import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createPreview } from '../tools/serve.mjs';

test('both board photographs are served as JPEG and included in the Pages copy', async () => {
  const paths = JSON.parse(readFileSync('desk/kit.json')).pages;
  const workflow = readFileSync('.github/workflows/main.yml', 'utf8');
  const copy = workflow.match(/^\s*cp -R (.+) _site\/$/m)[1].split(' ');
  assert.ok(paths.includes('shots') && copy.includes('shots'), 'shots must be a literal Pages input');
  const preview = createPreview();
  for (const name of ['world.jpg', 'world-mobile.jpg']) {
    const result = await new Promise(resolve => {
      let status, headers;
      preview.emit('request', { url: '/shots/' + name, method: 'GET' }, {
        writeHead(code, values) { status = code; headers = values; },
        end(body) { resolve({ status, headers, body }); },
      });
    });
    assert.equal(result.status, 200, name);
    assert.equal(result.headers['Content-Type'], 'image/jpeg');
    assert.deepEqual([...result.body.subarray(0, 3)], [0xff, 0xd8, 0xff]);
    assert.equal(result.body.readUInt16BE(result.body.length - 2), 0xffd9);
  }
});
