import { useEffect, useState } from 'react';
import { Camera } from 'expo-camera';
import { View } from 'react-native';
import { WebView } from 'react-native-webview';
import { poseUrl } from './support';
export type PoseMessage = { type: 'status'; status: 'loading' | 'camera' | 'ready' } | { type: 'pose'; t: number; lm: Record<number, { x: number; y: number; visibility: number }> | null } | { type: 'error'; error: string; detail?: string };
export const parsePose = (s: unknown): PoseMessage | null => { try { const m = JSON.parse(String(s)); return m?.spotterPose === 1 ? m : null; } catch { return null; } };
export function PoseView({ onMessage }: { onMessage: (m: PoseMessage) => void }) {
  const [ok, setOk] = useState(false);
  useEffect(() => { void Camera.requestCameraPermissionsAsync().then((r) => (r.granted ? setOk(true) : onMessage({ type: 'error', error: 'denied' }))); }, []);
  if (!ok) return <View style={{ flex: 1 }} />;
  const origin = new URL(poseUrl).origin;
  return <WebView source={{ uri: poseUrl }} style={{ flex: 1, backgroundColor: '#0A0A0B' }} originWhitelist={[origin]} onShouldStartLoadWithRequest={(r) => r.url.startsWith(origin)} allowsInlineMediaPlayback mediaPlaybackRequiresUserAction={false} mediaCapturePermissionGrantType="grantIfSameHostElsePrompt" scrollEnabled={false}
    onError={() => onMessage({ type: 'error', error: 'offline' })} onHttpError={() => onMessage({ type: 'error', error: 'offline' })} onMessage={(e) => { const m = parsePose(e.nativeEvent.data); if (m) onMessage(m); }} />;
}
