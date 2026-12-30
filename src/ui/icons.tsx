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
