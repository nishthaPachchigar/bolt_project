import { FileSystemTree, WebContainer, WebContainerProcess } from '@webcontainer/api';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FileItem } from '../types';
import { getDevCommand, toFileSystemTree } from '../utils/webContainerTree';

interface PreviewFrameProps {
  files: FileItem[];
  webContainer: WebContainer | undefined;
  bootError: string;
  readyToRun: boolean;
}

type PreviewStatus = 'waiting' | 'mounting' | 'installing' | 'starting' | 'ready' | 'error';

function findFile(files: FileItem[], path: string): FileItem | undefined {
  for (const file of files) {
    if (file.path === path && file.type === 'file') return file;
    if (file.type === 'folder' && file.children) {
      const match = findFile(file.children, path);
      if (match) return match;
    }
  }
  return undefined;
}

function collectFileContents(files: FileItem[]): Map<string, string> {
  const result = new Map<string, string>();
  const visit = (items: FileItem[]) => {
    for (const item of items) {
      if (item.type === 'file' && typeof item.content === 'string') {
        result.set(item.path, item.content);
      } else if (item.type === 'folder' && item.children) {
        visit(item.children);
      }
    }
  };
  visit(files);
  return result;
}

async function streamOutput(process: WebContainerProcess, appendOutput: (text: string) => void) {
  const reader = process.output.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      appendOutput(value);
    }
  } finally {
    reader.releaseLock();
  }
}

export function PreviewFrame({ files, webContainer, bootError, readyToRun }: PreviewFrameProps) {
  const [url, setUrl] = useState('');
  const [status, setStatus] = useState<PreviewStatus>('waiting');
  const [error, setError] = useState('');
  const [output, setOutput] = useState('');
  const mountQueue = useRef<Promise<void>>(Promise.resolve());
  const mountedFiles = useRef<Map<string, string> | null>(null);
  const startupPromise = useRef<Promise<void> | null>(null);
  const serverReady = useRef(false);

  const appendOutput = useCallback((text: string) => {
    setOutput(current => `${current}${text}`.slice(-12000));
  }, []);

  useEffect(() => {
    if (!webContainer) return;
    const unsubscribeReady = webContainer.on('server-ready', (_port, serverUrl) => {
      serverReady.current = true;
      setUrl(serverUrl);
      setStatus('ready');
      setError('');
    });
    const unsubscribeError = webContainer.on('error', event => {
      setError(event.message);
      setStatus('error');
    });
    return () => {
      unsubscribeReady();
      unsubscribeError();
    };
  }, [webContainer]);

  useEffect(() => {
    if (!webContainer) {
      if (bootError) {
        setError(bootError);
        setStatus('error');
      } else {
        setStatus('waiting');
      }
      return;
    }
    if (files.length === 0) {
      setStatus('waiting');
      return;
    }

    let tree: FileSystemTree;
    let command: string[];
    try {
      tree = toFileSystemTree(files);
      const packageFile = findFile(files, '/package.json');
      if (!packageFile?.content) {
        throw new Error('Generated project is missing its root package.json.');
      }
      command = getDevCommand(packageFile.content);
      setError('');
      if (!startupPromise.current) setStatus('mounting');
    } catch (mountError) {
      setError(mountError instanceof Error ? mountError.message : String(mountError));
      setStatus('error');
      return;
    }

    const nextFiles = collectFileContents(files);
    const mountOperation = mountQueue.current
      .catch(() => undefined)
      .then(async () => {
        const previousFiles = mountedFiles.current;
        if (!previousFiles) {
          await webContainer.mount(tree);
        } else {
          for (const [filePath, content] of nextFiles) {
            if (previousFiles.get(filePath) === content) continue;
            const parentPath = filePath.slice(0, filePath.lastIndexOf('/'));
            if (parentPath && parentPath !== '/') {
              await webContainer.fs.mkdir(parentPath, { recursive: true });
            }
            await webContainer.fs.writeFile(filePath, content);
          }

          const removedPaths = [...previousFiles.keys()]
            .filter(filePath => !nextFiles.has(filePath))
            .sort((left, right) => right.length - left.length);
          for (const filePath of removedPaths) {
            await webContainer.fs.rm(filePath, { force: true });
          }
        }
        mountedFiles.current = nextFiles;
      });
    mountQueue.current = mountOperation;

    void mountOperation.then(() => {
      if (!readyToRun || startupPromise.current) return;

      startupPromise.current = (async () => {
        if (!findFile(files, '/package.json')) throw new Error('Generated root package.json disappeared before startup.');

        setStatus('installing');
        appendOutput('> npm install\n');
        const installProcess = await webContainer.spawn('npm', ['install']);
        const installOutput = streamOutput(installProcess, appendOutput);
        const installExitCode = await installProcess.exit;
        await installOutput;
        if (installExitCode !== 0) {
          throw new Error(`npm install exited with code ${installExitCode}.`);
        }

        await mountQueue.current;
        setStatus('starting');
        appendOutput(`> npm ${command.join(' ')}\n`);
        const serverProcess = await webContainer.spawn('npm', command, {
          env: { HOST: '0.0.0.0' },
        });
        void streamOutput(serverProcess, appendOutput).catch(outputError => {
          setError(outputError instanceof Error ? outputError.message : String(outputError));
          setStatus('error');
        });
        void serverProcess.exit.then(exitCode => {
          if (!serverReady.current || exitCode !== 0) {
            setError(`Preview server exited with code ${exitCode}.`);
            setStatus('error');
          }
        });
      })();

      void startupPromise.current.catch(startupError => {
        startupPromise.current = null;
        setError(startupError instanceof Error ? startupError.message : String(startupError));
        setStatus('error');
      });
    }).catch(mountError => {
      setError(mountError instanceof Error ? mountError.message : String(mountError));
      setStatus('error');
    });
  }, [appendOutput, bootError, files, readyToRun, webContainer]);

  return (
    <div className="h-full flex flex-col bg-gray-950 text-gray-300">
      {url && status === 'ready' ? (
        <iframe className="w-full flex-1 border-0" title="Generated website preview" src={url} />
      ) : (
        <div className="flex-1 overflow-auto p-4" role={status === 'error' ? 'alert' : undefined}>
          <p className={status === 'error' ? 'text-red-400' : 'text-gray-400'}>
            {status === 'waiting' && (webContainer ? 'Waiting for generated project files...' : 'Starting WebContainer...')}
            {status === 'mounting' && 'Writing generated files to WebContainer...'}
            {status === 'installing' && 'Installing generated project dependencies...'}
            {status === 'starting' && 'Starting generated development server...'}
            {status === 'error' && `Preview could not start: ${error}`}
          </p>
          {output && <pre className="mt-3 whitespace-pre-wrap text-xs text-gray-400">{output}</pre>}
        </div>
      )}
    </div>
  );
}
