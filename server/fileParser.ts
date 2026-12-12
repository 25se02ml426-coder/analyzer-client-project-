import path from 'path';
import mammoth from 'mammoth';
import { extractText } from 'unpdf';
import { GoogleGenAI } from '@google/genai';
import { generateContentWithRetry } from './geminiService.ts';

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.docx', '.txt', '.md']);
const MAX_EXTRACTED_CHARS = 38000;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function extractDocumentText(
  buffer: Buffer,
  originalName: string,
  mimeType: string
): Promise<{ fileName: string; text: string; charCount: number }> {
  const ext = path.extname(originalName || '').toLowerCase();
  const safeFileName = path.basename(originalName || 'document').slice(0, 200);

  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error(
      `Unsupported file format "${ext || 'unknown'}". Please upload a PDF, DOCX, TXT, or MD document.`
    );
  }

  if (!buffer || buffer.length === 0) {
    throw new Error('The uploaded file is empty.');
  }

  let extracted = '';

  if (ext === '.txt' || ext === '.md') {
    if (
      mimeType &&
      !mimeType.startsWith('text/') &&
      mimeType !== 'application/octet-stream'
    ) {
      throw new Error('File MIME type does not match a plain text document.');
    }
    extracted = buffer.toString('utf-8');
  } else if (ext === '.docx') {
    // ZIP magic bytes check for DOCX (PK\x03\x04)
    if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
      throw new Error('Invalid DOCX file header. Please upload a valid .docx document.');
    }
    const result = await mammoth.extractRawText({ buffer });
    extracted = result.value || '';
  } else if (ext === '.pdf') {
    // PDF magic bytes check (%PDF-)
    const header = buffer.subarray(0, 5).toString('ascii');
    if (header !== '%PDF-') {
      throw new Error('Invalid PDF file header. Please upload a valid .pdf document.');
    }
    try {
      const parsed = await extractText(new Uint8Array(buffer), { mergePages: true });
      extracted = typeof parsed.text === 'string' ? parsed.text : '';
    } catch {
      extracted = '';
    }

    // Fallback to Gemini multimodal extraction for scanned / image-based PDFs
    if (extracted.trim().length < 20 && buffer.length <= 6 * 1024 * 1024) {
      const ai = getGeminiClient();
      const response = await generateContentWithRetry(ai, {
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: 'application/pdf',
                data: buffer.toString('base64'),
              },
            },
            {
              text: 'Extract all readable text verbatim from this PDF document. Preserve headings and bullet points. Do not add commentary.',
            },
          ],
        },
      });
      extracted = response.text ?? '';
    }
  }

  const normalized = extracted.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    throw new Error('No readable text could be extracted from this document.');
  }

  const truncated =
    normalized.length > MAX_EXTRACTED_CHARS
      ? normalized.slice(0, MAX_EXTRACTED_CHARS)
      : normalized;

  return {
    fileName: safeFileName,
    text: truncated,
    charCount: truncated.length,
  };
}
