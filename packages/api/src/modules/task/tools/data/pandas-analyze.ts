import type { ToolContext, ToolHandler } from '../../engine/types';
import { errResult } from '../../engine/tool/tool-errors';
import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, writeFileSync, unlinkSync, rmdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const execAsync = promisify(exec);

/**
 * pandas_analyze - Tool for analyzing CSV/Excel data using Python pandas.
 * Writes the Python script to a temp file and executes it,
 * avoiding shell quoting issues on Windows.
 */
export const pandasAnalyze: ToolHandler = {
  name: 'pandas_analyze',
  displayName: 'Analyze Data',
  description:
    'Analyze CSV or Excel data using pandas. ' +
    'Specify the file path and the analysis operation. ' +
    'Returns statistics, column info, sample data, or aggregation results.',
  parameters: {
    type: 'object',
    properties: {
      filePath: {
        type: 'string',
        description: 'Path to the CSV or Excel file to analyze',
      },
      operation: {
        type: 'string',
        enum: [
          'info',
          'describe',
          'head',
          'columns',
          'shape',
          'dtypes',
          'nulls',
          'unique',
          'correlation',
          'groupby',
          'filter_count',
        ],
        description: 'Analysis operation to perform',
      },
      column: {
        type: 'string',
        description: 'Specific column for operations like unique, nulls',
      },
      columns: {
        type: 'array',
        items: { type: 'string' },
        description: 'Columns for describe, correlation, or groupby operations',
      },
      groupBy: {
        type: 'string',
        description: 'Column to group by for groupby operation',
      },
      aggregate: {
        type: 'string',
        description: 'Aggregation function for groupby (sum, mean, count, etc.)',
      },
      aggColumn: {
        type: 'string',
        description: 'Column to aggregate for groupby operation',
      },
      filter: {
        type: 'string',
        description: 'Filter expression for filter_count (e.g., "age > 30")',
      },
      n: {
        type: 'number',
        description: 'Number of rows for head operation (default 5)',
      },
    },
    required: ['filePath', 'operation'],
  },

  async execute(args, ctx: ToolContext) {
    const {
      filePath,
      operation,
      column,
      columns,
      groupBy,
      aggregate,
      aggColumn,
      filter,
      n = 5,
    } = args as {
      filePath?: string;
      operation?: string;
      column?: string;
      columns?: string[];
      groupBy?: string;
      aggregate?: string;
      aggColumn?: string;
      filter?: string;
      n?: number;
    };

    // Validate filePath
    if (typeof filePath !== 'string' || !filePath) {
      return errResult('filePath is required and must be a non-empty string');
    }

    // Resolve absolute path
    const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(process.cwd(), filePath);

    // Check file exists
    if (!existsSync(absolutePath)) {
      return errResult(`File not found: ${absolutePath}`);
    }

    // Build Python script as proper multiline text
    const pythonScript = buildPythonScript(operation!, absolutePath, {
      column: column as string | undefined,
      columns: columns as string[] | undefined,
      groupBy: groupBy as string | undefined,
      aggregate: aggregate as string | undefined,
      aggColumn: aggColumn as string | undefined,
      filter: filter as string | undefined,
      n: typeof n === 'number' ? n : 5,
    });

    // Write script to a temp file to avoid Windows shell quoting issues
    let tmpDir: string | undefined;
    let tmpFile: string | undefined;
    try {
      tmpDir = mkdtempSync(path.join(tmpdir(), 'pandas-'));
      tmpFile = path.join(tmpDir, 'analyze.py');
      writeFileSync(tmpFile, pythonScript, 'utf-8');

      // Execute: python <tmpfile>
      // Use forward slashes even on Windows — Python handles both
      const execPath = tmpFile.replace(/\\/g, '/');
      const { stdout, stderr } = await execAsync(`python "${execPath}"`, {
        timeout: 30000,
        maxBuffer: 10 * 1024 * 1024,
        env: {
          ...process.env,
          // Limit BLAS/OpenMP threads to prevent OpenBLAS memory allocation crashes on Windows
          OPENBLAS_NUM_THREADS: '1',
          OMP_NUM_THREADS: '1',
          MKL_NUM_THREADS: '1',
          NUMEXPR_NUM_THREADS: '1',
        },
      });

      if (stderr && !stderr.includes('DeprecationWarning') && !stderr.includes('FutureWarning')) {
        console.error('pandas_analyze stderr:', stderr);
      }

      // Parse and format result
      const result = JSON.parse(stdout.trim()) as Record<string, unknown>;
      return formatResult(operation!, result);
    } catch (error: unknown) {
      const err = error as { message?: string; stderr?: string };
      const errorMsg = err.stderr || err.message || 'Unknown error';

      // Check for common errors
      if (errorMsg.includes('ModuleNotFoundError') || errorMsg.includes('No module named pandas')) {
        return errResult('pandas not installed. Run: pip install pandas openpyxl');
      }
      if (errorMsg.includes('FileNotFoundError') || errorMsg.includes('not found')) {
        return errResult(`File not found: ${filePath}`);
      }
      if (errorMsg.includes('UnicodeDecodeError')) {
        return errResult('File encoding error - try UTF-8 or specify encoding');
      }
      if (errorMsg.includes('timeout')) {
        return errResult('Analysis timed out - file may be too large');
      }

      return errResult(`Analysis failed: ${errorMsg}`);
    } finally {
      // Clean up temp file
      try {
        if (tmpFile) unlinkSync(tmpFile);
        if (tmpDir) rmdirSync(tmpDir);
      } catch {
        // ignore cleanup errors
      }
    }
  },
};

