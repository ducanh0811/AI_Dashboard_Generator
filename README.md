# DS-471: AI Dashboard Generator

A multi-agent AI system for generating interactive dashboards from CSV/Excel data using Chart.js.

## Architecture

This project migrates the core AI, context, and memory systems from the LeadZen multi-agent framework, adapted for dashboard generation workflows.

### Project Structure

```
E:/DS_471/
├── packages/
│   ├── api/           # Core AI, context, memory, tools, orchestration
│   │   ├── src/
│   │   │   ├── lib/llm/           # Ollama client
│   │   │   └── modules/task/
│   │   │       ├── engine/        # Agent orchestration, context management
│   │   │       ├── tools/         # Tool implementations
│   │   │       └── context/       # Prompt templates, workflows
│   │   └── package.json
│   ├── db/            # Prisma schema and client
│   └── env/           # Environment validation
├── apps/
│   └── web/           # Next.js frontend
├── package.json       # Root workspace config
└── turbo.json         # Turborepo config
```

## Core Systems (Migrated from LeadZen)

### 1. LLM Client (`packages/api/src/lib/llm/`)
- **Ollama-only** implementation
- Streaming support with NDJSON parsing
- API key pooling for load balancing
- Retry logic with exponential backoff

### 2. Context Management (`packages/api/src/modules/task/engine/context/`)
- **History compaction**: LLM-based summarization when context grows large
- **History trimming**: Budget-based trimming to fit context window
- **System reminder**: Dynamic context injection on every LLM call
- **Thinking codec**: Encode/decode thinking blocks for persistence

### 3. Memory System
- **memory.md**: Markdown-based state machine with YAML frontmatter
- **Phase transitions**: Enforced workflow state machine
- **Workflow injection**: Automatic workflow file loading on phase change
- **Artifact buffer**: Staged writes for atomic persistence

### 4. Prompt Templating (`packages/api/src/modules/task/engine/prompt/`)
- **System prompts**: Core behavior rules
- **Session prompts**: Tool activation lists
- **Agent definitions**: YAML frontmatter + prompt body
- **Skill system**: On-demand capability loading

### 5. Agent Orchestration (`packages/api/src/modules/task/engine/`)
- **Central orchestrator**: Main agent coordinates subagents
- **Subagent spawning**: Isolated LLM loops for specialized tasks
- **Tool execution**: Parallel batch execution with loop detection
- **SSE streaming**: Real-time progress updates

## Dashboard Workflow Agents

### Agent Definitions (`packages/api/src/modules/task/context/plugin/agent/`)

| Agent | Purpose |
|-------|---------|
| `data-validator` | Validates CSV/Excel structure, missing values, types |
| `data-analyzer` | Explores data, finds insights, recommends visualizations |
| `dashboard-designer` | Designs layout, selects chart types |
| `dashboard-builder` | Generates Chart.js JSON specs |

### Workflow Phases (`packages/api/src/modules/task/context/plugin/memory/`)

```
chat/create-chat → dashboard/create-dashboard → dashboard/edit-dashboard (terminal)
```

## Tools

### Built-in Tools
- `pandas_analyze` - Data analysis without loading entire file
- `read_file` / `write_file` - File I/O
- `set_memory` - Task state management
- `get_skill` - On-demand capability loading

### Tool Classification
- **READ_ONLY_TOOLS**: Bypass ask-mode gates
- **ASK_BYPASS**: Skip Y/N approval
- **VISIBLE_TOOLS**: Show activity in UI
- **CONCURRENT_SAFE**: Can run in parallel batches

## Chart.js Template System

Located at `packages/api/src/modules/task/templates/chart-templates.ts`

Supported chart types:
- Bar, Line, Pie, Doughnut, Scatter, Radar, PolarArea, Bubble

Template functions generate valid Chart.js configurations from data specs.

## Getting Started

### Prerequisites
- Node.js 20+
- pnpm 9.15+
- PostgreSQL
- Ollama with a compatible model (e.g., `qwen2.5-coder:latest`)

### Installation

```bash
# Install dependencies
pnpm install

# Set up environment
cp .env.example .env
# Edit .env with your database URL and Ollama settings

# Generate Prisma client
pnpm db:generate

# Push schema to database
pnpm db:push

# Start development
pnpm dev
```

### Environment Variables

```bash
# Ollama
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=qwen2.5-coder:latest

# Database
DATABASE_URL=postgresql://user:password@localhost:5432/ds471

# Optional Redis (for rate limiting)
UPSTASH_REDIS_REST_URL=...
UPSTASH_REDIS_REST_TOKEN=...
```

## Usage Flow

1. **Upload Data**: User uploads CSV or Excel file
2. **Validation**: `data-validator` agent checks file structure
3. **Analysis**: `data-analyzer` agent explores data and finds insights
4. **Design**: `dashboard-designer` agent selects appropriate visualizations
5. **Generation**: `dashboard-builder` agent creates Chart.js JSON specs
6. **Rendering**: Backend fills templates, frontend displays dashboard

## Dashboard JSON Spec Format

```json
{
  "dashboardId": "dashboard-123",
  "title": "Sales Dashboard",
  "createdAt": "2026-06-14T10:00:00Z",
  "charts": [
    {
      "id": "chart-1",
      "title": "Monthly Sales",
      "spec": {
        "type": "line",
        "data": {
          "labels": ["Jan", "Feb", "Mar"],
          "datasets": [{
            "label": "Sales",
            "data": [100, 150, 200],
            "borderColor": "rgba(54, 162, 235, 1)"
          }]
        },
        "options": {
          "responsive": true,
          "plugins": {
            "legend": { "display": true },
            "tooltip": { "enabled": true }
          }
        }
      }
    }
  ],
  "layout": {
    "type": "grid",
    "columns": 2
  }
}
```

## Key Differences from LeadZen

| Feature | LeadZen | DS-471 |
|---------|---------|--------|
| LLM Provider | Zhipu/Ollama/OpenRouter | Ollama only |
| Task Types | chat/page/image/video/campaign | chat/dashboard |
| Auth | better-auth | None (for now) |
| Focus | General agentic tasks | Dashboard generation |
| Data Tools | None | pandas_analyze |

## Next Steps

1. **Backend API**: Implement the server endpoints for task execution
2. **Pandas Integration**: Connect to a Python service for actual data analysis
3. **File Storage**: Add file upload handling and storage
4. **Task Persistence**: Implement the tRPC routers for task management
5. **Enhanced Templates**: Add more Chart.js template variations

## License

MIT
