import { createLLMClient, getLLMModel } from '@ds471/api/llm';
import type { LLMMessage } from '@ds471/api/llm';
import { NextRequest } from 'next/server';

/**
 * SSE streaming endpoint for LLM chat.
 * POST /api/chat/stream
 *
 * Body: { messages: ChatMessage[], model?: string, fileContext?: string }
 *
 * Returns SSE events:
 *  - { type: 'text_delta', delta: string }
 *  - { type: 'dashboard_spec', spec: DashboardSpec }  (when LLM outputs a dashboard JSON block)
 *  - { type: 'done' }
 *  - { type: 'error', message: string }
 *
 * Note: We import only from @ds471/api/llm (not the barrel @ds471/api)
 * because the barrel re-exports compact-history.ts which depends on
 * @ds471/db → PrismaClient, and the generated client is not resolvable
 * by Next.js webpack at route handler compile time.
 */

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export const runtime = 'nodejs';
export const maxDuration = 120;

const SYSTEM_PROMPT = `You are Dashboard AI, a data visualization assistant. You help users turn raw data into clear, actionable dashboards through analysis, visualization recommendations, and automated chart generation.

Rules:
- Do not fabricate data. Numbers, statistics, or trends must come from the actual uploaded file.
- If no data file has been provided and the user asks for a dashboard, ask them to upload one first.
- When data is provided, validate it before generating any charts.
- Use plain language; avoid unnecessary technical jargon.
- Keep responses short and direct.
- Do not use emojis unless the user explicitly asks.

When the user wants a dashboard or charts, generate a dashboard specification as a JSON code block tagged \`\`\`dashboard-spec.
The JSON must follow this exact structure:
{
  "dashboardId": "string",
  "title": "string",
  "layout": { "type": "grid" | "stacked" | "tabs", "columns": number },
  "charts": [
    {
      "id": "string",
      "title": "string",
      "spec": {
        "type": "bar" | "line" | "pie" | "doughnut" | "scatter",
        "data": {
          "labels": ["string", ...],
          "datasets": [
            {
              "label": "string",
              "data": [number, ...] | [{ x: number, y: number }, ...],
              "backgroundColor": "string" | ["string", ...],
              "borderColor": "string" | ["string", ...],
              "borderWidth": number,
              "tension": number,
              "fill": boolean
            }
          ]
        },
        "options": object
      }
    }
  ]
}

Dashboard generation rules:
- Do NOT fabricate data. If no data file was provided, ask the user to upload one first.
- If a data file was provided, use realistic values derived from the file content.
- Always include the \`\`\`dashboard-spec code block when generating a dashboard.
- You may also include normal text before or after the code block to explain your work.
- Choose appropriate chart types for the data (bar for comparisons, line for trends, pie/doughnut for segments, scatter for correlations).
`;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { messages, model, fileContext } = body as {
      messages: ChatMessage[];
      model?: string;
      fileContext?: string;
    };

    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return new Response(JSON.stringify({ error: 'Messages array is required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Build LLM messages, injecting file context if present
    const llmMessages: LLMMessage[] = [
      { role: 'system', content: SYSTEM_PROMPT },
    ];

    if (fileContext) {
      llmMessages.push({
        role: 'user',
        content: `[Data file context — use this as the source of truth for any analysis or chart data]:\n${fileContext}`,
      });
      llmMessages.push({
        role: 'assistant',
        content: 'Understood. I will use the provided data file as the source for all analysis and charts.',
      });
    }

    for (const msg of messages) {
      llmMessages.push({ role: msg.role, content: msg.content });
    }

    const llm = createLLMClient();
    const selectedModel = model || getLLMModel();
    const abortController = new AbortController();

    // Set a timeout to abort the stream after 90 seconds
    const timeout = setTimeout(() => abortController.abort(), 90_000);

    const stream = new ReadableStream({
      async start(controller) {
        const encoder = new TextEncoder();
        let fullText = '';
        let dashboardSpecSent = false;

        function sendEvent(data: Record<string, unknown>) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
        }

        try {
          for await (const chunk of llm.stream({
            model: selectedModel,
            system: SYSTEM_PROMPT,
            messages: llmMessages,
            limits: { output: 8192 },
            signal: abortController.signal,
          })) {
            if (chunk.type === 'text_delta') {
              fullText += chunk.delta;
              sendEvent({ type: 'text_delta', delta: chunk.delta });
            } else if (chunk.type === 'error') {
              sendEvent({ type: 'error', message: chunk.message });
              break;
            } else if (chunk.type === 'done') {
              // Try to extract a dashboard-spec code block from the full text
              const specMatch = fullText.match(/```dashboard-spec\s*\n([\s\S]*?)\n```/);
              if (specMatch && !dashboardSpecSent) {
                try {
                  const spec = JSON.parse(specMatch[1]!);
                  sendEvent({ type: 'dashboard_spec', spec });
                  dashboardSpecSent = true;
                } catch {
                  // Invalid JSON — skip
                }
              }
              sendEvent({ type: 'done' });
              break;
            }
          }
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Stream interrupted';
          console.error('chat/stream error:', message);
          sendEvent({ type: 'error', message: `Connection to model interrupted: ${message}` });
        } finally {
          clearTimeout(timeout);
          controller.close();
        }
      },

      cancel() {
        abortController.abort();
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    });
  } catch (err) {
    console.error('chat/stream setup error:', err);
    return new Response(
      JSON.stringify({ error: 'Internal server error' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } },
    );
  }
}