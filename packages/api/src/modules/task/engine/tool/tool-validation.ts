import type { ToolHandler } from '../types';

/**
 * Validate tool arguments against JSON Schema.
 * Simple implementation supporting basic types.
 */
export function validateArgs(schema: Record<string, unknown>, args: unknown): { valid: boolean; error?: string } {
  if (schema.type === 'object' && typeof args !== 'object') {
    return { valid: false, error: 'Arguments must be an object' };
  }

  if (args === null || typeof args !== 'object') {
    return { valid: false, error: 'Invalid arguments' };
  }

  const properties = schema.properties as Record<string, Record<string, unknown>> | undefined;
  const required = (schema.required as string[]) || [];

  // Check required fields
  for (const field of required) {
    if (!(field in args!)) {
      return { valid: false, error: `Missing required field: ${field}` };
    }
  }

  // Check field types
  if (properties) {
    for (const [key, value] of Object.entries(args!)) {
      const propSchema = properties[key];
      if (!propSchema) continue;

      const expectedType = propSchema.type as string;
      if (expectedType === 'string' && typeof value !== 'string') {
        return { valid: false, error: `Field ${key} must be a string` };
      }
      if (expectedType === 'number' && typeof value !== 'number') {
        return { valid: false, error: `Field ${key} must be a number` };
      }
      if (expectedType === 'boolean' && typeof value !== 'boolean') {
        return { valid: false, error: `Field ${key} must be a boolean` };
      }
      if (expectedType === 'array' && !Array.isArray(value)) {
        return { valid: false, error: `Field ${key} must be an array` };
      }
      if (expectedType === 'object' && (typeof value !== 'object' || value === null)) {
        return { valid: false, error: `Field ${key} must be an object` };
      }

      // Check enum
      const enumValues = propSchema.enum as string[] | undefined;
      if (enumValues && !enumValues.includes(value as string)) {
        return { valid: false, error: `Field ${key} must be one of: ${enumValues.join(', ')}` };
      }
    }
  }

  return { valid: true };
}

/**
 * Wrap a tool handler with validation.
 */
export function withValidation(tool: ToolHandler): ToolHandler {
  return {
    ...tool,
    execute: async (args, ctx) => {
      const validation = validateArgs(tool.parameters, args);
      if (!validation.valid) {
        return `Error: Invalid arguments - ${validation.error}`;
      }
      return tool.execute(args, ctx);
    },
  };
}
