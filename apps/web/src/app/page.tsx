'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Chart, registerables } from 'chart.js';
import { DashboardViewer } from '../components/DashboardViewer';
import { DashboardHistorySidebar } from '../components/dashboard-history-sidebar';
import { DashboardArtifactCard } from '../components/dashboard-artifact-card';
import { useSessionArtifacts, type DashboardSpec } from '../lib/use-session-artifacts';
import { useTheme } from '../lib/theme-provider';

Chart.register(...registerables);

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

interface Message {
  role: 'user' | 'assistant';
  content: string;
  /** IDs of dashboard artifacts created during this message's stream */
  artifactIds?: string[];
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

/** Activity log entry shown in the chat */
interface ActivityEntry {
  id: string;
  timestamp: number;
  type: 'tool_call' | 'tool_result' | 'agent_start' | 'agent_done' | 'info';
  label: string;
  detail?: string;
  status?: 'running' | 'ok' | 'error';
}

const acceptedExtensions = ['.csv', '.xlsx', '.xls'];

/**
 * Aggressively extract a DashboardSpec from the LLM's text response.
 * Tries multiple strategies since LLMs may output JSON in various formats:
 * 1. ```dashboard-spec ... ``` code blocks (explicit)
 * 2. ```json ... ``` blocks containing dashboardId + charts
 * 3. ``` ... ``` untagged code blocks containing dashboardId + charts
 * 4. Raw JSON objects embedded in the text (last resort)
 */
function extractDashboardSpec(text: string): DashboardSpec | null {
  const strategies: Array<(t: string) => DashboardSpec | null> = [
    // Strategy 1: explicit dashboard-spec code blocks
    (t) => {
      const m = t.match(/```dashboard-spec\s*\n([\s\S]*?)\n```/);
      if (!m?.[1]) return null;
      return parseDashboardJSON(m[1]);
    },
    // Strategy 2: json code blocks containing dashboardId
    (t) => {
      const blocks = [...t.matchAll(/```json\s*\n([\s\S]*?)\n```/g)].map((m) => m[1]);
      for (const block of blocks) {
        const spec = parseDashboardJSON(block);
        if (spec) return spec;
      }
      return null;
    },
    // Strategy 3: untagged code blocks containing dashboardId
    (t) => {
      const blocks = [...t.matchAll(/```\s*\n([\s\S]*?)\n```/g)].map((m) => m[1]);
      for (const block of blocks) {
        const spec = parseDashboardJSON(block);
        if (spec) return spec;
      }
      return null;
    },
    // Strategy 4: raw JSON objects in text containing "dashboardId" and "charts"
    (t) => {
      const idx = t.indexOf('"dashboardId"');
      if (idx === -1) return null;
      let start = t.lastIndexOf('{', idx);
      if (start === -1) return null;
      let depth = 0;
      for (let i = start; i < t.length; i++) {
        if (t[i] === '{') depth++;
        else if (t[i] === '}') depth--;
        if (depth === 0) {
          const candidate = t.slice(start, i + 1);
          const spec = parseDashboardJSON(candidate);
          if (spec) return spec;
          break;
        }
      }
      return null;
    },
  ];

  for (const strategy of strategies) {
    try {
      const result = strategy(text);
      if (result) return result;
    } catch {
      continue;
    }
  }
  return null;
}

/** Parse a string as DashboardSpec JSON — returns null on any failure. */
function parseDashboardJSON(s: string): DashboardSpec | null {
  try {
    const obj = JSON.parse(s);
    if (obj && typeof obj === 'object' && Array.isArray(obj.charts) && obj.charts.length > 0) {
      return obj as DashboardSpec;
    }
    return null;
  } catch {
    return null;
  }
}

/** Available Ollama models — fetched from the running Ollama instance */
const MODEL_OPTIONS = [
  { id: 'qwen3.5:cloud', label: 'Qwen 3.5 Cloud' },
  { id: 'glm-5.1:cloud', label: 'GLM 5.1 Cloud' },
  { id: 'kimi-k2.5:cloud', label: 'Kimi K2.5 Cloud' },
] as const;

/* ------------------------------------------------------------------ */
/*  SVG Icon Components                                                */
/* ------------------------------------------------------------------ */

function IconSun({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
    </svg>
  );
}

function IconMoon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
    </svg>
  );
}

function IconPlus({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 5v14m7-7H5" />
    </svg>
  );
}

function IconSend({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 12h14m-6-6l6 6-6 6" />
    </svg>
  );
}

function IconChevronLeft({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
    </svg>
  );
}

function IconChevronRight({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
    </svg>
  );
}

function IconMicrophone({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 18.5a5 5 0 005-5V11m-10 2.5a5 5 0 0010 0M12 3a3 3 0 00-3 3v7a3 3 0 006 0V6a3 3 0 00-3-3zm0 15.5V22m-4 0h8" />
    </svg>
  );
}

function IconPaperclip({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.82-2.82l8.48-8.49" />
    </svg>
  );
}

function IconDashboard({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 19h16M7 16V9m5 7V5m5 11v-4" />
    </svg>
  );
}

function IconX({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
    </svg>
  );
}

