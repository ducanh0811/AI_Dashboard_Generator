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
          // messageId links an artifact to the assistant message that produced it,
          // so the frontend can reattach dashboard cards to the right chat turn.
          select: { id: true, name: true, content: true, messageId: true, updatedAt: true },
          orderBy: { createdAt: 'desc' },
        },
        messages: {
          orderBy: { createdAt: 'asc' },
          select: { id: true, role: true, content: true, createdAt: true },
        },
      },
    });

    if (!task) {
      return NextResponse.json({ error: 'Task not found' }, { status: 404 });
    }

    // Separate latest dashboard from archived versions
    const latestArtifact = task.artifacts.find((a) => a.name === 'dashboard-spec.json');
    const archivedArtifacts = task.artifacts.filter((a) => a.name !== 'dashboard-spec.json');

    // Rebuild the user-visible chat transcript from raw DB rows.
    // - User messages: strip the injected [Data file uploaded ...] / [Data preview ...]
    //   context block (delimited by the [END DATA CONTEXT] sentinel) so only what
    //   the user actually typed is replayed.
    // - Assistant messages: tool-call turns are stored as a JSON envelope
    //   { type: 'tool_calls', text, tool_calls }; extract the `text` field and
    //   drop turns where the orchestrator emitted no user-facing text.
    // - Tool / compact rows are internal and never shown in the chat UI.
    const SENTINEL = '\n\n[END DATA CONTEXT]\n\n';

    function stripDataContext(raw: string): string {
      const idx = raw.indexOf(SENTINEL);
      return idx === -1 ? raw : raw.slice(idx + SENTINEL.length);
    }

    function extractAssistantText(raw: string): string | null {
      if (!raw.startsWith('{')) return raw;
      try {
        const parsed = JSON.parse(raw) as { type?: string; text?: string | null };
        if (parsed.type === 'tool_calls') return parsed.text ?? null;
      } catch {
        // not a tool_calls envelope — treat as plain text
      }
      return raw;
    }

    const messages = task.messages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m) => {
        const raw = m.content ?? '';
        const text = m.role === 'user' ? stripDataContext(raw) : (extractAssistantText(raw) ?? '');
        return { id: m.id, role: m.role as 'user' | 'assistant', content: text, createdAt: m.createdAt.toISOString() };
      })
      .filter((m) => m.content.trim() !== '');

    return NextResponse.json({
      id: task.id,
      title: task.title,
      type: task.type,
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
      messages,
      dashboard: latestArtifact
        ? {
            id: latestArtifact.id,
            content: latestArtifact.content,
            messageId: latestArtifact.messageId,
            updatedAt: latestArtifact.updatedAt.toISOString(),
          }
        : null,
      archivedDashboards: archivedArtifacts.map((a) => ({
        id: a.id,
        name: a.name,
        content: a.content,
        messageId: a.messageId,
        updatedAt: a.updatedAt.toISOString(),
      })),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}