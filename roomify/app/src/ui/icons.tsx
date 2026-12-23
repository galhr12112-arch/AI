import Svg, { Circle, Path, Rect } from "react-native-svg";
import { C } from "../lib/theme";

const P = {
  camera: "M4 8.5h3l1.6-2.5h6.8L17 8.5h3a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9.5a1 1 0 0 1 1-1Z",
  back: "M15 5l-7 7 7 7", next: "M9 5l7 7-7 7", close: "M6 6l12 12M18 6L6 18", check: "M5 12.5l4.5 4.5L19 7.5", plus: "M12 5v14M5 12h14",
  cube: "M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3ZM12 12l8-4.5M12 12v9M12 12L4 7.5",
  share: "M12 15V4M8 7.5L12 3.5l4 4M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7",
  chat: "M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-7l-5 4v-4H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z",
  send: "M12 19V5M6 11l6-6 6 6", trash: "M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7", edit: "M4 20l1-4L16 5l3 3L8 19l-4 1Z",
  home: "M4 11l8-7 8 7v8.5a.5.5 0 0 1-.5.5H15v-6H9v6H4.5a.5.5 0 0 1-.5-.5V11Z",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z", user: "M4.5 20c.8-4 3.700-6 7.500-6s6.700 2 7.500 6",
  link: "M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 0 0 11 18.700l1-1",
  video: "M4 6.500h11v11H4zM15 10.500l5-3v9l-5-3", walk: "M12 8v5l-3 7M12 13l3.500 7M8 12l4-4 4 3", compare: "M12 3v18M4 7h5v10H4zM15 7h5v10h-5z", moon: "M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10Z", more: "", sun: "M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600L7 7M17 17l1.400 1.400M18.400 5.600L17 7M7 17l-1.400 1.400",
  undo: "M9 6L4.500 10.500L9 15M5 10.500h9a5 5 0 0 1 0 10h-3", redo: "M15 6l4.500 4.500L15 15M19 10.500h-9a5 5 0 0 0 0 10h3",
  turn: "M20 11.500a8 8 0 1 0-2.300 6M20.500 6v5.500H15", copy: "M9 9h11v11H9zM15 9V4H4v11h5", full: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5", small: "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5",
  drop: "M12 3.500c3.500 4.300 6 7.200 6 10.500a6 6 0 0 1-12 0c0-3.300 2.500-6.200 6-10.500Z", bigger: "M5 12h14M12 5v14", smaller: "M5 12h14", floorplan: "M4 4h16v16H4zM4 12h7M15 4v7h5M11 20v-4",
  lock: "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3",
};
export type IconName = keyof typeof P | "photo";
export function Icon({ name, size = 22, color = C.ink, width = 1.8 }: { name: IconName; size?: number; color?: string; width?: number }) {
  const s = { stroke: color, strokeWidth: width, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, fill: "none" };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      {name === "photo" ? <><Rect x={3.500} y={4.500} width={17} height={15} rx={1.500} {...s} /><Circle cx={9} cy={10} r={1.600} {...s} /><Path d="M4 17.500l5-4 3.500 2.500 3.500-4 4.500 5" {...s} /></> : <Path d={P[name]} {...s} />}
      {name === "camera" && <Circle cx={12} cy={14} r={3.300} {...s} />}
      {name === "user" && <Circle cx={12} cy={8} r={3.600} {...s} />}
      {name === "sun" && <Circle cx={12} cy={12} r={4} {...s} />}
      {name === "walk" && <Circle cx={12} cy={5} r={1.600} {...s} />}
      {name === "more" && [5.500, 12, 18.500].map((x) => <Circle key={x} cx={x} cy={12} r={1.500} fill={color} />)}
    </Svg>
  );
}
