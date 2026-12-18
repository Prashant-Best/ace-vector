/**
 * Reads the text out of an uploaded CV on our own server: no AI service, no cost per resume.
 * PDF and Word (.docx) are supported. Scanned PDFs (pictures of text) have no text to read.
 */
export const RESUME_MAX_BYTES = 2 * 1024 * 1024;
export const PDF = 'application/pdf';
export const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export function detectType(buf: Buffer): typeof PDF | typeof DOCX | null {
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return PDF;
  if (buf[0] === 0x50 && buf[1] === 0x4b && buf.includes(Buffer.from('word/'))) return DOCX;
  return null;
}

export async function extractResumeText(buf: Buffer, type: typeof PDF | typeof DOCX): Promise<string> {
  let text: string;
  if (type === PDF) {
    const { extractText, getDocumentProxy } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const out = await extractText(pdf, { mergePages: true });
    text = Array.isArray(out.text) ? out.text.join('\n') : out.text;
  } else {
    const mammoth = await import('mammoth');
    text = (await mammoth.extractRawText({ buffer: buf })).value;
  }
  return text
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 20000);
}
