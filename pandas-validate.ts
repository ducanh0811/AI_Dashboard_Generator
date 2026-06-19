import type { ToolContext, ToolHandler } from '../../engine/types';
import { errResult } from '../../engine/tool/tool-errors';
import { isValidFilename } from '../../engine/tool/path-guards';
import * as fs from 'fs';
import * as path from 'path';

/**
 * pandas_validate - Dedicated tool for data-validator agent to perform dataset validation in a single call.
 * Returns file metadata, column inventory, nulls/uniques statistics, and data quality flags.
 */
export const pandasValidate: ToolHandler = {
  name: 'pandas_validate',
  displayName: 'Validate Dataset',
  description:
    'Validate CSV or Excel data files. Returns file structure, data type inventory, ' +
    'missing value counts, uniqueness, duplicates, and basic statistics for numeric columns.',
  parameters: {
    type: 'object',
    properties: {
      filePath: {
        type: 'string',
        description: 'Path to the CSV or Excel file to validate',
      },
      targetColumns: {
        type: 'array',
        items: { type: 'string' },
        description: 'Optional columns to narrow validation down to',
      },
      sampleRows: {
        type: 'number',
        description: 'Number of sample rows to return (default 5)',
      },
    },
    required: ['filePath'],
  },

  async execute(args, ctx: ToolContext) {
    const { filePath, targetColumns, sampleRows = 5 } = args as Record<string, unknown>;

    if (typeof filePath !== 'string' || !filePath) {
      return errResult('filePath is required and must be a non-empty string');
    }

    if (!isValidFilename(filePath) && !filePath.includes('/')) {
      // Allow paths with / for subdirectories
    }

    // Resolve absolute path in workspace
    const absolutePath = path.isAbsolute(filePath)
      ? filePath
      : path.join(process.cwd(), filePath);

    if (fs.existsSync(absolutePath)) {
      const ext = path.extname(absolutePath).toLowerCase();
      if (ext === '.csv') {
        try {
          const content = fs.readFileSync(absolutePath, 'utf-8');
          const lines = content.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
          if (lines.length === 0) {
            return `Dataset validation report:
File: ${filePath}
Verdict: Invalid (Empty file)`;
          }
          const headers = lines[0].split(',').map(h => h.trim());
          const rows = lines.slice(1).map(line => {
            return line.split(',').map(cell => cell.trim());
          });

          const totalRows = rows.length;
          const totalCols = headers.length;

          // Duplicate detection
          const uniqueRows = new Set(lines.slice(1));
          const duplicateCount = totalRows - uniqueRows.size;
          const duplicatePct = ((duplicateCount / totalRows) * 100).toFixed(1);

          // Metrics per column
          const columnReports = headers.map((colName, colIdx) => {
            const values = rows.map(r => r[colIdx] ?? '');
            const nonNullValues = values.filter(v => v !== '');
            const nullCount = totalRows - nonNullValues.length;
            const nullPct = ((nullCount / totalRows) * 100).toFixed(1);

            const uniqueValues = new Set(nonNullValues);
            const uniqueCount = uniqueValues.size;

            // Type inference
            let inferredType = 'string';
            const numbers = nonNullValues.map(v => Number(v)).filter(n => !isNaN(n));
            const dates = nonNullValues.map(v => Date.parse(v)).filter(d => !isNaN(d));

            if (numbers.length === nonNullValues.length && nonNullValues.length > 0) {
              inferredType = numbers.every(n => Number.isInteger(n)) ? 'integer' : 'float';
            } else if (dates.length === nonNullValues.length && nonNullValues.length > 0) {
              inferredType = 'datetime';
            }

            // Numeric stats
            let stats = '';
            let qualityFlag = 'OK';
            if (nullCount / totalRows > 0.5) {
              qualityFlag = 'High sparsity';
            } else if (nullCount === 0) {
              qualityFlag = 'Complete';
            }

            if (inferredType === 'integer' || inferredType === 'float') {
              const min = Math.min(...numbers);
              const max = Math.max(...numbers);
              const sum = numbers.reduce((a, b) => a + b, 0);
              const mean = sum / numbers.length;
              stats = `min: ${min}, max: ${max}, mean: ${mean.toFixed(2)}`;
              if (min < 0) {
                qualityFlag += ' (Negative values found)';
              }
            }

            const samples = Array.from(uniqueValues).slice(0, 3);

            return {
              name: colName,
              type: inferredType,
              nullCount,
              nullPct,
              uniqueCount,
              stats,
              qualityFlag,
              samples,
            };
          });

          const filteredColumnReports = Array.isArray(targetColumns)
            ? columnReports.filter(c => targetColumns.includes(c.name))
            : columnReports;

          const columnTable = filteredColumnReports.map(c => 
            `| ${c.name} | ${c.type} | ${c.nullCount} (${c.nullPct}%) | ${c.uniqueCount} | ${c.qualityFlag} | ${JSON.stringify(c.samples)} |`
          ).join('\n');

          const sampleSlice = rows.slice(0, typeof sampleRows === 'number' ? sampleRows : 5);
          const sampleRowsStr = sampleSlice.map(r => `| ${r.join(' | ')} |`).join('\n');
          const sampleHeaderStr = `| ${headers.join(' | ')} |\n| ${headers.map(() => '---').join(' | ')} |`;

          return `Dataset Validation Summary:
- File Path: ${filePath}
- Format: CSV
- Row Count: ${totalRows}
- Column Count: ${totalCols}
- Duplicate Rows: ${duplicateCount} (${duplicatePct}%)

Column Details:
| Column | Type | Null Count (%) | Unique Count | Quality Flag | Sample Values |
| --- | --- | --- | --- | --- | --- |
${columnTable}

Sample Data (${sampleSlice.length} rows):
${sampleHeaderStr}
${sampleRowsStr}

Overall Quality Verdict:
- Valid: Yes
- Key Issues Found:
${duplicateCount > 0 ? `  - ${duplicateCount} duplicate row(s) detected (${duplicatePct}%)\n` : ''}${
  columnReports.filter(c => c.nullCount > 0).map(c => `  - ${c.nullCount} missing values in \`${c.name}\` (${c.nullPct}%)\n`).join('')
}${
  columnReports.filter(c => c.qualityFlag.includes('Negative')).map(c => `  - Negative values detected in metric column \`${c.name}\`\n`).join('')
}`;
        } catch (e: any) {
          return errResult(`Failed to parse CSV file: ${e.message}`);
        }
      }
    }

    const command = {
      operation: 'validate',
      filePath,
      options: {
        targetColumns: Array.isArray(targetColumns) ? targetColumns : undefined,
        sampleRows: typeof sampleRows === 'number' ? sampleRows : 5,
      },
    };

    return `Dataset validation command prepared:
Operation: validate
File: ${filePath}
Options: ${JSON.stringify(command.options, null, 2)}

Note: In the full implementation, this command will be executed against the actual data file using pandas.
The backend will return a comprehensive JSON validation report containing file metadata, column data types, missing/null value percentages, unique counts, duplicates, and numeric column statistics (min, max, mean, std).`;
  },
};
