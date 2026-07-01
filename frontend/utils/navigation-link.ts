import { Linking, Platform } from 'react-native';

export function openNavigation(destLat: number, destLng: number, label?: string) {
  const encodedLabel = encodeURIComponent(label || 'Vendor');

  const url = Platform.select({
    ios: `maps://app?daddr=${destLat},${destLng}&dirflg=w`,
    android: `google.navigation:q=${destLat},${destLng}&mode=w`,
  });

  if (url) {
    Linking.canOpenURL(url).then((supported) => {
      if (supported) {
        Linking.openURL(url);
      } else {
        // Fallback: open in browser-based Google Maps if native app scheme fails
        const fallback = `https://www.google.com/maps/dir/?api=1&destination=${destLat},${destLng}&travelmode=walking`;
        Linking.openURL(fallback);
      }
    });
  }
}