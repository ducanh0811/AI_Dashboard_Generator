import { prisma } from '@ds471/db';
import { NextResponse } from 'next/server';

/**
 * GET /api/tasks?type=dashboard — List tasks, optionally filtered by type.
 * Returns tasks with `hasDashboard` boolean and `dashboardCount` indicating
 * how many dashboard specs (including archived versions) exist per task.
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const type = searchParams.get('type'); // 'dashboard' | 'chat' | null (all)

    const tasks = await prisma.task.findMany({
      where: type ? { type: type as 'chat' | 'dashboard' } : undefined,
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        title: true,
        type: true,
        createdAt: true,
        updatedAt: true,
        artifacts: {
          where: { name: { startsWith: 'dashboard-spec' } },
          select: { id: true, name: true },
        },
      },
    });

    const result = tasks.map((t) => {
      // The latest dashboard is always named "dashboard-spec.json"
      // Archived versions are "dashboard-spec.v1.json", "dashboard-spec.v2.json", etc.
      const latest = t.artifacts.find((a) => a.name === 'dashboard-spec.json');
      const archived = t.artifacts.filter((a) => a.name !== 'dashboard-spec.json');

      return {
        id: t.id,
        title: t.title,
        type: t.type,
        createdAt: t.createdAt.toISOString(),
        updatedAt: t.updatedAt.toISOString(),
        hasDashboard: !!latest,
        dashboardCount: t.artifacts.length,
        hasArchivedDashboards: archived.length > 0,
      };
    });

    return NextResponse.json({ tasks: result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}