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

export interface StructureMismatch {
  workspaceFolder: vscode.WorkspaceFolder;
  sourcePath: string;
  relativePath: string;
  expectedLocation: string;
  reason: string;
}

export interface ScanResult {
  filesScanned: number;
  categorizedFiles: number;
  counts: Record<FenceCategory, number>;
  filesByCategory: Record<FenceCategory, CategorizedFile[]>;
  mismatches: StructureMismatch[];
  mismatchCount: number;
  durationMs: number;
}

export class FileFencesOrganizer {
  constructor(private readonly output: vscode.OutputChannel) {}

  async scanWorkspace(): Promise<ScanResult> {
    const result = await this.collectPlans();
    this.output.appendLine(`Scan: categorized ${result.categorizedFiles} files across ${result.filesScanned} files. Mismatches: ${result.mismatchCount}.`);
    return result;
  }

  async dryRun(): Promise<ScanResult> {
    const result = await this.collectPlans();
    this.logDetailedResult('Dry run', result);
    return result;
  }

  async organizeView(): Promise<ScanResult> {
    const result = await this.collectPlans();
    this.output.appendLine(`Organized view refreshed: ${result.categorizedFiles} files grouped by category. Mismatches: ${result.mismatchCount}.`);
    return result;
  }

  private async collectPlans(): Promise<ScanResult> {
    const startedAt = Date.now();
    const counts = this.createCounts();
    const filesByCategory = this.createFilesByCategory();
    const mismatches: StructureMismatch[] = [];
    let filesScanned = 0;
    const rules = getConfiguredRules();
    const excluded = getExcludedDirectories();
    const ignoreGlobs = getIgnoreGlobs();

    for (const workspaceFolder of vscode.workspace.workspaceFolders ?? []) {
      filesScanned += await this.walkDirectory(workspaceFolder.uri.fsPath, workspaceFolder, rules, excluded, ignoreGlobs, filesByCategory, counts, mismatches);
    }

    for (const category of Object.keys(filesByCategory) as FenceCategory[]) {
      filesByCategory[category].sort((left, right) => left.relativePath.localeCompare(right.relativePath));
    }

    mismatches.sort((left, right) => left.relativePath.localeCompare(right.relativePath));

    return {
      filesScanned,
      categorizedFiles: this.getCategorizedFileCount(filesByCategory),
      counts,
      filesByCategory,
      mismatches,
      mismatchCount: mismatches.length,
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
    counts: Record<FenceCategory, number>,
    mismatches: StructureMismatch[]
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
          const mismatch = this.detectStructureMismatch(categorizedFile);
          if (mismatch) {
            mismatches.push(mismatch);
          }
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

    this.output.appendLine(`Structure mismatches: ${result.mismatchCount}`);
    for (const mismatch of result.mismatches) {
      this.output.appendLine(`  ${mismatch.relativePath} -> ${mismatch.expectedLocation} (${mismatch.reason})`);
    }
  }

  private detectStructureMismatch(file: CategorizedFile): StructureMismatch | undefined {
    const normalizedPath = normalizeRelativePath(file.relativePath);
    const fileName = path.basename(normalizedPath).toLowerCase();
    const extension = path.extname(fileName).replace(/^\./, '');

    if (isDocumentationFile(extension)) {
      if (normalizedPath.startsWith('docs/') || normalizedPath.startsWith('.github/') || isAllowedRootDocumentation(fileName, normalizedPath)) {
        return undefined;
      }

      return this.createMismatch(file, 'docs/', 'documentation file is outside docs/');
    }

    if (extension === 'sh') {
      if (normalizedPath.startsWith('scripts/')) {
        return undefined;
      }

      return this.createMismatch(file, 'scripts/', 'shell script is outside scripts/');
    }

    if (isSourceFile(extension)) {
      if (isAllowedSourcePath(normalizedPath, fileName)) {
        return undefined;
      }

      return this.createMismatch(file, 'src/ or scripts/', 'source file is outside the standard source locations');
    }

    if (isImageFile(extension)) {
      if (normalizedPath.startsWith('assets/') || normalizedPath.startsWith('docs/')) {
        return undefined;
      }

      return this.createMismatch(file, 'assets/', 'image asset is outside assets/');
    }

    if (isDataFile(extension)) {
      if (normalizedPath.startsWith('data/')) {
        return undefined;
      }

      return this.createMismatch(file, 'data/', 'data file is outside data/');
    }

    return undefined;
  }

  private createMismatch(file: CategorizedFile, expectedLocation: string, reason: string): StructureMismatch {
    return {
      workspaceFolder: file.workspaceFolder,
      sourcePath: file.sourcePath,
      relativePath: file.relativePath,
      expectedLocation,
      reason
    };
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

function normalizeRelativePath(relativePath: string): string {
  return relativePath.replace(/\\/g, '/');
}

function isDocumentationFile(extension: string): boolean {
  return ['md', 'txt', 'pdf'].includes(extension);
}

function isSourceFile(extension: string): boolean {
  return ['ts', 'tsx', 'js', 'jsx'].includes(extension);
}

function isImageFile(extension: string): boolean {
  return ['png', 'jpg', 'jpeg', 'svg', 'gif', 'webp'].includes(extension);
}

function isDataFile(extension: string): boolean {
  return ['csv', 'xml', 'xls', 'xlsx'].includes(extension);
}

function isAllowedRootDocumentation(fileName: string, normalizedPath: string): boolean {
  if (normalizedPath.includes('/')) {
    return false;
  }

  return [
    /^readme(\..+)?$/i,
    /^changelog(\..+)?$/i,
    /^license(\..+)?$/i,
    /^contributing(\..+)?$/i,
    /^security(\..+)?$/i,
    /^support(\..+)?$/i,
    /^code[-_]?of[-_]?conduct(\..+)?$/i,
    /^todo(\..+)?$/i
  ].some((pattern) => pattern.test(fileName));
}

function isAllowedSourcePath(normalizedPath: string, fileName: string): boolean {
  if (
    normalizedPath.startsWith('src/') ||
    normalizedPath.startsWith('scripts/') ||
    normalizedPath.startsWith('test/') ||
    normalizedPath.startsWith('tests/') ||
    normalizedPath.startsWith('.vscode/') ||
    normalizedPath.startsWith('.github/')
  ) {
    return true;
  }

  if (normalizedPath.includes('/')) {
    return false;
  }

  return [
    /(^|\.)eslint\.config\.(js|cjs|mjs|ts)$/i,
    /(^|\.)prettier\.config\.(js|cjs|mjs|ts)$/i,
    /(^|\.)vite\.config\.(js|cjs|mjs|ts)$/i,
    /(^|\.)vitest\.config\.(js|cjs|mjs|ts)$/i,
    /(^|\.)jest\.config\.(js|cjs|mjs|ts)$/i,
    /(^|\.)webpack\.config\.(js|cjs|mjs|ts)$/i,
    /(^|\.)rollup\.config\.(js|cjs|mjs|ts)$/i,
    /(^|\.)babel\.config\.(js|cjs|mjs|ts)$/i,
    /(^|\.)postcss\.config\.(js|cjs|mjs|ts)$/i,
    /(^|\.)tailwind\.config\.(js|cjs|mjs|ts)$/i,
    /(^|\.)commitlint\.config\.(js|cjs|mjs|ts)$/i
  ].some((pattern) => pattern.test(fileName));
}