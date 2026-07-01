import Svg, { Path, Rect, Circle, G } from 'react-native-svg';

type Props = {
  size?: number;
};

export default function VendoraaLogo({ size = 80 }: Props) {
  const scale = size / 180;
  return (
    <Svg width={size} height={size} viewBox="0 0 180 180">
      <Rect width="180" height="180" rx="40" fill="#04342C" />

      {/* Awning stripes */}
      <Path d="M30 70 L150 70 L138 95 L42 95 Z" fill="#5DCAA5" />
      <Path d="M30 70 L48 70 L42 95 L24 95 Z" fill="#04342C" />
      <Path d="M66 70 L84 70 L78 95 L60 95 Z" fill="#04342C" />
      <Path d="M102 70 L120 70 L114 95 L96 95 Z" fill="#04342C" />
      <Path d="M138 70 L150 70 L138 95 L126 95 Z" fill="#04342C" />

      {/* Poles */}
      <Rect x="44" y="60" width="6" height="14" fill="#9FE1CB" />
      <Rect x="130" y="60" width="6" height="14" fill="#9FE1CB" />

      {/* Cart body */}
      <Rect x="40" y="95" width="100" height="38" rx="4" fill="#1D9E75" />
      <Rect x="50" y="103" width="80" height="6" rx="2" fill="#04342C" opacity="0.35" />
      <Rect x="50" y="115" width="55" height="6" rx="2" fill="#04342C" opacity="0.35" />

      {/* Axle */}
      <Rect x="44" y="129" width="92" height="8" fill="#04342C" />

      {/* Wheels */}
      <Circle cx="62" cy="148" r="11" fill="#04342C" stroke="#9FE1CB" strokeWidth="3" />
      <Circle cx="118" cy="148" r="11" fill="#04342C" stroke="#9FE1CB" strokeWidth="3" />
      <Circle cx="62" cy="148" r="2.5" fill="#9FE1CB" />
      <Circle cx="118" cy="148" r="2.5" fill="#9FE1CB" />
    </Svg>
  );
}