/**
 * spawn-agent.ts — Tool for spawning specialized subagents.
 *
 * Agent definitions live as .md files in context/plugin/agent/ with YAML frontmatter
 * declaring their name, description, and required tools. New agents are picked up
 * automatically — just add a new .md file.
 *
 * Adapted from leadzen-lda. Simplified: no Redis gate (ask-mode), no activity persistence.
 */
import { randomUUID } from 'node:crypto';

import { agentRun } from '../../engine/agent/agent-run';
import { loadAgentRegistry } from '../../engine/prompt/agent-registry';
import { readPrompt } from '../../engine/prompt/read-prompt';
import { readSessionPrompt } from '../../engine/prompt/system-prompt';
import { hasPathSeparator } from '../../engine/tool/path-guards';
import { errResult } from '../../engine/tool/tool-errors';
import { AGENT_TOOLS, resolveTools } from '../../engine/tool/tool-registry';
import type { ToolContext, ToolHandler, AgentStatus } from '../../engine/types';

/** Parse **Status:** and **Summary:** lines from agent final output. */
function parseAgentOutput(output: string): { status: AgentStatus | null; summary: string | null } {
  const statusMatch = /\*\*Status:\*\*\s*(DONE|WAIT|FAIL)/i.exec(output);
  const summaryMatch = /\*\*Summary:\*\*\s*([\s\S]+?)(?:\n\n|$)/.exec(output);
  return {
    status: (statusMatch?.[1]?.toUpperCase() as AgentStatus) ?? null,
    summary: summaryMatch?.[1]?.trim().slice(0, 2000) ?? null,
  };
}

function buildDescription(): string {
  return (
    'Spawn a specialized subagent to handle a specific sub-task. Available agents are listed in # MEMORY — follow the workflow there for which agent to call and when.' +
    ' Pass any context not yet in a file explicitly in the task description — once in a file, let the agent read it directly.' +
    " Spawn in parallel for independent outputs; sequentially when one depends on another's output." +
    ' After each call, read Status: DONE → proceed; WAIT → extract the missing item and ask the user; FAIL → extract the reason and ask the user. Never retry without new information.'
  );
}

