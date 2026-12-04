const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  CHECKSUM_KEY,
  checksumFor,
  checksumPattern,
  disable,
  enable,
  isPatched,
  removeScript,
  withChecksum,
} = require('../patch');

const FIXTURE_HTML = [
  '<!DOCTYPE html>',
  '<html>',
  '<body aria-label="">',
  '</body>',
  '\t<!-- Startup (do not modify order of script tags!) -->',
  '\t<script src="./workbench.js" type="module"></script>',
  '</html>',
  '',
].join('\n');

const AGENTS_FIXTURE_HTML = [
  '<!doctype html>',
  '<html lang="en">',
  '  <head>',
  '    <script type="module" crossorigin src="./assets/document-abc123.js"></script>',
  '  </head>',
  '  <body><div id="root"></div></body>',
  '</html>',
  '',
].join('\n');

function addAgentsWindow(appRoot, html = AGENTS_FIXTURE_HTML) {
  const dir = path.join(appRoot, 'molten', 'dist', 'renderer');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), html);
  return dir;
}

function makeApp() {
  const appRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'expand-thinking-'));
  const extensionRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'expand-thinking-ext-'));
  const htmlDir = path.join(appRoot, 'out', 'vs', 'code', 'electron-sandbox', 'workbench');
  fs.mkdirSync(htmlDir, { recursive: true });
  fs.mkdirSync(path.join(extensionRoot, 'media'), { recursive: true });
  fs.writeFileSync(path.join(htmlDir, 'workbench.html'), FIXTURE_HTML);
  fs.writeFileSync(path.join(extensionRoot, 'media', 'expand-thinking.js'), '/* script-v1 */\n');
  const product = {
    checksums: {
      [CHECKSUM_KEY]: 'stale',
      'vs/code/electron-sandbox/workbench/workbench.js': 'leave-me',
    },
  };
  fs.writeFileSync(path.join(appRoot, 'product.json'), JSON.stringify(product, null, '\t') + '\n');
  return { appRoot, extensionRoot, htmlDir };
}

test('checksum pattern matches a product.json checksum entry', () => {
  const sum = checksumFor(Buffer.from(FIXTURE_HTML));
  const text = [
    '{',
    '\t"checksums": {',
    '\t\t"vs/base/parts/sandbox/electron-sandbox/preload.js": "leave-me",',
    `\t\t"${CHECKSUM_KEY}": "stale",`,
    '\t\t"vs/code/electron-sandbox/workbench/workbench.js": "leave-me-too"',
    '\t}',
    '}',
    '',
  ].join('\n');
  assert.match(text, checksumPattern());
  const product = JSON.parse(withChecksum(text, sum));
  assert.equal(product.checksums[CHECKSUM_KEY], sum);
  assert.equal(product.checksums['vs/base/parts/sandbox/electron-sandbox/preload.js'], 'leave-me');
  assert.equal(product.checksums['vs/code/electron-sandbox/workbench/workbench.js'], 'leave-me-too');
});

