import { View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import type { Units } from '@/engine/types';
import { platesPerSide } from '@/engine/util';
import { Txt } from './kit';
import { C, S } from './theme';

/** Plates scale with their real diameter so the picture matches what's on the bar. */
const HEIGHT: Record<number, number> = { 45: 56, 35: 48, 25: 56, 20: 52, 15: 45, 10: 37, 5: 28, 2.5: 22, 1.25: 17 };
const SHADE: Record<number, string> = { 45: '#FF7A33', 25: '#FF7A33', 35: '#C9602A', 20: '#D96A2E', 15: '#A9562C', 10: '#8D8C93', 5: '#6C6B72', 2.5: '#55545A', 1.25: '#47464C' };
const plateText = (plates: number[]) => { const m = new Map<number, number>(); plates.forEach((p) => m.set(p, (m.get(p) ?? 0) + 1)); return [...m].map(([p, n]) => (n > 1 ? `${n}×${p}` : `${p}`)).join(' + '); };

export function Barbell({ kg, units, label = true }: { kg: number; units: Units; label?: boolean }) {
  const { bar, plates, leftover } = platesPerSide(kg, units);
  if (leftover >= 5 && !plates.length) return null;
  const W = 320, mid = 32, sleeve = 86;
  const draw = (side: 1 | -1) => {
    let x = 0;
    return plates.slice(0, 9).map((p, i) => {
      const w = p >= 15 ? 10 : 7, h = HEIGHT[p] ?? 24;
      const px = side === 1 ? W - sleeve + x : sleeve - x - w;
      x += w + 2;
      return <Rect key={`${side}${i}`} x={px} y={mid - h / 2} width={w} height={h} rx={2.5} fill={SHADE[p] ?? C.dim} />;
    });
  };
  const text = plates.length ? `${plateText(plates)} ${units} each side, ${bar} ${units} bar` : `Just the ${bar} ${units} bar`;
  return (
    <View accessible accessibilityLabel={text} style={{ gap: S.xs }}>
      <Svg width="100%" height={64} viewBox={`0 0 ${W} 64`} preserveAspectRatio="xMidYMid meet">
        <Rect x={sleeve} y={mid - 2} width={W - 2 * sleeve} height={4} fill="#77767D" />
        <Rect x={10} y={mid - 4} width={sleeve - 8} height={8} rx={2} fill="#4A494F" />
        <Rect x={W - sleeve - 2} y={mid - 4} width={sleeve - 8} height={8} rx={2} fill="#4A494F" />
        <Rect x={sleeve} y={mid - 8} width={4} height={16} rx={1} fill="#8D8C93" /><Rect x={W - sleeve - 4} y={mid - 8} width={4} height={16} rx={1} fill="#8D8C93" />
        {draw(1)}{draw(-1)}
      </Svg>
      {label ? <Txt v="small" center>{text}{leftover ? ` (${leftover} ${units} short)` : ''}</Txt> : null}
    </View>
  );
}

/** The loaded end of a bar, seen side-on and cropped. Brand artwork. */
export function PlateArt() {
  const P: [number, number, number, string][] = [[232, 34, 300, '#FF7A33'], [194, 34, 300, '#E5692A'], [160, 30, 216, '#8D8C93'], [134, 22, 150, '#6C6B72'], [116, 14, 100, '#55545A']];
  return <Svg width="100%" height="100%" viewBox="0 0 340 320" preserveAspectRatio="xMaxYMid meet" accessibilityLabel="A loaded barbell">
    <Rect x={24} y={148} width={210} height={24} rx={5} fill="#3A393F" /><Rect x={270} y={136} width={16} height={48} rx={4} fill="#A9A8AE" /><Rect x={284} y={152} width={80} height={16} fill="#77767D" />
    {P.map(([x, w, h, f]) => <Rect key={x} x={x} y={160 - h / 2} width={w} height={h} rx={7} fill={f} />)}
  </Svg>;
}
