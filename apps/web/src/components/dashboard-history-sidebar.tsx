'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

interface TaskSummary {
  id: string;
  title: string;
  type: string;
  createdAt: string;
  updatedAt: string;
  hasDashboard: boolean;
  dashboardCount: number;
  hasArchivedDashboards: boolean;
}

interface ArchivedDashboard {
  id: string;
  name: string;
  content: string;
  updatedAt: string;
}

interface DashboardHistorySidebarProps {
  /** Currently active task ID */
  activeTaskId: string | null;
  /** Called when user clicks a task to load its latest dashboard */
  onSelectTask: (taskId: string) => void;
  /** Called when user clicks an archived dashboard */
  onSelectArchived: (taskId: string, artifact: ArchivedDashboard) => void;
  /** Called when user wants to start a new dashboard */
  onNewDashboard: () => void;
  /** Whether sidebar is expanded or collapsed */
  isOpen: boolean;
  /** Toggle sidebar expanded/collapsed */
  onToggle: () => void;
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

/** Format a date relative to now */
function relativeDate(iso: string): string {
  const now = Date.now();
  const then = new Date(iso).getTime();
  const diffSec = Math.max(0, Math.floor((now - then) / 1000));

  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 172800) return 'Yesterday';

  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** Extract version number from archived dashboard name like "dashboard-spec.v3.json" */
function versionLabel(name: string): string {
  const match = name.match(/^dashboard-spec\.v(\d+)\.json$/);
  return match ? `v${match[1]}` : name.replace(/^dashboard-spec\./, '').replace(/\.json$/, '');
}

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export function DashboardHistorySidebar({
  activeTaskId,
  onSelectTask,
  onSelectArchived,
  onNewDashboard,
  isOpen,
  onToggle,
}: DashboardHistorySidebarProps) {
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [expandedTask, setExpandedTask] = useState<string | null>(null);
  const [archivedCache, setArchivedCache] = useState<Record<string, ArchivedDashboard[]>>({});
  const [loadingArchived, setLoadingArchived] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  const fetchTasks = useCallback(async () => {
    try {
      const res = await fetch('/api/tasks?type=dashboard');
      if (!res.ok) return;
      const data = await res.json();
      setTasks(data.tasks ?? []);
    } catch {
      // non-critical
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  useEffect(() => {
    if (activeTaskId) fetchTasks();
  }, [activeTaskId, fetchTasks]);

  const handleDelete = useCallback(
    async (e: React.MouseEvent, taskId: string) => {
      e.stopPropagation();
      if (deleting) return;
      setDeleting(taskId);
      try {
        const res = await fetch(`/api/tasks/${taskId}`, { method: 'DELETE' });
        if (res.ok) {
          setTasks((prev) => prev.filter((t) => t.id !== taskId));
          setArchivedCache((prev) => {
            const next = { ...prev };
            delete next[taskId];
            return next;
          });
          if (taskId === activeTaskId) onNewDashboard();
        }
      } catch {
        // silently fail
      } finally {
        setDeleting(null);
      }
    },
    [deleting, activeTaskId, onNewDashboard],
  );

  /** Toggle expanded state and lazy-load archived dashboards */
  const toggleArchived = useCallback(
    async (taskId: string) => {
      if (expandedTask === taskId) {
        setExpandedTask(null);
        return;
      }
      setExpandedTask(taskId);

      // Already cached
      if (archivedCache[taskId]) return;

      setLoadingArchived(taskId);
      try {
        const res = await fetch(`/api/tasks/${taskId}`);
        if (!res.ok) return;
        const data = await res.json();
        const archived: ArchivedDashboard[] = data.archivedDashboards ?? [];
        setArchivedCache((prev) => ({ ...prev, [taskId]: archived }));
      } catch {
        // non-critical
      } finally {
        setLoadingArchived(null);
      }
    },
    [expandedTask, archivedCache],
  );

  // Filter by search
  const filtered = search.trim()
    ? tasks.filter((t) => t.title.toLowerCase().includes(search.toLowerCase()))
    : tasks;

  // Group: Today / Yesterday / Older
  const now = Date.now();
  const today: TaskSummary[] = [];
  const yesterday: TaskSummary[] = [];
  const older: TaskSummary[] = [];

  for (const t of filtered) {
    const diff = now - new Date(t.updatedAt).getTime();
    const days = Math.floor(diff / 86400000);
    if (days < 1) today.push(t);
    else if (days < 2) yesterday.push(t);
    else older.push(t);
  }

  const groups = [
    { label: 'Today', items: today },
    { label: 'Yesterday', items: yesterday },
    { label: 'Older', items: older },
  ].filter((g) => g.items.length > 0);

  /* ---- Render ---- */
  return (
    <aside
      className="flex h-full shrink-0 flex-col border-r border-slate-200 bg-white transition-[width] duration-300 ease-in-out"
      style={{ width: isOpen ? 280 : 52 }}
    >
      {/* ── Header ── */}
      <div className="flex h-12 shrink-0 items-center border-b border-slate-100 px-2">
        {/* Toggle button */}
        <button
          type="button"
          onClick={onToggle}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          title={isOpen ? 'Collapse sidebar' : 'Expand sidebar'}
        >
          <svg
            className={`h-4 w-4 transition-transform duration-200 ${isOpen ? '' : 'rotate-180'}`}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
        </button>

        {/* Title — only when expanded */}
        {isOpen && (
          <h3 className="ml-1 text-sm font-semibold text-slate-800">History</h3>
        )}

        {/* New button */}
        {isOpen ? (
          <button
            type="button"
            onClick={onNewDashboard}
            className="ml-auto flex h-7 items-center gap-1 rounded-md bg-blue-600 px-2 text-xs font-medium text-white shadow-sm transition-colors hover:bg-blue-700 active:scale-[0.97]"
            title="New dashboard"
          >
            <svg className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M12 5v14m7-7H5" />
            </svg>
            New
          </button>
        ) : (
          <button
            type="button"
            onClick={onNewDashboard}
            className="mt-2 flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-blue-50 hover:text-blue-600"
            title="New dashboard"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 5v14m7-7H5" />
            </svg>
          </button>
        )}
      </div>

      {/* ── Collapsed: icon strip ── */}
      {!isOpen && (
        <div className="flex flex-1 flex-col items-center gap-1 overflow-y-auto px-1.5 py-2">
          {loading ? (
            <div className="mt-4 h-5 w-5 animate-spin rounded-full border-2 border-slate-200 border-t-blue-600" />
          ) : (
            tasks.slice(0, 8).map((task) => {
              const isActive = task.id === activeTaskId;
              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => onSelectTask(task.id)}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                    isActive
                      ? 'bg-blue-50 text-blue-600'
                      : 'text-slate-400 hover:bg-slate-50 hover:text-slate-600'
                  }`}
                  title={task.title}
                >
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${
                      isActive
                        ? 'bg-blue-600'
                        : task.hasDashboard
                          ? 'bg-emerald-500'
                          : 'bg-slate-300'
                    }`}
                  />
                </button>
              );
            })
          )}
          {tasks.length > 8 && (
            <span className="mt-1 text-[10px] text-slate-400">+{tasks.length - 8}</span>
          )}
        </div>
      )}

      {/* ── Expanded: full content ── */}
      {isOpen && (
        <>
          {/* Search */}
          {tasks.length > 3 && (
            <div className="shrink-0 border-b border-slate-100 px-3 py-2">
              <div className="relative">
                <svg className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search..."
                  className="h-7 w-full rounded-md border border-slate-200 bg-slate-50 pl-7 pr-2 text-xs text-slate-800 outline-none placeholder:text-slate-400 transition focus:border-blue-300 focus:bg-white focus:ring-1 focus:ring-blue-100"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600"
                  >
                    <svg className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Task list */}
          <div className="min-h-0 flex-1 overflow-y-auto" ref={listRef}>
            {loading ? (
              <div className="flex flex-col items-center justify-center py-12">
                <div className="h-5 w-5 animate-spin rounded-full border-2 border-slate-200 border-t-blue-600" />
                <p className="mt-2 text-xs text-slate-400">Loading...</p>
              </div>
            ) : tasks.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100">
                  <svg className="h-5 w-5 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                </div>
                <p className="text-sm font-medium text-slate-600">No dashboards yet</p>
                <p className="mt-1 text-xs leading-5 text-slate-400">
                  Upload data and ask the AI to create your first dashboard.
                </p>
                <button
                  type="button"
                  onClick={onNewDashboard}
                  className="mt-3 flex h-7 items-center gap-1 rounded-md bg-blue-600 px-2.5 text-xs font-medium text-white shadow-sm transition hover:bg-blue-700 active:scale-[0.97]"
                >
                  <svg className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M12 5v14m7-7H5" />
                  </svg>
                  Create
                </button>
              </div>
            ) : filtered.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <p className="text-xs text-slate-400">No dashboards match &ldquo;{search}&rdquo;</p>
              </div>
            ) : (
              <nav aria-label="Dashboard history" className="py-1">
                {groups.map((group) => (
                  <div key={group.label} className="mb-0.5">
                    <div className="sticky top-0 z-10 bg-white/90 px-3 py-1 backdrop-blur-sm">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        {group.label}
                      </p>
                    </div>
                    <ul role="list" className="px-1.5">
                      {group.items.map((task) => {
                        const isActive = task.id === activeTaskId;
                        const isExpanded = expandedTask === task.id;
                        return (
                          <li key={task.id}>
                            <button
                              type="button"
                              onClick={() => onSelectTask(task.id)}
                              data-active={isActive || undefined}
                              className={`group relative flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors duration-100 ${
                                isActive
                                  ? 'bg-blue-50 text-blue-900'
                                  : 'text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {/* Status dot */}
                              <span
                                className={`h-2 w-2 shrink-0 rounded-full ${
                                  isActive
                                    ? 'bg-blue-600 ring-2 ring-blue-200'
                                    : task.hasDashboard
                                      ? 'bg-emerald-500'
                                      : 'bg-slate-300'
                                }`}
                              />

                              {/* Title + meta */}
                              <div className="min-w-0 flex-1">
                                <p className={`truncate text-[13px] leading-snug ${
                                  isActive ? 'font-semibold' : 'font-medium'
                                }`}>
                                  {task.title}
                                </p>
                                <p className={`mt-0.5 flex items-center gap-1.5 text-[11px] leading-tight ${
                                  isActive ? 'text-blue-500' : 'text-slate-400'
                                }`}>
                                  <span>{relativeDate(task.updatedAt)}</span>
                                  {task.dashboardCount > 1 && (
                                    <span className="rounded bg-slate-100 px-1 py-px text-[10px] font-medium text-slate-500">
                                      {task.dashboardCount}v
                                    </span>
                                  )}
                                </p>
                              </div>

                              {/* Delete button */}
                              <span
                                role="button"
                                tabIndex={0}
                                onClick={(e) => handleDelete(e, task.id)}
                                onKeyDown={(e) => { if (e.key === 'Enter') handleDelete(e as unknown as React.MouseEvent, task.id); }}
                                aria-label={`Delete ${task.title}`}
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 transition-opacity duration-100 hover:bg-red-50 hover:text-red-500 ${
                                  isActive ? 'opacity-40 hover:opacity-100' : 'opacity-0 group-hover:opacity-100'
                                } ${deleting === task.id ? 'animate-pulse !opacity-100' : ''}`}
                              >
                                {deleting === task.id ? (
                                  <svg className="h-3 w-3 animate-spin" fill="none" viewBox="0 0 24 24">
                                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                                  </svg>
                                ) : (
                                  <svg className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                  </svg>
                                )}
                              </span>
                            </button>

                            {/* Expand button for archived versions */}
                            {task.hasArchivedDashboards && (
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); toggleArchived(task.id); }}
                                className={`ml-5 mt-0.5 flex items-center gap-1 px-1 py-0.5 text-[11px] transition-colors hover:text-slate-600 ${
                                  isExpanded ? 'text-blue-600' : 'text-slate-400'
                                }`}
                              >
                                <svg className={`h-3 w-3 transition-transform duration-200 ${isExpanded ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                                </svg>
                                {isExpanded ? 'Hide' : 'Show'} previous versions
                              </button>
                            )}

                            {/* Archived versions */}
                            {isExpanded && (
                              <div className="ml-5 mt-0.5 space-y-px">
                                {loadingArchived === task.id ? (
                                  <div className="flex items-center gap-1.5 px-2 py-1 text-[11px] text-slate-400">
                                    <div className="h-3 w-3 animate-spin rounded-full border border-slate-200 border-t-blue-500" />
                                    Loading...
                                  </div>
                                ) : (archivedCache[task.id] ?? []).length === 0 ? (
                                  <p className="px-2 py-1 text-[11px] text-slate-400">No previous versions</p>
                                ) : (
                                  (archivedCache[task.id] ?? []).map((artifact) => (
                                    <button
                                      key={artifact.id}
                                      type="button"
                                      onClick={() => onSelectArchived(task.id, artifact)}
                                      className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-[11px] text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-700"
                                    >
                                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-slate-300" />
                                      <span className="truncate">{versionLabel(artifact.name)}</span>
                                      <span className="ml-auto shrink-0 text-[10px] text-slate-400">
                                        {relativeDate(artifact.updatedAt)}
                                      </span>
                                    </button>
                                  ))
                                )}
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </nav>
            )}
          </div>

          {/* Footer */}
          {tasks.length > 0 && (
            <div className="shrink-0 border-t border-slate-100 px-3 py-2">
              <p className="text-[10px] text-slate-400">
                {tasks.filter((t) => t.hasDashboard).length} of {tasks.length} dashboards ready
              </p>
            </div>
          )}
        </>
      )}
    </aside>
  );
}