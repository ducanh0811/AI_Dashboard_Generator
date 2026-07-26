'use client';

import { Component, type ComponentType } from 'react';
import { Bar, Line, Pie, Doughnut, Scatter, Radar, PolarArea, Bubble, Chart } from 'react-chartjs-2';
import type { TooltipItem } from 'chart.js';
import { Chart as ChartJS, registerables } from 'chart.js';
// Extension controllers — not part of chart.js core `registerables`.
import { TreemapController, TreemapElement } from 'chartjs-chart-treemap';
import { MatrixController, MatrixElement } from 'chartjs-chart-matrix';
import { FunnelController, TrapezoidElement } from 'chartjs-chart-funnel';
import { SankeyController, Flow } from 'chartjs-chart-sankey';
import { CandlestickController, CandlestickElement, OhlcController, OhlcElement } from 'chartjs-chart-financial';

ChartJS.register(
  ...registerables,
  // Extension controllers + their custom elements.
  TreemapController, TreemapElement,
  MatrixController, MatrixElement,
  FunnelController, TrapezoidElement,
  SankeyController, Flow,
  CandlestickController, CandlestickElement,
  OhlcController, OhlcElement,
);

interface ChartSpec {
  type: string;
  data: {
    labels?: string[];
    // `unknown[]` because different chart types use different data point shapes:
    // numbers (bar/line/funnel), {x,y} (scatter), {x,y,r} (bubble), {x,y,v} (matrix/heatmap),
    // {from,to,flow} (sankey), {x,o,h,l,c} (candlestick), arbitrary objects (treemap).
    datasets: Array<{
      label?: string;
      data: unknown[];
      backgroundColor?: string | string[];
      borderColor?: string | string[];
      borderWidth?: number;
      tension?: number;
      fill?: boolean;
    }>;
  };
  options?: unknown;
}

// react-chartjs-2's `Chart` component is strictly typed against the Chart.js
// ChartTypeRegistry. Not all extension packages ship type augmentations
// (treemap/funnel/sankey have no .d.ts), so we cast to a loose component to pass
// extension type strings without fighting the type system.
const ExtChart = Chart as unknown as ComponentType<{
  type: string;
  data: unknown;
  options: unknown;
}>;

interface DashboardChart {
  id: string;
  title: string;
  spec: ChartSpec;
}

interface DashboardSpec {
  dashboardId: string;
  title: string;
  charts: DashboardChart[];
  layout: {
    type: 'grid' | 'stacked' | 'tabs';
    columns?: number;
  };
}

interface DashboardViewerProps {
  spec: DashboardSpec | unknown;
}

/**
 * Normalize chart structure: AI agents produce many different layouts.
 * Aggressively extract type/data/options from any location in the object
 * so we can ALWAYS render a chart rather than showing a placeholder.
 */
function normalizeChartSpec(chart: DashboardChart): ChartSpec {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const c = chart as any;
  // Debug: log non-standard chart structures to help diagnose rendering issues
  if (!chart.spec?.type || !chart.spec?.data) {
    console.log('[DashboardViewer] Non-standard chart structure:', JSON.stringify(chart).slice(0, 500));
  }

  // 1. Standard layout: spec.type + spec.data exist
  if (chart.spec && chart.spec.type && chart.spec.data) {
    return chart.spec;
  }

  // 2. AI mistake: type/data at chart level instead of inside spec
  if (c.type && c.data) {
    return {
      type: c.type,
      data: c.data,
      options: c.options,
    };
  }

  // 3. Partial spec: has type but data is missing/empty
  if (chart.spec && chart.spec.type) {
    return {
      type: chart.spec.type,
      data: chart.spec.data || { labels: [], datasets: [] },
      options: chart.spec.options,
    };
  }

  // 4. spec exists but no type — try to extract from anywhere
  const chartType = c.spec?.type || c.type || c.chartType || 'bar';
  const chartData = c.spec?.data || c.data || c.spec?.chartData;
  const chartOptions = c.spec?.options || c.options;

  // If we found data somewhere, use it
  if (chartData) {
    return { type: chartType, data: chartData, options: chartOptions };
  }

  // 5. Last resort: look for datasets in any nested path
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const datasets = c.spec?.datasets || c.datasets || c.spec?.data?.datasets || c.data?.datasets || [];
  const labels = c.spec?.labels || c.labels || c.spec?.data?.labels || c.data?.labels || [];

  return {
    type: chartType,
    data: { labels, datasets },
    options: chartOptions,
  };
}

/**
 * Chart types whose data points are objects (kept as-is), vs. numeric charts
 * whose data points are numbers (null coerced to 0).
 */
const OBJECT_DATA_TYPES = new Set([
  'scatter', 'bubble', 'matrix', 'sankey', 'candlestick', 'ohlc', 'treemap',
]);

