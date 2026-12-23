import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

/** The session token lives in the Keychain/Keystore on phones. Small preferences live in ordinary storage. */
export const tokenStore =
  Platform.OS === "web"
    ? { get: () => AsyncStorage.getItem("roomify.token"), set: (v: string) => AsyncStorage.setItem("roomify.token", v), clear: () => AsyncStorage.removeItem("roomify.token") }
    : { get: () => SecureStore.getItemAsync("roomify.token"), set: (v: string) => SecureStore.setItemAsync("roomify.token", v), clear: () => SecureStore.deleteItemAsync("roomify.token") };
export const prefs = {
  get: (k: string) => AsyncStorage.getItem(`roomify.${k}`).catch(() => null),
  set: (k: string, v: string) => AsyncStorage.setItem(`roomify.${k}`, v).catch(() => {}),
  clear: (k: string) => AsyncStorage.removeItem(`roomify.${k}`).catch(() => {}),
};
