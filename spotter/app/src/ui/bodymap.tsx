import { View } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';
import type { Muscle } from '@/engine/types';
import { C } from './theme';

/** Original artwork. Each path is the left half of the figure; the right half is mirrored. */
const FRONT: [Muscle | null, string][] = [
  ['traps', 'M50 33 L45 34 Q42 38 36 40 L50 42 Z'],
  ['chest', 'M49 43 Q40 41 34 45 Q32 53 35 58 Q42 63 49 59 Z'],
  ['front_delts', 'M35 41 Q29 42 27 48 L27 55 Q31 54 33 46 Z'],
  ['side_delts', 'M29 42 Q22 44 21 52 L22 58 L26 56 L26 48 Z'],
  ['biceps', 'M22 60 L28 57 Q30 65 28 74 L22 76 Q20 68 22 60 Z'],
  ['forearms', 'M21 78 L27.500 76 Q27 88 21 100 L16.500 99 Q17 87 21 78 Z'],
  ['obliques', 'M35 61 L40 64 L41 86 L37 89 Q35 78 35 61 Z'],
  ['abs', 'M49 62 L42 64 L43 88 Q45 95 49 97 Z'],
  ['adductors', 'M49 100 L42 97 Q43 112 48 124 Z'],
  ['quads', 'M40 93 L36 92 Q30 105 32 122 Q33 134 37 140 L45 140 Q48 131 46 122 Q41 110 40 93 Z'],
  ['calves', 'M36 146 L44 146 Q46 158 42 178 L37 178 Q33 160 36 146 Z'],
  [null, 'M16 101 L21 102 Q22 108 19 113 L15 111 Q14 106 16 101 Z'],
  [null, 'M37 180 L42 180 L43 187 L33 187 Q34 183 37 180 Z'],
];
const BACK: [Muscle | null, string][] = [
  ['traps', 'M49 32 L45 34 Q42 38 35 41 L49 60 Z'],
  ['rear_delts', 'M34 42 Q28 43 26 50 L28 55 L36 47 Z'],
  ['side_delts', 'M28 43 Q22 45 21 52 L22 58 L26 56 L25 49 Z'],
  ['upper_back', 'M37 46 L48 62 L48 68 L36 58 L31 55 Z'],
  ['lats', 'M32 58 L48 71 L46 84 Q39 80 35 73 Z'],
  ['triceps', 'M22 60 L28 57 Q30 65 28 74 L22 76 Q20 68 22 60 Z'],
  ['forearms', 'M21 78 L27.500 76 Q27 88 21 100 L16.500 99 Q17 87 21 78 Z'],
  ['lower_back', 'M49 72 L48 84 L42 86 L41 92 L49 95 Z'],
  ['glutes', 'M49 97 L40 93 Q33 97 33 107 Q37 114 45 112 Q49 110 49 104 Z'],
  ['hamstrings', 'M33 112 Q39 116 47 114 Q48 128 45 140 L37 140 Q32 128 33 112 Z'],
  ['calves', 'M36 144 Q41 147 45 144 Q48 158 42 176 L38 176 Q32 158 36 144 Z'],
  [null, 'M16 101 L21 102 Q22 108 19 113 L15 111 Q14 106 16 101 Z'],
  [null, 'M37 179 L42 179 L43 187 L35 187 Z'],
];

const mix = (t: number) => {
  // charcoal → orange, perceptually even enough for five visible steps
  const a = [46, 46, 51], b = [255, 122, 51];
  return `rgb(${a.map((v, i) => Math.round(v + (b[i]! - v) * t)).join(',')})`;
};

/** `level` returns 0–1 per muscle. Always paired with a text list, so colour is never the only signal. */
export function BodyMap({ level, height = 230, label }: { level: (m: Muscle) => number; height?: number; label: string }) {
  const fig = (parts: typeof FRONT, x: number) => {
    const half = parts.map(([m, d], i) => <Path key={i} d={d} fill={m ? mix(Math.max(0, Math.min(1, level(m)))) : '#2E2E33'} />);
    return <G x={x}><Circle cx={50} cy={18} r={10} fill="#2E2E33" /><Path d="M46 28 L54 28 L54.500 33 L45.500 33 Z" fill="#2E2E33" />{half}<G transform="translate(100 0) scale(-1 1)">{half}</G></G>;
  };
  return <View accessible accessibilityRole="image" accessibilityLabel={label}><Svg width="100%" height={height} viewBox="0 4 200 188">{fig(FRONT, 0)}{fig(BACK, 100)}</Svg></View>;
}
export const MapScale = C;
