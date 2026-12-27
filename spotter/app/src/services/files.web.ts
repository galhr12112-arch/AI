import { PREVIEW } from '@/config';
export function pickCsv(kind: 'csv' | 'backup' = 'csv'): Promise<string | null> {
  return new Promise((resolve) => { const i = document.createElement('input'); i.type = 'file'; i.accept = kind === 'csv' ? '.csv,text/csv' : '.json,application/json'; i.onchange = async () => resolve(i.files?.[0] ? await i.files[0].text() : null); i.oncancel = () => resolve(null); i.click(); });
}
export async function shareText(name: string, text: string, mimeType: string) {
  if (PREVIEW) return navigator.clipboard.writeText(text); // the preview's frame blocks downloads
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: mimeType })); a.download = name; a.click(); URL.revokeObjectURL(a.href);
}
