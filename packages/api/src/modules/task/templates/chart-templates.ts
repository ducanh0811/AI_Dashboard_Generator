/**
 * Chart.js Template System
 *
 * This module provides template functions for generating Chart.js configurations.
 * The LLM agents generate JSON specs that are filled into these templates.
 */

export interface ChartTemplate {
  type: ChartType;
  generate: (data: ChartData, options?: ChartOptions) => ChartConfig;
}

export type ChartType =
  | 'bar'
  | 'line'
  | 'pie'
  | 'doughnut'
  | 'radar'
  | 'polarArea'
  | 'scatter'
  | 'bubble';

export interface ChartData {
  labels: string[];
  datasets: DatasetConfig[];
}

export interface DatasetConfig {
  label: string;
  data: (number | null)[] | { x: number; y: number | null }[];
  backgroundColor?: string | string[];
  borderColor?: string | string[];
  borderWidth?: number;
  fill?: boolean;
  pointRadius?: number;
  tension?: number;
}

export interface ChartOptions {
  title?: string;
  showLegend?: boolean;
  showGrid?: boolean;
  beginAtZero?: boolean;
  responsive?: boolean;
  maintainAspectRatio?: boolean;
  colors?: string[];
}

export interface ChartConfig {
  type: ChartType;
  data: {
    labels: string[];
    datasets: Array<{
      label: string;
      data: (number | null)[] | { x: number; y: number | null }[];
      backgroundColor?: string | string[];
      borderColor?: string | string[];
      borderWidth?: number;
      fill?: boolean;
      pointRadius?: number;
      tension?: number;
    }>;
  };
  options: {
    responsive: boolean;
    maintainAspectRatio: boolean;
    plugins: {
      legend: { display: boolean };
      tooltip: { enabled: boolean };
      title?: { display: boolean; text: string };
    };
    scales?: {
      x?: { display: boolean; grid?: { display: boolean }; title?: { display: boolean; text: string } };
      y?: { display: boolean; beginAtZero: boolean; grid?: { display: boolean }; title?: { display: boolean; text: string } };
    };
  };
}

// Color palettes
const DEFAULT_COLORS = [
  'rgba(54, 162, 235, 0.8)',   // Blue
  'rgba(255, 99, 132, 0.8)',   // Red
  'rgba(75, 192, 192, 0.8)',   // Teal
  'rgba(255, 206, 86, 0.8)',   // Yellow
  'rgba(153, 102, 255, 0.8)',  // Purple
  'rgba(255, 159, 64, 0.8)',   // Orange
  'rgba(199, 199, 199, 0.8)',  // Gray
  'rgba(83, 102, 255, 0.8)',   // Indigo
];

const BORDER_COLORS = [
  'rgba(54, 162, 235, 1)',
  'rgba(255, 99, 132, 1)',
  'rgba(75, 192, 192, 1)',
  'rgba(255, 206, 86, 1)',
  'rgba(153, 102, 255, 1)',
  'rgba(255, 159, 64, 1)',
  'rgba(199, 199, 199, 1)',
  'rgba(83, 102, 255, 1)',
];

/**
 * Generate a bar chart template
 */
function createBarChart(data: ChartData, options?: ChartOptions): ChartConfig {
  const colors = options?.colors || DEFAULT_COLORS;
  return {
    type: 'bar',
    data: {
      labels: data.labels,
      datasets: data.datasets.map((d, i) => ({
        label: d.label,
        data: d.data,
        backgroundColor: colors[i % colors.length],
        borderColor: BORDER_COLORS[i % BORDER_COLORS.length],
        borderWidth: 1,
      })),
    },
    options: {
      responsive: options?.responsive ?? true,
      maintainAspectRatio: options?.maintainAspectRatio ?? true,
      plugins: {
        legend: { display: options?.showLegend ?? true },
        tooltip: { enabled: true },
        ...(options?.title ? {
          title: { display: true, text: options.title }
        } : {}),
      },
      scales: {
        x: {
          display: true,
          grid: { display: options?.showGrid ?? false }
        },
        y: {
          display: true,
          beginAtZero: options?.beginAtZero ?? true,
          grid: { display: options?.showGrid ?? true }
        },
      },
    },
  };
}

/**
 * Generate a line chart template
 */
function createLineChart(data: ChartData, options?: ChartOptions): ChartConfig {
  const colors = options?.colors || DEFAULT_COLORS;
  return {
    type: 'line',
    data: {
      labels: data.labels,
      datasets: data.datasets.map((d, i) => ({
        label: d.label,
        data: d.data,
        backgroundColor: colors[i % colors.length],
        borderColor: BORDER_COLORS[i % BORDER_COLORS.length],
        borderWidth: 2,
        fill: d.fill ?? false,
      })),
    },
    options: {
      responsive: options?.responsive ?? true,
      maintainAspectRatio: options?.maintainAspectRatio ?? true,
      plugins: {
        legend: { display: options?.showLegend ?? true },
        tooltip: { enabled: true },
        ...(options?.title ? {
          title: { display: true, text: options.title }
        } : {}),
      },
      scales: {
        x: {
          display: true,
          grid: { display: options?.showGrid ?? true }
        },
        y: {
          display: true,
          beginAtZero: options?.beginAtZero ?? false,
          grid: { display: options?.showGrid ?? true }
        },
      },
    },
  };
}

