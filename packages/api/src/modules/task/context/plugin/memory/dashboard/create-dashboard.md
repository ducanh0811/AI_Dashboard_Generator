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

## Step 1: Validate Data

**Action:** Call `spawn_agent` with:
- `agent: "data-validator"`
- `description: "Validate uploaded data file for structure and quality"`
- `task: "Validate {filePath} for dashboard generation"`

**What it does:**
- Verifies file format (CSV/Excel)
- Checks column structure and data types
- Reports missing values and quality issues
- Provides ready/not-ready verdict

**Gate:** Wait for agent to complete. Review validation report:
- If "Ready: Yes" → Proceed to Step 2
- If "Ready: No" → Share issues with user, ask for corrected file

---

## Step 2: Analyze Data

**Action:** Call `spawn_agent` with:
- `agent: "data-analyzer"`
- `description: "Explore data and recommend visualizations"`
- `task: "Analyze {filePath} and recommend charts for dashboard"`

**What it does:**
- Performs univariate and bivariate analysis
- Finds insights with supporting statistics
- Recommends specific chart types with column mappings

**Gate:** Wait for agent to complete. Review analysis report:
- Must have at least 3 key findings
- Must have chart recommendations with specific columns
- If findings are weak (e.g., "no patterns found") → inform user, ask if they want to proceed

---

## Step 3: Design Dashboard

**Action:** Call `spawn_agent` with:
- `agent: "dashboard-designer"`
- `description: "Design dashboard layout and chart specifications"`
- `task: "Design dashboard based on analysis from Step 2"`

**Include in task:**
- User's visualization questions (if any)
- Analysis report from Step 2
- Preferred dashboard title (if user specified)

**What it does:**
- Selects chart types based on data characteristics
- Plans layout (KPIs → trends → breakdowns)
- Generates dashboard JSON specification

**Gate:** Wait for agent to complete. Review design spec:
- Must have valid JSON with title, layout, charts array
- Each chart must have type, data columns, options
- If design is incomplete → ask agent to revise

---

## Step 4: Generate Dashboard JSON

**Action:** Call `spawn_agent` with:
- `agent: "dashboard-builder"`
- `description: "Generate Chart.js specs from dashboard design"`
- `task: "Build Chart.js specs from design, fill with actual data from {filePath}"`

**Include in task:**
- Dashboard spec from Step 3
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

## Step 5: Transition to Edit Phase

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
| data-validator fails | Report specific error, suggest file fix |
| data-analyzer finds no patterns | Inform user, ask if they want basic charts anyway |
| dashboard-designer produces invalid spec | Request revision with specific fixes |
| dashboard-builder cannot extract data | Check column names match, retry |

---

## Rules

- DO NOT proceed to next step without completing current step's gate
- DO NOT skip agent calls — each agent has specialized role
- DO share intermediate reports with user (validation, analysis)
- DO wait for user confirmation if data quality issues found
- DO NOT generate dashboard from unvalidated data
