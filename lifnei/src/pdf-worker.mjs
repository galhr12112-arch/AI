import { parentPort, workerData } from "node:worker_threads";
import { getDocumentProxy } from "unpdf";
const pdf = await getDocumentProxy(new Uint8Array(workerData), { isEvalSupported: false });
if (pdf.numPages > 15) throw new Error("too many pages");
const pages = [];
for (let n = 1; n <= pdf.numPages; n++) {
  const items = (await (await pdf.getPage(n)).getTextContent()).items.filter((i) => i.str?.trim());
  // Put pieces that share a height on one row, right to left.
  const rows = [];
  for (const i of items) { const y = i.transform[5], r = rows.find((x) => Math.abs(x.y - y) < 3.5); r ? r.items.push(i) : rows.push({ y, items: [i] }); }
  rows.sort((a, b) => b.y - a.y);
  pages.push(rows.map((r) => r.items.sort((a, b) => b.transform[4] - a.transform[4]).map((i) => i.str).join(" ")).join("\n"));
}
parentPort.postMessage(pages.join("\n"));
