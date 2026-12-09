import type { FileSystemTree } from '@webcontainer/api';
import type { FileItem } from '../types';

export function toFileSystemTree(files: unknown): FileSystemTree {
  if (!Array.isArray(files)) {
    throw new Error('Generated files must be an array.');
  }

  const visit = (items: unknown[], parentPath: string): FileSystemTree => {
    const tree: FileSystemTree = {};
    const names = new Set<string>();

    for (const value of items) {
      if (!value || typeof value !== 'object') {
        throw new Error('A generated file entry is missing or malformed.');
      }

      const item = value as Partial<FileItem>;
      if (typeof item.name !== 'string' || !item.name.trim() ||
          item.name === '.' || item.name === '..' || /[\\/\0]/.test(item.name)) {
        throw new Error('A generated file has an invalid name.');
      }
      if (names.has(item.name)) {
        throw new Error(`Generated files contain a duplicate name: ${item.name}`);
      }
      names.add(item.name);

      const expectedPath = `${parentPath}/${item.name}`;
      if (item.path !== expectedPath) {
        throw new Error(`Generated file path mismatch for ${item.name}: expected ${expectedPath}.`);
      }

      if (item.type === 'file') {
        if (typeof item.content !== 'string') {
          throw new Error(`Generated file ${expectedPath} has no string content.`);
        }
        tree[item.name] = { file: { contents: item.content } };
      } else if (item.type === 'folder') {
        if (!Array.isArray(item.children)) {
          throw new Error(`Generated folder ${expectedPath} has malformed children.`);
        }
        tree[item.name] = { directory: visit(item.children, expectedPath) };
      } else {
        throw new Error(`Generated entry ${item.name} must be a file or folder.`);
      }
    }

    return tree;
  };

  return visit(files, '');
}

export function getDevCommand(packageJson: string): string[] {
  let manifest: unknown;
  try {
    manifest = JSON.parse(packageJson);
  } catch (error) {
    throw new Error(`Generated package.json is invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }

  if (!manifest || typeof manifest !== 'object' || !('scripts' in manifest) ||
      !manifest.scripts || typeof manifest.scripts !== 'object') {
    throw new Error('Generated package.json must define scripts.dev or scripts.start.');
  }

  const scripts = manifest.scripts as Record<string, unknown>;
  if (typeof scripts.dev === 'string' && scripts.dev.trim()) return ['run', 'dev'];
  if (typeof scripts.start === 'string' && scripts.start.trim()) return ['start'];
  throw new Error('Generated package.json must define scripts.dev or scripts.start to run a preview.');
}
