# File Fences

File Fences is a Visual Studio Code extension that organizes project files into virtual categories, similar to the desktop experience of Stardock Fences, without moving anything on disk.

Project structure notes live in `docs/repository-structure.md`.

## Features

- Scan the current workspace and group files into virtual fences.
- View categories like `Documentation`, `Scripts`, `Images`, `Config`, `Data`, and `Other` in a dedicated sidebar.
- Highlight structure mismatches in a dedicated sidebar section so they are easy to review and fix.
- Open files directly from the categorized tree.
- Enable watch mode to auto-refresh the virtual view when files change.
- Review scan and dry-run output in the `File Fences Log` output channel.

## Commands

- `File Fences: Scan Project`
- `File Fences: Organize View`
- `File Fences: Dry Run`
- `File Fences: Watch Mode`

## Settings

Example workspace settings:

```json
{
  "fileFences.docs": ["md", "txt", "pdf"],
  "fileFences.scripts": ["js", "ts", "sh"],
  "fileFences.images": ["png", "jpg", "svg", "gif"],
  "fileFences.config": ["json", "yaml", "env", "cfg"],
  "fileFences.data": ["csv", "xml", "xls"],
  "fileFences.excludedDirectories": ["node_modules", ".git", "dist", "build", ".vscode", "coverage"],
  "fileFences.ignoreGlobs": ["**/node_modules/**", "**/.git/**", "**/coverage/**"]
}
```

Ignored directories by default:

- `node_modules`
- `.git`
- `dist`
- `build`
- `.vscode`
- `.idea`
- `coverage`
- `.next`
- `.nuxt`
- `.turbo`
- `.cache`
- `target`
- `vendor`
- `venv`
- `.venv`

## Development

1. Run `npm install`
2. Run `npm run compile`
3. Press `F5` in VS Code to launch the Extension Development Host

## Repository Structure

- `src/` — extension source code
- `dist/` — generated build output
- `assets/icons/` — UI assets used by the extension
- `docs/` — project documentation and structure notes
- `scripts/` — repository automation helpers

## Build VSIX

- Run `npm run build:vsix`
- The VSIX file will be generated in the project root as `file-fences-<version>.vsix`

If `npx` cannot find the packager, install it explicitly:

- `npm install --save-dev @vscode/vsce`

## Debug in VS Code

- Open this project in VS Code
- Press `F5`
- VS Code will start an **Extension Development Host**
- The host window opens with this folder loaded and the extension available immediately

## Notes

- Files stay exactly where they are on disk.
- Categories are virtual and only affect how the sidebar presents the workspace.
- Watch mode refreshes the categorized view on create, change, and delete events.
- Ignored folders and glob patterns are configurable via `excludedDirectories` and `ignoreGlobs`.
- Structure mismatches are advisory only: the extension flags them, but does not move files automatically.