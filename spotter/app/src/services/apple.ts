import * as Apple from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';
import { supabase } from './supabase';
export const appleAvailable = async () => Platform.OS === 'ios' && (await Apple.isAvailableAsync());
/** A fresh one-time code the server uses to end Apple's link when an account is deleted. Null if the person closes the sheet. */
export async function appleDeletionCode(): Promise<string | null> {
  try { return (await Apple.signInAsync({ requestedScopes: [] })).authorizationCode; } catch (e: any) { if (e?.code === 'ERR_REQUEST_CANCELED') return null; throw e; }
}
/** Returns false when the person closes the sheet. */
export async function signInWithApple(): Promise<boolean> {
  const nonce = Crypto.randomUUID();
  try {
    const c = await Apple.signInAsync({ requestedScopes: [Apple.AppleAuthenticationScope.EMAIL], nonce: await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce) });
    if (!c.identityToken) throw new Error('No identity token');
    const { error } = await supabase!.auth.signInWithIdToken({ provider: 'apple', token: c.identityToken, nonce });
    if (error) throw error;
    return true;
  } catch (e: any) { if (e?.code === 'ERR_REQUEST_CANCELED') return false; throw e; }
}
