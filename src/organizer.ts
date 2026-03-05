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

import * as fs from 'fs/promises';
import type { Dirent, Stats } from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { FenceCategory, FenceRule, getConfiguredRules, getExcludedDirectories, getIgnoreGlobs, resolveRule, shouldIgnoreRelativePath } from './rules';

export interface CategorizedFile {
  workspaceFolder: vscode.WorkspaceFolder;
  sourcePath: string;
  relativePath: string;
  rule: FenceRule;
}

export interface ScanResult {
  filesScanned: number;
  categorizedFiles: number;
  counts: Record<FenceCategory, number>;
  filesByCategory: Record<FenceCategory, CategorizedFile[]>;
  durationMs: number;
}

export class FileFencesOrganizer {
  constructor(private readonly output: vscode.OutputChannel) {}

  async scanWorkspace(): Promise<ScanResult> {
    const result = await this.collectPlans();
    this.output.appendLine(`Scan: categorized ${result.categorizedFiles} files across ${result.filesScanned} files.`);
    return result;
  }

  async dryRun(): Promise<ScanResult> {
    const result = await this.collectPlans();
    this.logDetailedResult('Dry run', result);
    return result;
  }

  async organizeView(): Promise<ScanResult> {
    const result = await this.collectPlans();
    this.output.appendLine(`Organized view refreshed: ${result.categorizedFiles} files grouped by category.`);
    return result;
  }

  private async collectPlans(): Promise<ScanResult> {
    const startedAt = Date.now();
    const counts = this.createCounts();
    const filesByCategory = this.createFilesByCategory();
    let filesScanned = 0;
    const rules = getConfiguredRules();
    const excluded = getExcludedDirectories();
    const ignoreGlobs = getIgnoreGlobs();

    for (const workspaceFolder of vscode.workspace.workspaceFolders ?? []) {
      filesScanned += await this.walkDirectory(workspaceFolder.uri.fsPath, workspaceFolder, rules, excluded, ignoreGlobs, filesByCategory, counts);
    }

    for (const category of Object.keys(filesByCategory) as FenceCategory[]) {
      filesByCategory[category].sort((left, right) => left.relativePath.localeCompare(right.relativePath));
    }

    return {
      filesScanned,
      categorizedFiles: this.getCategorizedFileCount(filesByCategory),
      counts,
      filesByCategory,
      durationMs: Date.now() - startedAt
    };
  }

  private async walkDirectory(
    rootPath: string,
    workspaceFolder: vscode.WorkspaceFolder,
    rules: FenceRule[],
    excluded: Set<string>,
    ignoreGlobs: string[],
    filesByCategory: Record<FenceCategory, CategorizedFile[]>,
    counts: Record<FenceCategory, number>
  ): Promise<number> {
    const stack = [rootPath];
    let filesScanned = 0;

    while (stack.length > 0) {
      const currentPath = stack.pop();
      if (!currentPath) {
        continue;
      }

      let entries: Dirent[];
      try {
        entries = await fs.readdir(currentPath, { withFileTypes: true });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.output.appendLine(`Skipped ${currentPath}: ${message}`);
        continue;
      }

      for (const entry of entries) {
        const fullPath = path.join(currentPath, entry.name);
        const relativeEntryPath = path.relative(workspaceFolder.uri.fsPath, fullPath);

        if (entry.isDirectory()) {
          if (!shouldIgnoreRelativePath(relativeEntryPath, excluded, ignoreGlobs)) {
            stack.push(fullPath);
          }
          continue;
        }

        if (!entry.isFile()) {
          continue;
        }

        filesScanned += 1;
        const categorizedFile = await this.buildFileEntry(fullPath, workspaceFolder, rules, excluded, ignoreGlobs);
        if (categorizedFile) {
          filesByCategory[categorizedFile.rule.category].push(categorizedFile);
          counts[categorizedFile.rule.category] += 1;
        }
      }
    }

    return filesScanned;
  }

  private async buildFileEntry(
    sourcePath: string,
    workspaceFolder: vscode.WorkspaceFolder,
    rules: FenceRule[],
    excluded: Set<string>,
    ignoreGlobs: string[]
  ): Promise<CategorizedFile | undefined> {
    const relativePath = path.relative(workspaceFolder.uri.fsPath, sourcePath);
    if (!relativePath || relativePath.startsWith('..')) {
      return undefined;
    }

    if (shouldIgnoreRelativePath(relativePath, excluded, ignoreGlobs)) {
      return undefined;
    }

    let stats: Stats;
    try {
      stats = await fs.stat(sourcePath);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.output.appendLine(`Skipped ${sourcePath}: ${message}`);
      return undefined;
    }

    if (!stats.isFile()) {
      return undefined;
    }

    const rule = resolveRule(sourcePath, rules);

    return {
      workspaceFolder,
      sourcePath,
      relativePath,
      rule
    };
  }

  private logDetailedResult(prefix: string, result: ScanResult): void {
    this.output.appendLine(`${prefix}: categorized ${result.categorizedFiles} files in ${result.durationMs}ms`);
    for (const category of this.getCategoryOrder()) {
      this.output.appendLine(`${category}: ${result.counts[category]}`);
      for (const file of result.filesByCategory[category]) {
        this.output.appendLine(`  ${file.relativePath}`);
      }
    }
  }

  private createCounts(): Record<FenceCategory, number> {
    return {
      Documentation: 0,
      Scripts: 0,
      Images: 0,
      Config: 0,
      Data: 0,
      Other: 0
    };
  }

  private createFilesByCategory(): Record<FenceCategory, CategorizedFile[]> {
    return {
      Documentation: [],
      Scripts: [],
      Images: [],
      Config: [],
      Data: [],
      Other: []
    };
  }

  private getCategorizedFileCount(filesByCategory: Record<FenceCategory, CategorizedFile[]>): number {
    return this.getCategoryOrder().reduce((sum, category) => sum + filesByCategory[category].length, 0);
  }

  private getCategoryOrder(): FenceCategory[] {
    return ['Documentation', 'Scripts', 'Images', 'Config', 'Data', 'Other'];
  }
}