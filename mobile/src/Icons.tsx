import jiggicons from '../assets/jiggicons.json';
import Svg, { Path, SvgXml } from 'react-native-svg';

const paths = {
  home: 'M3 10.5 12 3l9 7.5V21h-6v-7H9v7H3z',
  reports: 'M8 3h7l4 4v14H5V3h3m6 0v5h5M8 12h8m-8 4h8',
  map: 'M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  inbox: 'M3 5h18v14H3zm0 1 9 7 9-7',
  profile: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2c0-3 3-5 8-5s8 2 8 5v2',
  bell: 'M4 17c2-2 2-3 2-7a6 6 0 1 1 12 0c0 4 0 5 2 7zm6 3a2 2 0 0 0 4 0',
  back: 'M20 12H4m6-6-6 6 6 6',
  next: 'm9 6 6 6-6 6',
  add: 'M12 5v14M5 12h14',
  check: 'm5 12 4 4L19 6',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z M12 6v6l4 2',
  leaf: 'M20 3C10 3 4 7 4 14a5 5 0 0 0 5 5c7 0 11-6 11-16ZM4 21l9-9',
  photo: 'M3 5h18v14H3zm0 12 5-4 4 3 5-6 4 5M8 9h.01',
  wifi: 'M2 8a16 16 0 0 1 20 0M5 12a11 11 0 0 1 14 0m-11 4a6 6 0 0 1 8 0m-4 4h.01',
  bars: 'M3 3v18h18M8 17v-4m5 4V8m5 9V5',
  radio: 'M12 12h.01M8 8a6 6 0 0 0 0 8m8 0a6 6 0 0 0 0-8M5 5a10 10 0 0 0 0 14m14 0a10 10 0 0 0 0-14',
  book: 'M3 5h7c2 0 2 2 2 2s0-2 2-2h7v14h-7c-2 0-2 2-2 2s0-2-2-2H3Zm9 2v14',
} as const;
export type IconName = keyof typeof paths;

export function Icon({ name, size = 22, color = '#164d2d' }: { name: IconName; size?: number; color?: string }) {
  const art = (jiggicons as Record<string,string>)[name];
  if (art) return <SvgXml accessible={false} xml={art} width={size} height={size} color={color} />;
  return <Svg accessible={false} width={size} height={size} viewBox="0 0 24 24">
    <Path d={paths[name]} fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>;
}
