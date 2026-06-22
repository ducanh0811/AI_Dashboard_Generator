'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTheme } from '../lib/theme-provider';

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
/*  Icons (inline SVG components)                                      */
/* ------------------------------------------------------------------ */

function IconSidebarToggle({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
    </svg>
  );
}

function IconPlus({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M12 5v14m7-7H5" />
    </svg>
  );
}

function IconSearch({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg className={className} style={style} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
    </svg>
  );
}

function IconX({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg className={className} style={style} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
    </svg>
  );
}

function IconChevron({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
    </svg>
  );
}

function IconDocument({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg className={className} style={style} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
    </svg>
  );
}

function IconSpinner({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg className={className} style={style} fill="none" viewBox="0 0 24 24">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
    </svg>
  );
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
  const { theme } = useTheme();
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
      className="flex h-full shrink-0 flex-col border-r transition-[width] duration-300 ease-in-out"
      style={{
        width: isOpen ? 280 : 56,
        backgroundColor: 'var(--sidebar-bg)',
        borderColor: 'var(--sidebar-border)',
      }}
    >
      {/* ── Header ── */}
      <div className="flex h-12 shrink-0 items-center border-b px-2" style={{ borderColor: 'var(--border-subtle)' }}>
        {/* Toggle button */}
        <button
          type="button"
          onClick={onToggle}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-[var(--surface-2)]"
          style={{ color: 'var(--on-surface-dim)' }}
          title={isOpen ? 'Collapse sidebar' : 'Expand sidebar'}
        >
          <IconSidebarToggle className={`h-4 w-4 transition-transform duration-200 ${isOpen ? '' : 'rotate-180'}`} />
        </button>

        {/* Title — only when expanded */}
        {isOpen && (
          <h3 className="ml-1 text-sm font-semibold" style={{ color: 'var(--on-surface)' }}>History</h3>
        )}

        {/* New button */}
        {isOpen ? (
          <button
            type="button"
            onClick={onNewDashboard}
            className="ml-auto flex h-7 items-center gap-1 rounded-full px-3 text-xs font-medium text-white shadow-sm transition-colors active:scale-[0.97]"
            style={{ backgroundColor: 'var(--accent)' }}
            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--accent-hover)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'var(--accent)'; }}
            title="New dashboard"
          >
            <IconPlus className="h-3 w-3" />
            New
          </button>
        ) : (
          <button
            type="button"
            onClick={onNewDashboard}
            className="mt-2 flex h-8 w-8 items-center justify-center rounded-lg transition-colors"
            style={{ color: 'var(--accent)' }}
            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--accent-faint)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
            title="New dashboard"
          >
            <IconPlus className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* ── Collapsed: icon strip ── */}
      {!isOpen && (
        <div className="flex flex-1 flex-col items-center gap-1 overflow-y-auto px-1.5 py-2 custom-scrollbar">
          {loading ? (
            <IconSpinner className="mt-4 h-5 w-5 animate-spin" style={{ color: 'var(--accent)', borderTopColor: 'var(--surface-3)' }} />
          ) : (
            tasks.slice(0, 8).map((task) => {
              const isActive = task.id === activeTaskId;
              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => onSelectTask(task.id)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg transition-colors"
                  style={{
                    backgroundColor: isActive ? 'var(--accent-faint)' : 'transparent',
                    color: isActive ? 'var(--accent)' : 'var(--on-surface-faint)',
                  }}
                  title={task.title}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{
                      backgroundColor: isActive
                        ? 'var(--accent)'
                        : task.hasDashboard
                          ? '#22c55e' /* emerald-500 */
                          : 'var(--surface-4)',
                    }}
                  />
                </button>
              );
            })
          )}
          {tasks.length > 8 && (
            <span className="mt-1 text-[10px]" style={{ color: 'var(--on-surface-faint)' }}>+{tasks.length - 8}</span>
          )}
        </div>
      )}

      {/* ── Expanded: full content ── */}
      {isOpen && (
        <>
          {/* Search */}
          {tasks.length > 3 && (
            <div className="shrink-0 border-b px-3 py-2" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="relative">
                <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2" style={{ color: 'var(--on-surface-faint)' }} />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search..."
                  className="h-7 w-full rounded-md border pl-7 pr-7 text-xs outline-none transition focus:ring-1"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--on-surface)',
                  }}
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 transition-colors"
                    style={{ color: 'var(--on-surface-faint)' }}
                  >
                    <IconX className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Task list */}
          <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar" ref={listRef}>
            {loading ? (
              <div className="flex flex-col items-center justify-center py-12">
                <IconSpinner className="h-5 w-5 animate-spin" style={{ color: 'var(--accent)', borderTopColor: 'var(--surface-3)' }} />
                <p className="mt-2 text-xs" style={{ color: 'var(--on-surface-faint)' }}>Loading...</p>
              </div>
            ) : tasks.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl" style={{ backgroundColor: 'var(--surface-2)' }}>
                  <IconDocument className="h-5 w-5" style={{ color: 'var(--on-surface-faint)' }} />
                </div>
                <p className="text-sm font-medium" style={{ color: 'var(--on-surface)' }}>No dashboards yet</p>
                <p className="mt-1 text-xs leading-5" style={{ color: 'var(--on-surface-faint)' }}>
                  Upload data and ask the AI to create your first dashboard.
                </p>
                <button
                  type="button"
                  onClick={onNewDashboard}
                  className="mt-3 flex h-7 items-center gap-1 rounded-full px-3 text-xs font-medium text-white shadow-sm transition active:scale-[0.97]"
                  style={{ backgroundColor: 'var(--accent)' }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--accent-hover)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'var(--accent)'; }}
                >
                  <IconPlus className="h-3 w-3" />
                  Create
                </button>
              </div>
            ) : filtered.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <p className="text-xs" style={{ color: 'var(--on-surface-faint)' }}>No dashboards match &ldquo;{search}&rdquo;</p>
              </div>
            ) : (
              <nav aria-label="Dashboard history" className="py-1">
                {groups.map((group) => (
                  <div key={group.label} className="mb-0.5">
                    <div className="sticky top-0 z-10 px-3 py-1 backdrop-blur-sm" style={{ backgroundColor: 'color-mix(in srgb, var(--sidebar-bg) 90%, transparent)' }}>
                      <p className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--on-surface-faint)' }}>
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
                              className="group relative flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors duration-100"
                              style={{
                                backgroundColor: isActive ? 'var(--accent-faint)' : 'transparent',
                                color: isActive ? 'var(--accent)' : 'var(--on-surface)',
                              }}
                              onMouseEnter={(e) => { if (!isActive) e.currentTarget.style.backgroundColor = 'var(--surface-2)'; }}
                              onMouseLeave={(e) => { if (!isActive) e.currentTarget.style.backgroundColor = 'transparent'; }}
                            >
                              {/* Status dot */}
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{
                                  backgroundColor: isActive
                                    ? 'var(--accent)'
                                    : task.hasDashboard
                                      ? '#22c55e' /* emerald-500 */
                                      : 'var(--surface-4)',
                                  ...(isActive ? { boxShadow: '0 0 0 2px var(--accent-faint)' } : {}),
                                }}
                              />

                              {/* Title + meta */}
                              <div className="min-w-0 flex-1">
                                <p className={`truncate text-[13px] leading-snug ${isActive ? 'font-semibold' : 'font-medium'}`}>
                                  {task.title}
                                </p>
                                <p className="mt-0.5 flex items-center gap-1.5 text-[11px] leading-tight" style={{ color: isActive ? 'var(--accent)' : 'var(--on-surface-faint)' }}>
                                  <span>{relativeDate(task.updatedAt)}</span>
                                  {task.dashboardCount > 1 && (
                                    <span className="rounded px-1 py-px text-[10px] font-medium" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--on-surface-dim)' }}>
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
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded transition-opacity duration-100 hover:text-red-500 ${isActive ? 'opacity-40 hover:opacity-100' : 'opacity-0 group-hover:opacity-100'} ${deleting === task.id ? '!opacity-100 animate-pulse' : ''}`}
                                style={{ color: 'var(--on-surface-faint)' }}
                              >
                                {deleting === task.id ? (
                                  <IconSpinner className="h-3 w-3 animate-spin" />
                                ) : (
                                  <IconX className="h-3 w-3" />
                                )}
                              </span>
                            </button>

                            {/* Expand button for archived versions */}
                            {task.hasArchivedDashboards && (
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); toggleArchived(task.id); }}
                                className={`ml-5 mt-0.5 flex items-center gap-1 px-1 py-0.5 text-[11px] transition-colors ${isExpanded ? '' : 'hover:text-[var(--on-surface-dim)]'}`}
                                style={{ color: isExpanded ? 'var(--accent)' : 'var(--on-surface-faint)' }}
                              >
                                <IconChevron className={`h-3 w-3 transition-transform duration-200 ${isExpanded ? 'rotate-90' : ''}`} />
                                {isExpanded ? 'Hide' : 'Show'} previous versions
                              </button>
                            )}

                            {/* Archived versions */}
                            {isExpanded && (
                              <div className="ml-5 mt-0.5 space-y-px">
                                {loadingArchived === task.id ? (
                                  <div className="flex items-center gap-1.5 px-2 py-1 text-[11px]" style={{ color: 'var(--on-surface-faint)' }}>
                                    <div className="h-3 w-3 animate-spin rounded-full border border-[var(--surface-3)]" style={{ borderTopColor: 'var(--accent)' }} />
                                    Loading...
                                  </div>
                                ) : (archivedCache[task.id] ?? []).length === 0 ? (
                                  <p className="px-2 py-1 text-[11px]" style={{ color: 'var(--on-surface-faint)' }}>No previous versions</p>
                                ) : (
                                  (archivedCache[task.id] ?? []).map((artifact) => (
                                    <button
                                      key={artifact.id}
                                      type="button"
                                      onClick={() => onSelectArchived(task.id, artifact)}
                                      className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-[11px] transition-colors"
                                      style={{ color: 'var(--on-surface-dim)' }}
                                      onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--surface-2)'; }}
                                      onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                                    >
                                      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: 'var(--surface-4)' }} />
                                      <span className="truncate">{versionLabel(artifact.name)}</span>
                                      <span className="ml-auto shrink-0 text-[10px]" style={{ color: 'var(--on-surface-faint)' }}>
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
            <div className="shrink-0 border-t px-3 py-2" style={{ borderColor: 'var(--border-subtle)' }}>
              <p className="text-[10px]" style={{ color: 'var(--on-surface-faint)' }}>
                {tasks.filter((t) => t.hasDashboard).length} of {tasks.length} dashboards ready
              </p>
            </div>
          )}
        </>
      )}
    </aside>
  );
}