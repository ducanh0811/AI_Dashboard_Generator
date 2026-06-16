## Dashboard Specification

```json
{
  "title": "Netflix Titles Content Analysis Dashboard",
  "description": "Comprehensive overview of Netflix content library including type distribution, temporal trends, geographic production, ratings, and genre breakdown across 8,807 titles",
  "layout": {
    "type": "grid",
    "columns": 2,
    "rows": 4
  },
  "charts": [
    {
      "id": "chart-1",
      "title": "Content Type Distribution",
      "type": "pie",
      "data": {
        "xColumn": "type",
        "yColumn": null,
        "groupBy": null,
        "aggregation": "count"
      },
      "options": {
        "showLegend": true,
        "showGrid": false,
        "sortOrder": "desc",
        "topN": null
      },
      "position": {"row": 1, "col": 1, "width": 1, "height": 1},
      "colors": ["#E50914", "#0077B6"]
    },
    {
      "id": "chart-2",
      "title": "Content Releases by Year (Trend)",
      "type": "line",
      "data": {
        "xColumn": "release_year",
        "yColumn": "title",
        "groupBy": null,
        "aggregation": "count"
      },
      "options": {
        "showLegend": false,
        "showGrid": true,
        "sortOrder": "asc",
        "topN": null
      },
      "position": {"row": 1, "col": 2, "width": 1, "height": 1},
      "colors": ["#E50914"]
    },
    {
      "id": "chart-3",
      "title": "Movies vs TV Shows Over Time",
      "type": "bar",
      "data": {
        "xColumn": "release_year",
        "yColumn": "title",
        "groupBy": "type",
        "aggregation": "count"
      },
      "options": {
        "showLegend": true,
        "showGrid": true,
        "sortOrder": "asc",
        "topN": null
      },
      "position": {"row": 2, "col": 1, "width": 1, "height": 1},
      "colors": ["#E50914", "#0077B6"]
    },
    {
      "id": "chart-4",
      "title": "Top 10 Production Countries",
      "type": "bar",
      "data": {
        "xColumn": "country",
        "yColumn": "title",
        "groupBy": null,
        "aggregation": "count"
      },
      "options": {
        "showLegend": false,
        "showGrid": true,
        "sortOrder": "desc",
        "topN": 10
      },
      "position": {"row": 2, "col": 2, "width": 1, "height": 1},
      "colors": ["#E50914"]
    },
    {
      "id": "chart-5",
      "title": "Content Rating Distribution",
      "type": "bar",
      "data": {
        "xColumn": "rating",
        "yColumn": "title",
        "groupBy": null,
        "aggregation": "count"
      },
      "options": {
        "showLegend": false,
        "showGrid": true,
        "sortOrder": "desc",
        "topN": null
      },
      "position": {"row": 3, "col": 1, "width": 1, "height": 1},
      "colors": ["#E50914"]
    },
    {
      "id": "chart-6",
      "title": "Top 15 Content Genres",
      "type": "bar",
      "data": {
        "xColumn": "listed_in",
        "yColumn": "title",
        "groupBy": null,
        "aggregation": "count"
      },
      "options": {
        "showLegend": false,
        "showGrid": true,
        "sortOrder": "desc",
        "topN": 15
      },
      "position": {"row": 3, "col": 2, "width": 1, "height": 1},
      "colors": ["#E50914"]
    }
  ],
  "filters": [
    {
      "column": "type",
      "type": "multiselect",
      "defaultValue": "all"
    },
    {
      "column": "release_year",
      "type": "range",
      "defaultValue": "all"
    },
    {
      "column": "country",
      "type": "dropdown",
      "defaultValue": "all"
    },
    {
      "column": "rating",
      "type": "multiselect",
      "defaultValue": "all"
    }
  ],
  "colorScheme": "netflix-brand"
}
```

### Design Rationale

| Chart | Why This Type | Why This Position |
|-------|---------------|-------------------|
| chart-1 (pie) | Part-to-whole comparison with only 2 categories (Movies 69.6%, TV Shows 30.4%) — pie is appropriate for ≤7 categories showing composition | Row 1, Col 1: KPI-level metric establishing the fundamental content split — first thing users need to understand |
| chart-2 (line) | Temporal trend visualization showing content release trajectory over time, highlighting the 2017 peak (1,147 titles) — line charts excel at continuous time series | Row 1, Col 2: Primary trend alongside type distribution — shows when content was added, complements the type split |
| chart-3 (grouped bar) | Compares two categories (Movies vs TV Shows) across time buckets — grouped bar allows direct year-over-year comparison between types | Row 2, Col 1: Deepens the trend analysis by breaking down the line chart by type — natural progression from aggregate to segmented view |
| chart-4 (horizontal bar) | Ranking visualization for categorical data with 10 items — horizontal bars accommodate long country names and show clear ranking; top 10 filters high-cardinality field (748 unique) | Row 2, Col 2: Geographic dimension adds context to temporal trends — US dominance (32%) is a key finding worth prominent placement |
| chart-5 (bar) | Categorical distribution showing rating frequencies — vertical bars work well for ordinal data with moderate category count; highlights TV-MA dominance (36.4%) | Row 3, Col 1: Content classification metric — important for understanding audience targeting, positioned after primary trends and geography |
| chart-6 (horizontal bar) | Ranking visualization for high-cardinality genre field (514 unique) — top 15 with horizontal layout handles long genre names and reveals most common content themes | Row 3, Col 2: Granular content taxonomy — most detailed breakdown, appropriately placed last in information hierarchy |

### Layout Strategy

**Information Flow:**
- **Row 1 (KPIs):** High-level summary metrics (what type, when released)
- **Row 2 (Primary Analysis):** Segmented trends and geographic breakdown
- **Row 3 (Detailed Breakdown):** Content attributes (ratings and genres)

**Color Scheme:**
- Netflix Red (#E50914): Primary brand color for main metrics
- Ocean Blue (#0077B6): Secondary color for TV Shows differentiation
- Sequential opacity variants for single-series charts

**Chart Type Corrections from Recommendations:**
- Changed "horizontal bar" to standard `bar` type with `sortOrder: desc` for country/genre charts (Chart.js renders horizontal via indexAxis configuration in implementation)
- Pie chart retained for 2-category type split (within best practice limits)
- All 6 requested visualizations preserved with proper Chart.js type mappings
