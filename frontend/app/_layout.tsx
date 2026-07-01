import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import 'react-native-reanimated';

import { useColorScheme } from '@/hooks/use-color-scheme';
import AnimatedSplash from '@/components/animated-splash';
import { getUser } from '@/utils/auth-storage';
import { View, StyleSheet } from 'react-native';

export const unstable_settings = {
  anchor: '(tabs)',
};

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const router = useRouter();
  const [showSplash, setShowSplash] = useState(true);
  const [navigatorReady, setNavigatorReady] = useState(false);

  // Step 1: wait for the navigator itself to mount
  useEffect(() => {
    setNavigatorReady(true);
  }, []);

  // Step 2: once navigator is ready AND splash timer is done, decide where to go
  useEffect(() => {
    if (!navigatorReady) return;

    const timer = setTimeout(async () => {
      const user = await getUser();
      if (!user) {
        router.replace('/onboarding');
      } else if (user.role === 'buyer') {
        router.replace('/(tabs)');
      } else {
        router.replace(`/vendor-app/${user.id}`);
      }
      setShowSplash(false);
    }, 2200);

    return () => clearTimeout(timer);
  }, [navigatorReady]);

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="onboarding" options={{ headerShown: false }} />
        <Stack.Screen name="vendor-app/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="modal" options={{ presentation: 'modal', title: 'Modal' }} />
        <Stack.Screen name="vendor-profile" options={{ headerShown: false }} />
      </Stack>
      <StatusBar style="auto" />
      {showSplash && (
        <View style={StyleSheet.absoluteFill}>
          <AnimatedSplash />
        </View>
      )}
    </ThemeProvider>
  );
}