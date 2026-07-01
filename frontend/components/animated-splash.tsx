import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSpring,
  withDelay,
  withRepeat,
  Easing,
} from 'react-native-reanimated';
import VendoraaLogo from '@/components/vendoraa-logo';

export default function AnimatedSplash() {
  const markScale = useSharedValue(0.4);
  const markRotate = useSharedValue(-20);
  const markOpacity = useSharedValue(0);
  const textTranslateY = useSharedValue(14);
  const textOpacity = useSharedValue(0);
  const dot1 = useSharedValue(0.4);
  const dot2 = useSharedValue(0.4);
  const dot3 = useSharedValue(0.4);

  useEffect(() => {
    markOpacity.value = withTiming(1, { duration: 300 });
    markScale.value = withSpring(1, { damping: 8, stiffness: 120 });
    markRotate.value = withSpring(0, { damping: 8, stiffness: 120 });

    textOpacity.value = withDelay(500, withTiming(1, { duration: 500 }));
    textTranslateY.value = withDelay(500, withTiming(0, { duration: 500 }));

    const loop = (delay: number) =>
      withDelay(
        delay,
        withRepeat(
          withTiming(1, { duration: 700, easing: Easing.inOut(Easing.ease) }),
          -1,
          true
        )
      );

    dot1.value = loop(800);
    dot2.value = loop(950);
    dot3.value = loop(1100);
  }, []);

  const markStyle = useAnimatedStyle(() => ({
    opacity: markOpacity.value,
    transform: [
      { scale: markScale.value },
      { rotate: `${markRotate.value}deg` },
    ],
  }));

  const textStyle = useAnimatedStyle(() => ({
    opacity: textOpacity.value,
    transform: [{ translateY: textTranslateY.value }],
  }));

  const dot1Style = useAnimatedStyle(() => ({
    opacity: dot1.value,
    transform: [{ scale: 0.6 + dot1.value * 0.4 }],
  }));
  const dot2Style = useAnimatedStyle(() => ({
    opacity: dot2.value,
    transform: [{ scale: 0.6 + dot2.value * 0.4 }],
  }));
  const dot3Style = useAnimatedStyle(() => ({
    opacity: dot3.value,
    transform: [{ scale: 0.6 + dot3.value * 0.4 }],
  }));

  return (
    <View style={styles.container}>
      <Animated.View style={[styles.logoWrap, markStyle]}>
        <VendoraaLogo size={100} />
      </Animated.View>
      <Animated.Text style={[styles.word, textStyle]}>vendoraa</Animated.Text>
      <Animated.Text style={[styles.tag, textStyle]}>your street market, live</Animated.Text>
      <View style={styles.dotsRow}>
        <Animated.View style={[styles.dot, dot1Style]} />
        <Animated.View style={[styles.dot, dot2Style]} />
        <Animated.View style={[styles.dot, dot3Style]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#04342C', alignItems: 'center', justifyContent: 'center' },
  logoWrap: { marginBottom: 4 },
  word: { fontSize: 26, fontWeight: '500', color: '#fff', marginTop: 18, letterSpacing: 0.5 },
  tag: { fontSize: 12, color: '#5DCAA5', marginTop: 4 },
  dotsRow: { flexDirection: 'row', gap: 6, position: 'absolute', bottom: 60 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#5DCAA5' },
});