import { DockTarget } from './Dock';
import jiggicons from '../assets/jiggicons.json';
import Svg, { Path, SvgXml } from 'react-native-svg';

const paths = {
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0zm-2 5 6 6',
  pushpin: 'M8 3h8l-1 6 4 4v2H5v-2l4-4-1-6ZM12 15v6',
  reactFace: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM8.5 9h.1m6.8 0h.1M8 14q4 5 8 0',
  replyArrow: 'M10 5 3 12l7 7v-4c5 0 8 1 11 5-1-7-4-10-11-11Z',
  verticalMenu: 'M12 5v.5M12 12v.5M12 19v.5',
  archive: 'M3 4h18v4H3zM5 8v12h14V8m-9 5h4',
  trash: 'M3 6h18m-15 0 1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7',
  more: 'M5 12h.2m6.8 0h.2m6.8 0h.2',
  mic: 'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zm-4 5v2a7 7 0 0 0 14 0v-2m-7 9v3m-3 0h6',
  stop: 'M7 7h10v10H7z',
  mail: 'M3 5h18v14H3zm0 1 9 7 9-7',
  lock: 'M6 10h12v11H6zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  phone: 'M7 3H4c-1 9 8 18 17 17v-3l-5-2-2 2a16 16 0 0 1-7-7l2-2z',
  shield: 'm12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6zM8 12l3 3 5-6',
  logout: 'M10 3H4v18h6m4-15 6 6-6 6m-6-6h12',
  trend: 'm3 17 6-6 4 4 8-10m-6 0h6v6',
  resolved: 'M21 12a9 9 0 1 1-5-8M8 11l4 4 9-11',
  facebook: 'M14 22V13h3l1-4h-4V7c0-1 1-2 2-2h2V1h-3c-4 0-6 2-6 6v2H6v4h3v9',

  home: 'M3 10.5 12 3l9 7.5V21h-6v-7H9v7H3z',
  reports: 'M8 3h7l4 4v14H5V3h3m6 0v5h5M8 12h8m-8 4h8',
  map: 'M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  inbox: 'M3 5h18v14H3zm0 1 9 7 9-7',
  profile: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2c0-3 3-5 8-5s8 2 8 5v2',
  bell: 'M4 17c2-2 2-3 2-7a6 6 0 1 1 12 0c0 4 0 5 2 7zm6 3a2 2 0 0 0 4 0',
  back: 'M20 12H4m6-6-6 6 6 6',
  down: 'M5.5 9 12 15.5 18.5 9',
  send: 'M3 4 21 12 3 20l3-8-3-8Zm3 8h15',
  next: 'm9 6 6 6-6 6',
  chat: 'M5 17h-1v4l5-4h9a3 3 0 0 0 3-3V7a3 3 0 0 0-3-3H6a3 3 0 0 0-3 3v7a3 3 0 0 0 2 3zm3-8h8m-8 4h5',
  add: 'M12 5v14M5 12h14',
  check: 'm5 12 4 4L19 6',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z M12 6v6l4 2',
  leaf: 'M20 3C10 3 4 7 4 14a5 5 0 0 0 5 5c7 0 11-6 11-16ZM4 21l9-9',
  photo: 'M3 5h18v14H3zm0 12 5-4 4 3 5-6 4 5M8 9h.01',
  addPhoto: 'M12 4H6a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3v-6M4 18l5-5 3 3 4-5 5 6M18 2v6m-3-3h6M8 9h.01',
  wifi: 'M2 8a16 16 0 0 1 20 0M5 12a11 11 0 0 1 14 0m-11 4a6 6 0 0 1 8 0m-4 4h.01',
  bars: 'M3 3v18h18M8 17v-4m5 4V8m5 9V5',
  radio: 'M12 12h.01M8 8a6 6 0 0 0 0 8m8 0a6 6 0 0 0 0-8M5 5a10 10 0 0 0 0 14m14 0a10 10 0 0 0 0-14',
  book: 'M3 5h7c2 0 2 2 2 2s0-2 2-2h7v14h-7c-2 0-2 2-2 2s0-2-2-2H3Zm9 2v14',
} as const;
export type IconName = keyof typeof paths;

export function Icon({ name, size = 22, color = '#164d2d' }: { name: IconName; size?: number; color?: string }) {
  const art = (jiggicons as Record<string,string>)[name];
  const glyph = art ? <SvgXml accessible={false} xml={art} width={size} height={size} color={color} />
    : <Svg accessible={false} width={size} height={size} viewBox="0 0 24 24">
    <Path d={paths[name]} fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>;
  return name === 'next' || name === 'down' ? <DockTarget>{glyph}</DockTarget> : glyph;
}
