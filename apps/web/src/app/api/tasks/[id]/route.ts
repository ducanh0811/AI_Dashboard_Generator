import { prisma } from '@ds471/db';
import { NextRequest, NextResponse } from 'next/server';

/**
 * GET /api/tasks/:id — Get a task with its dashboard artifacts.
 * Returns the latest dashboard spec plus archived versions.
 *
 * DELETE /api/tasks/:id — Delete a task and its artifacts (cascade).
 */

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;

    const task = await prisma.task.findUnique({ where: { id } });
    if (!task) {
      return NextResponse.json({ error: 'Task not found' }, { status: 404 });
    }

    // Cascade deletes handle artifacts, messages, and agent activities
    await prisma.task.delete({ where: { id } });

    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;

    const task = await prisma.task.findUnique({
      where: { id },
      include: {
        artifacts: {
          where: { name: { startsWith: 'dashboard-spec' } },
          select: { id: true, name: true, content: true, updatedAt: true },
          orderBy: { createdAt: 'desc' },
        },
        messages: {
          orderBy: { createdAt: 'asc' },
          select: { id: true, role: true, content: true, createdAt: true },
          take: 1, // Only need the first user message for title context
        },
      },
    });

    if (!task) {
      return NextResponse.json({ error: 'Task not found' }, { status: 404 });
    }

    // Separate latest dashboard from archived versions
    const latestArtifact = task.artifacts.find((a) => a.name === 'dashboard-spec.json');
    const archivedArtifacts = task.artifacts.filter((a) => a.name !== 'dashboard-spec.json');

    const firstMessage = task.messages[0];

    return NextResponse.json({
      id: task.id,
      title: task.title,
      type: task.type,
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
      firstMessage: firstMessage?.content ?? null,
      dashboard: latestArtifact
        ? {
            id: latestArtifact.id,
            content: latestArtifact.content,
            updatedAt: latestArtifact.updatedAt.toISOString(),
          }
        : null,
      archivedDashboards: archivedArtifacts.map((a) => ({
        id: a.id,
        name: a.name,
        content: a.content,
        updatedAt: a.updatedAt.toISOString(),
      })),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}