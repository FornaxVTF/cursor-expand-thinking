const path = require('path');

function executableFor(appRoot, platform = process.platform) {
  if (platform === 'darwin') return path.resolve(appRoot, '..', '..', 'MacOS', 'Cursor');
  if (platform === 'linux') return path.resolve(appRoot, '..', '..', 'cursor');
  return path.resolve(appRoot, '..', '..', 'Cursor.exe');
}

function helperInvocation(platform, exe) {
  if (platform === 'win32') {
    const psExe = exe.replace(/'/g, "''");
    const command = [
      "$deadline = (Get-Date).AddSeconds(45)",
      "while ((Get-Process -Name Cursor -ErrorAction SilentlyContinue) -and ((Get-Date) -lt $deadline)) { Start-Sleep -Milliseconds 400 }",
      "Start-Sleep -Seconds 1",
      `Start-Process -FilePath '${psExe}'`,
    ].join('; ');
    return {
      file: 'powershell.exe',
      args: ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', command],
    };
  }

  const quoted = exe.replace(/'/g, `'\\''`);
  const name = path.basename(exe);
  const command = [
    'deadline=$(( $(date +%s) + 45 ))',
    `while pgrep -x '${name}' >/dev/null 2>&1 && [ $(date +%s) -lt $deadline ]; do sleep 0.4; done`,
    'sleep 1',
    `exec '${quoted}'`,
  ].join('; ');
  return { file: '/bin/sh', args: ['-c', command] };
}

function pendingRestartPid(storedPid, currentPid, filesChanged) {
  if (filesChanged) return currentPid;
  if (storedPid === currentPid) return storedPid;
  return undefined;
}

module.exports = {
  executableFor,
  helperInvocation,
  pendingRestartPid,
};
