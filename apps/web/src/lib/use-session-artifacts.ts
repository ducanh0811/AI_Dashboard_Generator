'use client';

import { useCallback, useMemo, useState } from 'react';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

export interface DashboardSpec {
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

export interface SessionArtifact {
  /** Unique ID from the file_artifact SSE event or a generated ID */
  id: string;
  /** e.g. "dashboard-spec.json" or "dashboard-spec.v1.json" */
  name: string;
  /** Raw JSON string of the dashboard spec */
  content: string;
  /** Parsed DashboardSpec, null if parsing failed */
  parsed: DashboardSpec | null;
  /** Which SSE message produced this artifact */
  messageId: string | null;
  /** Timestamp when received */
  createdAt: number;
}

/* ------------------------------------------------------------------ */
/*  Hook                                                                */
/* ------------------------------------------------------------------ */

export function useSessionArtifacts() {
  const [artifacts, setArtifacts] = useState<SessionArtifact[]>([]);
  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(null);

  /** Parse raw content as DashboardSpec — returns null on failure */
  const parseSpec = useCallback((raw: string): DashboardSpec | null => {
    try {
      const obj = JSON.parse(raw);
      if (obj && typeof obj === 'object' && Array.isArray(obj.charts) && obj.charts.length > 0) {
        return obj as DashboardSpec;
      }
      return null;
    } catch {
      return null;
    }
  }, []);

  /** Add or update an artifact. If an artifact with the same name already exists,
   *  update its content and parsed spec. Auto-select if it's the latest dashboard. */
  const upsertArtifact = useCallback(
    (entry: { id: string; name: string; content: string; messageId?: string | null }) => {
      const parsed = parseSpec(entry.content);
      const artifact: SessionArtifact = {
        id: entry.id,
        name: entry.name,
        content: entry.content,
        parsed,
        messageId: entry.messageId ?? null,
        createdAt: Date.now(),
      };

      setArtifacts((prev) => {
        // If an artifact with this name already exists, replace it
        const idx = prev.findIndex((a) => a.name === entry.name);
        if (idx !== -1) {
          const next = [...prev];
          next[idx] = artifact;
          return next;
        }
        return [...prev, artifact];
      });

      // Auto-select: always select the latest dashboard-spec.json;
      // for archived versions, only select if nothing is selected yet
      if (entry.name === 'dashboard-spec.json') {
        setSelectedArtifactId(entry.id);
      } else if (selectedArtifactId === null) {
        setSelectedArtifactId(entry.id);
      }
    },
    [parseSpec, selectedArtifactId],
  );

  /** Reset all artifacts — called when starting a new session */
  const resetArtifacts = useCallback(() => {
    setArtifacts([]);
    setSelectedArtifactId(null);
  }, []);

  /** The parsed DashboardSpec currently selected for viewing */
  const selectedSpec = useMemo<DashboardSpec | null>(() => {
    if (!selectedArtifactId) {
      // Fallback: show the latest dashboard-spec.json
      const latest = artifacts.find((a) => a.name === 'dashboard-spec.json');
      return latest?.parsed ?? null;
    }
    const selected = artifacts.find((a) => a.id === selectedArtifactId);
    return selected?.parsed ?? null;
  }, [selectedArtifactId, artifacts]);

  /** The latest dashboard-spec.json parsed spec (convenience) */
  const latestDashboardSpec = useMemo<DashboardSpec | null>(() => {
    const latest = artifacts.find((a) => a.name === 'dashboard-spec.json');
    return latest?.parsed ?? null;
  }, [artifacts]);

  /** Only dashboard-related artifacts (dashboard-spec*.json) */
  const dashboardArtifacts = useMemo<SessionArtifact[]>(
    () => artifacts.filter((a) => a.name.startsWith('dashboard-spec')),
    [artifacts],
  );

  return {
    artifacts,
    selectedArtifactId,
    setSelectedArtifactId,
    upsertArtifact,
    resetArtifacts,
    selectedSpec,
    latestDashboardSpec,
    dashboardArtifacts,
  } as const;
}