function IconFile({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Main Page Component                                                */
/* ------------------------------------------------------------------ */

export default function HomePage() {
  const { theme, toggleTheme } = useTheme();

  const [uploadedFile, setUploadedFile] = useState<UploadedFile | null>(null);
  const [localFile, setLocalFile] = useState<File | null>(null);
  const {
    artifacts: sessionArtifacts,
    selectedArtifactId,
    setSelectedArtifactId,
    upsertArtifact,
    resetArtifacts,
    selectedSpec,
  } = useSessionArtifacts();
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [selectedModel, setSelectedModel] = useState<string>(MODEL_OPTIONS[0]!.id);
  const [showModelDropdown, setShowModelDropdown] = useState(false);
  const [showSidebar, setShowSidebar] = useState(true);
  const [showHistory, setShowHistory] = useState(true);
  const [hasEverHadDashboard, setHasEverHadDashboard] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [streamingText, setStreamingText] = useState('');
  const [taskId, setTaskId] = useState<string | null>(null);
  const [activityLog, setActivityLog] = useState<ActivityEntry[]>([]);
  const [showActivityLog, setShowActivityLog] = useState(false);
  const [sidebarRefreshKey, setSidebarRefreshKey] = useState(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const dragCounter = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const hasStarted = messages.length > 0 || Boolean(selectedSpec);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isProcessing, streamingText]);

  // Auto-open history sidebar when the first dashboard appears
  useEffect(() => {
    if (selectedSpec && !hasEverHadDashboard) {
      setHasEverHadDashboard(true);
      setShowHistory(true);
    }
  }, [selectedSpec, hasEverHadDashboard]);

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

  /** Load a task from the server and restore its chat history + dashboard spec */
  async function loadTask(taskId: string) {
    try {
      const res = await fetch(`/api/tasks/${taskId}`);
      if (!res.ok) {
        showToast('Failed to load dashboard.', 'error');
        return;
      }
      const data = await res.json();
      setTaskId(taskId);
      setStreamingText('');
      setActivityLog([]);

      // Collect all dashboard artifacts (latest + archived) with their messageId
      // so we can reattach the dashboard card to the assistant turn that created it.
      const allArtifacts: Array<{ id: string; name: string; content: string; messageId?: string | null }> = [];
      if (data.dashboard?.content) {
        allArtifacts.push({
          id: data.dashboard.id ?? `task-${taskId}`,
          name: 'dashboard-spec.json',
          content: data.dashboard.content,
          messageId: data.dashboard.messageId ?? null,
        });
      }
      if (data.archivedDashboards?.length) {
        for (const artifact of data.archivedDashboards) {
          allArtifacts.push({
            id: artifact.id,
            name: artifact.name,
            content: artifact.content,
            messageId: artifact.messageId ?? null,
          });
        }
      }

      // Upsert every artifact so the workspace + sidebar history are restored.
      for (const artifact of allArtifacts) {
        upsertArtifact({
          id: artifact.id,
          name: artifact.name,
          content: artifact.content,
          messageId: artifact.messageId ?? null,
        });
      }

      // Rebuild the chat transcript. Link each assistant message to the dashboard
      // artifact(s) produced in that turn (matched by messageId) so the dashboard
      // card reappears under the correct message after a reload.
      const restoredMessages: Message[] = Array.isArray(data.messages)
        ? data.messages.map((m: { id: string; role: 'user' | 'assistant'; content: string }) => {
            if (m.role !== 'assistant') return { role: m.role, content: m.content };
            const artifactIds = allArtifacts
              .filter((a) => a.messageId === m.id)
              .map((a) => a.id);
            return {
              role: 'assistant',
              content: m.content,
              artifactIds: artifactIds.length > 0 ? artifactIds : undefined,
            };
          })
        : [];

      setMessages(restoredMessages);

      if (!data.dashboard?.content) {
        showToast('This task has no dashboard yet.', 'info');
      }

      // Persist last task for restore on refresh
      try { localStorage.setItem('ds471_lastTaskId', taskId); } catch {}
    } catch {
      showToast('Failed to load dashboard.', 'error');
    }
  }

  /** Load an archived dashboard version and display it */
  function handleSelectArchived(_taskId: string, artifact: { id: string; name: string; content: string; updatedAt: string }) {
    upsertArtifact({
      id: artifact.id,
      name: artifact.name,
      content: artifact.content,
    });
    setSelectedArtifactId(artifact.id);
    setStreamingText('');
    setActivityLog([]);
    showToast(`Loaded ${artifact.name.replace(/^dashboard-spec\./, '').replace(/\.json$/, '')}`, 'info');
  }

  /** Restore last task from localStorage on initial mount */
  useEffect(() => {
    try {
      const lastTaskId = localStorage.getItem('ds471_lastTaskId');
      if (lastTaskId && !taskId) {
        loadTask(lastTaskId);
      }
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      let filePath = uploadedFile?.url || '';
      if (localFile && !uploadedFile) {
        const result = await uploadFileToServer(localFile);
        if (result) {
          setUploadedFile(result);
          fileContext = result.context;
          filePath = result.url;
        }
      }

      setMessages((current) => [...current, { role: 'user', content: trimmed }]);
      setInputValue('');
      setIsProcessing(true);
      setStreamingText('');
      setActivityLog([]);

      // Abort any existing stream
      abortRef.current?.abort();
      const abortController = new AbortController();
      abortRef.current = abortController;

      try {
        const res = await fetch('/api/chat/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            taskId: taskId || undefined,
            message: trimmed,
            fileContext: fileContext || undefined,
            filePath: filePath || undefined,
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
        const streamArtifactIds: string[] = []; // Track artifact IDs from this stream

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

            if (event.type === 'task_created') {
              setTaskId(event.taskId as string);
              setSidebarRefreshKey((k) => k + 1);
              try { localStorage.setItem('ds471_lastTaskId', event.taskId as string); } catch {}
            } else if (event.type === 'main_text') {
              assistantText += event.delta as string;
              setStreamingText(assistantText);
            } else if (event.type === 'agent_text') {
              // Agent text is internal — shown in activity log, not in main chat.
              // This prevents verbose agent reports (validation tables, analysis
              // sections, Status/Summary lines, raw JSON) from cluttering the
              // user-facing display. The orchestrator's main_text provides the
              // concise summary the user sees.
            } else if (event.type === 'main_tool' || event.type === 'agent_tool') {
              const e = event as Record<string, unknown>;
              const toolName = (e.toolName ?? e.displayName ?? 'unknown') as string;
              const displayName = (e.displayName ?? toolName) as string;
              const args = e.args as Record<string, unknown> | undefined;
              let detail = '';
              if (args) {
                const keys = Object.keys(args);
                const parts = keys.slice(0, 5).map((k) => {
                  const v = args[k];
                  if (typeof v === 'string' && v.length > 80) return `${k}: "${v.slice(0, 77)}..."`;
                  return `${k}: ${JSON.stringify(v)}`;
                });
                detail = parts.join(', ');
              }
              setActivityLog((prev) => [
                ...prev,
                {
                  id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                  timestamp: Date.now(),
                  type: 'tool_call',
                  label: event.type === 'agent_tool'
                    ? `🤖 agent → ${displayName}`
                    : `🔧 ${displayName}`,
                  detail: detail || undefined,
                  status: 'running',
                },
              ]);
            } else if (event.type === 'main_result' || event.type === 'agent_result') {
              const e = event as Record<string, unknown>;
              const result = typeof e.result === 'string' ? e.result : JSON.stringify(e.result ?? '');
              const isOk = !result.startsWith('Error:');
              const short = result.length > 150 ? result.slice(0, 147) + '...' : result;
              setActivityLog((prev) => [
                ...prev,
                {
                  id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                  timestamp: Date.now(),
                  type: 'tool_result',
                  label: isOk ? '✅ result' : '❌ error',
                  detail: short,
                  status: isOk ? 'ok' : 'error',
                },
              ]);
            } else if (event.type === 'agent_start') {
              const e = event as Record<string, unknown>;
              const name = (e.agentDisplayName ?? e.agentName ?? 'agent') as string;
              setActivityLog((prev) => [
                ...prev,
                {
                  id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                  timestamp: Date.now(),
                  type: 'agent_start',
                  label: `🚀 ${name}`,
                  detail: 'starting...',
                  status: 'running',
                },
              ]);
            } else if (event.type === 'agent_done') {
              const e = event as Record<string, unknown>;
              const status = (e.status ?? 'unknown') as string;
              const summary = (e.summary ?? '') as string;
              const isOk = status === 'DONE';
              setActivityLog((prev) => [
                ...prev,
                {
                  id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                  timestamp: Date.now(),
                  type: 'agent_done',
                  label: isOk ? `✅ agent done` : `⚠️ agent ${status}`,
                  detail: summary || undefined,
                  status: isOk ? 'ok' : 'error',
                },
              ]);
            } else if (event.type === 'file_artifact') {
              const e = event as { type: string; id?: string; name?: string; content?: unknown; messageId?: string | null };
              const name = e.name ?? '';
              if (name.startsWith('dashboard-spec')) {
                const raw = typeof e.content === 'string'
                  ? e.content
                  : JSON.stringify(e.content ?? '');
                const artifactId = e.id ?? `artifact-${Date.now()}`;
                upsertArtifact({
                  id: artifactId,
                  name,
                  content: raw,
                  messageId: e.messageId ?? null,
                });
                streamArtifactIds.push(artifactId);
              }
            } else if (event.type === 'task_meta') {
              // LLM updated task title via set_memory — refresh sidebar
              setSidebarRefreshKey((k) => k + 1);
            } else if (event.type === 'stream_error') {
              showToast(event.message as string, 'error');
            }
            // 'done' — stream finished
          }
        }

        // Finalize: add assistant message
        if (assistantText) {
          // Fallback: extract dashboard spec from LLM text if no file_artifact was received
          if (streamArtifactIds.length === 0) {
            const extracted = extractDashboardSpec(assistantText);
            if (extracted) {
              const syntheticId = `_extracted-${Date.now()}`;
              upsertArtifact({
                id: syntheticId,
                name: 'dashboard-spec.json',
                content: JSON.stringify(extracted),
              });
              streamArtifactIds.push(syntheticId);
            }
          }

          // Strip internal agent artifacts from displayed text.
          const displayText = assistantText
            // Dashboard-spec / JSON / HTML code blocks (existing)
            .replace(/```dashboard-spec\s*\n[\s\S]*?\n```/g, '')
            .replace(/```json\s*\n\{[\s\S]*?"dashboardId"[\s\S]*?\n```/g, '')
            .replace(/```html[\s\S]*?```/g, '[Dashboard code rendered in workspace]')
            // Agent Status/Summary lines — internal markers, not for user
            .replace(/\*\*Status:\*\*\s*(DONE|WAIT|FAIL)\s*/gi, '')
            .replace(/\*\*Summary:\*\*\s*[^\n]*/g, '')
            // Markdown tables (agent report format: | Property | Value | ...)
            .replace(/(?:^|\n)(?:\|[^\n]+\|\n)+(?:\|[-| :]+\|\n)(?:\|[^\n]+\|\n?)+/g, '')
            // Validation Report / Analysis section headers
            .replace(/^##\s*(Validation Report|Analysis)\s*$/gm, '')
            // Clean up excessive blank lines left by removals
            .replace(/\n{3,}/g, '\n\n')
            .trim();
          setMessages((current) => [...current, {
            role: 'assistant',
            content: displayText,
            artifactIds: streamArtifactIds.length > 0 ? [...streamArtifactIds] : undefined,
          }]);
        } else if (selectedSpec) {
          setMessages((current) => [
            ...current,
            {
              role: 'assistant',
              content: `I created a dashboard with ${selectedSpec.charts.length} charts. Review it in the workspace.`,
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
    [messages, isProcessing, localFile, uploadedFile, selectedModel, upsertArtifact],
  );

  function handleReset() {
    abortRef.current?.abort();
    setLocalFile(null);
    setUploadedFile(null);
    resetArtifacts();
    setMessages([]);
    setInputValue('');
    setStreamingText('');
    setActivityLog([]);
    setTaskId(null);
    setHasEverHadDashboard(false);
    setShowHistory(true);
    setShowSidebar(true);
    try { localStorage.removeItem('ds471_lastTaskId'); } catch {}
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
  const compactModelLabel = modelLabel.replace(/\s+Cloud$/, '');

  /* ────────────────────────────────────────────────────────────────── */
  /*  LANDING / HERO STATE                                             */
  /* ────────────────────────────────────────────────────────────────── */

  if (!hasStarted) {
    return (
      <div
        className="relative flex h-screen overflow-hidden"
        style={{ backgroundColor: 'var(--surface-1)', color: 'var(--on-surface)' }}
        onDragEnter={handleDragEnter}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {/* Dashboard history sidebar */}
        <DashboardHistorySidebar
          activeTaskId={taskId}
          onSelectTask={(id) => loadTask(id)}
          onSelectArchived={handleSelectArchived}
          onNewDashboard={handleReset}
          isOpen={showHistory}
          onToggle={() => setShowHistory((v) => !v)}
          refreshKey={sidebarRefreshKey}
        />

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

        {/* Toast */}
        {toast && (
          <div
            className="fixed left-1/2 top-5 z-50 -translate-x-1/2 rounded-xl border px-4 py-2.5 text-sm font-medium shadow-lg"
            style={{
              borderColor: toast.type === 'error' ? '#fca5a5' : toast.type === 'success' ? '#86efac' : 'var(--border-subtle)',
              backgroundColor: 'var(--surface-0)',
              color: 'var(--on-surface)',
            }}
          >
            {toast.message}
          </div>
        )}

        {/* Drag overlay */}
        {isDraggingFile && (
          <div className="absolute inset-0 z-40 flex items-center justify-center p-6" style={{ backgroundColor: 'rgba(0,0,0,0.3)', backdropFilter: 'blur(4px)' }}>
            <div className="w-full max-w-sm rounded-2xl border-2 border-dashed p-8 text-center shadow-xl" style={{ borderColor: 'var(--accent)', backgroundColor: 'var(--surface-0)' }}>
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl" style={{ backgroundColor: 'var(--accent-faint)', color: 'var(--accent)' }}>
                <IconFile className="h-7 w-7" />
              </div>
              <p className="text-base font-semibold" style={{ color: 'var(--on-surface)' }}>Drop your data file here</p>
              <p className="mt-1 text-sm" style={{ color: 'var(--on-surface-faint)' }}>CSV, XLSX, and XLS files are supported.</p>
            </div>
          </div>
        )}

        {/* Top-right controls */}
        <div className="absolute right-5 top-5 z-10 flex items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex h-9 w-9 items-center justify-center rounded-full transition-colors"
            style={{ color: 'var(--on-surface-dim)' }}
            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--surface-2)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
            title="Upload data file"
          >
            <IconPaperclip className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            className="flex h-9 w-9 items-center justify-center rounded-full transition-colors"
            style={{ color: 'var(--on-surface-dim)' }}
            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--surface-2)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? <IconSun className="h-5 w-5" /> : <IconMoon className="h-5 w-5" />}
          </button>
        </div>

        {/* Center content */}
        <main className="relative flex min-h-0 flex-1 flex-col items-center justify-center px-5 pb-28 pt-16 text-center sm:pb-36">
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl" style={{ color: 'var(--on-surface)' }}>
            Where should we begin?
          </h1>
          <p className="mt-3 text-base" style={{ color: 'var(--on-surface-faint)' }}>
            Upload data or ask anything to get started.
          </p>

          <div className="mt-10 w-full max-w-3xl">
            {/* File indicator */}
            {(localFile || uploadedFile) && (
              <div className="mx-auto mb-3 flex max-w-lg items-center justify-between gap-3 rounded-full border px-4 py-2 text-sm" style={{ borderColor: '#86efac', backgroundColor: 'color-mix(in srgb, var(--surface-0) 85%, transparent)', color: '#16a34a' }}>
                <div className="flex min-w-0 items-center gap-2">
                  <IconFile className="h-4 w-4 shrink-0" />
                  <span className="truncate font-medium">{(localFile || uploadedFile)?.name}</span>
                  {isUploading && <span className="shrink-0" style={{ color: '#16a34a' }}>(uploading...)</span>}
                </div>
                <button
                  type="button"
                  onClick={handleRemoveFile}
                  className="rounded-full p-1 transition-colors"
                  style={{ color: '#16a34a' }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--surface-2)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                  title="Remove file"
                >
                  <IconX className="h-4 w-4" />
                </button>
              </div>
            )}

            {/* Input bar */}
            <div
              className="flex h-16 items-center gap-2 rounded-full px-4 shadow-lg transition"
              style={{
                backgroundColor: 'var(--surface-0)',
                border: '1px solid var(--input-ring)',
              }}
            >
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-40"
                style={{ color: 'var(--on-surface)' }}
                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--surface-2)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                title="Upload data file"
              >
                <IconPlus className="h-5 w-5" />
              </button>

              <input
                type="text"
                value={inputValue}
                disabled={isProcessing || isUploading}
                onChange={(event) => setInputValue(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') handleSendMessage(inputValue);
                }}
                placeholder="Ask anything"
                className="min-w-0 flex-1 bg-transparent text-base outline-none sm:text-lg"
                style={{ color: 'var(--on-surface)' }}
              />

              {/* Model selector */}
              <div className="relative shrink-0" ref={dropdownRef}>
                <button
                  type="button"
                  onClick={() => setShowModelDropdown((open) => !open)}
                  className="hidden items-center gap-2 rounded-full px-3 py-2 text-base font-medium transition-colors sm:flex"
                  style={{ color: 'var(--on-surface)' }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--surface-2)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                  title={modelLabel}
                >
                  {compactModelLabel}
                  <svg className="h-4 w-4" style={{ color: 'var(--on-surface-dim)' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </button>

                {showModelDropdown && (
                  <div
                    className="absolute right-0 top-12 z-20 w-60 rounded-xl border p-1 shadow-lg"
                    style={{ backgroundColor: 'var(--surface-0)', borderColor: 'var(--border-subtle)' }}
                  >
                    {MODEL_OPTIONS.map((model) => (
                      <button
                        key={model.id}
                        type="button"
                        onClick={() => {
                          setSelectedModel(model.id);
                          setShowModelDropdown(false);
                        }}
                        className="w-full rounded-lg px-3 py-2 text-left text-sm transition-colors"
                        style={{
                          backgroundColor: selectedModel === model.id ? 'var(--accent-faint)' : 'transparent',
                          color: selectedModel === model.id ? 'var(--accent)' : 'var(--on-surface)',
                          fontWeight: selectedModel === model.id ? 600 : 400,
                        }}
                        onMouseEnter={(e) => { if (selectedModel !== model.id) e.currentTarget.style.backgroundColor = 'var(--surface-2)'; }}
                        onMouseLeave={(e) => { if (selectedModel !== model.id) e.currentTarget.style.backgroundColor = 'transparent'; }}
                      >
                        {model.label}
                        <span className="ml-2 text-xs" style={{ color: 'var(--on-surface-faint)' }}>{model.id}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Send / Mic button */}
              {inputValue.trim() ? (
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => handleSendMessage(inputValue)}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                  style={{ backgroundColor: 'var(--accent)' }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--accent-hover)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'var(--accent)'; }}
                  title="Send"
                >
                  <IconSend className="h-5 w-5" />
                </button>
              ) : (
                <button
                  type="button"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors"
                  style={{ color: 'var(--on-surface-dim)' }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--surface-2)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                  title="Voice input"
                >
                  <IconMicrophone className="h-5 w-5" />
                </button>
              )}
            </div>
          </div>
        </main>
      </div>
    );
  }

  /* ────────────────────────────────────────────────────────────────── */
  /*  ACTIVE CHAT STATE (with or without dashboard)                     */
  /* ────────────────────────────────────────────────────────────────── */

  const chatPanel = (
    <div
      className="flex h-full min-h-0 flex-col"
      style={{ backgroundColor: selectedSpec ? 'var(--surface-0)' : 'var(--surface-1)' }}
    >
      {/* ── Chat header ── */}
      <div
        className="flex items-center justify-between px-4 py-3"
        style={{ borderBottom: selectedSpec ? '1px solid var(--border-subtle)' : 'none' }}
      >
        <div className="flex min-w-0 items-center gap-2">
          {selectedSpec && (
            <div className="flex h-8 w-8 items-center justify-center rounded-lg text-white shadow-sm" style={{ backgroundColor: 'var(--accent)' }}>
              <IconDashboard className="h-4 w-4" />
            </div>
          )}
          <div className="min-w-0">
            <p className={`truncate font-semibold ${selectedSpec ? 'text-sm' : 'text-base'}`} style={{ color: 'var(--on-surface)' }}>
              AI Dashboard
            </p>
            <p className="truncate text-xs" style={{ color: 'var(--on-surface-faint)' }}>{modelLabel}</p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {/* Theme toggle */}
          <button
            type="button"
            onClick={toggleTheme}
            className="rounded-lg p-2 transition-colors"
            style={{ color: 'var(--on-surface-dim)' }}
            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--surface-2)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
          >
            {theme === 'dark' ? <IconSun className="h-4 w-4" /> : <IconMoon className="h-4 w-4" />}
          </button>

          {/* New workspace */}
          <button
            type="button"
            onClick={handleReset}
            className="rounded-lg p-2 transition-colors"
            style={{ color: 'var(--on-surface-dim)' }}
            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--surface-2)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
            title="New workspace"
          >
            <IconPlus className="h-4 w-4" />
          </button>

          {selectedSpec && (
            <button
              type="button"
              onClick={() => setShowSidebar(false)}
              className="hidden rounded-lg p-2 transition-colors lg:block"
              style={{ color: 'var(--on-surface-dim)' }}
              onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--surface-2)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
              title="Collapse chat"
            >
              <IconChevronLeft className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* ── Messages area ── */}
      <div className={`flex-1 overflow-y-auto custom-scrollbar ${selectedSpec ? 'p-4' : 'px-4 pb-6 pt-5'}`}>
        <div className={selectedSpec ? 'space-y-4' : 'mx-auto flex w-full max-w-3xl flex-col gap-5'}>
          {messages.length === 0 ? (
            <div className="flex h-full min-h-64 flex-col items-center justify-center text-center">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--on-surface-faint)' }}>
                <svg className="h-7 w-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M8 10h8M8 14h5m8-2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <p className="text-sm font-medium" style={{ color: 'var(--on-surface)' }}>Upload data and ask for a dashboard.</p>
              <p className="mt-1 max-w-xs text-xs leading-5" style={{ color: 'var(--on-surface-faint)' }}>
                The AI will generate charts from your actual data file.
              </p>
            </div>
          ) : (
            messages.map((message, index) => {
              const artifactCards = message.role === 'assistant' && message.artifactIds
                ? message.artifactIds
                    .map((aid) => sessionArtifacts.find((a) => a.id === aid))
                    .filter((a): a is typeof sessionArtifacts[number] => a != null && a.parsed != null)
                : [];

              return (
                <div key={`${message.role}-${index}`} className="flex flex-col gap-1.5">
                  {/* Message bubble */}
                  <div className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    {message.role === 'assistant' && (
                      <div className="mr-2 mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: 'var(--accent-faint)', color: 'var(--accent)' }}>
                        <IconDashboard className="h-3.5 w-3.5" />
                      </div>
                    )}
                    <div
                      className={`whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-6 ${
                        message.role === 'user'
                          ? 'max-w-[84%] rounded-br-lg'
                          : 'max-w-[84%] rounded-bl-lg'
                      }`}
                      style={{
                        backgroundColor: message.role === 'user' ? 'var(--user-bubble-bg)' : 'var(--surface-2)',
                        color: message.role === 'user' ? 'var(--user-bubble-text)' : 'var(--on-surface)',
                      }}
                    >
                      {message.content}
                    </div>
                  </div>
                  {artifactCards.length > 0 && (
                    <div className="flex flex-col gap-1.5 pl-9">
                      {artifactCards.map((artifact) => (
                        <DashboardArtifactCard
                          key={artifact.id}
                          artifact={artifact}
                          isSelected={selectedArtifactId === artifact.id}
                          onClick={(id) => setSelectedArtifactId(id)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}

          {/* Activity log — shows tool calls, agent events */}
          {activityLog.length > 0 && (
            <div className="mx-auto w-full max-w-3xl">
              <button
                type="button"
                onClick={() => setShowActivityLog((v) => !v)}
                className="flex items-center gap-1.5 text-xs font-medium transition"
                style={{ color: 'var(--on-surface-dim)' }}
              >
                <svg className={`h-3 w-3 transition-transform ${showActivityLog ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
                Activity ({activityLog.length})
              </button>
              {showActivityLog && (
                <div className="mt-1.5 max-h-52 overflow-y-auto rounded-lg border text-xs" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--surface-1)' }}>
                  {activityLog.map((entry) => (
                    <div key={entry.id} className="flex items-start gap-2 border-b px-3 py-1.5 last:border-b-0" style={{ borderColor: 'var(--border-subtle)' }}>
                      <span
                        className={`mt-0.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full ${
                          entry.status === 'running' ? 'animate-pulse' : ''
                        }`}
                        style={{
                          backgroundColor: entry.status === 'running' ? 'var(--accent)' : entry.status === 'ok' ? '#22c55e' : entry.status === 'error' ? '#ef4444' : 'var(--surface-4)',
                        }}
                      />
                      <div className="min-w-0 flex-1">
                        <span className="font-medium" style={{ color: 'var(--on-surface)' }}>{entry.label}</span>
                        {entry.detail && (
                          <p className="mt-0.5 break-all leading-4" style={{ color: 'var(--on-surface-dim)' }}>{entry.detail}</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Streaming text */}
          {isProcessing && streamingText && (
            <div className="flex justify-start">
              <div className="mr-2 mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: 'var(--accent-faint)', color: 'var(--accent)' }}>
                <IconDashboard className="h-3.5 w-3.5" />
              </div>
              <div
                className="whitespace-pre-wrap rounded-2xl rounded-bl-lg px-4 py-3 text-sm leading-6"
                style={{ backgroundColor: 'var(--surface-2)', color: 'var(--on-surface)' }}
              >
                {streamingText}
                <span className="ml-0.5 inline-block h-4 w-0.5 animate-pulse align-text-bottom" style={{ backgroundColor: 'var(--accent)' }} />
              </div>
            </div>
          )}

          {/* Loading dots */}
          {isProcessing && !streamingText && (
            <div className="flex justify-start">
              <div className="mr-2 mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: 'var(--accent-faint)', color: 'var(--accent)' }}>
                <IconDashboard className="h-3.5 w-3.5" />
              </div>
              <div className="rounded-2xl rounded-bl-lg px-4 py-3" style={{ backgroundColor: 'var(--surface-2)' }}>
                <div className="flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full" style={{ backgroundColor: 'var(--on-surface-faint)' }} />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full" style={{ backgroundColor: 'var(--on-surface-faint)', animationDelay: '150ms' }} />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full" style={{ backgroundColor: 'var(--on-surface-faint)', animationDelay: '300ms' }} />
                </div>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* ── Input bar (pinned to bottom) ── */}
      <div
        className="p-4"
        style={{
          backgroundColor: selectedSpec ? 'var(--surface-0)' : 'transparent',
          borderTop: selectedSpec ? '1px solid var(--border-subtle)' : 'none',
        }}
      >
        {/* File indicator */}
        {(localFile || uploadedFile) && (
          <div className="mx-auto mb-3 flex max-w-3xl items-center justify-between gap-3 rounded-full border px-4 py-2 text-xs shadow-sm" style={{ borderColor: '#86efac', backgroundColor: 'color-mix(in srgb, var(--surface-0) 85%, transparent)', color: '#16a34a' }}>
            <div className="flex min-w-0 items-center gap-2">
              <IconFile className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate font-medium">{(localFile || uploadedFile)?.name}</span>
              {isUploading && <span style={{ color: '#16a34a' }}>(uploading...)</span>}
            </div>
            <button
              type="button"
              onClick={handleRemoveFile}
              className="rounded-md p-1 transition-colors"
              style={{ color: '#16a34a' }}
              onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--surface-2)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
              title="Remove file"
            >
              <IconX className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div
          className="mx-auto flex max-w-3xl items-center gap-2 rounded-2xl px-3 py-2 transition"
          style={{
            backgroundColor: 'var(--surface-0)',
            border: '1px solid var(--input-ring)',
            boxShadow: selectedSpec ? 'none' : '0 10px 30px rgba(0,0,0,0.1)',
          }}
        >
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
            className={`shrink-0 transition-colors disabled:opacity-40 ${
              selectedSpec ? 'rounded-lg p-2' : 'flex h-10 w-10 items-center justify-center rounded-full'
            }`}
            style={{ color: 'var(--on-surface-dim)' }}
            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--surface-2)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
            title="Attach data file"
          >
            <IconPlus className={selectedSpec ? 'h-4 w-4' : 'h-5 w-5'} />
          </button>

          <input
            type="text"
            value={inputValue}
            disabled={isProcessing || isUploading}
            onChange={(event) => setInputValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') handleSendMessage(inputValue);
            }}
            placeholder={selectedSpec ? 'Ask the AI to analyze your data...' : 'Ask anything'}
            className={`min-w-0 flex-1 bg-transparent outline-none placeholder:text-[var(--on-surface-faint)] ${
              selectedSpec ? 'text-sm' : 'text-base sm:text-lg'
            }`}
            style={{ color: 'var(--on-surface)' }}
          />

          <button
            type="button"
            disabled={isProcessing || !inputValue.trim()}
            onClick={() => handleSendMessage(inputValue)}
            className="flex shrink-0 items-center justify-center rounded-full text-white transition-colors disabled:cursor-not-allowed disabled:opacity-40"
            style={{ backgroundColor: 'var(--accent)' }}
            onMouseEnter={(e) => { if (!e.currentTarget.disabled) e.currentTarget.style.backgroundColor = 'var(--accent-hover)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'var(--accent)'; }}
            title="Send"
          >
            {selectedSpec ? (
              <span className="flex h-8 w-8 items-center justify-center">
                <IconSend className="h-4 w-4" />
              </span>
            ) : (
              <span className="flex h-10 w-10 items-center justify-center">
                <IconSend className="h-5 w-5" />
              </span>
            )}
          </button>
        </div>
      </div>
    </div>
  );

  /* ────────────────────────────────────────────────────────────────── */
  /*  LAYOUT: chat-only (no dashboard yet)                              */
  /* ────────────────────────────────────────────────────────────────── */

  if (!selectedSpec) {
    return (
      <div
        className="relative flex h-screen overflow-hidden"
        style={{ backgroundColor: 'var(--surface-1)', color: 'var(--on-surface)' }}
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
          <div
            className="fixed left-1/2 top-5 z-50 -translate-x-1/2 rounded-xl border px-4 py-2.5 text-sm font-medium shadow-lg"
            style={{
              borderColor: toast.type === 'error' ? '#fca5a5' : toast.type === 'success' ? '#86efac' : 'var(--border-subtle)',
              backgroundColor: 'var(--surface-0)',
              color: 'var(--on-surface)',
            }}
          >
            {toast.message}
          </div>
        )}

        {isDraggingFile && (
          <div className="absolute inset-0 z-40 flex items-center justify-center p-6" style={{ backgroundColor: 'rgba(0,0,0,0.3)', backdropFilter: 'blur(4px)' }}>
            <div className="w-full max-w-sm rounded-2xl border-2 border-dashed p-8 text-center shadow-xl" style={{ borderColor: 'var(--accent)', backgroundColor: 'var(--surface-0)' }}>
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl" style={{ backgroundColor: 'var(--accent-faint)', color: 'var(--accent)' }}>
                <IconFile className="h-7 w-7" />
              </div>
              <p className="text-base font-semibold" style={{ color: 'var(--on-surface)' }}>Drop your data file here</p>
              <p className="mt-1 text-sm" style={{ color: 'var(--on-surface-faint)' }}>CSV, XLSX, and XLS files are supported.</p>
            </div>
          </div>
        )}

        {/* Dashboard history sidebar */}
        <DashboardHistorySidebar
          activeTaskId={taskId}
          onSelectTask={(id) => loadTask(id)}
          onSelectArchived={handleSelectArchived}
          onNewDashboard={handleReset}
          isOpen={showHistory}
          onToggle={() => setShowHistory((v) => !v)}
          refreshKey={sidebarRefreshKey}
        />

        <main className="flex h-screen min-h-0 flex-1 flex-col">
          {chatPanel}
        </main>
      </div>
    );
  }

  /* ────────────────────────────────────────────────────────────────── */
  /*  LAYOUT: split view (dashboard + chat)                             */
  /* ────────────────────────────────────────────────────────────────── */

  return (
    <div
      className="relative flex h-screen overflow-hidden"
      style={{ backgroundColor: 'var(--surface-1)', color: 'var(--on-surface)' }}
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
        <div
          className="fixed left-1/2 top-5 z-50 -translate-x-1/2 rounded-xl border px-4 py-2.5 text-sm font-medium shadow-lg"
          style={{
            borderColor: toast.type === 'error' ? '#fca5a5' : toast.type === 'success' ? '#86efac' : 'var(--border-subtle)',
            backgroundColor: 'var(--surface-0)',
            color: 'var(--on-surface)',
          }}
        >
          {toast.message}
        </div>
      )}

      {isDraggingFile && (
        <div className="absolute inset-0 z-40 flex items-center justify-center p-6" style={{ backgroundColor: 'rgba(0,0,0,0.3)', backdropFilter: 'blur(4px)' }}>
          <div className="w-full max-w-sm rounded-2xl border-2 border-dashed p-8 text-center shadow-xl" style={{ borderColor: 'var(--accent)', backgroundColor: 'var(--surface-0)' }}>
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl" style={{ backgroundColor: 'var(--accent-faint)', color: 'var(--accent)' }}>
              <IconFile className="h-7 w-7" />
            </div>
            <p className="text-base font-semibold" style={{ color: 'var(--on-surface)' }}>Drop your data file here</p>
            <p className="mt-1 text-sm" style={{ color: 'var(--on-surface-faint)' }}>CSV, XLSX, and XLS files are supported.</p>
          </div>
        </div>
      )}

      {/* Dashboard history sidebar */}
      <DashboardHistorySidebar
        activeTaskId={taskId}
        onSelectTask={(id) => loadTask(id)}
        onSelectArchived={handleSelectArchived}
        onNewDashboard={handleReset}
        isOpen={showHistory}
        onToggle={() => setShowHistory((v) => !v)}
        refreshKey={sidebarRefreshKey}
      />

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {showSidebar && <aside className="h-[45vh] border-b lg:h-screen lg:w-96 lg:border-b-0 lg:border-r" style={{ borderColor: 'var(--border-subtle)' }}>{chatPanel}</aside>}

        <section className="flex min-h-0 flex-1 flex-col">
          <header className="flex items-center justify-between gap-3 border-b px-5 py-4" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--surface-0)' }}>
            <div className="flex min-w-0 items-center gap-3">
              {!showSidebar && (
                <button
                  type="button"
                  onClick={() => setShowSidebar(true)}
                  className="rounded-lg border p-2 transition-colors"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--on-surface-dim)' }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--surface-2)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                  title="Open chat"
                >
                  <IconChevronRight className="h-4 w-4" />
                </button>
              )}
              <div className="min-w-0">
                <h2 className="truncate text-base font-semibold" style={{ color: 'var(--on-surface)' }}>{selectedSpec?.title ?? 'Dashboard'}</h2>
                <p className="text-xs" style={{ color: 'var(--on-surface-faint)' }}>{selectedSpec?.charts.length ?? 0} charts generated</p>
              </div>
            </div>

            {(localFile || uploadedFile) && (
              <span className="hidden max-w-52 truncate rounded-lg px-3 py-2 text-xs font-medium sm:block" style={{ backgroundColor: '#dcfce7', color: '#16a34a' }}>
                {(localFile || uploadedFile)?.name}
              </span>
            )}
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 custom-scrollbar" style={{ backgroundColor: 'var(--surface-1)' }}>
            {selectedSpec ? (
              <DashboardViewer spec={selectedSpec} />
            ) : taskId ? (
              <div className="flex h-full items-center justify-center">
                <div className="text-center">
                  <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-t-transparent" style={{ borderColor: 'var(--surface-3)', borderTopColor: 'var(--accent)' }} />
                  <p className="text-sm" style={{ color: 'var(--on-surface-faint)' }}>Loading dashboard...</p>
                </div>
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}