/**
 * Sanitize chart data so Chart.js doesn't crash on tooltip callbacks.
 * - Numeric charts (bar/line/pie/doughnut/radar/polarArea/funnel): coerce
 *   null/undefined/non-numbers to 0.
 * - Object charts (scatter/bubble/matrix/sankey/candlestick/treemap): keep
 *   data points as-is, just drop null/undefined entries.
 */
function sanitizeChartData(spec: ChartSpec): ChartSpec {
  if (!spec || !spec.data) {
    return { type: spec?.type || 'bar', data: { labels: [], datasets: [] }, options: spec?.options };
  }
  const type = (spec.type || 'bar').toLowerCase();
  const keepObjects = OBJECT_DATA_TYPES.has(type);

  const datasets = (spec.data?.datasets || []).map((ds) => {
    if (!ds) return { label: '', data: [] };
    const data = Array.isArray(ds.data) ? ds.data : [];
    const cleanedData = keepObjects
      ? data.filter((v) => v != null)
      : data.map((v) => {
          if (v == null) return 0;
          if (typeof v === 'number') return v;
          // Object that snuck into a numeric chart (e.g. {x,y} in a bar) — take its `y`.
          if (typeof v === 'object' && 'y' in v) return Number((v as { y: number }).y) || 0;
          return 0;
        });

    return {
      ...ds,
      data: cleanedData,
      ...(ds.backgroundColor && typeof ds.backgroundColor !== 'string'
        ? { backgroundColor: ds.backgroundColor }
        : {}),
    };
  });

  return {
    ...spec,
    data: {
      ...spec.data,
      labels: spec.data?.labels || [],
      datasets,
    },
  };
}

/**
 * Safe tooltip callback that handles null/NaN/infinite values.
 * This function is guaranteed to be a valid function for Chart.js.
 */
function safeTooltipLabel(ctx: TooltipItem<'bar'> | TooltipItem<'line'> | TooltipItem<'pie'> | TooltipItem<'doughnut'> | TooltipItem<'scatter'>): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const raw = (ctx as any).raw;
    // Sankey data points are {from, to, flow}.
    if (raw && typeof raw === 'object' && 'flow' in raw) {
      const r = raw as { from: string; to: string; flow: number };
      return `${r.from} → ${r.to}: ${r.flow}`;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const parsed = (ctx as any).parsed;
    const val = parsed?.y ?? parsed?.x ?? ctx.raw;
    const label = ctx.dataset?.label || ctx.label || '';
    if (val == null || (typeof val === 'number' && !isFinite(val))) {
      return `${label}: N/A`;
    }
    return `${label}: ${val}`;
  } catch {
    return '';
  }
}

/**
 * Deep-merge chart options, but ALWAYS force safe tooltip callbacks.
 * AI-generated options may contain non-function callback values that crash Chart.js.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function safeMergeOptions(safeSpec: ChartSpec): any {
  const commonOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: true },
      tooltip: {
        enabled: true,
        // Dark tooltip reads well on both light & dark charts.
        backgroundColor: 'rgba(15, 23, 42, 0.92)',
        padding: 12,
        titleColor: '#f1f5f9',
        bodyColor: '#e2e8f0',
        titleFont: { size: 13 },
        bodyFont: { size: 12 },
        borderColor: 'rgba(148, 163, 184, 0.3)',
        borderWidth: 1,
        // Our safe callbacks — these ALWAYS win over AI-provided ones
        callbacks: {
          label: safeTooltipLabel,
        },
      },
    },
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const specOpts = (typeof safeSpec.options === 'object' && safeSpec.options ? safeSpec.options : {}) as any;
  if (!specOpts || typeof specOpts !== 'object') return commonOptions;

  // Deep merge, but strip any non-function values from AI-provided callbacks
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const specPlugins = specOpts.plugins || {} as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const specTooltip = specPlugins.tooltip || {} as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const specCallbacks = specTooltip.callbacks || {} as any;

  // Filter out any non-function values from AI callbacks (prevents "call is not a function")
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cleanCallbacks: Record<string, any> = {};
  if (specCallbacks && typeof specCallbacks === 'object') {
    for (const [name, val] of Object.entries(specCallbacks)) {
      if (typeof val === 'function') {
        cleanCallbacks[name] = val;
      }
      // Non-function values are silently dropped
    }
  }
  // Always force our safe label callback
  cleanCallbacks.label = safeTooltipLabel;

  return {
    ...commonOptions,
    ...specOpts,
    scales: specOpts.scales || undefined,
    plugins: {
      ...commonOptions.plugins,
      ...specPlugins,
      tooltip: {
        ...commonOptions.plugins.tooltip,
        ...specTooltip,
        callbacks: cleanCallbacks,
      },
    },
  };
}

/**
 * Error boundary to catch Chart.js rendering errors without unmounting the entire dashboard.
 */
