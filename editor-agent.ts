import * as fs from 'fs/promises';
import * as path from 'path';

export interface ToolResult {
  success: boolean;
  data?: any;
  error?: string;
  message?: string;
}

/**
 * TOOL 1: Đọc tệp cấu trúc JSON của Dashboard hiện tại
 */
export async function readDashboardSpec(filePath: string): Promise<ToolResult> {
  try {
    const absolutePath = path.resolve(filePath);
    const fileContent = await fs.readFile(absolutePath, 'utf-8');
    
    if (!fileContent.trim()) {
      return { 
        success: false, 
        error: "Dashboard file is empty" 
      };
    }

    const parsedData = JSON.parse(fileContent);
    return { success: true, data: parsedData };
  } catch (error: any) {
    if (error instanceof SyntaxError) {
      return { 
        success: false, 
        error: "Dashboard cannot be parsed (Invalid JSON structure)" 
      };
    }
    return { success: false, error: `Failed to read file: ${error.message}` };
  }
}

/**
 * TOOL 2: Chỉnh sửa node dữ liệu cục bộ dựa trên Dot-Notation trên RAM
 */
export function editDashboardNodes(
  currentSpec: any,
  targetComponentId: string,
  actionType: "PROPERTY_UPDATE" | "CONFIGURATION_UPDATE" | "COMPONENT_REPLACEMENT",
  updatePayload: { path: string; value: any }
): ToolResult {
  try {
    const updatedSpec = JSON.parse(JSON.stringify(currentSpec));
    const charts = updatedSpec.charts || [];
    const targetIndex = charts.findIndex((c: any) => c.id === targetComponentId);

    if (targetIndex === -1) {
      return { 
        success: false, 
        error: `Target component with ID '${targetComponentId}' not found` 
      };
    }

    const keys = updatePayload.path.split('.');
    let currentLevel = charts[targetIndex];

    for (let i = 0; i < keys.length - 1; i++) {
      const key = keys[i];
      if (currentLevel[key] === undefined) {
        currentLevel[key] = {};
      }
      currentLevel = currentLevel[key];
    }

    const lastKey = keys[keys.length - 1];
    currentLevel[lastKey] = updatePayload.value;

    return { success: true, data: updatedSpec };
  } catch (error: any) {
    return { success: false, error: `Mutation error: ${error.message}` };
  }
}

/**
 * TOOL 3: Thẩm định cấu trúc dữ liệu theo đúng chuẩn Schema đồ án
 */
export function validateDashboardSchema(dashboardSpec: any): { isValid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!dashboardSpec) {
    return { isValid: false, errors: ["Specification is missing or null"] };
  }
  if (!dashboardSpec.title) {
    errors.push("Missing global dashboard attribute: 'title'");
  }
  
  if (!dashboardSpec.charts || !Array.isArray(dashboardSpec.charts)) {
    errors.push("Invalid or missing 'charts' array component");
  } else {
    const ids = dashboardSpec.charts.map((c: any) => c.id).filter(Boolean);
    const hasDuplicates = ids.some((id: string, index: number) => ids.indexOf(id) !== index);
    if (hasDuplicates) {
      errors.push("Component identifiers constraint broken: Duplicate chart IDs detected");
    }

    dashboardSpec.charts.forEach((chart: any, idx: number) => {
      if (!chart.id) errors.push(`Chart at index ${idx} is missing unique 'id'`);
      if (!chart.spec || !chart.spec.type) {
        errors.push(`Chart '${chart.id || idx}' is missing required Chart.js 'spec.type'`);
      }
    });
  }

  return {
    isValid: errors.length === 0,
    errors
  };
}

/**
 * TOOL 4: Ghi cấu trúc Dashboard sạch đã kiểm định xuống đĩa cứng
 */
export async function writeDashboardSpec(filePath: string, dashboardSpec: any): Promise<ToolResult> {
  try {
    const absolutePath = path.resolve(filePath);
    const validation = validateDashboardSchema(dashboardSpec);
    
    if (!validation.isValid) {
      return { 
        success: false, 
        error: `Aborted write: Schema validation failed. Details: ${validation.errors.join('; ')}` 
      };
    }

    const jsonString = JSON.stringify(dashboardSpec, null, 2);
    await fs.writeFile(absolutePath, jsonString, 'utf-8');
    
    return { success: true, message: "Dashboard specification successfully updated on disk" };
  } catch (error: any) {
    return { success: false, error: `Disk write operation failed: ${error.message}` };
  }
}