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

import * as path from 'path';
import * as vscode from 'vscode';

export type FenceCategory = 'Documentation' | 'Scripts' | 'Images' | 'Config' | 'Data' | 'Other';

export interface FenceRule {
  category: FenceCategory;
  settingKey?: 'docs' | 'scripts' | 'images' | 'config' | 'data';
  targetDir: string;
  defaultExtensions: string[];
}

export const FENCE_RULES: FenceRule[] = [
  { category: 'Documentation', settingKey: 'docs', targetDir: 'docs', defaultExtensions: ['md', 'txt', 'pdf'] },
  { category: 'Scripts', settingKey: 'scripts', targetDir: 'scripts', defaultExtensions: ['js', 'ts', 'sh'] },
  { category: 'Images', settingKey: 'images', targetDir: path.join('assets', 'images'), defaultExtensions: ['png', 'jpg', 'svg', 'gif'] },
  { category: 'Config', settingKey: 'config', targetDir: 'config', defaultExtensions: ['json', 'yaml', 'env', 'cfg'] },
  { category: 'Data', settingKey: 'data', targetDir: 'data', defaultExtensions: ['csv', 'xml', 'xls'] },
  { category: 'Other', targetDir: 'misc', defaultExtensions: [] }
];

export const DEFAULT_EXCLUDED_DIRECTORIES = [
  'node_modules',
  '.git',
  'dist',
  'build',
  '.vscode',
  '.idea',
  'coverage',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  'target',
  'vendor',
  'venv',
  '.venv'
];

export const DEFAULT_IGNORE_GLOBS = [
  '**/node_modules/**',
  '**/.git/**',
  '**/dist/**',
  '**/build/**',
  '**/.vscode/**',
  '**/.idea/**',
  '**/coverage/**',
  '**/.next/**',
  '**/.nuxt/**',
  '**/.turbo/**',
  '**/.cache/**',
  '**/target/**',
  '**/vendor/**',
  '**/venv/**',
  '**/.venv/**'
];

export function getConfiguredRules(): FenceRule[] {
  const config = vscode.workspace.getConfiguration('fileFences');
  return FENCE_RULES.map((rule) => {
    if (!rule.settingKey) {
      return rule;
    }

    const configured = config.get<string[]>(rule.settingKey) ?? rule.defaultExtensions;
    return { ...rule, defaultExtensions: configured.map(normalizeExtension).filter(Boolean) };
  });
}

export function getExcludedDirectories(): Set<string> {
  const config = vscode.workspace.getConfiguration('fileFences');
  const configured = config.get<string[]>('excludedDirectories') ?? DEFAULT_EXCLUDED_DIRECTORIES;
  return new Set(configured.map((entry) => entry.trim()).filter(Boolean));
}

export function getIgnoreGlobs(): string[] {
  const config = vscode.workspace.getConfiguration('fileFences');
  const configured = config.get<string[]>('ignoreGlobs') ?? DEFAULT_IGNORE_GLOBS;
  return configured.map(normalizePathPattern).filter(Boolean);
}

export function shouldIgnoreRelativePath(relativePath: string, excludedDirectories: Set<string>, ignoreGlobs: string[]): boolean {
  const normalizedPath = normalizePathPattern(relativePath);
  if (!normalizedPath) {
    return false;
  }

  const segments = normalizedPath.split('/').filter(Boolean);
  if (segments.some((segment) => excludedDirectories.has(segment))) {
    return true;
  }

  return ignoreGlobs.some((glob) => matchesGlob(normalizedPath, glob));
}

export function resolveRule(filePath: string, rules: FenceRule[]): FenceRule {
  const ext = getNormalizedExtension(filePath);
  return rules.find((rule) => rule.defaultExtensions.includes(ext)) ?? FENCE_RULES[FENCE_RULES.length - 1];
}

export function getNormalizedExtension(filePath: string): string {
  const baseName = path.basename(filePath).toLowerCase();
  if (baseName === '.env' || baseName.startsWith('.env.')) {
    return 'env';
  }

  const ext = path.extname(baseName).replace(/^\./, '');
  if (ext) {
    return ext;
  }

  if (baseName.startsWith('.') && !baseName.slice(1).includes('.')) {
    return baseName.slice(1);
  }

  return '';
}

function normalizeExtension(extension: string): string {
  return extension.trim().toLowerCase().replace(/^\./, '');
}

function normalizePathPattern(value: string): string {
  return value.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+/g, '/');
}

function matchesGlob(value: string, glob: string): boolean {
  return globToRegExp(glob).test(value);
}

function globToRegExp(glob: string): RegExp {
  const normalizedGlob = normalizePathPattern(glob);
  const escaped = normalizedGlob.replace(/[|\\{}()[\]^$+?.]/g, '\\$&');
  const withDoubleStar = escaped.replace(/\*\*/g, '::DOUBLE_STAR::');
  const withSingleStar = withDoubleStar.replace(/\*/g, '[^/]*');
  const withQuestionMark = withSingleStar.replace(/\?/g, '[^/]');
  const pattern = withQuestionMark.replace(/::DOUBLE_STAR::/g, '.*');
  return new RegExp(`^${pattern}$`);
}