/**
 * Generate a pie chart template
 */
function createPieChart(data: ChartData, options?: ChartOptions): ChartConfig {
  const colors = options?.colors || DEFAULT_COLORS;
  return {
    type: 'pie',
    data: {
      labels: data.labels,
      datasets: data.datasets.map((d, i) => ({
        label: d.label,
        data: d.data,
        backgroundColor: colors[i % colors.length],
        borderColor: '#fff',
        borderWidth: 2,
      })),
    },
    options: {
      responsive: options?.responsive ?? true,
      maintainAspectRatio: options?.maintainAspectRatio ?? true,
      plugins: {
        legend: { display: options?.showLegend ?? true },
        tooltip: { enabled: true },
        ...(options?.title ? {
          title: { display: true, text: options.title }
        } : {}),
      },
    },
  };
}

/**
 * Generate a doughnut chart template
 */
function createDoughnutChart(data: ChartData, options?: ChartOptions): ChartConfig {
  const colors = options?.colors || DEFAULT_COLORS;
  return {
    type: 'doughnut',
    data: {
      labels: data.labels,
      datasets: data.datasets.map((d, i) => ({
        label: d.label,
        data: d.data,
        backgroundColor: colors[i % colors.length],
        borderColor: '#fff',
        borderWidth: 2,
      })),
    },
    options: {
      responsive: options?.responsive ?? true,
      maintainAspectRatio: options?.maintainAspectRatio ?? true,
      plugins: {
        legend: { display: options?.showLegend ?? true },
        tooltip: { enabled: true },
        ...(options?.title ? {
          title: { display: true, text: options.title }
        } : {}),
      },
    },
  };
}

/**
 * Generate a scatter chart template
 */
function createScatterChart(data: ChartData, options?: ChartOptions): ChartConfig {
  const colors = options?.colors || DEFAULT_COLORS;
  return {
    type: 'scatter',
    data: {
      labels: data.labels,
      datasets: data.datasets.map((d, i) => ({
        label: d.label,
        data: d.data.map((v, idx) => ({
          x: idx,
          y: typeof v === 'number' ? v : 0,
        })),
        backgroundColor: colors[i % colors.length],
        borderColor: BORDER_COLORS[i % BORDER_COLORS.length],
        borderWidth: 2,
      })),
    },
    options: {
      responsive: options?.responsive ?? true,
      maintainAspectRatio: options?.maintainAspectRatio ?? true,
      plugins: {
        legend: { display: options?.showLegend ?? true },
        tooltip: { enabled: true },
        ...(options?.title ? {
          title: { display: true, text: options.title }
        } : {}),
      },
      scales: {
        x: {
          display: true,
          grid: { display: options?.showGrid ?? true },
          title: { display: true, text: 'Index' }
        },
        y: {
          display: true,
          beginAtZero: options?.beginAtZero ?? false,
          grid: { display: options?.showGrid ?? true }
        },
      },
    },
  };
}

/**
 * Template registry
 */
export const chartTemplates: Record<ChartType, (data: ChartData, options?: ChartOptions) => ChartConfig> = {
  bar: createBarChart,
  line: createLineChart,
  pie: createPieChart,
  doughnut: createDoughnutChart,
  radar: (data, options) => createBarChart(data, options) as unknown as ChartConfig, // Simplified
  polarArea: (data, options) => createPieChart(data, options) as unknown as ChartConfig, // Simplified
  scatter: createScatterChart,
  bubble: (data, options) => createScatterChart(data, options) as unknown as ChartConfig, // Simplified
};

/**
 * Generate a Chart.js config from a template
 */
export function generateChartConfig(
  type: ChartType,
  data: ChartData,
  options?: ChartOptions,
): ChartConfig {
  const template = chartTemplates[type];
  if (!template) {
    throw new Error(`Unknown chart type: ${type}`);
  }
  return template(data, options);
}

/**
 * Dashboard layout templates
 */
export interface DashboardLayout {
  type: 'grid' | 'stacked' | 'tabs';
  columns?: number;
  rows?: number;
}

export interface DashboardSpec {
  dashboardId: string;
  title: string;
  createdAt: string;
  charts: Array<{
    id: string;
    title: string;
    spec: ChartConfig;
  }>;
  layout: DashboardLayout;
}

/**
 * Create a complete dashboard specification
 */
export function createDashboardSpec(
  title: string,
  charts: Array<{ id: string; title: string; spec: ChartConfig }>,
  layout: DashboardLayout = { type: 'grid', columns: 2 },
): DashboardSpec {
  return {
    dashboardId: `dashboard-${Date.now()}`,
    title,
    createdAt: new Date().toISOString(),
    charts,
    layout,
  };
}
