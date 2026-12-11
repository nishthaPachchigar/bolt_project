import { FileItem, Step } from '../types';
import { getDevCommand, toFileSystemTree } from './webContainerTree';

export const PROJECT_STORAGE_KEY = 'bolt-builder-project-v1';

export interface PersistedProject {
  prompt: string;
  sessionId?: string;
  files: FileItem[];
  steps: Step[];
  llmMessages: { role: 'user' | 'assistant'; content: string }[];
  currentStep: number;
  activeTab: 'code' | 'preview';
  selectedFilePath?: string;
}

export function shouldRestoreProject(
  saved: PersistedProject | null,
  routePrompt: string,
  routeSessionId?: string
): boolean {
  if (!saved) return false;
  if (!routePrompt) return true;
  if (routeSessionId) return saved.sessionId === routeSessionId;
  return saved.prompt === routePrompt;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function loadPersistedProject(
  storage?: StorageLike,
  ignoreStoredProject = false
): PersistedProject | null {
  if (ignoreStoredProject) return null;
  try {
    const target = storage || localStorage;
    const raw = target.getItem(PROJECT_STORAGE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<PersistedProject>;
    if (typeof saved.prompt !== 'string' || !Array.isArray(saved.files) || !saved.files.length ||
        !Array.isArray(saved.steps) || !Array.isArray(saved.llmMessages) ||
        saved.llmMessages.some(message => !message || !['user', 'assistant'].includes(message.role) || typeof message.content !== 'string')) return null;
    toFileSystemTree(saved.files);
    const packageJson = findFile(saved.files, '/package.json');
    if (!packageJson?.content) return null;
    getDevCommand(packageJson.content);
    return {
      prompt: saved.prompt,
      sessionId: saved.sessionId,
      files: saved.files,
      steps: saved.steps,
      llmMessages: saved.llmMessages,
      currentStep: Number.isInteger(saved.currentStep) ? saved.currentStep! : 1,
      activeTab: saved.activeTab === 'preview' ? 'preview' : 'code',
      selectedFilePath: saved.selectedFilePath
    };
  } catch (error) {
    console.warn('Could not restore the saved project:', error);
    return null;
  }
}

export function savePersistedProject(project: PersistedProject, storage?: StorageLike): boolean {
  try {
    const target = storage || localStorage;
    target.setItem(PROJECT_STORAGE_KEY, JSON.stringify(project));
    return true;
  } catch (error) {
    console.warn('Project is available for this session but could not be saved in browser storage:', error);
    return false;
  }
}

function findFile(items: FileItem[], path: string): FileItem | null {
  for (const item of items) {
    if (item.type === 'file' && item.path === path) return item;
    if (item.type === 'folder' && item.children) {
      const found = findFile(item.children, path);
      if (found) return found;
    }
  }
  return null;
}