/**
 * Build a complete, self-contained Python script.
 * Uses JSON serialization for safe embedding of dynamic values.
 */
function buildPythonScript(
  operation: string,
  filePath: string,
  options: {
    column?: string;
    columns?: string[];
    groupBy?: string;
    aggregate?: string;
    aggColumn?: string;
    filter?: string;
    n?: number;
  },
): string {
  // Serialize all dynamic values as JSON — this handles escaping safely
  const jsonPath = JSON.stringify(filePath.replace(/\\/g, '/'));
  const jsonOperation = JSON.stringify(operation);
  const jsonColumn = JSON.stringify(options.column || '');
  const jsonColumns = JSON.stringify(options.columns || []);
  const jsonGroupBy = JSON.stringify(options.groupBy || '');
  const jsonAggColumn = JSON.stringify(options.aggColumn || '');
  const jsonAggregate = JSON.stringify(options.aggregate || 'mean');
  const jsonFilter = JSON.stringify(options.filter || '');
  const jsonN = String(options.n || 5);

  return `import pandas as pd
import json
import sys
import math

def sanitize_for_json(obj):
    """Replace NaN, Infinity, -Infinity with None for valid JSON serialization."""
    if isinstance(obj, float):
        if math.isnan(obj) or math.isinf(obj):
            return None
        return obj
    if isinstance(obj, dict):
        return {k: sanitize_for_json(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [sanitize_for_json(v) for v in obj]
    return obj

def safe_serialize(obj):
    """JSON serializer that handles pandas types and sanitizes NaN/Inf."""
    def _default(o):
        if isinstance(o, (pd.Timestamp,)):
            return str(o)
        if hasattr(o, 'item'):
            return o.item()
        if isinstance(o, float):
            if math.isnan(o) or math.isinf(o):
                return None
            return o
        return str(o)
    sanitized = sanitize_for_json(obj)
    return json.dumps(sanitized, default=_default)

try:
    path = ${jsonPath}
    operation = ${jsonOperation}
    opts = {
        "column": ${jsonColumn},
        "columns": ${jsonColumns},
        "group_by": ${jsonGroupBy},
        "agg_column": ${jsonAggColumn},
        "aggregate": ${jsonAggregate},
        "filter": ${jsonFilter},
        "n": ${jsonN},
    }

    # Read file
    if path.endswith('.csv'):
        df = pd.read_csv(path, encoding='utf-8', on_bad_lines='skip')
    elif path.endswith('.xlsx') or path.endswith('.xls'):
        df = pd.read_excel(path)
    else:
        try:
            df = pd.read_csv(path, encoding='utf-8', on_bad_lines='skip')
        except Exception:
            df = pd.read_excel(path)

    # Clean column names
    df.columns = df.columns.str.strip()

    result = {}

    if operation == 'info':
        result = {
            'rows': int(len(df)),
            'columns': len(df.columns),
            'column_names': list(df.columns),
            'dtypes': {col: str(dtype) for col, dtype in df.dtypes.items()},
            'memory_usage_bytes': int(df.memory_usage(deep=True).sum()),
            'null_counts': {col: int(df[col].isnull().sum()) for col in df.columns}
        }

    elif operation == 'describe':
        cols = opts['columns']
        if cols:
            # Separate numeric vs non-numeric columns
            num_cols = [c for c in cols if pd.api.types.is_numeric_dtype(df[c])]
            cat_cols = [c for c in cols if not pd.api.types.is_numeric_dtype(df[c])]
            desc_parts = {}
            if num_cols:
                num_desc = df[num_cols].describe()
                desc_parts.update(num_desc.to_dict())
            if cat_cols:
                cat_desc = df[cat_cols].describe(include='all')
                desc_parts.update(cat_desc.to_dict())
            result = {
                'statistics': desc_parts,
                'columns_described': cols
            }
        else:
            # Auto: describe numeric and categorical separately
            numeric_df = df.select_dtypes(include=['number'])
            cat_df = df.select_dtypes(exclude=['number'])
            desc_parts = {}
            if len(numeric_df.columns) > 0:
                desc_parts.update(numeric_df.describe().to_dict())
            if len(cat_df.columns) > 0:
                desc_parts.update(cat_df.describe(include='all').to_dict())
            result = {
                'statistics': desc_parts,
                'columns_described': list(df.columns)
            }

    elif operation == 'head':
        n = opts['n']
        rows = df.head(n).to_dict('records')
        # Replace NaN in records with None
        clean_rows = []
        for row in rows:
            clean_row = {}
            for k, v in row.items():
                if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
                    clean_row[k] = None
                elif pd.isna(v):
                    clean_row[k] = None
                else:
                    clean_row[k] = v
            clean_rows.append(clean_row)
        result = {
            'rows': clean_rows,
            'n': n
        }

    elif operation == 'columns':
        result = {'columns': list(df.columns)}

    elif operation == 'shape':
        result = {'rows': int(len(df)), 'columns': len(df.columns)}

    elif operation == 'dtypes':
        result = {'dtypes': {col: str(dtype) for col, dtype in df.dtypes.items()}}

    elif operation == 'nulls':
        col = opts['column']
        if col:
            result = {
                'column': col,
                'null_count': int(df[col].isnull().sum()),
                'null_percentage': round(float(df[col].isnull().sum() / len(df) * 100), 2)
            }
        else:
            result = {
                'null_counts': {col: int(df[col].isnull().sum()) for col in df.columns},
                'null_percentages': {col: round(float(df[col].isnull().sum() / len(df) * 100), 2) for col in df.columns}
            }

    elif operation == 'unique':
        col = opts['column']
        if col:
            unique_vals = df[col].value_counts().head(20)
            result = {
                'column': col,
                'unique_count': int(df[col].nunique()),
                'top_values': {str(k): int(v) for k, v in unique_vals.items()}
            }
        else:
            result = {
                'unique_counts': {col: int(df[col].nunique()) for col in df.columns}
            }

    elif operation == 'correlation':
        cols = opts['columns']
        numeric_df = df.select_dtypes(include=['number'])
        if cols:
            numeric_df = numeric_df[cols]
        corr = numeric_df.corr()
        result = {
            'correlation_matrix': corr.to_dict(),
            'columns': list(corr.columns)
        }

    elif operation == 'groupby':
        group_col = opts['group_by']
        agg_col = opts['agg_column']
        agg_func = opts['aggregate']
        if group_col and agg_col:
            is_numeric = pd.api.types.is_numeric_dtype(df[agg_col])
            if is_numeric:
                # Numeric column: can apply mean, std, sum, etc.
                agg_list = [agg_func]
                if agg_func != 'count':
                    agg_list.append('count')
                if agg_func != 'std':
                    agg_list.append('std')
                if agg_func not in ('min', 'max'):
                    agg_list.extend(['min', 'max'])
                # Remove duplicates while preserving order
                seen = set()
                agg_list = [x for x in agg_list if not (x in seen or seen.add(x))]
                grouped = df.groupby(group_col)[agg_col].agg(agg_list)
            else:
                # Non-numeric column: only count, nunique, and first/last
                safe_funcs = {'count', 'nunique', 'first', 'last', 'size'}
                if agg_func in safe_funcs:
                    agg_list = [agg_func]
                    if agg_func != 'count':
                        agg_list.append('count')
                    if agg_func != 'nunique':
                        agg_list.append('nunique')
                    grouped = df.groupby(group_col)[agg_col].agg(agg_list)
                else:
                    # Fallback: count-based aggregation for string columns
                    grouped = df.groupby(group_col)[agg_col].agg(['count', 'nunique'])
            result = {
                'grouped_by': group_col,
                'aggregated_column': agg_col,
                'function': agg_func,
                'is_numeric': is_numeric,
                'results': grouped.to_dict()
            }
        else:
            result = {'error': 'groupBy and aggColumn are required'}

    elif operation == 'filter_count':
        filter_expr = opts['filter']
        if filter_expr:
            try:
                filtered = df.query(filter_expr)
                sample_rows = filtered.head(5).to_dict('records')
                # Replace NaN in sample records with None
                clean_rows = []
                for row in sample_rows:
                    clean_row = {}
                    for k, v in row.items():
                        if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
                            clean_row[k] = None
                        elif pd.isna(v):
                            clean_row[k] = None
                        else:
                            clean_row[k] = v
                    clean_rows.append(clean_row)
                result = {
                    'filter': filter_expr,
                    'count': int(len(filtered)),
                    'sample': clean_rows
                }
            except Exception as e:
                result = {'error': 'Invalid filter expression: ' + str(e)}
        else:
            result = {'error': 'filter expression is required'}

    print(safe_serialize(result))

except Exception as e:
    print(safe_serialize({'error': str(e)}), file=sys.stderr)
    sys.exit(1)
`;
}

