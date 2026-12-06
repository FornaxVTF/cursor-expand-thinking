const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');

const HTML_RELATIVE = path.join('out', 'vs', 'code', 'electron-sandbox', 'workbench', 'workbench.html');
const AGENTS_HTML_RELATIVE = path.join('molten', 'dist', 'renderer', 'index.html');
const CHECKSUM_KEY = 'vs/code/electron-sandbox/workbench/workbench.html';
const SCRIPT_TAG = '<script src="./expand-thinking.js"></script>';
const WORKBENCH_SCRIPT = /(<script\s+src="\.\/workbench\.js"[^>]*><\/script>)/;
const HEAD_TAG = /<head(\s[^>]*)?>/i;

function htmlPathFor(appRoot) {
  return path.join(appRoot, HTML_RELATIVE);
}

function productPathFor(appRoot) {
  return path.join(appRoot, 'product.json');
}

function backupPathFor(appRoot) {
  return htmlPathFor(appRoot) + '.expand-thinking.bak';
}

function scriptDestFor(appRoot) {
  return path.join(path.dirname(htmlPathFor(appRoot)), 'expand-thinking.js');
}

function agentsHtmlPathFor(appRoot) {
  return path.join(appRoot, AGENTS_HTML_RELATIVE);
}

function agentsScriptDestFor(appRoot) {
  return path.join(path.dirname(agentsHtmlPathFor(appRoot)), 'expand-thinking.js');
}

function isPatched(html) {
  return html.includes('src="./expand-thinking.js"');
}

function checksumFor(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('base64').replace(/=+$/, '');
}

function checksumPattern() {
  return new RegExp(`("${CHECKSUM_KEY.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\s*:\\s*")[^"]*(")`);
}

function withChecksum(productText, sum) {
  const pattern = checksumPattern();
  if (!pattern.test(productText)) {
    throw new Error(`product.json has no checksum entry for ${CHECKSUM_KEY}`);
  }
  return productText.replace(pattern, `$1${sum}$2`);
}

function insertScript(html) {
  if (isPatched(html)) return html;
  if (!WORKBENCH_SCRIPT.test(html)) {
    throw new Error('Could not find the workbench.js script tag in workbench.html');
  }
  const nl = html.includes('\r\n') ? '\r\n' : '\n';
  return html.replace(WORKBENCH_SCRIPT, `$1${nl}\t\t${SCRIPT_TAG}`);
}

function insertAgentsScript(html) {
  if (isPatched(html)) return html;
  if (!HEAD_TAG.test(html)) {
    throw new Error('Could not find the <head> tag in the Agents Window index.html');
  }
  const nl = html.includes('\r\n') ? '\r\n' : '\n';
  return html.replace(HEAD_TAG, (tag) => `${tag}${nl}    ${SCRIPT_TAG}`);
}

function removeScript(html) {
  return html.replace(/\r?\n[ \t]*<script src="\.\/expand-thinking\.js"><\/script>/, '');
}

async function writeFileAtomic(filePath, contents) {
  const tmp = `${filePath}.expand-thinking.tmp`;
  await fs.writeFile(tmp, contents);
  try {
    await fs.copyFile(tmp, filePath);
  } finally {
    await fs.rm(tmp, { force: true });
  }
}

async function updateChecksum(appRoot, htmlBuffer) {
  const productPath = productPathFor(appRoot);
  const productText = await fs.readFile(productPath, 'utf8');
  const next = withChecksum(productText, checksumFor(htmlBuffer));
  if (next === productText) return false;
  await writeFileAtomic(productPath, next);
  return true;
}

