import { useMemo, useState } from 'react';
import { View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { Row, tap, Txt } from './kit';
import { C, S } from './theme';

const useWidth = () => { const [w, setW] = useState(0); return [w, (e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)] as const; };
/** Drag or tap to inspect. The readout sits above the plot so a thumb never covers it. */
const useScrub = (n: number, x0: number, dx: number) => {
  const [i, setI] = useState<number | null>(null);
  const at = (e: GestureResponderEvent) => { const k = Math.max(0, Math.min(n - 1, Math.round((e.nativeEvent.locationX - x0) / dx))); setI((p) => { if (p !== k) tap(); return k; }); };
  return [i !== null && i < n ? i : null, { onStartShouldSetResponder: () => true, onMoveShouldSetResponder: () => true, onResponderTerminationRequest: () => true, onResponderGrant: at, onResponderMove: at }] as const;
};
const shortDate = (k: string) => { const [, m, d] = k.split('-').map(Number); return `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m! - 1]}`; };

export function LineChart({ points, format, height = 150, title }: { points: { date: string; value: number }[]; format: (v: number) => string; height?: number; title: string }) {
  const [w, onLayout] = useWidth();
  const pad = 8;
  const { xy, lo, hi } = useMemo(() => {
    const v = points.map((p) => p.value);
    const mn = Math.min(...v), mx = Math.max(...v), room = Math.max((mx - mn) * 0.2, mx * 0.02, 1);
    const lo = mn - room, hi = mx + room;
    // Evenly spaced by session: long breaks shouldn't squash the sessions people care about.
    return { lo, hi, xy: points.map((p, i) => [pad + (points.length === 1 ? (w - 2 * pad) / 2 : (i * (w - 2 * pad)) / (points.length - 1)), 6 + (1 - (p.value - lo) / (hi - lo)) * (height - 12)] as const) };
  }, [points, w, height]);
  const [sel, handlers] = useScrub(points.length, pad, points.length > 1 ? (w - 2 * pad) / (points.length - 1) : 1);
  const cur = sel ?? points.length - 1;
  if (!points.length) return null;
  const d = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  return (
    <View style={{ gap: S.s }}>
      <Row between><Txt v="number">{format(points[cur]!.value)}</Txt><Txt v="small">{sel === null ? `Latest, ${shortDate(points[cur]!.date)}` : shortDate(points[cur]!.date)}</Txt></Row>
      <View onLayout={onLayout} {...handlers} style={{ height }} accessible accessibilityRole="image" accessibilityLabel={`${title}. From ${format(points[0]!.value)} on ${shortDate(points[0]!.date)} to ${format(points[points.length - 1]!.value)} on ${shortDate(points[points.length - 1]!.date)}.`}>
        {w > 0 ? (
          <Svg width={w} height={height} pointerEvents="none">
            {[0.25, 0.5, 0.75].map((t) => <Line key={t} x1={0} x2={w} y1={height * t} y2={height * t} stroke={C.line} strokeWidth={1} />)}
            {sel !== null ? <Line x1={xy[cur]![0]} x2={xy[cur]![0]} y1={0} y2={height} stroke={C.lineStrong} strokeWidth={1} /> : null}
            <Path d={d} stroke={C.accent} strokeWidth={2.5} fill="none" strokeLinejoin="round" strokeLinecap="round" />
            {points.length <= 12 ? xy.map(([x, y], i) => <Circle key={i} cx={x} cy={y} r={2.5} fill={C.accent} />) : null}
            <Circle cx={xy[cur]![0]} cy={xy[cur]![1]} r={6} fill={C.accent} stroke={C.bg} strokeWidth={2.5} />
          </Svg>
        ) : null}
      </View>
      <Row between><Txt v="caption">{shortDate(points[0]!.date)}</Txt>{points.length > 1 ? <Txt v="caption">{shortDate(points[points.length - 1]!.date)}</Txt> : null}</Row>
    </View>
  );
}

export function BarChart({ bars, format, height = 120, target, title }: { bars: { label: string; value: number; now?: boolean }[]; format: (v: number) => string; height?: number; target?: number; title: string }) {
  const [w, onLayout] = useWidth();
  const n = bars.length, step = w / n, bw = Math.min(26, step - 8);
  const [sel, handlers] = useScrub(n, step / 2, step);
  const cur = sel ?? n - 1;
  const max = Math.max(target ?? 0, ...bars.map((b) => b.value), 1) * 1.08;
  const y = (v: number) => height - (v / max) * height;
  return (
    <View style={{ gap: S.s }}>
      <Row between><Txt v="number">{format(bars[cur]!.value)}</Txt><Txt v="small">{bars[cur]!.now ? 'This week so far' : `Week of ${bars[cur]!.label}`}</Txt></Row>
      <View onLayout={onLayout} {...handlers} style={{ height }} accessible accessibilityRole="image" accessibilityLabel={`${title}. ${bars.map((b) => `${b.label}: ${format(b.value)}`).join(', ')}`}>
        {w > 0 ? (
          <Svg width={w} height={height} pointerEvents="none">
            {bars.map((b, i) => { const h = Math.max(b.value > 0 ? 4 : 2, height - y(b.value)); return <Rect key={i} x={i * step + (step - bw) / 2} y={height - h} width={bw} height={h + 4} rx={4} fill={b.value === 0 ? C.line : i === cur ? C.accent : '#5A4337'} />; })}
            {target ? <Line x1={0} x2={w} y1={y(target)} y2={y(target)} stroke={C.dim} strokeWidth={1} strokeDasharray="3 4" /> : null}
            <Line x1={0} x2={w} y1={height - 0.5} y2={height - 0.5} stroke={C.line} strokeWidth={1} />
          </Svg>
        ) : null}
      </View>
      <Row gap={0}>{bars.map((b, i) => <View key={i} style={{ flex: 1, alignItems: 'center' }}>{i % 2 === n % 2 || n <= 5 ? null : <Txt v="caption" numberOfLines={1}>{b.now ? 'Now' : b.label}</Txt>}</View>)}</Row>
    </View>
  );
}
export function Spark({ values, width = 72, height = 28, color = C.accent }: { values: number[]; width?: number; height?: number; color?: string }) {
  if (values.length < 2) return <View style={{ width }} />;
  const mn = Math.min(...values), mx = Math.max(...values), r = mx - mn || 1;
  const p = values.map((v, i) => [3 + (i * (width - 6)) / (values.length - 1), 4 + (1 - (v - mn) / r) * (height - 8)] as const);
  return <Svg width={width} height={height} accessible={false}><Path d={p.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ')} stroke={color} strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round" /><Circle cx={p[p.length - 1]![0]} cy={p[p.length - 1]![1]} r={2.8} fill={color} /></Svg>;
}
/** Where this week's sets sit against a broad guide range. */
export function RangeBar({ value, range, max }: { value: number; range: [number, number]; max: number }) {
  const pct = (v: number) => `${Math.min(100, (v / max) * 100)}%` as const;
  return (
    <View style={{ height: 10, justifyContent: 'center' }}>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: C.raised }} />
      <View style={{ position: 'absolute', left: pct(range[0]), width: `${((Math.min(range[1], max) - range[0]) / max) * 100}%`, height: 10, borderRadius: 3, backgroundColor: C.lineStrong }} />
      <View style={{ position: 'absolute', width: pct(value), height: 6, borderRadius: 3, backgroundColor: C.accent }} />
    </View>
  );
}
