/**
 * PROMPTSMITH icon set — one coherent stroke style, 24px grid, 1.5 stroke,
 * round caps and joins. Inline SVG only: no icon fonts, no emoji.
 */
import type { CSSProperties } from 'react';

const dot = (x: number, y: number) => `M${x} ${y}h.01`;
const circle = (cx: number, cy: number, r: number) =>
  `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`;

const ICONS = {
  mark: ['M3 17.5h13.5l3.5-3.5H7z', 'M8.5 14l2-7h9.5l-2 7', 'M5.5 20.5h13'],
  studio: ['M4 20l1.2-4.3L16.7 4.2a2 2 0 0 1 2.9 0l.2.2a2 2 0 0 1 0 2.9L8.3 18.8z', 'M14.5 6.5l3 3', 'M4 20h6'],
  techniques: ['M12 3l9 4.8-9 4.8-9-4.8z', 'M3 12.4l9 4.8 9-4.8', 'M3 16.9L12 21.7l9-4.8'],
  assist: ['M4 7h8', 'M16 7h4', 'M4 12h2', 'M10 12h10', 'M4 17h10', 'M18 17h2', circle(14, 7, 1.75), circle(8, 12, 1.75), circle(16, 17, 1.75)],
  bench: ['M9 3h6', 'M10 3v6.2L4.8 18.4A2 2 0 0 0 6.6 21h10.8a2 2 0 0 0 1.8-2.6L14 9.2V3', 'M7.2 15h9.6'],
  chains: ['M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.3 1.3', 'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.3-1.3'],
  library: ['M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z', 'M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5', 'M8 7.5h8', 'M8 11h5'],
  board: ['M4 4h7v9H4z', 'M13 4h7v5h-7z', 'M13 11h7v9h-7z', 'M4 15h7v5H4z'],
  providers: ['M9 3v5', 'M15 3v5', 'M6 8h12v3a6 6 0 0 1-12 0z', 'M12 17v4'],
  search: [circle(11, 11, 6.5), 'M16 16l4.5 4.5'],
  sun: [circle(12, 12, 4), 'M12 2.5v2', 'M12 19.5v2', 'M2.5 12h2', 'M19.5 12h2', 'M5.3 5.3l1.4 1.4', 'M17.3 17.3l1.4 1.4', 'M5.3 18.7l1.4-1.4', 'M17.3 6.7l1.4-1.4'],
  moon: ['M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z'],
  plus: ['M12 5v14', 'M5 12h14'],
  minus: ['M5 12h14'],
  trash: ['M4 7h16', 'M9 7V4.5h6V7', 'M6.5 7l1 13h9l1-13', 'M10 11v5.5', 'M14 11v5.5'],
  copy: ['M9 9h11v11H9z', 'M5 15H4.5V4H15v.5'],
  check: ['M4.5 12.5l5 5L19.5 7'],
  x: ['M6 6l12 12', 'M18 6L6 18'],
  chevronDown: ['M6 9.5l6 6 6-6'],
  chevronRight: ['M9.5 6l6 6-6 6'],
  chevronLeft: ['M14.5 6l-6 6 6 6'],
  chevronUp: ['M6 14.5l6-6 6 6'],
  arrowUp: ['M12 19V5', 'M6 11l6-6 6 6'],
  arrowDown: ['M12 5v14', 'M6 13l6 6 6-6'],
  arrowRight: ['M5 12h14', 'M13 6l6 6-6 6'],
  arrowLeft: ['M19 12H5', 'M11 6l-6 6 6 6'],
  arrowUpRight: ['M7 17L17 7', 'M8.5 7H17v8.5'],
  play: ['M7.5 4.8v14.4L19.5 12z'],
  stop: ['M7 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z'],
  bookmark: ['M6.5 3.5h11v17l-5.5-4-5.5 4z'],
  download: ['M12 4v11', 'M7.5 11l4.5 4.5 4.5-4.5', 'M5 20h14'],
  upload: ['M12 16V5', 'M7.5 9L12 4.5 16.5 9', 'M5 20h14'],
  star: ['M12 3.8l2.55 5.2 5.75.8-4.15 4.05 1 5.7L12 17l-5.15 2.55 1-5.7L3.7 9.8l5.75-.8z'],
  refresh: ['M20 12a8 8 0 1 1-2.4-5.7', 'M20 4.5V10h-5.5'],
  grip: [dot(9, 6), dot(15, 6), dot(9, 12), dot(15, 12), dot(9, 18), dot(15, 18)],
  info: [circle(12, 12, 8.5), 'M12 11v5', dot(12, 7.8)],
  alert: ['M12 4l9.5 16.5h-19z', 'M12 10v4.5', dot(12, 17.5)],
  clock: [circle(12, 12, 8.5), 'M12 7.5V12l3 2'],
  history: ['M4 12a8 8 0 1 0 2.5-5.8', 'M4 4.5V10h5.5', 'M12 8v4.5l3 1.8'],
  key: [circle(8, 15, 4), 'M11 12l9-9', 'M17 6l2.5 2.5', 'M14.5 8.5L17 11'],
  lock: ['M6 11h12v9H6z', 'M8.5 11V8a3.5 3.5 0 0 1 7 0v3'],
  external: ['M14 4h6v6', 'M20 4l-9 9', 'M18 14v5.5H4.5V6H10'],
  filter: ['M4 6h16', 'M7 12h10', 'M10 18h4'],
  folder: ['M3.5 6.5h6l2 2.5h9v10.5h-17z'],
  resize: ['M4 9V4h5', 'M20 15v5h-5', 'M4.5 4.5l6 6', 'M19.5 19.5l-6-6'],
  menu: ['M4 7h16', 'M4 12h16', 'M4 17h16'],
  more: [dot(6, 12), dot(12, 12), dot(18, 12)],
  eye: ['M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z', circle(12, 12, 3)],
  eyeOff: ['M4 4l16 16', 'M9.9 6A10.6 10.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17.8 17.8 0 0 1-3.2 4', 'M6.3 7.6A17 17 0 0 0 2.5 12S6 18.5 12 18.5c1.2 0 2.3-.25 3.3-.65', 'M9.9 9.9a3 3 0 0 0 4.2 4.2'],
  bolt: ['M13 3L5 13.5h6L10 21l8-10.5h-6z'],
  target: [circle(12, 12, 8.5), circle(12, 12, 4.5), 'M12 2v3', 'M12 19v3', 'M2 12h3', 'M19 12h3'],
  shield: ['M12 3l7.5 3v5.5c0 4.6-3.1 8.2-7.5 9.5-4.4-1.3-7.5-4.9-7.5-9.5V6z', 'M8.8 12l2.3 2.3 4.2-4.4'],
  send: ['M4 12l16-8-5.5 16-3.2-6.3z', 'M11.3 13.7L20 4'],
  wand: ['M5 19L15.5 8.5', 'M14 7l3 3', 'M18.5 3.5v3', 'M17 5h3', 'M6 5v3', 'M4.5 6.5h3', 'M19 14v2.5', 'M17.75 15.25h2.5'],
  bookmarkCheck: ['M6.5 3.5h11v17l-5.5-4-5.5 4z', 'M9.5 10l2 2 3.5-3.6'],
  globe: [circle(12, 12, 8.5), 'M3.5 12h17', 'M12 3.5c2.6 2.4 3.9 5.2 3.9 8.5s-1.3 6.1-3.9 8.5c-2.6-2.4-3.9-5.2-3.9-8.5S9.4 5.9 12 3.5z'],
  code: ['M8.5 7.5L4 12l4.5 4.5', 'M15.5 7.5L20 12l-4.5 4.5', 'M13.5 5l-3 14'],
  columns: ['M4 4h7v16H4z', 'M13 4h7v16h-7z'],
  file: ['M6 3h8l4 4v14H6z', 'M14 3v4h4'],
  layers: ['M12 3l9 4.8-9 4.8-9-4.8z', 'M3 12.4l9 4.8 9-4.8', 'M3 16.9L12 21.7l9-4.8'],
  sliders: ['M4 7h8', 'M16 7h4', 'M4 12h2', 'M10 12h10', 'M4 17h10', 'M18 17h2', circle(14, 7, 1.75), circle(8, 12, 1.75), circle(16, 17, 1.75)],
  text: ['M5 6h14', 'M12 6v13', 'M8.5 19h7'],
  hash: ['M9 4L7.5 20', 'M16.5 4L15 20', 'M4.5 9h16', 'M3.5 15h16'],
  list: ['M8 6h12', 'M8 12h12', 'M8 18h12', dot(4, 6), dot(4, 12), dot(4, 18)],
} as const;

export type IconName = keyof typeof ICONS;

export interface IconProps {
  name: IconName;
  size?: number;
  className?: string;
  strokeWidth?: number;
  style?: CSSProperties;
  filled?: boolean;
}

export function Icon({ name, size = 18, className, strokeWidth = 1.5, style, filled }: IconProps) {
  const paths = ICONS[name] as readonly string[];
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
      style={style}
    >
      {paths.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}

/** Brand mark: the smith's anvil with a rising spark bar. */
export function BrandMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} className={className} aria-hidden="true" focusable="false">
      <rect x="0.75" y="0.75" width="30.5" height="30.5" rx="5" fill="none" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1.25" />
      <path d="M7.5 20.5h11.5l3-3H11z" fill="var(--accent)" />
      <path d="M12 16h8.2l1.8-6.5h-8.2z" fill="currentColor" />
      <path d="M9 24.5h14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
