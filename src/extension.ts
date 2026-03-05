/**
 * Copyright (c) 2026 Bivex
 *
 * Author: Bivex
 * Available for contact via email: support@b-b.top
 * For up-to-date contact information:
 * https://github.com/bivex
 *
 * Created: 2026-03-06 00:39
 * Last Updated: 2026-03-06 00:39
 *
 * Licensed under the MIT License.
 * Commercial licensing available upon request.
 */

import * as vscode from 'vscode';
import { runGitMagicQuickCommit } from './gitMagic';
import { FileFencesOrganizer, ScanResult } from './organizer';
import { getExcludedDirectories, getIgnoreGlobs, shouldIgnoreRelativePath } from './rules';
import { FileFencesViewProvider } from './view';

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel('File Fences Log');
  const organizer = new FileFencesOrganizer(output);
  const viewProvider = new FileFencesViewProvider();
  let watchers: vscode.FileSystemWatcher[] = [];
  let watchRefreshTimer: NodeJS.Timeout | undefined;
  let busy = false;

  const treeView = vscode.window.createTreeView('fileFences.sidebar', { treeDataProvider: viewProvider });
  context.subscriptions.push(output, treeView);

  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBar.text = '$(files) File Fences';
  statusBar.tooltip = 'Refresh the organized File Fences view';
  statusBar.command = 'fileFences.autoSortFiles';
  statusBar.show();
  context.subscriptions.push(statusBar);

  const runAction = async (
    label: string,
    action: () => Promise<ScanResult>,
    options?: { showOutput?: boolean; showNotification?: boolean }
  ): Promise<void> => {
    if (busy) {
      void vscode.window.showWarningMessage('File Fences is already working.');
      return;
    }

    if (!vscode.workspace.workspaceFolders?.length) {
      void vscode.window.showInformationMessage('Open a workspace folder to use File Fences.');
      return;
    }

    busy = true;
    try {
      const result = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `File Fences: ${label}` },
        action
      );
      viewProvider.setLastScan(result);
      if (options?.showOutput ?? true) {
        output.show(true);
      }
      if (options?.showNotification ?? true) {
        void vscode.window.showInformationMessage(`File Fences: ${label} complete. Categorized files: ${result.categorizedFiles}.`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      output.appendLine(`Error during ${label}: ${message}`);
      output.show(true);
      void vscode.window.showErrorMessage(`File Fences failed: ${message}`);
    } finally {
      busy = false;
    }
  };

  const refreshFromWatch = async (): Promise<void> => {
    if (busy || watchers.length === 0 || !vscode.workspace.workspaceFolders?.length) {
      return;
    }

    busy = true;
    try {
      const result = await organizer.scanWorkspace();
      viewProvider.setLastScan(result);
      output.appendLine('Watch mode refreshed the virtual fences view.');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      output.appendLine(`Watch mode error: ${message}`);
    } finally {
      busy = false;
    }
  };

  const shouldIgnoreUri = (uri: vscode.Uri): boolean => {
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(uri);
    if (!workspaceFolder) {
      return true;
    }

    const relativePath = pathRelativeToWorkspace(uri, workspaceFolder);
    return shouldIgnoreRelativePath(relativePath, getExcludedDirectories(), getIgnoreGlobs());
  };

  const scheduleWatchRefresh = (uri?: vscode.Uri): void => {
    if (uri && shouldIgnoreUri(uri)) {
      return;
    }

    if (watchRefreshTimer) {
      clearTimeout(watchRefreshTimer);
    }

    watchRefreshTimer = setTimeout(() => {
      void refreshFromWatch();
    }, 250);
  };

  const runInitialScan = async (): Promise<void> => {
    if (!vscode.workspace.workspaceFolders?.length) {
      return;
    }

    try {
      const result = await organizer.scanWorkspace();
      viewProvider.setLastScan(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      output.appendLine(`Initial scan error: ${message}`);
    }
  };

  const startWatchMode = (): void => {
    if (watchers.length > 0) {
      return;
    }

    const watcher = vscode.workspace.createFileSystemWatcher('**/*');
    watcher.onDidCreate((uri) => scheduleWatchRefresh(uri));
    watcher.onDidChange((uri) => scheduleWatchRefresh(uri));
    watcher.onDidDelete((uri) => scheduleWatchRefresh(uri));

    watchers = [watcher];
    watchers.forEach((item) => context.subscriptions.push(item));
    viewProvider.setWatchMode(true);
    output.appendLine('Watch mode enabled. File changes will refresh the virtual fences view.');
    void vscode.window.showInformationMessage('File Fences watch mode enabled.');
  };

  const stopWatchMode = (): void => {
    watchers.forEach((watcher) => watcher.dispose());
    watchers = [];
    if (watchRefreshTimer) {
      clearTimeout(watchRefreshTimer);
      watchRefreshTimer = undefined;
    }
    viewProvider.setWatchMode(false);
    output.appendLine('Watch mode disabled.');
    void vscode.window.showInformationMessage('File Fences watch mode disabled.');
  };

  context.subscriptions.push(
    vscode.commands.registerCommand('fileFences.scanProject', () => runAction('Scan Project', () => organizer.scanWorkspace())),
    vscode.commands.registerCommand('fileFences.dryRun', () => runAction('Dry Run', () => organizer.dryRun())),
    vscode.commands.registerCommand('fileFences.autoSortFiles', () => runAction('Organize View', () => organizer.organizeView())),
    vscode.commands.registerCommand('fileFences.gitMagicQuickCommit', async () => {
      try {
        const result = await vscode.window.withProgress(
          { location: vscode.ProgressLocation.Notification, title: 'File Fences: Git Magic Quick Commit' },
          () => runGitMagicQuickCommit(output)
        );
        output.show(true);
        void vscode.window.showInformationMessage(
          `Git Magic committed ${result.stagedFiles.length} file(s): ${result.commitMessage}`
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        output.appendLine(`[Git Magic] Error: ${message}`);
        output.show(true);
        void vscode.window.showErrorMessage(`Git Magic failed: ${message}`);
      }
    }),
    vscode.commands.registerCommand('fileFences.toggleWatchMode', () => {
      if (watchers.length > 0) {
        stopWatchMode();
      } else {
        startWatchMode();
      }
    }),
    vscode.commands.registerCommand('fileFences.refreshPanel', () => viewProvider.refresh()),
    vscode.commands.registerCommand('fileFences.openOutput', () => output.show(true))
  );

  if (vscode.workspace.workspaceFolders?.length) {
    void runInitialScan();
  }
}

export function deactivate(): void {
  // Disposables are released by VS Code subscriptions.
}

function pathRelativeToWorkspace(uri: vscode.Uri, workspaceFolder: vscode.WorkspaceFolder): string {
  return uri.fsPath.startsWith(workspaceFolder.uri.fsPath)
    ? uri.fsPath.slice(workspaceFolder.uri.fsPath.length).replace(/^[/\\]/, '')
    : vscode.workspace.asRelativePath(uri, false);
}