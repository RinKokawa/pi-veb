import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, access } from 'node:fs/promises';
const root = new URL('../', import.meta.url);
const text = (path) => readFile(new URL(path, root), 'utf8');
const vars = (s) => (s.match(/\{\d+\}/g) ?? []).sort();

test('shipped catalogs have complete hand-authored messages and matching interpolation slots', async () => {
  const files = (await readdir(new URL('web/locales/', root))).filter((f) => f.endsWith('.json'));
  const source = JSON.parse(await text('web/locales/en.json'));
  for (const name of files) {
    const catalog = JSON.parse(await text('web/locales/' + name));
    assert.deepEqual(Object.keys(catalog).sort(), Object.keys(source).sort(), name);
    for (const [key, value] of Object.entries(catalog)) {
      assert.equal(typeof value, 'string');
      assert.ok(value.trim(), `${name}: ${key}`);
      assert.deepEqual(vars(value), vars(key), `${name}: ${key}`);
    }
  }
  for (const name of ['en.json', 'ja.json', 'ko.json']) assert.ok(files.includes(name));
  // An authored server error must not accidentally stay untranslated in the web UI.
  for (const file of await readdir(new URL('src/', root))) {
    const src = await text('src/' + file);
    for (const [, message] of src.matchAll(/new Fault\(\d+, '([^']*\p{Script=Han}[^']*)'\)/gu))
      assert.ok(Object.hasOwn(source, message), file + ': ' + message);
  }
});

test('all published README editions link to one another and to the community translation guide', async () => {
  const pkg = JSON.parse(await text('package.json'));
  const docs = (await readdir(root)).filter((n) => /^README(?:\.[\w-]+)?\.md$/.test(n));
  for (const doc of docs) {
    const md = await text(doc);
    assert.ok(pkg.files.includes(doc));
    for (const other of docs.filter((n) => n !== doc))
      assert.ok(md.includes(`](./${other})`), `${doc} -> ${other}`);
    for (const [, path] of md.matchAll(/\]\((\.\/[^)#]+)\)/g)) await access(new URL(path, root));
    assert.ok(md.includes('](./docs/translating.md)'));
    assert.ok(md.includes('https://github.com/agegr/pi-web'));
  }
});