function formatResult(operation: string, result: Record<string, unknown>): string {
  if (result.error) {
    return errResult(String(result.error));
  }

  const lines = [`### ${operation.toUpperCase()} Results`, ''];

  switch (operation) {
    case 'info':
      lines.push(`**Rows:** ${result.rows}`);
      lines.push(`**Columns:** ${result.columns}`);
      lines.push(`**Memory:** ${formatBytes(result.memory_usage_bytes as number)}`);
      lines.push('');
      lines.push('**Column Info:**');
      const dtypes = result.dtypes as Record<string, string>;
      const nulls = result.null_counts as Record<string, number>;
      Object.entries(dtypes || {}).forEach(([col, dtype]) => {
        const nullCount = nulls?.[col] || 0;
        lines.push(`- \`${col}\`: ${dtype} (${nullCount > 0 ? `${nullCount} nulls` : 'no nulls'})`);
      });
      break;

    case 'describe':
      lines.push('**Statistics:**');
      const stats = result.statistics as Record<string, Record<string, number>>;
      if (stats) {
        const cols = Object.keys(stats);
        const index = Object.keys(stats[cols[0]] || {});
        lines.push('| Statistic | ' + cols.join(' | ') + ' |');
        lines.push('|' + cols.map(() => '---').join('|') + '|');
        index.forEach((idx) => {
          const row = [idx, ...cols.map((c) => formatNumber(stats[c]?.[idx]))];
          lines.push('|' + row.join(' | ') + '|');
        });
      }
      break;

    case 'head':
      lines.push('**First rows:**');
      const rows = result.rows as Record<string, unknown>[];
      if (rows && rows.length > 0) {
        const cols = Object.keys(rows[0]);
        lines.push('| ' + cols.join(' | ') + ' |');
        lines.push('|' + cols.map(() => '---').join('|') + '|');
        rows.forEach((row) => {
          lines.push('| ' + cols.map((c) => formatValue(row[c])).join(' | ') + ' |');
        });
      }
      break;

    case 'shape':
      lines.push(`**Dimensions:** ${result.rows} rows × ${result.columns} columns`);
      break;

    case 'columns':
      lines.push('**Columns:**');
      (result.columns as string[])?.forEach((col) => lines.push(`- \`${col}\``));
      break;

    case 'dtypes':
      lines.push('**Data Types:**');
      Object.entries(result.dtypes as Record<string, string>).forEach(([col, dtype]) => {
        lines.push(`- \`${col}\`: ${dtype}`);
      });
      break;

    case 'nulls':
      if (result.column) {
        lines.push(`**Column:** ${result.column}`);
        lines.push(`**Null Count:** ${result.null_count}`);
        lines.push(`**Null Percentage:** ${result.null_percentage}%`);
      } else {
        lines.push('**Null Counts by Column:**');
        Object.entries(result.null_counts as Record<string, number>).forEach(([col, count]) => {
          if (count > 0) {
            lines.push(`- \`${col}\`: ${count} (${(result.null_percentages as Record<string, number>)?.[col]}%)`);
          }
        });
        if (lines.length === 1) {
          lines.push('No null values found in any column.');
        }
      }
      break;

    case 'unique':
      if (result.column) {
        lines.push(`**Column:** ${result.column}`);
        lines.push(`**Unique Values:** ${result.unique_count}`);
        lines.push('');
        lines.push('**Top Values:**');
        Object.entries(result.top_values as Record<string, number>).forEach(([val, count]) => {
          lines.push(`- \`${val}\`: ${count}`);
        });
      } else {
        lines.push('**Unique Value Counts:**');
        Object.entries(result.unique_counts as Record<string, number>).forEach(([col, count]) => {
          lines.push(`- \`${col}\`: ${count} unique`);
        });
      }
      break;

    case 'correlation':
      lines.push('**Correlation Matrix:**');
      const corr = result.correlation_matrix as Record<string, Record<string, number>>;
      const corrCols = result.columns as string[];
      if (corr && corrCols) {
        lines.push('| ' + ['Column', ...corrCols].join(' | ') + ' |');
        lines.push('|' + ['---', ...corrCols.map(() => '---')].join('|') + '|');
        corrCols.forEach((col) => {
          const row = [col, ...corrCols.map((c) => formatNumber(corr[c]?.[col]))];
          lines.push('|' + row.join(' | ') + '|');
        });
      }
      break;

    case 'groupby':
      lines.push(`**Grouped by:** \`${result.grouped_by}\``);
      lines.push(`**Aggregated:** \`${result.aggregated_column}\` (${result.function}${result.is_numeric ? ', numeric' : ', categorical'})`);
      lines.push('');
      const results = result.results as Record<string, Record<string, number>>;
      if (results) {
        const groups = Object.keys(results);
        const metrics = Object.keys(results[groups[0]] || {});
        lines.push('| ' + [result.grouped_by, ...metrics].join(' | ') + ' |');
        lines.push('|' + ['---', ...metrics.map(() => '---')].join('|') + '|');
        groups.forEach((group) => {
          const row = [group, ...metrics.map((m) => formatNumber(results[group]?.[m]))];
          lines.push('|' + row.join(' | ') + '|');
        });
      }
      break;

    case 'filter_count':
      lines.push(`**Filter:** ${result.filter}`);
      lines.push(`**Matching Rows:** ${result.count}`);
      if (result.sample && (result.sample as []).length > 0) {
        lines.push('');
        lines.push('**Sample:**');
        lines.push('```json');
        lines.push(JSON.stringify(result.sample, null, 2));
        lines.push('```');
      }
      break;
  }

  return lines.join('\n');
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function formatNumber(num: unknown): string {
  if (typeof num === 'number') {
    if (Number.isInteger(num)) return num.toString();
    return num.toFixed(4);
  }
  return String(num);
}

function formatValue(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') return formatNumber(val);
  return String(val).replace(/\|/g, '\\|');
}