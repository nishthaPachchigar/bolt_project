import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import axios from 'axios';
import { BACKEND_URL } from '../config';
import { StepsList } from '../components/StepsList';
import { FileExplorer } from '../components/FileExplorer';
import { TabView } from '../components/TabView';
import { CodeEditor } from '../components/CodeEditor';
import { PreviewFrame } from '../components/PreviewFrame';
import { FileItem, Step, StepType } from '../types';
import { parseXml } from '../steps';
import { useWebContainer } from '../hooks/useWebContainer';
import { Loader } from '../components/Loader';
import { loadPersistedProject, PersistedProject, savePersistedProject, shouldRestoreProject } from '../utils/projectPersistence';

function findFile(items: FileItem[], path?: string): FileItem | null {
  if (!path) return null;
  for (const item of items) {
    if (item.type === 'file' && item.path === path) return item;
    if (item.type === 'folder' && item.children) {
      const found = findFile(item.children, path);
      if (found) return found;
    }
  }
  return null;
}

function responseError(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const message = error.response?.data?.message || error.response?.data?.error;
    if (typeof message === 'string' && message.trim()) return message;
    if (error.code === 'ERR_NETWORK') return 'The backend could not be reached. Check that it is running.';
  }
  return error instanceof Error ? error.message : 'The request failed.';
}

function repairPrompt(path: string): string {
  return `Regenerate only the complete contents of ${path}. Return it as one <boltAction type="file" filePath="${path}">...</boltAction> with no other file actions. The previous contents were not accepted. Return valid JSON syntax with no comments, trailing commas, or truncation. Keep its existing settings and project context.`;
}

