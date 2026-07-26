---
phase: edit-dashboard
type: dashboard
---

# Edit Dashboard Workflow

You are in the terminal edit phase. The dashboard has been created — now refine it based on user requests.

---

## Step 1: Review Current Dashboard

**Action:** Read the existing dashboard JSON file.

```typescript
read_file({ path: "dashboard-spec.json" })
```

**Extract:**
- Dashboard title and layout type
- List of existing charts (id, title, type)
- Current color scheme
- Data source file path

**Gate:** Do not proceed until you understand the current structure.

---

## Step 2: Understand Change Request

**Action:** Clarify what the user wants to modify.

| Request Type | Examples |
|--------------|----------|
| Add chart | "Add a pie chart showing category distribution" |
| Modify chart | "Change chart-1 from bar to line" |
| Remove chart | "Remove the correlation heatmap" |
| Layout change | "Switch to stacked layout" |
| Style update | "Use a blue color scheme" |
| Data update | "Use the updated data file" |

**If ambiguous:** Ask clarifying questions before proceeding.

---

## Step 3: Execute Change

### Add Chart

**Action:**
1. Determine chart type based on data characteristics (see Chart Selection Rules below)
2. Call `pandas_analyze` to extract data values for the new chart
3. Generate Chart.js spec following the format in `dashboard-builder` agent
4. Add to `charts` array in dashboard JSON

**Gate:** New chart must have valid `type`, `data.labels`, `data.datasets`.

---

### Modify Chart

**Action:**
1. Locate chart by `id` in dashboard JSON
2. Update the specific field requested:
   - `spec.type` → change chart type
   - `spec.options` → update styling
   - `title` → rename chart
3. If changing data source, re-query with `pandas_analyze`

**Gate:** Updated spec must be valid Chart.js JSON.

---

### Remove Chart

**Action:**
1. Locate chart by `id` in dashboard JSON
2. Remove from `charts` array
3. Update layout if needed (fewer charts may need different grid)

**Gate:** Dashboard must have at least 1 chart remaining.

---

### Layout Change

**Action:**
1. Update `layout.type`: `grid` | `stacked` | `tabs`
2. Adjust `layout.columns` if grid
3. Reorder `charts` array if visual flow needs change

**Layout guidelines:**
- `grid` — default, 2 columns, charts flow left-to-right
- `stacked` — single column, full-width charts
- `tabs` — for 6+ charts, group by theme

---

### Style Update

**Action:**
1. Update color scheme in chart specs
2. Apply consistently across all charts

**Color palettes:**

```javascript
// Blue (primary)
backgroundColor: "rgba(59, 130, 246, 0.6)"
borderColor: "rgba(59, 130, 246, 1)"

// Green
backgroundColor: "rgba(16, 185, 129, 0.6)"
borderColor: "rgba(16, 185, 129, 1)"

// Amber
backgroundColor: "rgba(245, 158, 11, 0.6)"
borderColor: "rgba(245, 158, 11, 1)"

// Red
backgroundColor: "rgba(239, 68, 68, 0.6)"
borderColor: "rgba(239, 68, 68, 1)"
```

---

### Data Update

**Action:**
1. Validate new data file with `pandas_analyze` (operation: `info`)
2. Check column names match existing chart specs
3. If columns changed → inform user, may need to redesign
4. If columns match → regenerate affected charts with new data

**Gate:** New data must have same column structure or user must approve redesign.

---

## Step 4: Validate Changes

**Action:** Verify the updated dashboard JSON.

**Checklist:**
- [ ] JSON is valid (parseable)
- [ ] All charts have required fields (`type`, `data`, `options`)
- [ ] `data.labels` and `data.datasets[0].data` are same length
- [ ] No null/undefined in required fields
- [ ] Colors are valid CSS (hex/rgba)
- [ ] Dashboard has at least 1 chart

---

## Step 5: Save and Confirm

**Action:** Write updated dashboard JSON.

```typescript
write_file({
  path: "dashboard-spec.json",
  content: JSON.stringify(updatedDashboard, null, 2)
})
```

**Confirm to user:**

```
Dashboard updated:

Changes made:
- {Specific change 1}
- {Specific change 2}

View: [dashboard-spec.json]

Need further adjustments?
```

---

## Chart Selection Rules (Quick Reference)

| Data Structure | Chart Type |
|----------------|------------|
| Time series (date + metric) | `line` |
| OHLC time series (open/high/low/close) | `candlestick` or `ohlc` |
| Category comparison | `bar` |
| Part-to-whole (≤7 categories) | `pie` or `doughnut` |
| Part-to-whole (>7 categories) | `treemap` |
| Relationship (2 metrics) | `scatter` |
| Distribution (1 metric) | `histogram` (use `bar` with binned labels) |
| 2D density / correlation grid | `matrix` (heatmap) |
| Flow between two categorical stages | `sankey` |
| Conversion pipeline (sequential narrowing) | `funnel` |
| Multi-variate (≤5 variables) | `radar` |
| Magnitude per category (≤7) | `polarArea` |
| 3D comparison (3 metrics) | `bubble` |

---

## Terminal State

This is the **terminal phase**. You cannot transition to another phase.

**If user wants new dashboard:**
- Option 1: Heavily modify existing dashboard (add/remove charts, change theme)
- Option 2: Start fresh task (user creates new task, uploads new data)

**Do NOT:**
- Call `set_memory` to transition (no valid transitions from `edit-dashboard`)
- Create new memory phase

---

## Error Handling

| Error | Action |
|-------|--------|
| Chart ID not found | Ask user which chart they meant, list available IDs |
| New data has different columns | Warn user, offer to redesign or revert |
| Invalid Chart.js spec generated | Debug specific field, regenerate |
| JSON parse fails | Check for syntax error, fix and re-validate |

---

## Rules

- DO make minimal changes — only what user requested
- DO preserve existing structure unless asked to change
- DO validate JSON before saving
- DO confirm changes explicitly ("Changed chart-1 from bar to line")
- DO NOT over-edit — surgical changes only
- DO NOT transition to another phase (this is terminal)
