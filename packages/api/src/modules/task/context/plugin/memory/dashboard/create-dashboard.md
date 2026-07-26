---
phase: create-dashboard
type: dashboard
---

# Create Dashboard Workflow

You are creating a new AI-generated dashboard from user data. Follow this sequence exactly — do not skip steps.

## Step 0: Verify Data File

**Action:** Check if a data file has been uploaded.

```
If no file → Ask user to upload CSV or Excel file
If file provided → Proceed to Step 1
```

**Gate:** Do not proceed without a valid file path.

---

## Step 1: Design Dashboard

**Action:** Call `spawn_agent` with:
- `agent: "dashboard-designer"`
- `task: "Design dashboard layout and chart specs for {filePath}. First run pandas_analyze with operation 'info' to see columns and row count, then 'nulls' to find columns with too many missing values. Skip columns with >50% nulls. Then run 'describe' to understand numeric distributions. Design charts only from usable columns."`

**IMPORTANT:** Each agent runs in its own context — it cannot see conversation history or other agents' outputs. When calling the next agent, you MUST include the previous agent's key results in the `task` field.

**What it does:**
1. Runs `pandas_analyze` with `operation: "info"` → sees all columns, row count, dtypes
2. Runs `pandas_analyze` with `operation: "nulls"` → identifies columns with missing data
3. Skips columns with >50% null values — do NOT use these in charts
4. For usable columns, runs `pandas_analyze` with `operation: "describe"` → understands distributions
5. Selects chart types based on what the data actually supports
6. Generates dashboard JSON specification using only usable columns

**Gate:** Wait for agent to complete. Review design spec:
- Must have valid JSON with title, layout, charts array
- Each chart must have type, data columns, options
- Charts must reference columns that exist and are usable (not dropped)
- If design is incomplete → ask agent to revise

---

## Step 2: Generate Dashboard JSON

**Action:** Call `spawn_agent` with:
- `agent: "dashboard-builder"`
- `task: "Build Chart.js JSON specs for interactive dashboard. Data file: {filePath}. Dashboard design: {include design spec from Step 1}"`

**Include in task:**
- Complete design specification from Step 1
- Source data file path

**What it does:**
- Reads dashboard design specification
- Queries actual data values via `pandas_analyze`
- Generates complete Chart.js JSON specs
- Writes `dashboard-spec.json` file

**Gate:** Wait for agent to complete. Verify output:
- File written with complete JSON
- All charts have valid `type`, `data`, `options`
- No placeholder values ("TBD", "xxx")

---

## Step 3: Transition to Edit Phase

**Action:** Call `set_memory` with `phase: "edit-dashboard"`.

**What happens:**
- Memory transitions from `create-dashboard` → `edit-dashboard`
- Edit workflow instructions returned
- Dashboard is now in maintenance mode

**User Handoff:**
```
Dashboard generated successfully! 

View: [dashboard-spec.json]

What would you like to do?
- Modify existing charts
- Add new visualizations
- Change layout or colors
- Create a new dashboard (start new task)
```

---

## Error Handling

| Error | Action |
|-------|--------|
| File upload fails | Ask user to retry or check file format |
| dashboard-designer produces invalid spec | Request revision with specific fixes |
| dashboard-builder cannot extract data | Check column names match, retry |

---

## Rules

- DO NOT skip agent calls — each agent has specialized role
- DO NOT share full agent reports with the user — give 1-line progress updates only (e.g. "✅ Hợp lệ: 690 dòng, 16 cột")
- DO create the dashboard regardless of data quality — skip bad columns, use what works
- DO NOT block dashboard creation because data has issues — work around them:
  - Column with >50% nulls → skip it entirely
  - Column has wrong dtype (string in numeric field) → skip it
  - Too few rows after filtering → use what's available, note in chart title
  - All columns bad → tell user the file is unusable and suggest uploading a different one
- If pandas_analyze fails on a file → report the error to user, do NOT loop or retry endlessly
