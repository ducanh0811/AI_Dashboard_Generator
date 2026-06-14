import type { PrismaClient } from '@ds471/db';
import type { ReadCache } from './tool/tool-cache';

export type ToolStatus = 'success' | 'rejected' | 'feedback' | 'error';
export type AgentStatus = 'DONE' | 'WAIT' | 'FAIL';

export type MainStreamEvent =
  | { type: 'main_text'; delta: string }
  | { type: 'main_think'; delta: string }
  | {
      type: 'main_tool';
      callId: string;
      toolName: string;
      displayName?: string;
      args: unknown;
      context?: string;
      agentCallId?: string;
    }
  | { type: 'main_result'; callId: string; result: string; status: ToolStatus }
  | {
      type: 'main_ask';
      callId: string;
      questions: Array<{
        question: string;
        header?: string;
        multiSelect?: boolean;
        options?: Array<{ label: string; description: string }>;
      }>;
    }
  | { type: 'stream_done'; messageId: string | null }
  | { type: 'stream_error'; message: string }
  | { type: 'ping'; ts: number }
  | { type: 'agent_start'; callId: string; agentName: string; agentDisplayName?: string }
  | { type: 'agent_text'; callId: string; delta: string }
  | {
      type: 'agent_tool';
      callId: string;
      toolName: string;
      displayName?: string;
      args: unknown;
      toolCallId: string;
    }
  | { type: 'agent_result'; callId: string; toolCallId: string; result: string }
  | { type: 'agent_done'; callId: string; status: AgentStatus | null; summary: string | null }
  | {
      type: 'file_artifact';
      id: string;
      name: string;
      content: string;
      messageId: string | null;
      path?: string;
    }
  | { type: 'task_meta'; taskType: string | null; taskTitle: string | null };

export type ToolEmitEvent = MainStreamEvent;

export type ArtifactBuffer = Map<string, { id: string; content: string }>;

export interface PendingGate {
  callId: string;
  toolName: string;
  args: unknown;
  resolve: (approved: boolean) => void;
}

export interface ToolContext {
  prisma: PrismaClient;
  taskId: string;
  userId: string;
  path?: string;
  messageId?: string;
  callId?: string;
  emit?: (event: ToolEmitEvent) => void;
  pendingGates?: Map<string, PendingGate>;
  askMode?: boolean;
  signal?: AbortSignal;
  readCache?: ReadCache;
  artifactBuffer?: ArtifactBuffer;
}

export interface ToolHandler {
  name: string;
  displayName?: string;
  description: string;
  parameters: Record<string, unknown>;
  execute(args: unknown, ctx: ToolContext): Promise<string>;
}
