const vscode = require('vscode');
const { spawn } = require('child_process');
const fs = require('fs');
const { disable, enable } = require('./patch');
const { executableFor, helperInvocation, pendingRestartPid } = require('./relaunch');

const STATE_KEY = 'enabled';
const RESTART_KEY = 'restartAfterPid';

function paths(context) {
  return {
    appRoot: vscode.env.appRoot,
    extensionRoot: context.extensionPath,
  };
}

function isPermissionError(err) {
  return err && (err.code === 'EPERM' || err.code === 'EACCES');
}

function createLogger(channel) {
  return function log(line) {
    channel.appendLine(`[${new Date().toISOString()}] ${line}`);
  };
}

function renderStatus(item, { enabled, restartPending }) {
  if (!enabled && !restartPending) {
    item.hide();
    return;
  }
  if (restartPending) {
    item.text = '$(warning) Thinking';
    item.tooltip = enabled
      ? 'Restart Cursor to finish enabling Expand Thinking. Click to open the log.'
      : 'Restart Cursor to finish disabling Expand Thinking. Click to open the log.';
  } else {
    item.text = '$(check) Thinking';
    item.tooltip = 'Expand Thinking is on. Click to open the log. Developer Tools should show [expand-thinking] running.';
  }
  item.show();
}

function logState(log, result, restartPending) {
  log(`workbench.html patched: ${result.patched ? 'yes' : 'no'}`);
  if (result.htmlChanged !== undefined) log(`workbench.html updated: ${result.htmlChanged ? 'yes' : 'no'}`);
  if (result.scriptChanged !== undefined) log(`injected script updated: ${result.scriptChanged ? 'yes' : 'no'}`);
  if (result.checksumChanged !== undefined) log(`checksum updated: ${result.checksumChanged ? 'yes' : 'no'}`);
  if (result.agentsChanged !== undefined) log(`Agents Window index.html updated: ${result.agentsChanged ? 'yes' : 'no'}`);
  if (result.agentsError) log(`Agents Window index.html failed: ${result.agentsError.message}`);
  if (restartPending) {
    log('Restart Cursor so the main process reads the updated checksum from product.json. The corrupt-install warning is that check comparing the patched file with the checksum this process loaded at startup.');
    return;
  }
  if (result.patched) {
    log('Checksum on disk matches workbench.html. In Developer Tools, the html element should have data-expand-thinking="active" and the console should show [expand-thinking] running.');
  }
}

async function promptRestart(channel, enabled) {
  const message = enabled
    ? 'Restart Cursor to finish enabling Expand Thinking.'
    : 'Restart Cursor to finish disabling Expand Thinking.';
  const choice = await vscode.window.showInformationMessage(message, 'Restart Cursor', 'Show Log');
  if (choice === 'Show Log') {
    channel.show();
    return;
  }
  if (choice === 'Restart Cursor') await restartCursor();
}

async function promptReload() {
  const choice = await vscode.window.showInformationMessage(
    'Reload the window to load the updated Expand Thinking script. Reload the Agents Window too if it is open.',
    'Reload Window'
  );
  if (choice === 'Reload Window') {
    await vscode.commands.executeCommand('workbench.action.reloadWindow');
  }
}

async function restartCursor() {
  const exe = executableFor(vscode.env.appRoot);
  if (!fs.existsSync(exe)) {
    throw new Error(`Could not find the Cursor executable at ${exe}. Quit Cursor and open it again.`);
  }
  const { file, args } = helperInvocation(process.platform, exe);
  const child = spawn(file, args, { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  await vscode.commands.executeCommand('workbench.action.quit');
}

async function settle(context, channel, item, { enabled, result, fromCommand }) {
  const log = createLogger(channel);
  const filesChanged = Boolean(result.htmlChanged || result.checksumChanged);
  const restartPending = pendingRestartPid(context.globalState.get(RESTART_KEY), process.ppid, filesChanged);
  await context.globalState.update(RESTART_KEY, restartPending);
  log(enabled ? 'Expand Thinking enable' : 'Expand Thinking disable');
  logState(log, result, Boolean(restartPending));
  renderStatus(item, { enabled, restartPending: Boolean(restartPending) });

  if (filesChanged) channel.show(true);
  if (filesChanged || (fromCommand && restartPending && enabled)) {
    await promptRestart(channel, enabled);
    return;
  }
  if ((result.scriptChanged || result.agentsChanged) && enabled && !restartPending) {
    await promptReload();
    return;
  }
  if (!fromCommand) return;
  vscode.window.showInformationMessage(
    enabled
      ? 'Thinking dropdowns are already set to stay expanded.'
      : 'Expand Thinking is already disabled.'
  );
}

function reportFailure(channel, item, err, action) {
  const message = isPermissionError(err)
    ? `Expand Thinking could not ${action} because the Cursor install is not writable. Relaunch Cursor as administrator once, then run Expand Thinking: ${action === 'enable' ? 'Enable' : 'Disable'}.`
    : `Expand Thinking could not ${action}: ${err.message}`;
  createLogger(channel)(message);
  channel.show(true);
  item.text = '$(error) Thinking';
  item.tooltip = message;
  item.show();
  vscode.window.showErrorMessage(message);
}

async function runEnable(context, channel, item, fromCommand) {
  try {
    const result = await enable(paths(context));
    await context.globalState.update(STATE_KEY, true);
    await settle(context, channel, item, { enabled: true, result, fromCommand });
  } catch (err) {
    reportFailure(channel, item, err, 'enable');
  }
}

async function runDisable(context, channel, item) {
  try {
    const result = await disable(paths(context));
    await context.globalState.update(STATE_KEY, false);
    await settle(context, channel, item, { enabled: false, result, fromCommand: true });
  } catch (err) {
    reportFailure(channel, item, err, 'disable');
  }
}

async function activate(context) {
  const channel = vscode.window.createOutputChannel('Expand Thinking');
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  item.name = 'Expand Thinking';
  item.command = 'cursorExpandThinking.showLog';
  context.subscriptions.push(
    channel,
    item,
    vscode.commands.registerCommand('cursorExpandThinking.showLog', () => channel.show()),
    vscode.commands.registerCommand('cursorExpandThinking.enable', () => runEnable(context, channel, item, true)),
    vscode.commands.registerCommand('cursorExpandThinking.disable', () => runDisable(context, channel, item))
  );

  if (context.globalState.get(STATE_KEY) !== false) {
    await runEnable(context, channel, item, false);
  } else {
    renderStatus(item, {
      enabled: false,
      restartPending: pendingRestartPid(context.globalState.get(RESTART_KEY), process.ppid, false) === process.ppid,
    });
  }
}

function deactivate() {}

module.exports = { activate, deactivate };
