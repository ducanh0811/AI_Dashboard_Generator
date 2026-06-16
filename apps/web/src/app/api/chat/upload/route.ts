import { NextRequest, NextResponse } from 'next/server';
import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

/**
 * File upload endpoint.
 * POST /api/chat/upload
 *
 * Accepts multipart/form-data with a single file field named "file".
 * Supported types: .csv, .xlsx, .xls
 * Max size: 10 MB
 *
 * Returns: { url: string, name: string, size: number, context: string }
 *   - url: local file path for server-side processing
 *   - name: original file name
 *   - size: file size in bytes
 *   - context: first ~4000 chars of CSV content for LLM context (CSV only)
 */

const ACCEPTED_EXTENSIONS = ['.csv', '.xlsx', '.xls'];
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
const MAX_CONTEXT_CHARS = 4000;

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get('file');

    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: 'No file uploaded' }, { status: 400 });
    }

    const extension = `.${file.name.split('.').pop()?.toLowerCase() ?? ''}`;
    if (!ACCEPTED_EXTENSIONS.includes(extension)) {
      return NextResponse.json(
        { error: `Unsupported file type. Accepted: ${ACCEPTED_EXTENSIONS.join(', ')}` },
        { status: 400 },
      );
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: `File too large. Max: ${MAX_FILE_SIZE / 1024 / 1024} MB` },
        { status: 400 },
      );
    }

    // Save file to temp directory
    const uploadDir = join(tmpdir(), 'ds471-uploads');
    await mkdir(uploadDir, { recursive: true });

    const uniqueName = `${Date.now()}-${file.name}`;
    const filePath = join(uploadDir, uniqueName);
    const buffer = Buffer.from(await file.arrayBuffer());
    await writeFile(filePath, buffer);

    // Normalize to forward slashes for LLM consumption.
    // Backslashes in Windows paths (C:\Users\...) get mangled by LLMs
    // when echoed into spawn_agent task strings (\U, \A, \T treated as escapes).
    // Python and Node.js both accept forward slashes on Windows.
    const safeFilePath = filePath.replace(/\\/g, '/');

    // For CSV files, extract a preview for LLM context
    let context = '';
    if (extension === '.csv') {
      try {
        const text = buffer.toString('utf-8');
        // Take first ~4000 chars as context preview
        context = text.slice(0, MAX_CONTEXT_CHARS);
        if (text.length > MAX_CONTEXT_CHARS) {
          context += '\n[... truncated, showing first 4000 characters ...]';
        }
      } catch {
        // Binary CSV — skip context extraction
      }
    } else {
      context = `[Binary file: ${file.name}, ${file.size} bytes. Full analysis requires pandas/xlsx processing.]`;
    }

    return NextResponse.json({
      url: safeFilePath,
      name: file.name,
      size: file.size,
      context,
    });
  } catch (err) {
    console.error('chat/upload error:', err);
    return NextResponse.json({ error: 'Upload failed' }, { status: 500 });
  }
}