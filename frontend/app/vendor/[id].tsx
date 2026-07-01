import { useEffect, useState } from 'react';
import { StyleSheet, View, ScrollView, ActivityIndicator, Pressable, Alert } from 'react-native';
import { useLocalSearchParams, useRouter, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/themed-text';
import { API_BASE_URL } from '@/utils/config';
import { openNavigation } from '@/utils/navigation-link';
import { getUser } from '@/utils/auth-storage';

type Item = {
  item_id: string;
  name: string;
  price: number;
  unit: string;
  quantity_available: number | null;
  status: string;
};

const STATUS_STYLES: Record<string, { bg: string; text: string }> = {
  available: { bg: '#EAF3DE', text: '#27500A' },
  low_stock: { bg: '#FAEEDA', text: '#633806' },
  sold_out: { bg: '#F1EFE8', text: '#5F5E5A' },
};

export default function VendorDetailScreen() {
  const { id, lat, lng, name } = useLocalSearchParams<{
    id: string;
    lat?: string;
    lng?: string;
    name?: string;
  }>();
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reservingId, setReservingId] = useState<string | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [buyerId, setBuyerId] = useState<string | null>(null);

  // Load the real logged-in buyer's id — replaces the old hardcoded TEMP_BUYER_ID
  useEffect(() => {
    (async () => {
      const stored = await getUser();
      if (!stored) {
        router.replace('/onboarding');
        return;
      }
      setBuyerId(stored.id);
    })();
  }, []);

  const loadItems = () => {
    setLoading(true);
    fetch(`${API_BASE_URL}/vendors/${id}/items`)
      .then((res) => res.json())
      .then((data) => {
        setItems(data);
        setLoading(false);
      })
      .catch((err) => {
        setError(err.message);
        setLoading(false);
      });
  };

  useEffect(() => {
    loadItems();
  }, [id]);

  const getQty = (item: Item) => quantities[item.item_id] ?? 1;

  const adjustQty = (item: Item, delta: number) => {
    setQuantities((prev) => {
      const current = prev[item.item_id] ?? 1;
      const max = item.quantity_available ?? 999;
      const next = Math.min(Math.max(current + delta, 1), max);
      return { ...prev, [item.item_id]: next };
    });
  };

  const handleReserve = async (item: Item) => {
    if (!buyerId) {
      Alert.alert('Not logged in', 'Please log in again to reserve items.');
      return;
    }

    const qty = getQty(item);
    setReservingId(item.item_id);
    try {
      const res = await fetch(`${API_BASE_URL}/reservations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          buyer_id: buyerId,
          item_id: item.item_id,
          quantity_requested: qty,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        Alert.alert('Could not reserve', data.detail || 'Something went wrong');
      } else {
        Alert.alert('Reserved!', `You've reserved ${qty}${item.unit} of ${item.name}. Show up within 15 min.`);
        setQuantities((prev) => ({ ...prev, [item.item_id]: 1 }));
        loadItems();
      }
    } catch (err: any) {
      Alert.alert('Network error', err.message);
    } finally {
      setReservingId(null);
    }
  };

  const handleNavigate = () => {
    if (lat && lng) {
      openNavigation(parseFloat(lat), parseFloat(lng), name || 'Vendor');
    } else {
      Alert.alert('Location unavailable', "This vendor's location isn't set yet.");
    }
  };

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.header}>
        <Ionicons name="arrow-back" size={22} color="#fff" onPress={() => router.back()} />
        <ThemedText type="title" style={{ color: '#fff', marginTop: 8 }}>
          Today's stock
        </ThemedText>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <ThemedText>{error}</ThemedText>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }}>
          {items.map((item) => {
            const s = STATUS_STYLES[item.status] || STATUS_STYLES.available;
            const isSoldOut = item.status === 'sold_out';
            const isReserving = reservingId === item.item_id;

            return (
              <View key={item.item_id} style={styles.card}>
                <View style={styles.cardRow}>
                  <ThemedText type="defaultSemiBold" style={{ textTransform: 'capitalize' }}>
                    {item.name}
                  </ThemedText>
                  <View style={[styles.badge, { backgroundColor: s.bg }]}>
                    <ThemedText style={{ fontSize: 11, color: s.text }}>
                      {item.status.replace('_', ' ')}
                    </ThemedText>
                  </View>
                </View>

                <ThemedText style={{ fontSize: 13, opacity: 0.7, marginTop: 4 }}>
                  ₹{item.price}/{item.unit}
                  {item.quantity_available != null ? ` · ${item.quantity_available}${item.unit} left` : ''}
                </ThemedText>

                {!isSoldOut && (
                  <View style={styles.stepperRow}>
                    <Pressable onPress={() => adjustQty(item, -1)} style={styles.stepperButton}>
                      <Ionicons name="remove" size={16} color="#04342C" />
                    </Pressable>
                    <ThemedText style={{ fontSize: 14, fontWeight: '600', minWidth: 50, textAlign: 'center' }}>
                      {getQty(item)}{item.unit}
                    </ThemedText>
                    <Pressable onPress={() => adjustQty(item, 1)} style={styles.stepperButton}>
                      <Ionicons name="add" size={16} color="#04342C" />
                    </Pressable>
                  </View>
                )}

                <Pressable
                  disabled={isSoldOut || isReserving}
                  onPress={() => handleReserve(item)}
                  style={[styles.reserveButton, { opacity: isSoldOut ? 0.4 : 1 }]}
                >
                  {isReserving ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <ThemedText style={{ color: '#fff', fontSize: 13, fontWeight: '600' }}>
                      {isSoldOut ? 'Sold out' : `Reserve ${getQty(item)}${item.unit}`}
                    </ThemedText>
                  )}
                </Pressable>
              </View>
            );
          })}
          {items.length === 0 && (
            <ThemedText style={{ textAlign: 'center', opacity: 0.6, padding: 16 }}>
              No items listed yet today.
            </ThemedText>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { backgroundColor: '#04342C', paddingTop: 60, paddingHorizontal: 16, paddingBottom: 18 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  navButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#1D9E75',
    marginHorizontal: 16,
    marginTop: 14,
    marginBottom: 4,
    paddingVertical: 10,
    borderRadius: 10,
  },
  card: { backgroundColor: 'rgba(150,150,150,0.08)', borderRadius: 12, padding: 14 },
  cardRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 10,
    alignSelf: 'flex-start',
  },
  stepperButton: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: '#EAF3DE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reserveButton: {
    marginTop: 10,
    backgroundColor: '#1D9E75',
    borderRadius: 8,
    paddingVertical: 9,
    alignItems: 'center',
  },
});