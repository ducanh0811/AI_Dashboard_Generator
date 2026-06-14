'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Chart, registerables } from 'chart.js';
import { DashboardViewer } from '../components/DashboardViewer';

Chart.register(...registerables);

interface Message {
  role: 'user' | 'assistant';
  content: string;
}

interface DashboardSpec {
  dashboardId: string;
  title: string;
  charts: Array<{
    id: string;
    title: string;
    spec: {
      type: string;
      data: {
        labels?: string[];
        datasets: Array<{
          label?: string;
          data: (number | { x: number; y: number })[];
          backgroundColor?: string | string[];
          borderColor?: string | string[];
          borderWidth?: number;
          tension?: number;
          fill?: boolean;
        }>;
      };
      options?: unknown;
    };
  }>;
  layout: {
    type: 'grid' | 'stacked' | 'tabs';
    columns?: number;
  };
}

interface UploadedFile {
  url: string;
  name: string;
  size: number;
  context: string;
}

type Toast = {
  message: string;
  type: 'info' | 'error' | 'success';
};

const acceptedExtensions = ['.csv', '.xlsx', '.xls'];

/** Available Ollama models — fetched from the running Ollama instance */
const MODEL_OPTIONS = [
  { id: 'qwen3.5:cloud', label: 'Qwen 3.5 Cloud' },
  { id: 'glm-5.1:cloud', label: 'GLM 5.1 Cloud' },
  { id: 'kimi-k2.5:cloud', label: 'Kimi K2.5 Cloud' },
] as const;

