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
      className={`group flex w-full max-w-sm items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-all duration-150 ${
        isSelected
          ? 'border-blue-300 bg-blue-50 shadow-sm ring-1 ring-blue-200'
          : 'border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm'
      }`}
    >
      {/* Icon */}
      <div
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
          isSelected
            ? 'bg-blue-600 text-white'
            : 'bg-slate-100 text-slate-500 group-hover:bg-slate-200'
        }`}
      >
        <svg className="h-4.5 w-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M4 19h16M7 16V9m5 7V5m5 11v-4" />
        </svg>
      </div>

      {/* Text */}
      <div className="min-w-0 flex-1">
        <p className={`truncate text-sm leading-snug ${
          isSelected ? 'font-semibold text-blue-900' : 'font-medium text-slate-800'
        }`}>
          {title}
        </p>
        <div className="mt-0.5 flex items-center gap-1.5">
          {chartCount > 0 && (
            <span className={`text-[11px] ${
              isSelected ? 'text-blue-600' : 'text-slate-500'
            }`}>
              {chartCount} {chartCount === 1 ? 'chart' : 'charts'}
            </span>
          )}
          {!isLatest && (
            <span className={`rounded px-1 py-px text-[10px] font-medium ${
              isSelected ? 'bg-blue-100 text-blue-600' : 'bg-slate-100 text-slate-500'
            }`}>
              {versionLabel(artifact.name)}
            </span>
          )}
          {isLatest && (
            <span className={`rounded px-1 py-px text-[10px] font-medium ${
              isSelected ? 'bg-blue-100 text-blue-600' : 'bg-emerald-50 text-emerald-600'
            }`}>
              latest
            </span>
          )}
          <span className={`text-[11px] ${isSelected ? 'text-blue-400' : 'text-slate-400'}`}>
            {relativeTime(artifact.createdAt)}
          </span>
        </div>
      </div>

      {/* Chevron */}
      <svg
        className={`h-4 w-4 shrink-0 transition-colors ${
          isSelected ? 'text-blue-500' : 'text-slate-300 group-hover:text-slate-500'
        }`}
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
      </svg>
    </button>
  );
}