export const spawnAgent: ToolHandler = {
  name: 'spawn_agent',
  displayName: 'Run Agent',
  get description() {
    return buildDescription();
  },
  parameters: {
    type: 'object',
    properties: {
      agent: {
        type: 'string',
        description: 'Name of the agent to run (see available agents in the tool description)',
      },
      task: {
        type: 'string',
        description: 'Clear task description — what to do and any relevant input data',
      },
      path: {
        type: 'string',
        description:
          'Working path prefix for file tools (e.g. "project-name/"). Omit when no sub-scope is needed. Do NOT pass ".", "./", or "/".',
      },
    },
    required: ['agent', 'task'],
  },

  async execute(args, ctx: ToolContext): Promise<string> {
    const { agent: agentName, task, path } = args as {
      agent: string;
      task: string;
      path?: string;
    };

    if (!agentName || typeof agentName !== 'string' || agentName.length > 100) {
      return errResult('agent field must be a string (max 100 characters).');
    }
    if (!task || typeof task !== 'string' || task.length > 10_000) {
      return errResult('task field must be a string (max 10,000 characters).');
    }
    if (path && /\.\./.test(path)) {
      return errResult('Invalid path: traversal sequences not allowed.');
    }

    const registry = loadAgentRegistry();
    const agentDef = registry.get(agentName);
    if (!agentDef) {
      const available = [...registry.values()].map((a) => a.name).join(', ');
      return errResult(`Unknown agent "${agentName}". Available: ${available}`);
    }

    // Resolve tools and prompts
    const agentSession = readSessionPrompt('session-agent');
    const disallowed = new Set(agentDef.disallowedTools ? agentDef.disallowedTools.split(',').map((s) => s.trim()) : []);
    const pool = resolveTools(agentSession.tools, AGENT_TOOLS);
    const allowList = agentDef.tools ? new Set(agentDef.tools.split(',').map((s) => s.trim())) : null;
    const tools = pool.filter(
      (t) => !disallowed.has(t.name) && (allowList === null || allowList.has(t.name)),
    );

    const safeSkillNames = (agentDef.skills ?? []).filter((name) => !hasPathSeparator(name));
    const skills = safeSkillNames
      .map((name) => readPrompt(`context/plugin/skill/${name}.md`))
      .filter(Boolean);

    // Normalize path
    const resolvedPath = !path || path === '.' || path === './' || path === '/' ? undefined : path;
    const childSegment = resolvedPath ? `${resolvedPath.replace(/^\/+|\/+$/g, '')}/` : '';
    const normalizedPath = ctx.path || childSegment ? `${ctx.path ?? ''}${childSegment}` : undefined;

    const agentCallId = ctx.callId ?? randomUUID();
    console.log(`[spawn_agent] 🚀 ${agentName} starting — task: ${task.slice(0, 120)}...`);
    ctx.emit?.({
      type: 'agent_start',
      callId: agentCallId,
      agentName,
      agentDisplayName: agentDef.displayName || undefined,
    });

    // Activity buffer
    const activities: Array<
      | { type: 'text'; content: string }
      | { type: 'tool'; callId: string; toolName: string; displayName?: string; args: unknown; result: string | null }
    > = [];

    function appendText(delta: string) {
      const last = activities[activities.length - 1];
      if (last && last.type === 'text') {
        (last as { type: 'text'; content: string }).content += delta;
      } else if (activities.length < 200) {
        activities.push({ type: 'text', content: delta });
      }
    }

    function appendTool(
      toolCallId: string,
      toolName: string,
      displayName: string | undefined,
      args: unknown,
    ) {
      if (activities.length >= 200) return;
      activities.push({ type: 'tool', callId: toolCallId, toolName, displayName, args, result: null });
    }

    function attachToolResult(toolCallId: string, result: string) {
      const truncated = result.length > 2_000 ? `${result.slice(0, 2_000)}…` : result;
      for (let i = activities.length - 1; i >= 0; i--) {
        const a = activities[i];
        if (a && a.type === 'tool' && a.callId === toolCallId) {
          (a as { type: 'tool'; callId: string; toolName: string; displayName?: string; args: unknown; result: string | null }).result = truncated;
          return;
        }
      }
    }

    const result = await agentRun({
      systemPrompt: '',
      sessionPrompt: agentSession.prompt,
      agentPrompt: agentDef.body,
      task,
      skillNames: safeSkillNames.length > 0 ? safeSkillNames : undefined,
      skills: skills.length > 0 ? skills : undefined,
      maxTurns: agentDef.maxTurns ?? undefined,
      maxTokens: agentDef.maxTokens ?? undefined,
      temperature: agentDef.temperature ?? undefined,
      model: agentDef.model ?? undefined,
      tools,
      taskId: ctx.taskId,
      userId: ctx.userId,
      prisma: ctx.prisma,
      path: normalizedPath,
      messageId: ctx.messageId,
      signal: ctx.signal,
      artifactBuffer: ctx.artifactBuffer,
      onEvent: (e) => {
        if (e.type === 'text_delta') {
          appendText(e.delta);
          ctx.emit?.({ type: 'agent_text', callId: agentCallId, delta: e.delta });
        } else if (e.type === 'tool') {
          appendTool(e.toolCallId, e.toolName, e.displayName, e.args);
          ctx.emit?.({
            type: 'agent_tool',
            callId: agentCallId,
            toolName: e.toolName,
            displayName: e.displayName,
            args: e.args,
            toolCallId: e.toolCallId,
          });
        } else if (e.type === 'tool_result') {
          attachToolResult(e.toolCallId, e.result);
          ctx.emit?.({
            type: 'agent_result',
            callId: agentCallId,
            toolCallId: e.toolCallId,
            result: e.result,
          });
        } else if (e.type === 'file_artifact') {
          ctx.emit?.({
            type: 'file_artifact',
            id: e.id,
            name: e.name,
            content: e.content,
            messageId: e.messageId,
          });
        }
      },
    });

    if (!result.output?.trim()) {
      return errResult(
        `Agent "${agentName}" returned no output — it may have hit token limits or been aborted.`,
      );
    }

    const output = result.output;
    const parsed = parseAgentOutput(output);

    console.log(`[spawn_agent] ${parsed.status === 'DONE' ? '✅' : '⚠️'} ${agentName} done — status: ${parsed.status ?? 'none'}, iterations: ${result.iterations}, output: ${output.slice(0, 150).replace(/\n/g, ' ')}...`);

    ctx.emit?.({
      type: 'agent_done',
      callId: agentCallId,
      status: parsed.status,
      summary: parsed.summary,
    });

    // Persist activities
    if (ctx.messageId) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const activitiesJson: any = JSON.parse(JSON.stringify(activities));
        await ctx.prisma.agentActivity.create({
          data: {
            messageId: ctx.messageId,
            agentCallId,
            agentName,
            activities: activitiesJson,
            status: parsed.status ?? undefined,
            summary: parsed.summary ?? undefined,
          },
        });
      } catch (err) {
        console.warn('spawn-agent.activity_persist_failed', { taskId: ctx.taskId, messageId: ctx.messageId, agentCallId, err });
      }
    }

    // Compact the agent output to reduce context bloat for the orchestrator.
    // Agents produce verbose markdown reports (tables, headers, JSON specs) that are
    // needed internally but should not overwhelm the orchestrator's context window.
    //
    // Strategy:
    //  - Under 4k chars: return as-is (small enough, no harm)
    //  - 4k–16k chars: extract Status + Summary + first/last sections (structured compact)
    //  - Over 16k chars: Status + Summary only (fallback)
    const COMPACT_THRESHOLD = 16_000;
    const LIGHT_THRESHOLD = 4_000;

    // Always extract status and summary for the compact envelope
    const statusLine = parsed.status ? `**Status:** ${parsed.status}` : null;
    const summaryLine = parsed.summary ? `**Summary:** ${parsed.summary}` : null;

    if (output.length <= LIGHT_THRESHOLD) {
      // Small enough — return as-is
      return output;
    }

    if (output.length <= COMPACT_THRESHOLD) {
      // Medium output — return Status + Summary compact envelope.
      // The orchestrator only needs the key facts, not the full report.
      // Detailed data flows between agents via the task parameter, not via tool result.
      const parts = [statusLine, summaryLine].filter(Boolean);
      if (parts.length > 0) return parts.join('\n');
      // No Status/Summary found — truncate to first 2k chars
      return output.slice(0, 2_000) + '\n...[truncated]';
    }

    // Very large output — Status + Summary only
    const parts = [statusLine, summaryLine].filter(Boolean);
    if (parts.length > 0) return parts.join('\n');

    return errResult(
      `Agent "${agentName}" output too large (${output.length} chars) with no Status/Summary. Check file outputs directly or re-spawn the agent.`,
    );
  },
};