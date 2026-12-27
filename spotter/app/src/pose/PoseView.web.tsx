import { useEffect, useRef } from 'react';
import type { PoseMessage } from './PoseView';
import { poseUrl } from './support';
export function PoseView({ onMessage }: { onMessage: (m: PoseMessage) => void }) {
  const cb = useRef(onMessage); cb.current = onMessage;
  useEffect(() => { const f = (e: MessageEvent) => { if (e.origin !== location.origin) return; try { const m = JSON.parse(e.data); if (m?.spotterPose === 1) cb.current(m); } catch { /* not ours */ } }; addEventListener('message', f); return () => removeEventListener('message', f); }, []);
  return <iframe src={poseUrl} allow="camera" title="Camera" style={{ border: 0, width: '100%', height: '100%', background: '#0A0A0B' }} />;
}
