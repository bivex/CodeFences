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
import * as path from 'path';
import { CategorizedFile, ScanResult, StructureMismatch } from './organizer';
import { FenceCategory } from './rules';

type NodeKind = 'group' | 'action' | 'info' | 'category' | 'file' | 'mismatch';

const CATEGORY_ORDER: FenceCategory[] = ['Documentation', 'Scripts', 'Images', 'Config', 'Data', 'Other'];

class FenceTreeItem extends vscode.TreeItem {
  constructor(
    public readonly kind: NodeKind,
    public readonly idValue: string,
    label: string,
    collapsibleState: vscode.TreeItemCollapsibleState,
    command?: vscode.Command,
    description?: string
  ) {
    super(label, collapsibleState);
    this.id = idValue;
    this.command = command;
    this.description = description;
    this.contextValue = kind;
  }
}

export class FileFencesViewProvider implements vscode.TreeDataProvider<FenceTreeItem> {
  private readonly emitter = new vscode.EventEmitter<FenceTreeItem | undefined>();
  private lastScan?: ScanResult;
  private watching = false;

  readonly onDidChangeTreeData = this.emitter.event;

  refresh(): void {
    this.emitter.fire(undefined);
  }

  setLastScan(result?: ScanResult): void {
    this.lastScan = result;
    this.refresh();
  }

  setWatchMode(enabled: boolean): void {
    this.watching = enabled;
    this.refresh();
  }

  getTreeItem(element: FenceTreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(element?: FenceTreeItem): FenceTreeItem[] {
    if (!element) {
      return [this.groupItem('actions', 'Actions'), this.mismatchGroupItem(), ...this.categoryItems(), this.groupItem('status', 'Status')];
    }

    if (element.idValue === 'actions') {
      return [
        this.actionItem('scan', 'Scan Project', 'fileFences.scanProject', 'search'),
        this.actionItem('dry', 'Dry Run', 'fileFences.dryRun', 'list-tree'),
        this.actionItem('sort', 'Organize View', 'fileFences.autoSortFiles', 'files'),
        this.actionItem('watch', this.watching ? 'Stop Watch Mode' : 'Start Watch Mode', 'fileFences.toggleWatchMode', this.watching ? 'debug-stop' : 'watch'),
        this.actionItem('output', 'Open Log', 'fileFences.openOutput', 'output')
      ];
    }

    if (this.isCategoryId(element.idValue)) {
      return this.fileItems(element.idValue as FenceCategory);
    }

    if (element.idValue === 'mismatches') {
      return this.mismatchItems();
    }

    if (element.idValue === 'status') {
      const result = this.lastScan;
      return [
        this.infoItem('watch-mode', 'Watch Mode', this.watching ? 'Enabled' : 'Disabled'),
        this.infoItem('scanned', 'Files scanned', String(result?.filesScanned ?? 0)),
        this.infoItem('categorized', 'Categorized files', String(result?.categorizedFiles ?? 0)),
        this.infoItem('mismatches-count', 'Structure mismatches', String(result?.mismatchCount ?? 0)),
        this.infoItem('duration', 'Last scan (ms)', String(result?.durationMs ?? 0))
      ];
    }

    return [];
  }

  private actionItem(id: string, label: string, command: string, icon: string): FenceTreeItem {
    const item = new FenceTreeItem(
      'action',
      id,
      label,
      vscode.TreeItemCollapsibleState.None,
      { command, title: label }
    );
    item.iconPath = new vscode.ThemeIcon(icon);
    return item;
  }

  private groupItem(id: string, label: string): FenceTreeItem {
    const item = new FenceTreeItem('group', id, label, vscode.TreeItemCollapsibleState.Expanded);
    item.iconPath = new vscode.ThemeIcon('folder');
    return item;
  }

  private mismatchGroupItem(): FenceTreeItem {
    const count = this.lastScan?.mismatchCount ?? 0;
    const item = new FenceTreeItem(
      'group',
      'mismatches',
      'Structure mismatches',
      count > 0 ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.None,
      undefined,
      String(count)
    );
    item.iconPath = new vscode.ThemeIcon(count > 0 ? 'warning' : 'pass');
    item.tooltip = count > 0 ? `${count} file(s) need attention` : 'No structure mismatches found';
    return item;
  }

  private categoryItems(): FenceTreeItem[] {
    return CATEGORY_ORDER.map((category) => {
      const count = this.lastScan?.counts[category] ?? 0;
      const item = new FenceTreeItem(
        'category',
        category,
        category,
        count > 0 ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None,
        undefined,
        String(count)
      );
      item.iconPath = new vscode.ThemeIcon('folder');
      item.tooltip = `${category}: ${count} file(s)`;
      return item;
    });
  }

  private fileItems(category: FenceCategory): FenceTreeItem[] {
    return (this.lastScan?.filesByCategory[category] ?? []).map((file) => this.fileItem(file));
  }

  private mismatchItems(): FenceTreeItem[] {
    const mismatches = this.lastScan?.mismatches ?? [];
    if (mismatches.length === 0) {
      return [this.infoItem('mismatches-none', 'No mismatches', 'Everything matches the current structure rules')];
    }

    return mismatches.map((mismatch) => this.mismatchItem(mismatch));
  }

  private fileItem(file: CategorizedFile): FenceTreeItem {
    const resourceUri = vscode.Uri.file(file.sourcePath);
    const item = new FenceTreeItem(
      'file',
      `${file.workspaceFolder.uri.fsPath}:${file.relativePath}`,
      path.basename(file.relativePath),
      vscode.TreeItemCollapsibleState.None,
      {
        command: 'vscode.open',
        title: 'Open File',
        arguments: [resourceUri]
      },
      this.getFileDescription(file)
    );
    item.resourceUri = resourceUri;
    item.tooltip = file.relativePath;
    return item;
  }

  private infoItem(id: string, label: string, description: string): FenceTreeItem {
    const item = new FenceTreeItem('info', id, label, vscode.TreeItemCollapsibleState.None, undefined, description);
    item.iconPath = new vscode.ThemeIcon('info');
    return item;
  }

  private mismatchItem(mismatch: StructureMismatch): FenceTreeItem {
    const resourceUri = vscode.Uri.file(mismatch.sourcePath);
    const item = new FenceTreeItem(
      'mismatch',
      `mismatch:${mismatch.workspaceFolder.uri.fsPath}:${mismatch.relativePath}`,
      path.basename(mismatch.relativePath),
      vscode.TreeItemCollapsibleState.None,
      {
        command: 'vscode.open',
        title: 'Open File',
        arguments: [resourceUri]
      },
      `→ ${mismatch.expectedLocation}`
    );
    item.iconPath = new vscode.ThemeIcon('warning');
    item.resourceUri = resourceUri;
    item.tooltip = `${mismatch.relativePath}\nExpected: ${mismatch.expectedLocation}\nReason: ${mismatch.reason}`;
    return item;
  }

  private getFileDescription(file: CategorizedFile): string {
    if ((vscode.workspace.workspaceFolders?.length ?? 0) > 1) {
      return `${file.workspaceFolder.name} • ${file.relativePath}`;
    }

    return file.relativePath;
  }

  private isCategoryId(idValue: string): boolean {
    return CATEGORY_ORDER.includes(idValue as FenceCategory);
  }
}