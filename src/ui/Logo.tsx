import { Image } from 'react-native';

const RATIO = 690 / 567;

/** Logo de TwoBotz. */
export function Logo({ width }: { width: number }) {
  return (
    <Image
      source={require('../../assets/logo.png')} style={{ width, height: width / RATIO }}
      accessibilityLabel="TwoBotz"
    />
  );
}
