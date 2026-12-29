import { logError, one, q } from "./db.ts";
import { tailorFixes } from "./ai.ts";
import { ScanError, scanSite } from "./scan/scanner.ts";
import { score } from "./scan/types.ts";
import { onScanDone } from "./leads.ts";

let busy = false;
/** Runs waiting scans one at a time (a browser needs most of a small server's memory). Paid work goes first. */
export async function runQueue(): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    await q("UPDATE scans SET status = CASE WHEN attempts >= 2 THEN 'failed' ELSE 'queued' END, error = 'הבדיקה נקטעה. נסו שוב.' WHERE status = 'running' AND started_at < now() - interval '12 minutes'");
    for (;;) {
      const s = await one(`UPDATE scans SET status = 'running', started_at = now(), attempts = attempts + 1, error = NULL WHERE id = (SELECT id FROM scans WHERE status = 'queued' ORDER BY project_id IS NULL, created_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`);
      if (!s) break;
      try {
        const { result, shot } = await scanSite(s.url, s.max_pages, async (t) => { await q("UPDATE scans SET progress = $2 WHERE id = $1", [s.id, t]); });
        if (s.project_id) {
          const fixes = await tailorFixes(result.issues.filter((i) => i.nodes[0]?.html).slice(0, 6).map((i) => ({ rule: i.rule, title: i.title, html: i.nodes[0].html, why: i.nodes[0].why })));
          for (const i of result.issues) { const f = fixes.get(i.rule); if (f) i.aiFix = f; }
        }
        await q("UPDATE scans SET status = 'done', result = $2, score = $3, finished_at = now() WHERE id = $1", [s.id, JSON.stringify(result), score(result.issues)]);
        if (shot) await q("INSERT INTO shots VALUES ($1, $2) ON CONFLICT (scan_id) DO UPDATE SET jpeg_b64 = excluded.jpeg_b64", [s.id, shot]);
        await onScanDone(s.id);
      } catch (e) {
        const known = e instanceof ScanError;
        if (!known) await logError("scan", e);
        await q("UPDATE scans SET status = 'failed', error = $2, finished_at = now() WHERE id = $1", [s.id, known ? (e as Error).message : "הבדיקה נכשלה בגלל תקלה אצלנו. נסו שוב בעוד כמה דקות."]);
        // A failed re-scan does not count.
        if (s.project_id) await q("UPDATE projects SET rescans_left = rescans_left + 1 WHERE id = $1 AND EXISTS (SELECT 1 FROM scans WHERE project_id = $1 AND status = 'done')", [s.project_id]);
      }
    }
  } finally { busy = false; }
}
