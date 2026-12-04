# Expand Thinking

Keeps the agent **Thinking**, **Thought**, and **Thoughts** rows expanded in Cursor chat, in both the IDE chat and the Agents Window. It also opens the collapsed groups that hold them, such as **Worked**, **Edited**, and **Explored**. A collapsed group does not render its rows, so a thought inside one cannot be found until the group opens. A row or group you collapse yourself stays collapsed until Cursor replaces that block.

Cursor has no setting for this. The chat UI is part of the desktop app, so this extension patches the local install:

- `out/vs/code/electron-sandbox/workbench/workbench.html`, adding a script tag beside `workbench.js`
- `expand-thinking.js` in that same folder
- the matching checksum in `product.json`
- `molten/dist/renderer/index.html`, the Agents Window page, when the install has one. It gets the same script tag and its own copy of `expand-thinking.js`. It has no checksum entry, so a reload of the Agents Window picks it up.

Backups are saved as `workbench.html.expand-thinking.bak` and `index.html.expand-thinking.bak`. On later startups the extension reapplies the patch if a Cursor update removed it.

## Install

Copy this folder into Cursor’s extensions directory and name it `local.cursor-expand-thinking-0.1.0`:

- Windows: `%USERPROFILE%\.cursor\extensions\local.cursor-expand-thinking-0.1.0`
- macOS and Linux: `~/.cursor/extensions/local.cursor-expand-thinking-0.1.0`

Restart Cursor. The extension turns itself on at startup.

The install folder has to be writable. A per-user install usually is. If Enable reports that it could not write, relaunch Cursor with permission to write the app folder and run **Expand Thinking: Enable** from the Command Palette. On macOS or Linux that means a process allowed to modify the app, not a second copy of the extension.

The first patch updates `workbench.html` and the checksum in `product.json`. Cursor reads that checksum once, when the app process starts. Choose **Restart Cursor** when the extension asks. A window reload keeps the previous checksum in the running process, so Cursor compares the patched file with the old checksum and shows “Your Cursor installation appears to be corrupt.” A full restart loads the new checksum and that warning stops.

## Commands

- **Expand Thinking: Enable** patches the running install.
- **Expand Thinking: Disable** restores `workbench.html` from the backup, updates the checksum, and removes the injected script. In the Agents Window page it removes the script tag from the current file rather than restoring the backup, because that page names hashed assets that change with each Cursor update.
- **Expand Thinking: Show Log** opens the Output panel.

## Checking that it is running

The status bar shows **Thinking** while the patch is installed, and a warning icon when a restart is still required. Open the Output panel and choose **Expand Thinking** for the patch and checksum result.

The script that expands rows runs in the workbench page and in the Agents Window page. In either window, **Help → Toggle Developer Tools → Console** shows `[expand-thinking] running`. The `<html>` element has `data-expand-thinking="active"`.

## Where it works

The same code runs on Windows, macOS, and Linux, using whichever Cursor install launched it. It needs a writable app folder, so a Linux package under `/usr`, a Snap, or most AppImages will fail until that folder can be written.

It only affects desktop Cursor. It does nothing in VS Code. One running install does not patch a second install that never loads the extension.

A Cursor update that renames the workbench file, the Agents Window page, or the collapsible class names will stop the expansion until the script is updated. Single tool rows, such as one edit's diff or one command's terminal output, are left alone.

## Development

```sh
node --test test/*.test.js
```

## License

Copyright (C) 2026 the Expand Thinking authors

This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for more details.

The full license is in [LICENSE](LICENSE).
