import { useEffect, useState, useCallback, useRef } from 'react';
import {
  StyleSheet, View, ScrollView, ActivityIndicator,
  TextInput, Pressable, RefreshControl
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import MapView, { Marker } from 'react-native-maps';
import * as Location from 'expo-location';
import { useRouter } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import LiveDot from '@/components/live-dot';
import { getCategoryStyle } from '@/utils/category-styles';
import { API_BASE_URL } from '@/utils/config';
import { useUserLocation } from '@/hooks/use-location';
import { getDistanceMeters, formatDistance } from '@/utils/distance';
import { openNavigation } from '@/utils/navigation-link';

type Vendor = {
  vendor_id: string;
  name: string | null;
  category: string;
  status: string;
  lat: number | null;
  lng: number | null;
  last_heartbeat: string | null; // ISO timestamp — drives the freshness ring
};

// Freshness ring color based on how long ago the vendor last pinged/updated.
// Bright green = just updated, fading to grey = stale.
function getFreshnessColor(lastHeartbeat: string | null, now: number): string {
  if (!lastHeartbeat) return '#9B9B93'; // unknown / grey
  const updatedAt = new Date(lastHeartbeat).getTime();
  const ageMinutes = (now - updatedAt) / 60000;

  if (ageMinutes < 0) return '#2ECC71';    // clock skew safety, treat as fresh
  if (ageMinutes <= 2) return '#2ECC71';   // bright green — just updated
  if (ageMinutes <= 8) return '#8BC34A';   // green-lime — recent
  if (ageMinutes <= 15) return '#F1C40F';  // yellow — getting stale
  if (ageMinutes <= 25) return '#E67E22';  // orange — quite stale
  return '#9B9B93';                          // grey — very stale
}

export default function BuyerHomeScreen() {
  const router = useRouter();
  const { location, errorMsg, loading: locLoading } = useUserLocation();
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [recentering, setRecentering] = useState(false);
  const [now, setNow] = useState(Date.now());

  const mapRef = useRef<MapView>(null);

  const loadVendors = useCallback(() => {
    fetch(`${API_BASE_URL}/vendors`)
      .then((res) => res.json())
      .then((data) => {
        setVendors(data);
        setLoading(false);
        setRefreshing(false);
      })
      .catch((err) => {
        setError(err.message);
        setLoading(false);
        setRefreshing(false);
      });
  }, []);

  useEffect(() => {
    loadVendors();
  }, [loadVendors]);

  // Tick the clock every 30s so freshness rings fade over time
  // without needing a full data refetch.
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(interval);
  }, []);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadVendors();
  }, [loadVendors]);

  const goToDetails = (vendor: Vendor) => {
    router.push({
      pathname: `/vendor/${vendor.vendor_id}`,
      params: { lat: vendor.lat, lng: vendor.lng, name: vendor.name || 'Vendor' },
    });
  };

  const navigateTo = (vendor: Vendor) => {
    if (vendor.lat != null && vendor.lng != null) {
      openNavigation(vendor.lat, vendor.lng, vendor.name || 'Vendor');
    }
  };

  const recenterToMyLocation = async () => {
    setRecentering(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setRecentering(false);
        return;
      }
      const pos = await Location.getCurrentPositionAsync({});
      mapRef.current?.animateToRegion(
        {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          latitudeDelta: 0.01,
          longitudeDelta: 0.01,
        },
        600
      );
    } catch {
      // silently ignore — button just won't animate this time
    } finally {
      setRecentering(false);
    }
  };

  if (loading || locLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
        <ThemedText>Loading...</ThemedText>
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.center}>
        <ThemedText type="title">Error</ThemedText>
        <ThemedText>{error}</ThemedText>
      </View>
    );
  }

  const openVendors = vendors.filter(
    (v) => v.status === 'open' && v.lat != null && v.lng != null
  );

  const withDistance = openVendors.map((v) => ({
    ...v,
    distance: location
      ? getDistanceMeters(location.lat, location.lng, v.lat!, v.lng!)
      : null,
  }));

  withDistance.sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerTopRow}>
          <ThemedText type="title" style={{ color: '#fff' }}>vendoraa</ThemedText>
          <Pressable onPress={() => router.push('/profile')} hitSlop={10}>
            <Ionicons name="person-circle-outline" size={40} color="#5DCAA5" />
          </Pressable>
        </View>
        <ThemedText style={{ color: '#5DCAA5', fontSize: 12, marginTop: 6 }}>
          {openVendors.length} vendor{openVendors.length === 1 ? '' : 's'} live near you
        </ThemedText>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={16} color="#888780" />
          <TextInput
            placeholder="search tomato, chai..."
            placeholderTextColor="#888780"
            style={styles.searchInput}
          />
        </View>
      </View>

      <View style={styles.mapArea}>
        {errorMsg ? (
          <View style={styles.center}>
            <ThemedText style={{ fontSize: 12, opacity: 0.6, textAlign: 'center' }}>
              {errorMsg}{'\n'}Enable location to see the live map.
            </ThemedText>
          </View>
        ) : location ? (
          <>
            <MapView
              ref={mapRef}
              style={{ flex: 1 }}
              initialRegion={{
                latitude: location.lat,
                longitude: location.lng,
                latitudeDelta: 0.02,
                longitudeDelta: 0.02,
              }}
              showsUserLocation
            >
              {openVendors.map((vendor) => {
                const style = getCategoryStyle(vendor.category);
                const ringColor = getFreshnessColor(vendor.last_heartbeat, now);
                return (
                  <Marker
                    key={vendor.vendor_id}
                    coordinate={{ latitude: vendor.lat!, longitude: vendor.lng! }}
                    onPress={() => goToDetails(vendor)}
                  >
                    <View style={[styles.pinRing, { borderColor: ringColor }]}>
                      <View style={[styles.pin, { backgroundColor: style.color }]}>
                        <Ionicons name={style.icon as any} size={14} color="#fff" />
                      </View>
                    </View>
                  </Marker>
                );
              })}
            </MapView>

            <Pressable
              onPress={recenterToMyLocation}
              disabled={recentering}
              style={styles.locateButton}
            >
              {recentering ? (
                <ActivityIndicator size="small" color="#1D9E75" />
              ) : (
                <Ionicons name="locate" size={20} color="#1D9E75" />
              )}
            </Pressable>

            {/* Freshness legend */}
            <View style={styles.legend}>
              <LegendDot color="#2ECC71" label="just now" />
              <LegendDot color="#F1C40F" label="~15m" />
              <LegendDot color="#9B9B93" label="stale" />
            </View>
          </>
        ) : null}
      </View>

      <ScrollView
        style={styles.list}
        contentContainerStyle={{ padding: 16, gap: 10 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#1D9E75"
            colors={['#1D9E75']}
          />
        }
      >
        <ThemedText type="defaultSemiBold" style={{ marginBottom: 4 }}>
          {withDistance.length} vendor{withDistance.length === 1 ? '' : 's'} near you
        </ThemedText>
        {withDistance.map((vendor) => {
          const style = getCategoryStyle(vendor.category);
          const ringColor = getFreshnessColor(vendor.last_heartbeat, now);
          return (
            <Pressable
              key={vendor.vendor_id}
              onPress={() => goToDetails(vendor)}
              style={[styles.card, { borderLeftColor: style.color }]}
            >
              <View style={styles.cardRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={[styles.freshnessDot, { backgroundColor: ringColor }]} />
                  <ThemedText type="defaultSemiBold">
                    {vendor.name || 'Unnamed vendor'}
                  </ThemedText>
                </View>
                <View style={styles.rightSide}>
                  <View style={styles.liveTag}>
                    <LiveDot color={style.color} />
                    <ThemedText style={{ fontSize: 11, color: style.text }}>live</ThemedText>
                  </View>
                  <Pressable
                    onPress={(e) => {
                      e.stopPropagation();
                      navigateTo(vendor);
                    }}
                    hitSlop={8}
                    style={[styles.navIcon, { backgroundColor: style.bg }]}
                  >
                    <Ionicons name="navigate" size={14} color={style.color} />
                  </Pressable>
                </View>
              </View>
              <ThemedText style={{ fontSize: 12, opacity: 0.7 }}>
                {vendor.category}
                {vendor.distance != null ? ` · ${formatDistance(vendor.distance)} away` : ''}
              </ThemedText>
            </Pressable>
          );
        })}
        {withDistance.length === 0 && (
          <ThemedText style={{ padding: 16, textAlign: 'center', opacity: 0.6 }}>
            No vendors open right now.
          </ThemedText>
        )}
      </ScrollView>
    </View>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <View style={[styles.freshnessDot, { backgroundColor: color }]} />
      <ThemedText style={{ fontSize: 10, color: '#333' }}>{label}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 8 },
  header: {
    backgroundColor: '#04342C', paddingTop: 60,
    paddingHorizontal: 16, paddingBottom: 18,
  },
  headerTopRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
  },
  searchBar: {
    marginTop: 14, backgroundColor: '#fff', borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 9,
    flexDirection: 'row', alignItems: 'center', gap: 8,
  },
  searchInput: { fontSize: 13, flex: 1 },
  mapArea: { height: 220, backgroundColor: '#EAE7DC' },
  pinRing: {
    width: 36, height: 36, borderRadius: 18,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 3,
  },
  pin: {
    width: 26, height: 26, borderRadius: 13,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: '#fff',
  },
  locateButton: {
    position: 'absolute',
    bottom: 12,
    right: 12,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  legend: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    flexDirection: 'row',
    gap: 10,
    backgroundColor: '#fff',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 3,
  },
  freshnessDot: {
    width: 8, height: 8, borderRadius: 4,
  },
  list: { flex: 1 },
  card: {
    backgroundColor: 'rgba(150,150,150,0.08)',
    borderRadius: 12, padding: 12, borderLeftWidth: 3,
  },
  cardRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
  },
  rightSide: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  liveTag: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  navIcon: {
    width: 26, height: 26, borderRadius: 13,
    alignItems: 'center', justifyContent: 'center',
  },
});