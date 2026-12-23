import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Extraction } from '../domain/rules.ts';

/** Text layer of a PDF, or '' for scans and unreadable files. */
export async function pdfText(data: Buffer, maxPages = 12): Promise<{ text: string; pages: number }> {
  const task = getDocument({ data: new Uint8Array(data), useSystemFonts: false, verbosity: 0 });
  try {
    const doc = await task.promise;
    const parts: string[] = [];
    for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
      const content = await (await doc.getPage(i)).getTextContent();
      parts.push(content.items.map((t) => ('str' in t ? t.str + (t.hasEOL ? '\n' : ' ') : '')).join(''));
    }
    return { text: parts.join('\n'), pages: doc.numPages };
  } finally { await task.destroy(); }
}

const dateForms = (d: string) => {
  const [y, m, day] = d.split('-') as [string, string, string], a = String(Number(day)), b = String(Number(m)), yy = y.slice(2);
  const out: string[] = [];
  for (const dd of [day, a]) for (const mm of [m, b]) for (const yr of [y, yy]) for (const s of ['/', '.', '-']) out.push(`${dd}${s}${mm}${s}${yr}`);
  return [...out, d];
};
/**
 * Independent check of an AI transcription: every decisive value must literally appear in the PDF's text layer.
 * Returns the values that could not be found.
 */
export function unsupportedValues(x: Extraction, text: string): string[] {
  const flat = text.replace(/\s+/g, ''), plain = flat.replace(/[,']/g, ''), numbers = new Set(text.match(/\d+/g) ?? []);
  const amounts = new Set(text.replace(/(?<=\d)\s*[,'’]\s*(?=\d{3}(?!\d))/g, '').match(/\d+/g) ?? []);
  const missing: string[] = [];
  const need = (label: string, ok: boolean) => { if (!ok) missing.push(label); };
  const hasDate = (d: string) => dateForms(d).some((f) => new RegExp(`(?<!\\d)${f.replace(/[./-]/g, '\\$&')}(?!\\d)`).test(text.replace(/\s*([./-])\s*/g, '$1')));
  for (const p of x.policies) {
    if (p.start) need(p.start, hasDate(p.start));
    if (p.end) need(p.end, hasDate(p.end));
    if (p.limit) need(String(p.limit), amounts.has(String(p.limit)));
    for (const c of p.codes) need(c, numbers.has(c));
    if (p.policyNumber) need(p.policyNumber, flat.includes(p.policyNumber.replace(/\s+/g, '')) || plain.replace(/\D/g, '').includes(p.policyNumber.replace(/\D/g, '') || '\0'));
  }
  if (x.validUntil) need(x.validUntil, hasDate(x.validUntil));
  return [...new Set(missing)];
}

/** Two independent readings of a scan must agree on everything that affects the verdict. */
export function disagreements(a: Extraction, b: Extraction): string[] {
  const out: string[] = [];
  if (a.documentKind !== b.documentKind) out.push('סוג המסמך');
  if (a.validUntil !== b.validUntil) out.push('תאריך התוקף');
  if ((a.requesterName ?? '') !== (b.requesterName ?? '') && (a.requesterTaxId ?? '') !== (b.requesterTaxId ?? '')) out.push('מבקש האישור');
  const norm = (x: Extraction) => x.policies.map((p) => JSON.stringify([p.type, p.start, p.end, p.limit, [...p.codes].sort()])).sort().join('|');
  if (norm(a) !== norm(b)) out.push('פרטי הפוליסות');
  return out;
}

export function sniff(b: Buffer): string | null {
  if (b.subarray(0, 1024).includes('%PDF-')) return 'application/pdf';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  return null;
}