test('enable patches html and checksum, and disable restores both', async () => {
  const { appRoot, extensionRoot, htmlDir } = makeApp();
  const htmlPath = path.join(htmlDir, 'workbench.html');
  const original = fs.readFileSync(htmlPath);

  const first = await enable({ appRoot, extensionRoot });
  assert.equal(first.changed, true);
  const patched = fs.readFileSync(htmlPath, 'utf8');
  assert.equal(isPatched(patched), true);
  assert.match(patched, /workbench\.js" type="module"><\/script>\n\t\t<script src="\.\/expand-thinking\.js"><\/script>/);
  const product = JSON.parse(fs.readFileSync(path.join(appRoot, 'product.json'), 'utf8'));
  assert.equal(product.checksums[CHECKSUM_KEY], checksumFor(fs.readFileSync(htmlPath)));
  assert.equal(product.checksums['vs/code/electron-sandbox/workbench/workbench.js'], 'leave-me');
  assert.equal(fs.existsSync(path.join(htmlDir, 'expand-thinking.js')), true);

  const second = await enable({ appRoot, extensionRoot });
  assert.equal(second.changed, false);

  fs.writeFileSync(path.join(extensionRoot, 'media', 'expand-thinking.js'), '/* script-v2 */\n');
  const third = await enable({ appRoot, extensionRoot });
  assert.equal(third.changed, true);
  assert.equal(fs.readFileSync(path.join(htmlDir, 'expand-thinking.js'), 'utf8'), '/* script-v2 */\n');

  const removed = await disable({ appRoot });
  assert.equal(removed.changed, true);
  assert.deepEqual(fs.readFileSync(htmlPath), original);
  const restored = JSON.parse(fs.readFileSync(path.join(appRoot, 'product.json'), 'utf8'));
  assert.equal(restored.checksums[CHECKSUM_KEY], checksumFor(original));
  assert.equal(fs.existsSync(path.join(htmlDir, 'expand-thinking.js')), false);
  assert.equal(isPatched(removeScript(patched)), false);
});

test('enable patches the Agents Window page, and disable restores it byte for byte', async () => {
  const { appRoot, extensionRoot } = makeApp();
  const agentsDir = addAgentsWindow(appRoot);
  const indexPath = path.join(agentsDir, 'index.html');

  const first = await enable({ appRoot, extensionRoot });
  assert.equal(first.agentsChanged, true);
  const patched = fs.readFileSync(indexPath, 'utf8');
  assert.equal(isPatched(patched), true);
  assert.ok(patched.indexOf('expand-thinking.js') < patched.indexOf('document-abc123.js'));
  assert.equal(fs.readFileSync(path.join(agentsDir, 'expand-thinking.js'), 'utf8'), '/* script-v1 */\n');

  const second = await enable({ appRoot, extensionRoot });
  assert.equal(second.agentsChanged, false);
  assert.equal(second.changed, false);

  const removed = await disable({ appRoot });
  assert.equal(removed.agentsChanged, true);
  assert.equal(fs.readFileSync(indexPath, 'utf8'), AGENTS_FIXTURE_HTML);
  assert.equal(fs.existsSync(path.join(agentsDir, 'expand-thinking.js')), false);
});

test('enable patches an Agents Window head tag with attributes, and disable restores it byte for byte', async () => {
  const { appRoot, extensionRoot } = makeApp();
  const original = AGENTS_FIXTURE_HTML.replace('  <head>', '  <head lang="en">');
  const agentsDir = addAgentsWindow(appRoot, original);
  const indexPath = path.join(agentsDir, 'index.html');

  const enabled = await enable({ appRoot, extensionRoot });
  assert.equal(enabled.agentsChanged, true);
  const patched = fs.readFileSync(indexPath, 'utf8');
  assert.equal(isPatched(patched), true);
  assert.ok(patched.indexOf('<head lang="en">') < patched.indexOf('expand-thinking.js'));
  assert.ok(patched.indexOf('expand-thinking.js') < patched.indexOf('document-abc123.js'));

  await disable({ appRoot });
  assert.equal(fs.readFileSync(indexPath, 'utf8'), original);
});

test('an Agents Window page with no head tag does not stop the workbench patch', async () => {
  const { appRoot, extensionRoot, htmlDir } = makeApp();
  const broken = '<!doctype html>\n<html><body></body></html>\n';
  const agentsDir = addAgentsWindow(appRoot, broken);

  const enabled = await enable({ appRoot, extensionRoot });
  assert.equal(enabled.patched, true);
  assert.equal(enabled.agentsChanged, false);
  assert.match(enabled.agentsError.message, /head/);
  assert.equal(isPatched(fs.readFileSync(path.join(htmlDir, 'workbench.html'), 'utf8')), true);
  assert.equal(fs.readFileSync(path.join(agentsDir, 'index.html'), 'utf8'), broken);
  assert.equal(fs.existsSync(path.join(agentsDir, 'expand-thinking.js')), false);
});

test('disable keeps a Cursor-updated Agents Window page instead of restoring the old backup', async () => {
  const { appRoot, extensionRoot } = makeApp();
  const agentsDir = addAgentsWindow(appRoot);
  await enable({ appRoot, extensionRoot });

  const updated = AGENTS_FIXTURE_HTML.replace('document-abc123.js', 'document-def456.js');
  fs.writeFileSync(path.join(agentsDir, 'index.html'), updated);
  await disable({ appRoot });

  assert.equal(fs.readFileSync(path.join(agentsDir, 'index.html'), 'utf8'), updated);
});

test('installs without an Agents Window page still enable and disable', async () => {
  const { appRoot, extensionRoot } = makeApp();

  const enabled = await enable({ appRoot, extensionRoot });
  assert.equal(enabled.agentsChanged, false);
  assert.equal(enabled.patched, true);
  const disabled = await disable({ appRoot });
  assert.equal(disabled.agentsChanged, false);
});

test('enable repairs a stale checksum without rewriting a patched workbench file', async () => {
  const { appRoot, extensionRoot, htmlDir } = makeApp();
  await enable({ appRoot, extensionRoot });
  const htmlPath = path.join(htmlDir, 'workbench.html');
  const patched = fs.readFileSync(htmlPath);

  const productPath = path.join(appRoot, 'product.json');
  const stale = JSON.parse(fs.readFileSync(productPath, 'utf8'));
  stale.checksums[CHECKSUM_KEY] = 'stale';
  fs.writeFileSync(productPath, JSON.stringify(stale));

  const repaired = await enable({ appRoot, extensionRoot });
  assert.equal(repaired.htmlChanged, false);
  assert.equal(repaired.checksumChanged, true);
  assert.equal(repaired.changed, true);
  assert.deepEqual(fs.readFileSync(htmlPath), patched);
  const product = JSON.parse(fs.readFileSync(productPath, 'utf8'));
  assert.equal(product.checksums[CHECKSUM_KEY], checksumFor(patched));
  assert.equal(product.checksums['vs/code/electron-sandbox/workbench/workbench.js'], 'leave-me');
});
