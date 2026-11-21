const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { executableFor, helperInvocation, pendingRestartPid } = require('../relaunch');

test('resolves the Cursor executable next to the resources folder', () => {
  const appRoot = path.join('C:', 'Programs', 'cursor', 'resources', 'app');
  assert.equal(
    executableFor(appRoot, 'win32'),
    path.resolve(appRoot, '..', '..', 'Cursor.exe')
  );
  assert.equal(
    executableFor(appRoot, 'darwin'),
    path.resolve(appRoot, '..', '..', 'MacOS', 'Cursor')
  );
  assert.equal(
    executableFor(appRoot, 'linux'),
    path.resolve(appRoot, '..', '..', 'cursor')
  );
});

test('windows relaunch waits until Cursor exits, then starts the same executable', () => {
  const exe = 'C:\\Program Files\\Cursor\\Cursor.exe';
  const helper = helperInvocation('win32', exe);
  assert.equal(helper.file, 'powershell.exe');
  assert.match(helper.args.join('\n'), /Get-Process -Name Cursor/);
  assert.match(helper.args.join('\n'), /Start-Process -FilePath 'C:\\Program Files\\Cursor\\Cursor.exe'/);
});

test('restart stays pending for this process and clears after a new process id', () => {
  assert.equal(pendingRestartPid(undefined, 10, true), 10);
  assert.equal(pendingRestartPid(10, 10, false), 10);
  assert.equal(pendingRestartPid(10, 22, false), undefined);
  assert.equal(pendingRestartPid(undefined, 22, false), undefined);
});