class ChartErrorBoundary extends Component<
  { children: React.ReactNode; chartTitle: string },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode; chartTitle: string }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: false };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(`Chart render error (${this.props.chartTitle}):`, error, info);
    this.setState({ hasError: true });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-72 items-center justify-center rounded-xl border p-4" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--surface-1)' }}>
          <div className="text-center">
            <p className="text-sm font-medium" style={{ color: '#ef4444' }}>Chart render error</p>
            <p className="mt-1 text-xs" style={{ color: 'var(--on-surface-faint)' }}>{this.props.chartTitle}</p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function renderChart(spec: ChartSpec) {
  const safeSpec = sanitizeChartData(spec);
  const mergedOptions = safeMergeOptions(safeSpec);

  const chartProps = {
    data: safeSpec.data,
    options: mergedOptions,
  };

  // Native Chart.js types use dedicated react-chartjs-2 components.
  // Extension types (treemap/matrix/funnel/sankey/candlestick/ohlc) use the
  // generic `Chart` component (cast above as ExtChart) with the type string.
  switch ((safeSpec.type || 'bar').toLowerCase()) {
    case 'bar':
      return <Bar {...chartProps} />;
    case 'line':
      return <Line {...chartProps} />;
    case 'pie':
      return <Pie {...chartProps} />;
    case 'doughnut':
      return <Doughnut {...chartProps} />;
    case 'scatter':
      return <Scatter {...chartProps} />;
    case 'radar':
      return <Radar {...chartProps} />;
    case 'polararea':
      return <PolarArea {...chartProps} />;
    case 'bubble':
      return <Bubble {...chartProps} />;
    case 'treemap':
      return <ExtChart type="treemap" data={safeSpec.data} options={mergedOptions} />;
    case 'matrix':
      return <ExtChart type="matrix" data={safeSpec.data} options={mergedOptions} />;
    case 'funnel':
      return <ExtChart type="funnel" data={safeSpec.data} options={mergedOptions} />;
    case 'sankey':
      return <ExtChart type="sankey" data={safeSpec.data} options={mergedOptions} />;
    case 'candlestick':
      return <ExtChart type="candlestick" data={safeSpec.data} options={mergedOptions} />;
    case 'ohlc':
      return <ExtChart type="ohlc" data={safeSpec.data} options={mergedOptions} />;
    default:
      return <Bar {...chartProps} />;
  }
}

function ChartCard({ chart }: { chart: DashboardChart }) {
  // Normalize: AI may put type/data at chart level instead of inside spec
  const normalizedSpec = normalizeChartSpec(chart);
  const chartType = (normalizedSpec.type || 'bar').toLowerCase();

  return (
    <div className="surface-card overflow-hidden" style={{ borderColor: 'var(--border-subtle)' }}>
      <div className="flex items-center justify-between gap-3 border-b px-5 py-3.5" style={{ borderColor: 'var(--border-subtle)' }}>
        <h4 className="truncate text-[14px] font-bold tracking-tight" style={{ color: 'var(--on-surface)' }}>
          {chart.title}
        </h4>
        <span
          className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
          style={{ backgroundColor: 'var(--accent-faint)', color: 'var(--accent)' }}
        >
          {chartType}
        </span>
      </div>

      <div className="p-5">
        <div className="h-72">
          <ChartErrorBoundary chartTitle={chart.title}>
            {renderChart(normalizedSpec)}
          </ChartErrorBoundary>
        </div>
      </div>
    </div>
  );
}

export function DashboardViewer({ spec }: DashboardViewerProps) {
  const dashboard = spec as DashboardSpec;

  if (!dashboard || !dashboard.charts || !Array.isArray(dashboard.charts) || dashboard.charts.length === 0) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full" style={{ backgroundColor: 'var(--surface-2)' }}>
            <svg className="h-8 w-8" style={{ color: 'var(--on-surface-faint)' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
            </svg>
          </div>
          <p style={{ color: 'var(--on-surface-dim)' }}>No dashboard data available</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="mb-6">
        <h2 className="text-2xl font-bold" style={{ color: 'var(--on-surface)' }}>{dashboard.title}</h2>
        <p className="mt-1 text-sm" style={{ color: 'var(--on-surface-faint)' }}>
          {dashboard.charts.length} visualization{dashboard.charts.length !== 1 ? 's' : ''}
        </p>
      </div>

      <div
        className="grid auto-rows-fr gap-6"
        style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 22rem), 1fr))' }}
      >
        {dashboard.charts.map((chart) => (
          <ChartCard key={chart.id || chart.title} chart={chart} />
        ))}
      </div>
    </div>
  );
}