async function filesEqual(a, b) {
  try {
    const [left, right] = await Promise.all([fs.readFile(a), fs.readFile(b)]);
    return left.equals(right);
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
}

// The Agents Window loads its own page with no product.json checksum, and older installs do not ship it.
async function enableAgents(appRoot, scriptSrc) {
  const htmlPath = agentsHtmlPathFor(appRoot);
  let html;
  try {
    html = await fs.readFile(htmlPath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
  const next = insertAgentsScript(html);
  const scriptDest = agentsScriptDestFor(appRoot);
  let changed = false;
  if (!(await filesEqual(scriptSrc, scriptDest))) {
    await fs.copyFile(scriptSrc, scriptDest);
    changed = true;
  }
  if (next !== html) {
    await writeFileAtomic(htmlPath, next);
    changed = true;
  }
  return changed;
}

async function disableAgents(appRoot) {
  const htmlPath = agentsHtmlPathFor(appRoot);
  let current;
  try {
    current = await fs.readFile(htmlPath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
  // No backup is kept: the page's hashed asset names go stale after a Cursor update.
  const restored = removeScript(current);
  const changed = restored !== current;
  if (changed) await writeFileAtomic(htmlPath, restored);
  await fs.rm(agentsScriptDestFor(appRoot), { force: true });
  return changed;
}

async function enable({ appRoot, extensionRoot }) {
  const htmlPath = htmlPathFor(appRoot);
  const scriptSrc = path.join(extensionRoot, 'media', 'expand-thinking.js');
  const scriptDest = scriptDestFor(appRoot);
  const backupPath = backupPathFor(appRoot);

  const scriptChanged = !(await filesEqual(scriptSrc, scriptDest));
  if (scriptChanged) {
    await fs.copyFile(scriptSrc, scriptDest);
  }

  const original = await fs.readFile(htmlPath);
  const html = original.toString('utf8');
  let htmlChanged = false;
  if (!isPatched(html)) {
    await fs.copyFile(htmlPath, backupPath);
    await writeFileAtomic(htmlPath, insertScript(html));
    htmlChanged = true;
  }

  let checksumChanged = false;
  try {
    checksumChanged = await updateChecksum(appRoot, await fs.readFile(htmlPath));
  } catch (err) {
    if (htmlChanged) {
      const backup = await fs.readFile(backupPath);
      await writeFileAtomic(htmlPath, backup);
      try {
        await updateChecksum(appRoot, backup);
      } catch {
        // Keep the checksum error behind the original failure.
      }
    }
    throw err;
  }

  let agentsChanged = false;
  let agentsError;
  try {
    agentsChanged = await enableAgents(appRoot, scriptSrc);
  } catch (err) {
    agentsError = err;
  }

  return {
    changed: scriptChanged || htmlChanged || checksumChanged || agentsChanged,
    scriptChanged,
    htmlChanged,
    checksumChanged,
    agentsChanged,
    agentsError,
    patched: true,
  };
}

async function disable({ appRoot }) {
  const htmlPath = htmlPathFor(appRoot);
  const backupPath = backupPathFor(appRoot);
  const scriptDest = scriptDestFor(appRoot);
  const current = await fs.readFile(htmlPath, 'utf8');

  let restored;
  try {
    restored = await fs.readFile(backupPath, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    restored = removeScript(current);
  }

  const changed = restored !== current;
  let checksumChanged = false;
  if (changed) {
    await writeFileAtomic(htmlPath, restored);
    checksumChanged = await updateChecksum(appRoot, Buffer.from(restored, 'utf8'));
  }
  await fs.rm(scriptDest, { force: true });
  let agentsChanged = false;
  let agentsError;
  try {
    agentsChanged = await disableAgents(appRoot);
  } catch (err) {
    agentsError = err;
  }
  return {
    changed: changed || checksumChanged || agentsChanged,
    htmlChanged: changed,
    checksumChanged,
    agentsChanged,
    agentsError,
    patched: isPatched(changed ? restored : current),
    scriptChanged: false,
  };
}

module.exports = {
  CHECKSUM_KEY,
  SCRIPT_TAG,
  backupPathFor,
  checksumFor,
  checksumPattern,
  disable,
  enable,
  htmlPathFor,
  insertScript,
  isPatched,
  removeScript,
  withChecksum,
};
