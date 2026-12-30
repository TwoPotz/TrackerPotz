import Svg, { Circle, Path } from 'react-native-svg';

type Props = { color: string; size?: number };
const line = { fill: 'none', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export const CrosshairIcon = ({ color, size = 24 }: Props) => (
  <Svg width={size} height={size} viewBox="0 0 24 24">
    <Circle cx={12} cy={12} r={7} stroke={color} {...line} />
    <Path d="M12 2v5M12 17v5M2 12h5M17 12h5" stroke={color} {...line} />
  </Svg>
);
export const ChartIcon = ({ color, size = 24 }: Props) => (
  <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path d="M5 20v-7M12 20V4M19 20v-11" stroke={color} {...line} strokeWidth={2.5} />
  </Svg>
);
export const ExitIcon = ({ color, size = 20 }: Props) => (
  <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H10" stroke={color} {...line} />
  </Svg>
);
export const GroupIcon = ({ color, size = 16 }: Props) => (
  <Svg width={size} height={size} viewBox="0 0 24 24">
    <Circle cx={9} cy={7} r={4.5} fill={color} />
    <Path d="M1 21a8 8 0 0 1 16 0z" fill={color} />
    <Path d="M15.500 3a4.500 4.500 0 0 1 0 8M19 14.500a8 8 0 0 1 4 6.500" stroke={color} {...line} strokeWidth={2.5} />
  </Svg>
);
