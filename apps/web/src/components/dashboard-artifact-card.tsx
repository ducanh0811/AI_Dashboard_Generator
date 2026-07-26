'use client';

import type { SessionArtifact } from '../lib/use-session-artifacts';

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function versionLabel(name: string): string {
  const match = name.match(/^dashboard-spec\.v(\d+)\.json$/);
  if (match) return `Version ${match[1]}`;
  if (name === 'dashboard-spec.json') return 'Latest';
  return name.replace(/^dashboard-spec\./, '').replace(/\.json$/, '');
}

function relativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 10) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

interface DashboardArtifactCardProps {
  artifact: SessionArtifact;
  isSelected: boolean;
  onClick: (artifactId: string) => void;
}

export function DashboardArtifactCard({
  artifact,
  isSelected,
  onClick,
}: DashboardArtifactCardProps) {
  const spec = artifact.parsed;
  const title = spec?.title ?? versionLabel(artifact.name);
  const chartCount = spec?.charts.length ?? 0;
  const isLatest = artifact.name === 'dashboard-spec.json';

  return (
    <button
      type="button"
      onClick={() => onClick(artifact.id)}
      className="group flex w-full max-w-sm items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-all duration-150"
      style={{
        borderColor: isSelected ? 'var(--accent)' : 'var(--border-subtle)',
        backgroundColor: isSelected ? 'var(--accent-faint)' : 'var(--surface-0)',
        boxShadow: isSelected ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
      }}
    >
      {/* Icon */}
      <div
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
        style={{
          backgroundColor: isSelected ? 'var(--accent)' : 'var(--surface-2)',
          color: isSelected ? '#ffffff' : 'var(--on-surface-faint)',
        }}
      >
        <svg className="h-4.5 w-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M4 19h16M7 16V9m5 7V5m5 11v-4" />
        </svg>
      </div>

      {/* Text */}
      <div className="min-w-0 flex-1">
        <p className={`truncate text-sm leading-snug ${isSelected ? 'font-semibold' : 'font-medium'}`} style={{ color: isSelected ? 'var(--accent)' : 'var(--on-surface)' }}>
          {title}
        </p>
        <div className="mt-0.5 flex items-center gap-1.5">
          {chartCount > 0 && (
            <span className="text-[11px]" style={{ color: isSelected ? 'var(--accent)' : 'var(--on-surface-faint)' }}>
              {chartCount} {chartCount === 1 ? 'chart' : 'charts'}
            </span>
          )}
          {!isLatest && (
            <span className="rounded px-1 py-px text-[10px] font-medium" style={{ backgroundColor: 'var(--surface-2)', color: isSelected ? 'var(--accent)' : 'var(--on-surface-dim)' }}>
              {versionLabel(artifact.name)}
            </span>
          )}
          {isLatest && (
            <span className="rounded px-1 py-px text-[10px] font-medium" style={{ backgroundColor: isSelected ? 'var(--accent-faint)' : '#dcfce7', color: isSelected ? 'var(--accent)' : '#16a34a' }}>
              latest
            </span>
          )}
          <span className="text-[11px]" style={{ color: isSelected ? 'var(--accent)' : 'var(--on-surface-faint)' }}>
            {relativeTime(artifact.createdAt)}
          </span>
        </div>
      </div>

      {/* Chevron */}
      <svg
        className="h-4 w-4 shrink-0 transition-colors"
        style={{ color: isSelected ? 'var(--accent)' : 'var(--surface-4)' }}
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
      </svg>
    </button>
  );
}