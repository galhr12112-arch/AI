import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
export async function pickCsv(kind: 'csv' | 'backup' = 'csv'): Promise<string | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: kind === 'backup' ? 'application/json' : ['text/csv', 'text/comma-separated-values', 'text/plain', 'application/vnd.ms-excel'], copyToCacheDirectory: true });
  if (r.canceled) return null;
  const a = r.assets[0]!;
  if ((a.size ?? 0) > 25_000_000) throw new Error('That file is over 25 MB. Exports from Strong and Hevy are much smaller, so check it’s the right one.');
  return new File(a.uri).text();
}
export async function shareText(name: string, text: string, mimeType: string) {
  const f = new File(Paths.cache, name);
  await f.write(text);
  await Sharing.shareAsync(f.uri, { mimeType });
}
