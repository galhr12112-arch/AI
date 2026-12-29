export type Impact = "critical" | "serious" | "moderate" | "minor";
export interface IssueNode { page: number; html: string; target: string; why: string; suggest?: string }
export interface Issue { rule: string; title: string; impact: Impact; base: boolean; count: number; places: number; pages: number[]; nodes: IssueNode[]; aiFix?: string }
export interface PageResult { url: string; title: string; error?: string }
export interface Note { kind: "tracker" | "privacy" | "overlay"; text: string }
export interface ScanResult { pages: PageResult[]; issues: Issue[]; notes: Note[]; manual: number; passed: number }
export const IMPACT_HE: Record<Impact, string> = { critical: "חוסם", serious: "חמור", moderate: "בינוני", minor: "קל" };
const WEIGHT: Record<Impact, number> = { critical: 12, serious: 7, moderate: 3, minor: 1 };
/** 100 minus a weight per kind of fault; more places raise the weight up to double. */
export function score(issues: Issue[]): number {
  const lost = issues.reduce((s, i) => s + WEIGHT[i.impact] * Math.min(2, 1 + Math.log2(i.places) / 4), 0);
  return Math.max(0, Math.round(100 - lost));
}
const ORDER: Impact[] = ["critical", "serious", "moderate", "minor"];
export const bySeverity = (a: Issue, b: Issue) => ORDER.indexOf(a.impact) - ORDER.indexOf(b.impact) || b.places - a.places;
