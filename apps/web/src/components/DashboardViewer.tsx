'use client';

import { Bar, Line, Pie, Doughnut, Scatter } from 'react-chartjs-2';

interface ChartSpec {
  type: string;
  data: {
    labels?: string[];
    datasets: Array<{
      label?: string;
      data: (number | { x: number; y: number; r?: number })[];
      backgroundColor?: string | string[];
      borderColor?: string | string[];
      borderWidth?: number;
      tension?: number;
      fill?: boolean;
    }>;
  };
  options?: unknown;
}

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

function renderChart(spec: ChartSpec) {
  const commonOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: true },
      tooltip: {
        enabled: true,
        backgroundColor: 'rgba(0, 0, 0, 0.8)',
        padding: 12,
        titleFont: { size: 13 },
        bodyFont: { size: 12 },
        borderColor: 'rgba(255, 255, 255, 0.1)',
        borderWidth: 1,
      },
    },
  };

  const mergedOptions = {
    ...commonOptions,
    ...(spec.options || {}),
  };

  const chartProps = {
    data: spec.data,
    options: mergedOptions,
  };

  switch (spec.type.toLowerCase()) {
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
    default:
      return <Bar {...chartProps} />;
  }
}

function ChartCard({ chart }: { chart: DashboardChart }) {
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm transition hover:border-blue-200 hover:shadow-md">
      <div className="px-5 py-4 border-b border-slate-100/60 flex items-center justify-between">
        <h4 className="text-[14px] font-bold text-slate-800 tracking-tight">
          {chart.title}
        </h4>
        <div className="w-2 h-2 rounded-full bg-blue-500/80 animate-pulse" />
      </div>

      <div className="p-5">
        <div className="h-72">
          {renderChart(chart.spec)}
        </div>
      </div>
    </div>
  );
}

export function DashboardViewer({ spec }: DashboardViewerProps) {
  const dashboard = spec as DashboardSpec;

  if (!dashboard || !dashboard.charts) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center">
          <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <svg className="w-8 h-8 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
            </svg>
          </div>
          <p className="text-gray-500">No dashboard data available</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      <div className="mb-6">
        <h2 className="text-2xl font-bold text-gray-800">{dashboard.title}</h2>
        <p className="text-sm text-gray-500 mt-1">
          {dashboard.charts.length} visualization{dashboard.charts.length !== 1 ? 's' : ''}
        </p>
      </div>

      <div
        className="grid auto-rows-fr gap-6"
        style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 22rem), 1fr))' }}
      >
        {dashboard.charts.map((chart) => (
          <ChartCard key={chart.id} chart={chart} />
        ))}
      </div>
    </div>
  );
}
