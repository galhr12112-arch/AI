import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";

/** Hands a finished image or video to the person: the share sheet where there is one, otherwise a download. */
export async function deliver(dataUrl: string, base: string): Promise<"shared" | "saved" | "cancelled"> {
  const mime = /^data:([^;,]+)/.exec(dataUrl)?.[1] ?? "image/jpeg", ext = mime.includes("mp4") ? "mp4" : mime.includes("webm") ? "webm" : "jpg", name = `${base}.${ext}`;
  if (Platform.OS === "web") {
    const blob = await (await fetch(dataUrl)).blob(), file = new globalThis.File([blob], name, { type: mime });
    if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return "shared"; } catch (e) { if ((e as Error).name === "AbortError") return "cancelled"; } }
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    return "saved";
  }
  const f = new File(Paths.cache, name);
  if (f.exists) f.delete();
  f.create();
  f.write(dataUrl.slice(dataUrl.indexOf(",") + 1), { encoding: "base64" });
  if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing isn't available on this device.");
  await Sharing.shareAsync(f.uri, { mimeType: mime });
  return "shared";
}
