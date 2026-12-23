import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { Platform } from "react-native";

export interface Picked { uri: string; width: number; height: number; /** Lens angle, as on a full-frame camera. Helps to measure the room. */ focal?: number }
let current: Picked | null = null;
export const draft = { get: () => current, set: (p: Picked | null) => { current = p; } };

/** Returns null when the person backs out. Throws a readable message when the photo can't be used. */
export async function pickPhoto(from: "camera" | "library"): Promise<Picked | null> {
  if (from === "camera") {
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted) throw new Error("Roomify can't use the camera. Allow it in Settings, or choose a photo from your library.");
  }
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 1, exif: true };
  const r = from === "camera" ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  const a = r.assets?.[0];
  if (r.canceled || !a) return null;
  try {
    // Shrink on the device: faster uploads, and HEIC becomes JPEG.
    const ctx = ImageManipulator.manipulate(a.uri);
    const long = Math.max(a.width, a.height);
    if (long > 1600 || !long) ctx.resize(a.width >= a.height ? { width: Math.min(1600, a.width || 1600) } : { height: 1600 });
    const out = await (await ctx.renderAsync()).saveAsync({ compress: 0.88, format: SaveFormat.JPEG });
    if (Math.min(out.width, out.height) < 320) throw new Error("small");
    const mm = Number(a.exif?.FocalLengthIn35mmFilm ?? a.exif?.["{Exif}"]?.FocalLenIn35mmFilm ?? a.exif?.FocalLenIn35mmFilm);
    return (current = { uri: out.uri, width: out.width, height: out.height, ...(mm >= 9 && mm <= 200 ? { focal: mm } : {}) });
  } catch (e) {
    throw new Error((e as Error).message === "small" ? "That photo is too small. Use one at least 320 pixels on its short side." : "We can't open that photo. Use a JPEG, PNG or WebP image.");
  }
}

export async function photoForm(p: Picked, room: string) {
  const f = new FormData();
  if (Platform.OS === "web") f.append("photo", await (await fetch(p.uri)).blob(), "room.jpg");
  else f.append("photo", new File(p.uri) as unknown as Blob, "room.jpg");
  f.append("room", room);
  if (p.focal) f.append("focal", String(p.focal));
  return f;
}
