import Constants from "expo-constants";
import { Platform } from "react-native";
import type { RoomDesign } from "../../../shared/design";
import type { RoomSpec, RoomTypeId, StyleId, Tier } from "../../../shared/catalog";

// Web is served by the API itself. Phones use EXPO_PUBLIC_API_URL, or in development the computer running Expo.
const host = Constants.expoConfig?.hostUri?.split(":")[0];
export const API_BASE = (process.env.EXPO_PUBLIC_API_URL || (Platform.OS === "web" ? (__DEV__ ? "http://localhost:8790" : "") : host ? `http://${host}:8790` : "")).replace(/\/+$/, "");
export const media = (path: string) => (/^(https?:|data:|blob:|file:)/.test(path) ? path : `${API_BASE || (Platform.OS === "web" ? window.location.origin : "")}${path}`);

export class ApiError extends Error { constructor(message: string, public code: string, public status: number) { super(message); } }

export interface User { id: string; email: string | null; guest: boolean; plan: Tier; consented: boolean; usage: { designsUsed: number; designsLimit: number; messagesUsed: number; messagesLimit: number } }
export interface PlanInfo { id: Tier; name: string; price: string | null; dailyDesigns: number; projects: number; highQuality: boolean; watermark: boolean; perks: string[] }
export interface AppConfig { redesign: { available: boolean; community: boolean }; assistant: { available: boolean }; depth: { available: boolean }; rebuild: { available: boolean }; notices: string[]; billing: { enabled: boolean }; plans: PlanInfo[] }
export interface Version { id: string; parentId: string | null; style: StyleId; instructions: string; quality: string; status: "queued" | "working" | "done" | "failed" | "deleted"; error: string | null; eta: number | null; image: string | null; thumb: string | null; depth: string | null; share: string | null; createdAt: string }
export interface Proposal { style: StyleId; instructions: string; scene: Record<string, unknown> | null }
export interface Message { id: string; role: "user" | "assistant"; body: string; proposal: Proposal | null }
export interface RoomOption { name: string; design: RoomDesign }
export interface ProjectBase { id: string; name: string; room: RoomTypeId; status: "preparing" | "ready"; image: string; thumb: string; depth: string | null; width: number; height: number; scene: RoomSpec; cover: string | null; saved: boolean; updatedAt: string; analysis: { rebuilt?: boolean; found?: number; palette: string[]; ai: { is_room: boolean; summary: string; ideas: string[] } | null } | null }
export interface Project extends ProjectBase { design: RoomDesign | null; built: RoomDesign | null; options: RoomOption[]; versions: Version[]; messages: Message[] }
export interface ProjectCard extends ProjectBase { latest: string | null; versionCount: number; busy: boolean }

let token: string | null = null;
let onSignedOut = () => {};
export const setToken = (t: string | null) => { token = t; };
export const setSignedOutHandler = (f: () => void) => { onSignedOut = f; };

export async function api<T>(path: string, o: { method?: string; json?: unknown; form?: FormData; timeout?: number } = {}): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), o.timeout ?? 30_000);
  let r: Response;
  let data: { error?: string; code?: string } & T;
  try {
    r = await fetch(`${API_BASE}/api${path}`, {
      method: o.method ?? (o.json !== undefined || o.form ? "POST" : "GET"),
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(o.json !== undefined ? { "content-type": "application/json" } : {}) },
      body: o.form ?? (o.json !== undefined ? JSON.stringify(o.json) : undefined),
      signal: ctl.signal,
    });
    data = await r.json();
  } catch {
    throw new ApiError(ctl.signal.aborted ? "This is taking longer than it should. Check your connection and try again." : "We can't reach Roomify. Check your connection and try again.", "network", 0);
  } finally { clearTimeout(timer); }
  if (!r.ok) {
    if (r.status === 401 && data.code === "signed_out") onSignedOut();
    throw new ApiError(data.error ?? "Something went wrong. Try again.", data.code ?? "error", r.status);
  }
  return data;
}
export const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");