export function Builder() {
  const location = useLocation();
  const routeState = location.state as { prompt?: string; sessionId?: string } | null;
  const routePrompt = routeState?.prompt?.trim() || '';
  const savedProject = useRef<PersistedProject | null>(loadPersistedProject()).current;
  const restoredProject = useRef<PersistedProject | null>(
    shouldRestoreProject(savedProject, routePrompt, routeState?.sessionId) ? savedProject : null
  ).current;
  const prompt = routePrompt || restoredProject?.prompt || '';
  const projectSessionId = routeState?.sessionId || restoredProject?.sessionId;
  const [userPrompt, setPrompt] = useState("");
  const [llmMessages, setLlmMessages] = useState<{role: "user" | "assistant", content: string;}[]>([]);
  const [loading, setLoading] = useState(false);
  const [templateSet, setTemplateSet] = useState(false);
  const [generationFinished, setGenerationFinished] = useState(false);
  const [previewReady, setPreviewReady] = useState(false);
  const [requestError, setRequestError] = useState('');
  const [storageWarning, setStorageWarning] = useState(false);
  const initStarted = useRef(Boolean(restoredProject));
  const nextStepId = useRef((restoredProject?.steps.reduce((maximum, step) => Math.max(maximum, step.id), 0) || 0) + 1);
  const { webcontainer, bootError: webContainerError } = useWebContainer();

  const [currentStep, setCurrentStep] = useState(restoredProject?.currentStep || 1);
  const [activeTab, setActiveTab] = useState<'code' | 'preview'>(restoredProject?.activeTab || 'code');
  const [selectedFile, setSelectedFile] = useState<FileItem | null>(findFile(restoredProject?.files || [], restoredProject?.selectedFilePath));

  const [steps, setSteps] = useState<Step[]>(restoredProject?.steps || []);

  const [files, setFiles] = useState<FileItem[]>(restoredProject?.files || []);

  useEffect(() => {
    if (!restoredProject) return;
    setTemplateSet(true);
    setGenerationFinished(true);
    setPreviewReady(true);
  }, [restoredProject, routePrompt]);

  useEffect(() => {
    if (!generationFinished || !files.length || !prompt || steps.some(step => step.status === 'pending')) return;
    const saved: PersistedProject = {
      prompt,
      sessionId: projectSessionId,
      files,
      steps,
      llmMessages,
      currentStep,
      activeTab,
      selectedFilePath: selectedFile?.path
    };
    setStorageWarning(!savePersistedProject(saved));
  }, [activeTab, currentStep, files, generationFinished, llmMessages, projectSessionId, prompt, selectedFile, steps]);

  const parseSteps = useCallback((response: string, onInvalidJson?: (path: string, error: Error) => void) => {
    const parsedSteps = parseXml(response, nextStepId.current, { onInvalidJson });
    nextStepId.current += parsedSteps.length;
    return parsedSteps;
  }, []);

  const updateFile = useCallback((path: string, content: string) => {
    const updateTree = (items: FileItem[]): FileItem[] => items.map(item => {
      if (item.type === 'file' && item.path === path) return { ...item, content };
      if (item.type === 'folder' && item.children) {
        return { ...item, children: updateTree(item.children) };
      }
      return item;
    });
    setFiles(currentFiles => updateTree(currentFiles));
    setSelectedFile(currentFile => currentFile?.path === path
      ? { ...currentFile, content }
      : currentFile);
  }, []);

  useEffect(() => {
    let originalFiles = [...files];
    let updateHappened = false;
    steps.filter(({status}) => status === "pending").map(step => {
      updateHappened = true;
      if (step?.type === StepType.CreateFile) {
        let parsedPath = step.path?.split("/") ?? []; // ["src", "components", "App.tsx"]
        let currentFileStructure = [...originalFiles]; // {}
        const finalAnswerRef = currentFileStructure;

        let currentFolder = ""
        while(parsedPath.length) {
          currentFolder =  `${currentFolder}/${parsedPath[0]}`;
          const currentFolderName = parsedPath[0];
          parsedPath = parsedPath.slice(1);

          if (!parsedPath.length) {
            // final file
            const file = currentFileStructure.find(x => x.path === currentFolder)
            if (!file) {
              currentFileStructure.push({
                name: currentFolderName,
                type: 'file',
                path: currentFolder,
                content: step.code
              })
            } else {
              file.content = step.code;
            }
          } else {
            /// in a folder
            const folder = currentFileStructure.find(x => x.path === currentFolder)
            if (!folder) {
              // create the folder
              currentFileStructure.push({
                name: currentFolderName,
                type: 'folder',
                path: currentFolder,
                children: []
              })
            }

            currentFileStructure = currentFileStructure.find(x => x.path === currentFolder)!.children!;
          }
        }
        originalFiles = finalAnswerRef;
      }

    })

    if (updateHappened) {

      setFiles(originalFiles)
      setSteps(steps => steps.map((s: Step) => {
        return {
          ...s,
          status: "completed"
        }
        
      }))
      if (generationFinished) setPreviewReady(true);
    }
    console.log(files);
  }, [generationFinished, steps, files]);

  const init = useCallback(async () => {
    if (!prompt?.trim()) return;
    try {
      const response = await axios.post(`${BACKEND_URL}/template`, {
        prompt: prompt.trim()
      });
      setTemplateSet(true);
    
    const {prompts, uiPrompts} = response.data;

    setSteps(parseSteps(uiPrompts[0]).map((x: Step) => ({
      ...x,
      status: "pending"
    })));

    setLoading(true);
    let conversation = [...prompts, prompt].map(content => ({
        role: "user",
        content
      })) as { role: "user" | "assistant"; content: string }[];
    const stepsResponse = await axios.post(`${BACKEND_URL}/chat`, { messages: conversation });
    let responseText = stepsResponse.data?.response;
    const invalidJsonFiles: string[] = [];
    const newSteps = parseSteps(responseText, path => invalidJsonFiles.push(path));
    if (!newSteps.some(step => step.type === StepType.CreateFile)) {
      if (!invalidJsonFiles.length) throw new Error('The AI response contained no file updates.');
    }

    conversation = [...conversation, { role: 'assistant', content: responseText }];
    for (const path of [...new Set(invalidJsonFiles)].slice(0, 5)) {
      const repairMessage = { role: 'user' as const, content: repairPrompt(path) };
      const repairResponse = await axios.post(`${BACKEND_URL}/chat`, { messages: [...conversation, repairMessage] });
      const repairedText = repairResponse.data?.response;
      const repeatedErrors: string[] = [];
      const repairedSteps = parseSteps(repairedText, filePath => repeatedErrors.push(filePath));
      const replacement = repairedSteps.find(step => step.path === path && step.type === StepType.CreateFile);
      if (!replacement || repeatedErrors.includes(path)) {
        throw new Error(`Gemini could not regenerate a valid ${path}. No invalid file was written.`);
      }
      newSteps.push(replacement);
      conversation = [...conversation, repairMessage, { role: 'assistant', content: repairedText }];
    }
    if (invalidJsonFiles.length > 5) throw new Error('The response contained too many invalid JSON files to repair safely.');

    setSteps(s => [...s, ...newSteps.map(x => ({
      ...x,
      status: "pending" as const
    }))]);

    setLlmMessages(conversation);
    setGenerationFinished(true);
    } catch (error) {
      console.error('Unable to initialize builder:', error);
      setRequestError(responseError(error));
    } finally {
      setLoading(false);
    }
  }, [parseSteps, prompt]);

  useEffect(() => {
    if (initStarted.current) return;
    initStarted.current = true;
    init();
  }, [init]);

  if (!prompt?.trim()) return <Navigate to="/" replace />;

  return (
    <div className="min-h-screen bg-gray-900 flex flex-col">
      <header className="bg-gray-800 border-b border-gray-700 px-6 py-4">
        <h1 className="text-xl font-semibold text-gray-100">Website Builder</h1>
        <p className="text-sm text-gray-400 mt-1">Prompt: {prompt}</p>
      </header>
      
      <div className="flex-1 overflow-hidden">
        <div className="h-full grid grid-cols-4 gap-6 p-6">
          <div className="col-span-1 space-y-6 overflow-auto">
            <div>
              <div className="max-h-[75vh] overflow-scroll">
                <StepsList
                  steps={steps}
                  currentStep={currentStep}
                  onStepClick={setCurrentStep}
                />
              </div>
              <div>
                <div className='flex'>
                  <br />
                  {(loading || (!templateSet && !requestError)) && <Loader />}
                  {requestError && <div role="alert" className="text-red-400">
                    <p>{requestError}</p>
                    {!generationFinished && <button disabled={loading} onClick={() => void init()} className="mt-2 underline disabled:opacity-50">Retry project generation</button>}
                  </div>}
                  {storageWarning && <p role="status" className="text-amber-300">This project is available now but could not be saved in browser storage.</p>}
                  {!(loading || !templateSet) && <div className='flex'>
                    <textarea value={userPrompt} onChange={(e) => {
                    setPrompt(e.target.value)
                  }} className='p-2 w-full'></textarea>
                  <button disabled={loading || !userPrompt.trim()} onClick={async () => {
                    const newMessage = {
                      role: "user" as const,
                      content: userPrompt
                    };

                    setLoading(true);
                    setRequestError('');
                    try {
                      const stepsResponse = await axios.post(`${BACKEND_URL}/chat`, {
                        messages: [...llmMessages, newMessage]
                      });
                      let responseText = stepsResponse.data?.response;
                      const invalidJsonFiles: string[] = [];
                      const newSteps = parseSteps(responseText, path => invalidJsonFiles.push(path));
                      if (!newSteps.length && !invalidJsonFiles.length) {
                        throw new Error('The AI response contained no file updates. The preview was left unchanged.');
                      }

                      let conversation = [...llmMessages, newMessage, { role: 'assistant' as const, content: responseText }];
                      for (const path of [...new Set(invalidJsonFiles)].slice(0, 5)) {
                        const repairMessage = { role: 'user' as const, content: repairPrompt(path) };
                        const repairResponse = await axios.post(`${BACKEND_URL}/chat`, { messages: [...conversation, repairMessage] });
                        const repairedText = repairResponse.data?.response;
                        const repeatedErrors: string[] = [];
                        const repairedSteps = parseSteps(repairedText, filePath => repeatedErrors.push(filePath));
                        const replacement = repairedSteps.find(step => step.path === path && step.type === StepType.CreateFile);
                        if (!replacement || repeatedErrors.includes(path)) {
                          throw new Error(`Gemini could not regenerate a valid ${path}. The existing file was preserved.`);
                        }
                        newSteps.push(replacement);
                        conversation = [...conversation, repairMessage, { role: 'assistant', content: repairedText }];
                      }
                      if (invalidJsonFiles.length > 5) throw new Error('The response contained too many invalid JSON files to repair safely.');
                      if (!newSteps.some(step => step.type === StepType.CreateFile)) {
                        throw new Error('The response contained no usable file updates. Existing files were preserved.');
                      }

                      setLlmMessages(conversation);
                      setSteps(current => [...current, ...newSteps.map(step => ({
                        ...step,
                        status: "pending" as const
                      }))]);
                      setPrompt('');
                    } catch (error) {
                      console.error('Follow-up update failed:', error);
                      setRequestError(responseError(error));
                    } finally {
                      setLoading(false);
                    }

                  }} className='bg-purple-400 px-4 disabled:opacity-50'>Send</button>
                  </div>}
                </div>
              </div>
            </div>
          </div>
          <div className="col-span-1">
              <FileExplorer 
                files={files} 
                onFileSelect={setSelectedFile}
              />
            </div>
          <div className="col-span-2 bg-gray-900 rounded-lg shadow-lg p-4 h-[calc(100vh-8rem)]">
            <TabView activeTab={activeTab} onTabChange={setActiveTab} />
            <div className="relative h-[calc(100%-4rem)]">
              {activeTab === 'code' && <CodeEditor file={selectedFile} onChange={updateFile} />}
              <div className={`h-full ${activeTab === 'preview' ? '' : 'hidden'}`}>
                <PreviewFrame webContainer={webcontainer} bootError={webContainerError} files={files} readyToRun={previewReady} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
