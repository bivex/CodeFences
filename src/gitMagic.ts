import { execFile } from 'child_process';
import * as vscode from 'vscode';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

export interface GitMagicResult {
  repositoryRoot: string;
  commitMessage: string;
  stagedFiles: string[];
}

export async function runGitMagicQuickCommit(output: vscode.OutputChannel): Promise<GitMagicResult> {
  const workspaceFolder = await selectWorkspaceFolder();
  if (!workspaceFolder) {
    throw new Error('Open a workspace folder to use Git Magic.');
  }

  const repositoryRoot = await resolveRepositoryRoot(workspaceFolder.uri.fsPath);
  const statusBefore = await runGit(repositoryRoot, ['status', '--porcelain']);
  if (!statusBefore.trim()) {
    throw new Error('No Git changes found to commit.');
  }

  const prefix = getCommitPrefix();
  const commitMessage = `${prefix} ${formatTimestamp(new Date())}`;

  output.appendLine(`[Git Magic] Repository: ${repositoryRoot}`);
  output.appendLine('[Git Magic] Staging all changes with git add -A');
  await runGit(repositoryRoot, ['add', '-A']);

  const stagedOutput = await runGit(repositoryRoot, ['diff', '--cached', '--name-only']);
  const stagedFiles = stagedOutput.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (stagedFiles.length === 0) {
    throw new Error('Git add completed, but nothing ended up staged.');
  }

  output.appendLine(`[Git Magic] Creating commit: ${commitMessage}`);
  await runGit(repositoryRoot, ['commit', '-m', commitMessage]);
  output.appendLine(`[Git Magic] Commit created with ${stagedFiles.length} file(s).`);

  return {
    repositoryRoot,
    commitMessage,
    stagedFiles
  };
}

async function selectWorkspaceFolder(): Promise<vscode.WorkspaceFolder | undefined> {
  const workspaceFolders = vscode.workspace.workspaceFolders ?? [];
  if (workspaceFolders.length === 0) {
    return undefined;
  }

  if (workspaceFolders.length === 1) {
    return workspaceFolders[0];
  }

  const picked = await vscode.window.showQuickPick(
    workspaceFolders.map((folder) => ({
      label: folder.name,
      description: folder.uri.fsPath,
      folder
    })),
    {
      placeHolder: 'Select the repository to quick-commit with Git Magic'
    }
  );

  return picked?.folder;
}

async function resolveRepositoryRoot(cwd: string): Promise<string> {
  const stdout = await runGit(cwd, ['rev-parse', '--show-toplevel']);
  const repositoryRoot = stdout.trim();
  if (!repositoryRoot) {
    throw new Error('Could not determine the Git repository root.');
  }

  return repositoryRoot;
}

async function runGit(cwd: string, args: string[]): Promise<string> {
  try {
    const { stdout, stderr } = await execFileAsync('git', args, {
      cwd,
      maxBuffer: 10 * 1024 * 1024
    });

    if (stderr.trim()) {
      return `${stdout}${stderr}`.trim();
    }

    return stdout.trim();
  } catch (error) {
    throw new Error(formatGitError(args, error));
  }
}

function getCommitPrefix(): string {
  const configured = vscode.workspace.getConfiguration('fileFences').get<string>('gitMagicCommitPrefix')?.trim();
  return configured || 'gitMagic';
}

function formatTimestamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function formatGitError(args: string[], error: unknown): string {
  const command = `git ${args.join(' ')}`;
  if (typeof error === 'object' && error !== null) {
    const stdout = 'stdout' in error && typeof error.stdout === 'string' ? error.stdout.trim() : '';
    const stderr = 'stderr' in error && typeof error.stderr === 'string' ? error.stderr.trim() : '';
    const message = 'message' in error && typeof error.message === 'string' ? error.message : String(error);
    return [command, stderr || stdout || message].filter(Boolean).join(': ');
  }

  return `${command}: ${String(error)}`;
}