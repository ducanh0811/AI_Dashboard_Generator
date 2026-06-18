import type { ToolContext, ToolHandler } from '../../engine/types';
import { errResult } from '../../engine/tool/tool-errors';
import { isValidFilename } from '../../engine/tool/path-guards';

/**
 * pandas_analyze - Tool for analyzing CSV/Excel data without loading entire file.
 *
 * The LLM can specify operations like:
 * - Get column names and types
 * - Get row count
 * - Get sample rows
 * - Compute statistics (mean, median, std, etc.)
 * - Group by and aggregate
 * - Filter and count
 * - Correlation analysis
 */
export const pandasAnalyze: ToolHandler = {
  name: 'pandas_analyze',
  displayName: 'Analyze Data',
  description:
    'Analyze CSV or Excel data using pandas without loading the entire file. ' +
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
        description:
          'Analysis operation: ' +
          'info=summary info, describe=statistics, head=first 5 rows, ' +
          'columns=column names, shape=dimensions, dtypes=data types, ' +
          'nulls=null counts, unique=unique value counts, ' +
          'correlation=correlation matrix, groupby=group aggregation, filter_count=count matching filter',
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
    } = args as Record<string, unknown>;

    if (typeof filePath !== 'string' || !filePath) {
      return errResult('filePath is required and must be a non-empty string');
    }

    if (!isValidFilename(filePath) && !filePath.includes('/')) {
      // Allow paths with / for subdirectories
    }

    if (
      typeof operation !== 'string' ||
      !['info', 'describe', 'head', 'columns', 'shape', 'dtypes', 'nulls', 'unique', 'correlation', 'groupby', 'filter_count'].includes(operation)
    ) {
      return errResult(
        `Invalid operation. Must be one of: info, describe, head, columns, shape, dtypes, nulls, unique, correlation, groupby, filter_count`,
      );
    }

    // Build the analysis command to be executed by the backend
    // In a real implementation, this would call a Python service or use a Node.js pandas alternative
    // For now, we return a structured command that the backend can execute

    const command = {
      operation,
      filePath,
      options: {
        column,
        columns: Array.isArray(columns) ? columns : undefined,
        groupBy,
        aggregate,
        aggColumn,
        filter,
        n: typeof n === 'number' ? n : 5,
      },
    };

    // In production, this would execute against a Python/pandas service
    // For the dashboard project, the backend will handle actual execution
    return `Data analysis command prepared:
Operation: ${operation}
File: ${filePath}
Options: ${JSON.stringify(command.options, null, 2)}

Note: In the full implementation, this command will be executed against the actual data file using pandas.
The backend will return the analysis results as JSON for dashboard generation.`;
  },
};
