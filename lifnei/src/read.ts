import { Worker } from "node:worker_threads";
import { aiProvider, readQuote, type FilePart } from "./ai.ts";
import { logError, q } from "./db.ts";
import { cleanQuote, parseText, type Quote } from "./quote.ts";

/** The type is decided by the bytes, never by the name or by what the browser claims. */
export function sniff(b: Buffer): string | null {
  if (b.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}
/** A strange PDF can hang or eat memory, so it is opened in a thread that can be stopped. */
export const pdfText = (b: Buffer, ms = 15_000) => new Promise<string>((ok, no) => {
  const w = new Worker(new URL("./pdf-worker.mjs", import.meta.url), { workerData: b, execArgv: [], resourceLimits: { maxOldGenerationSizeMb: 160 } });
  const end = (f: () => void) => { clearTimeout(t); void w.terminate(); f(); };
  const t = setTimeout(() => end(() => no(new Error("the PDF took too long"))), ms);
  w.once("message", (m) => end(() => ok(String(m)))); w.once("error", (e: any) => end(() => no(new Error(String(e?.message ?? "unreadable PDF"))))); w.once("exit", () => end(() => no(new Error("the PDF could not be read"))));
});

const usable = (x: Quote | null): x is Quote => Boolean(x && (x.lines.length || x.total));
/** Reads the files in the background. They live only in memory: nothing but the extracted rows is saved. */
export async function readFiles(quoteId: string, files: { mime: string; data: Buffer }[]): Promise<void> {
  const fail = (why: string) => q("UPDATE quotes SET status = 'failed', error = $2 WHERE id = $1 AND status = 'reading'", [quoteId, why]);
  try {
    let found: Quote | null = null;
    if (aiProvider()) found = await readQuote(files.map((f): FilePart => ({ mime: f.mime, b64: f.data.toString("base64") })));
    const pdf = files.filter((f) => f.mime === "application/pdf");
    if (!usable(found) && pdf.length) found = parseText((await Promise.all(pdf.map((f) => pdfText(f.data)))).join("\n"));
    if (!usable(found)) return void (await fail(aiProvider() ? "לא הצלחנו לקרוא את הקובץ. נסו צילום ישר ומואר, או הדביקו את הטקסט." : "הקובץ הוא תמונה סרוקה בלי טקסט. הדביקו את הטקסט של ההצעה."));
    await q("UPDATE quotes SET status = 'review', data = $2 WHERE id = $1 AND status = 'reading'", [quoteId, JSON.stringify(cleanQuote(found))]);
  } catch (e) { await logError("read", e); await fail("לא הצלחנו לקרוא את הקובץ. הדביקו את הטקסט של ההצעה."); }
}
