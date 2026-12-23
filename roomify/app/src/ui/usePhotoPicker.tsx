import { router } from "expo-router";
import { useState } from "react";
import { Platform } from "react-native";
import { errorText } from "../lib/api";
import { pickPhoto } from "../lib/photo";
import { Button, Sheet, T, useToast } from "./kit";

/** Opens the photo library or camera, then the create screen. */
export function usePhotoPicker() {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), toast = useToast();
  const go = async (from: "camera" | "library") => {
    setBusy(true);
    try { const p = await pickPhoto(from); if (p) { setOpen(false); router.push("/create"); } } catch (e) { setOpen(false); toast(errorText(e)); } finally { setBusy(false); }
  };
  // Browsers offer the camera inside their own file chooser, so the extra step is only for phones.
  const start = () => (Platform.OS === "web" ? void go("library") : setOpen(true));
  const sheet = (
    <Sheet open={open} onClose={() => setOpen(false)} title="Add your room">
      <T soft>Stand in a corner or doorway and get as much of the room in as you can. Daylight works best.</T>
      <Button label="Take a photo" icon="camera" onPress={() => void go("camera")} disabled={busy} />
      <Button label="Choose from library" icon="photo" kind="quiet" onPress={() => void go("library")} disabled={busy} />
    </Sheet>
  );
  return { start, sheet, busy };
}