export default function HomePage() {
  const [uploadedFile, setUploadedFile] = useState<UploadedFile | null>(null);
  const [localFile, setLocalFile] = useState<File | null>(null);
  const [dashboardSpec, setDashboardSpec] = useState<DashboardSpec | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [selectedModel, setSelectedModel] = useState<string>(MODEL_OPTIONS[0]!.id);
  const [showModelDropdown, setShowModelDropdown] = useState(false);
  const [showSidebar, setShowSidebar] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [streamingText, setStreamingText] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const dragCounter = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const hasStarted = messages.length > 0 || Boolean(dashboardSpec);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isProcessing, streamingText]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowModelDropdown(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Cleanup abort controller on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  function showToast(message: string, type: Toast['type'] = 'info') {
    setToast({ message, type });
    window.setTimeout(() => {
      setToast((current) => (current?.message === message ? null : current));
    }, 3000);
  }

  /** Upload a file to the server and store the result */
  async function uploadFileToServer(file: File): Promise<UploadedFile | null> {
    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await fetch('/api/chat/upload', { method: 'POST', body: formData });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Upload failed' }));
        showToast((err as { error: string }).error || 'Upload failed', 'error');
        return null;
      }

      const data = (await res.json()) as UploadedFile;
      showToast(`${file.name} uploaded successfully.`, 'success');
      return data;
    } catch {
      showToast('Upload failed. Check your connection.', 'error');
      return null;
    } finally {
      setIsUploading(false);
    }
  }

  function handleFileUpload(file: File) {
    const extension = `.${file.name.split('.').pop()?.toLowerCase() ?? ''}`;
    if (!acceptedExtensions.includes(extension)) {
      showToast('Upload a CSV, XLSX, or XLS file.', 'error');
      return;
    }
    setLocalFile(file);
    showToast(`${file.name} is ready for analysis.`, 'success');
  }

  /** Remove the local file and server upload */
  function handleRemoveFile() {
    setLocalFile(null);
    setUploadedFile(null);
  }

  /** Send a chat message to the LLM via SSE streaming */
  const handleSendMessage = useCallback(
    async (content: string) => {
      const trimmed = content.trim();
      if (!trimmed || isProcessing) return;

      // If there's a local file that hasn't been uploaded yet, upload it first
      let fileContext = uploadedFile?.context || '';
      if (localFile && !uploadedFile) {
        const result = await uploadFileToServer(localFile);
        if (result) {
          setUploadedFile(result);
          fileContext = result.context;
        }
      }

      setMessages((current) => [...current, { role: 'user', content: trimmed }]);
      setInputValue('');
      setIsProcessing(true);
      setStreamingText('');

      // Abort any existing stream
      abortRef.current?.abort();
      const abortController = new AbortController();
      abortRef.current = abortController;

      try {
        const res = await fetch('/api/chat/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: [...messages, { role: 'user' as const, content: trimmed }],
            model: selectedModel,
            fileContext: fileContext || undefined,
          }),
          signal: abortController.signal,
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({ error: 'Stream failed' }));
          throw new Error((err as { error: string }).error || `Server error ${res.status}`);
        }

        if (!res.body) {
          throw new Error('No response body');
        }

        // Read the SSE stream
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let assistantText = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const line of lines) {
            const trimmedLine = line.trim();
            if (!trimmedLine || !trimmedLine.startsWith('data: ')) continue;

            const jsonStr = trimmedLine.slice(6); // Remove "data: " prefix
            let event: Record<string, unknown>;
            try {
              event = JSON.parse(jsonStr) as Record<string, unknown>;
            } catch {
              continue;
            }

            if (event.type === 'text_delta') {
              assistantText += event.delta as string;
              setStreamingText(assistantText);
            } else if (event.type === 'dashboard_spec') {
              const spec = event.spec as DashboardSpec;
              setDashboardSpec(spec);
              setShowSidebar(true);
            } else if (event.type === 'error') {
              showToast(event.message as string, 'error');
            }
            // 'done' — stream finished
          }
        }

        // Finalize: add assistant message
        if (assistantText) {
          // Strip dashboard-spec code blocks from displayed text
          const displayText = assistantText.replace(
            /```dashboard-spec\s*\n[\s\S]*?\n```/g,
            '[Dashboard generated — see workspace]',
          );
          setMessages((current) => [...current, { role: 'assistant', content: displayText }]);
        } else if (dashboardSpec) {
          setMessages((current) => [
            ...current,
            {
              role: 'assistant',
              content: `I created a dashboard with ${dashboardSpec.charts.length} charts. Review it in the workspace.`,
            },
          ]);
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          const message = (err as Error).message || 'Failed to connect to the model.';
          showToast(message, 'error');
          setMessages((current) => [
            ...current,
            { role: 'assistant', content: `Error: ${message}` },
          ]);
        }
      } finally {
        setIsProcessing(false);
        setStreamingText('');
      }
    },
    [messages, isProcessing, localFile, uploadedFile, selectedModel],
  );

  function handleReset() {
    abortRef.current?.abort();
    setLocalFile(null);
    setUploadedFile(null);
    setDashboardSpec(null);
    setMessages([]);
    setInputValue('');
    setStreamingText('');
    setShowSidebar(true);
    showToast('Started a new workspace.', 'success');
  }

  function handleDragEnter(event: React.DragEvent) {
    event.preventDefault();
    dragCounter.current += 1;
    if (event.dataTransfer.items.length > 0) {
      setIsDraggingFile(true);
    }
  }

  function handleDragLeave(event: React.DragEvent) {
    event.preventDefault();
    dragCounter.current -= 1;
    if (dragCounter.current <= 0) {
      setIsDraggingFile(false);
      dragCounter.current = 0;
    }
  }

  function handleDrop(event: React.DragEvent) {
    event.preventDefault();
    setIsDraggingFile(false);
    dragCounter.current = 0;

    const file = event.dataTransfer.files[0];
    if (file) handleFileUpload(file);
  }

  /** Get the display label for the selected model */
  const modelLabel = MODEL_OPTIONS.find((m) => m.id === selectedModel)?.label ?? selectedModel;

  const chatPanel = (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white shadow-sm">
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 19h16M7 16V9m5 7V5m5 11v-4" />
            </svg>
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900">AI Dashboard</p>
            <p className="text-xs text-slate-500">{modelLabel}</p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleReset}
            className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
            title="New workspace"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 5v14m7-7H5" />
            </svg>
          </button>

          {dashboardSpec && (
            <button
              type="button"
              onClick={() => setShowSidebar(false)}
              className="hidden rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 lg:block"
              title="Collapse chat"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {messages.length === 0 ? (
          <div className="flex h-full min-h-64 flex-col items-center justify-center text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
              <svg className="h-7 w-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M8 10h8M8 14h5m8-2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <p className="text-sm font-medium text-slate-700">Upload data and ask for a dashboard.</p>
            <p className="mt-1 max-w-xs text-xs leading-5 text-slate-500">
              The AI will generate charts from your actual data file.
            </p>
          </div>
        ) : (
          messages.map((message, index) => (
            <div key={`${message.role}-${index}`} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[84%] rounded-2xl px-4 py-2.5 text-sm leading-6 shadow-sm ${
                  message.role === 'user'
                    ? 'rounded-br-md bg-slate-900 text-white'
                    : 'rounded-bl-md border border-slate-200 bg-slate-50 text-slate-800'
                }`}
              >
                {message.content}
              </div>
            </div>
          ))
        )}

        {/* Show streaming text as it comes in */}
        {isProcessing && streamingText && (
          <div className="flex justify-start">
            <div className="max-w-[84%] rounded-2xl rounded-bl-md border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm leading-6 text-slate-800 shadow-sm">
              {streamingText}
              <span className="ml-0.5 inline-block h-4 w-0.5 animate-pulse bg-blue-500 align-text-bottom" />
            </div>
          </div>
        )}

        {/* Show loading dots only when processing starts but no text yet */}
        {isProcessing && !streamingText && (
          <div className="flex justify-start">
            <div className="rounded-2xl rounded-bl-md border border-slate-200 bg-slate-50 px-4 py-3">
              <div className="flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:150ms]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:300ms]" />
              </div>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <div className="border-t border-slate-200 bg-white p-4">
        {/* File indicator */}
        {(localFile || uploadedFile) && (
          <div className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            <div className="flex items-center gap-2 min-w-0">
              <svg className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              <span className="truncate font-medium">{(localFile || uploadedFile)?.name}</span>
              {isUploading && <span className="text-emerald-600">(uploading...)</span>}
            </div>
            <button
              type="button"
              onClick={handleRemoveFile}
              className="rounded-md p-1 text-emerald-700 transition hover:bg-emerald-100"
              title="Remove file"
            >
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        )}

        <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 transition focus-within:border-blue-400 focus-within:bg-white">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
            className="rounded-lg p-2 text-slate-500 transition hover:bg-white hover:text-slate-900 disabled:opacity-40"
            title="Attach data file"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 5v14m7-7H5" />
            </svg>
          </button>
          <input
            type="text"
            value={inputValue}
            disabled={isProcessing || isUploading}
            onChange={(event) => setInputValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') handleSendMessage(inputValue);
            }}
            placeholder="Ask the AI to analyze your data..."
            className="min-w-0 flex-1 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400"
          />
          <button
            type="button"
            disabled={isProcessing || !inputValue.trim()}
            onClick={() => handleSendMessage(inputValue)}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-600 text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
            title="Send"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 12h14m-6-6l6 6-6 6" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div
      className="relative flex h-screen overflow-hidden bg-slate-100 text-slate-900"
      onDragEnter={handleDragEnter}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept={acceptedExtensions.join(',')}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) handleFileUpload(file);
          event.target.value = '';
        }}
      />

      {toast && (
        <div className="fixed left-1/2 top-5 z-50 -translate-x-1/2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 shadow-lg">
          {toast.message}
        </div>
      )}

      {isDraggingFile && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-blue-950/20 p-6 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border-2 border-dashed border-blue-500 bg-white p-8 text-center shadow-xl">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-600 text-white">
              <svg className="h-7 w-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M7 16a4 4 0 01-.88-7.9A5 5 0 1116 6h.5a4.5 4.5 0 011 8.9M12 12v9m0-9l-3 3m3-3l3 3" />
              </svg>
            </div>
            <p className="text-base font-semibold text-slate-900">Drop your data file here</p>
            <p className="mt-1 text-sm text-slate-500">CSV, XLSX, and XLS files are supported.</p>
          </div>
        </div>
      )}

      {!hasStarted ? (
        <main className="flex min-h-0 flex-1 flex-col bg-white">
          <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white shadow-sm">
                <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 19h16M7 16V9m5 7V5m5 11v-4" />
                </svg>
              </div>
              <div>
                <h1 className="text-base font-semibold text-slate-900">AI Dashboard Generator</h1>
                <p className="text-xs text-slate-500">Upload data, ask a question, get a dashboard.</p>
              </div>
            </div>

            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setShowModelDropdown((open) => !open)}
                className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                {modelLabel}
                <svg className="h-4 w-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </button>

              {showModelDropdown && (
                <div className="absolute right-0 top-12 z-20 w-56 rounded-lg border border-slate-200 bg-white p-1 shadow-lg">
                  {MODEL_OPTIONS.map((model) => (
                    <button
                      key={model.id}
                      type="button"
                      onClick={() => {
                        setSelectedModel(model.id);
                        setShowModelDropdown(false);
                      }}
                      className={`w-full rounded-md px-3 py-2 text-left text-sm transition ${
                        selectedModel === model.id
                          ? 'bg-blue-50 font-semibold text-blue-700'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {model.label}
                      <span className="ml-2 text-xs text-slate-400">{model.id}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </header>

          <section className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center gap-8 px-5 py-8">
            <div className="grid items-stretch gap-6 lg:grid-cols-[0.9fr_1.1fr]">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex min-h-80 flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-8 text-center transition hover:border-blue-400 hover:bg-blue-50"
              >
                <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-sm">
                  <svg className="h-8 w-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M7 16a4 4 0 01-.88-7.9A5 5 0 1116 6h.5a4.5 4.5 0 011 8.9M12 12v9m0-9l-3 3m3-3l3 3" />
                  </svg>
                </div>
                <p className="text-lg font-semibold text-slate-900">Upload a data file</p>
                <p className="mt-2 text-sm text-slate-500">CSV, XLSX, or XLS. Drag and drop also works.</p>
                {localFile && (
                  <span className="mt-5 max-w-full truncate rounded-lg bg-emerald-100 px-3 py-2 text-sm font-medium text-emerald-800">
                    {localFile.name}
                  </span>
                )}
              </button>

              <div className="flex min-h-80 flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div>
                  <p className="text-sm font-semibold text-slate-900">Start with a request</p>
                  <div className="mt-4 grid gap-2">
                    {[
                      'Create a dashboard from my file',
                      'Show revenue trends and customer segments',
                      'Build a report with charts and insights',
                    ].map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => handleSendMessage(prompt)}
                        className="rounded-lg border border-slate-200 px-3 py-2 text-left text-sm text-slate-700 transition hover:border-blue-300 hover:bg-blue-50"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mt-6 flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 focus-within:border-blue-400 focus-within:bg-white">
                  <input
                    type="text"
                    value={inputValue}
                    onChange={(event) => setInputValue(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') handleSendMessage(inputValue);
                    }}
                    placeholder="Ask the AI to analyze your data..."
                    className="min-w-0 flex-1 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400"
                  />
                  <button
                    type="button"
                    disabled={!inputValue.trim()}
                    onClick={() => handleSendMessage(inputValue)}
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-600 text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
                    title="Send"
                  >
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 12h14m-6-6l6 6-6 6" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
          </section>
        </main>
      ) : !dashboardSpec ? (
        <main className="mx-auto flex h-screen w-full max-w-3xl flex-col border-x border-slate-200 bg-white">
          {chatPanel}
        </main>
      ) : (
        <main className="flex min-h-0 flex-1 flex-col lg:flex-row">
          {showSidebar && <aside className="h-[45vh] border-b border-slate-200 lg:h-screen lg:w-96 lg:border-b-0 lg:border-r">{chatPanel}</aside>}

          <section className="flex min-h-0 flex-1 flex-col">
            <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4">
              <div className="flex min-w-0 items-center gap-3">
                {!showSidebar && (
                  <button
                    type="button"
                    onClick={() => setShowSidebar(true)}
                    className="rounded-lg border border-slate-200 p-2 text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
                    title="Open chat"
                  >
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                )}
                <div className="min-w-0">
                  <h2 className="truncate text-base font-semibold text-slate-900">{dashboardSpec.title}</h2>
                  <p className="text-xs text-slate-500">{dashboardSpec.charts.length} charts generated</p>
                </div>
              </div>

              {(localFile || uploadedFile) && (
                <span className="hidden max-w-52 truncate rounded-lg bg-emerald-100 px-3 py-2 text-xs font-medium text-emerald-800 sm:block">
                  {(localFile || uploadedFile)?.name}
                </span>
              )}
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
              <DashboardViewer spec={dashboardSpec} />
            </div>
          </section>
        </main>
      )}
    </div>
  );
}