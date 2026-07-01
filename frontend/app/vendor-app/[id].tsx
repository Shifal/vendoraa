import { useEffect, useState, useCallback } from 'react';
import {
  StyleSheet, View, ScrollView, ActivityIndicator,
  Pressable, TextInput, Alert, Switch, RefreshControl,
  AppState, AppStateStatus
} from 'react-native';
import { useLocalSearchParams, useRouter, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { ThemedText } from '@/components/themed-text';
import { API_BASE_URL } from '@/utils/config';

type Vendor = {
  vendor_id: string;
  name: string | null;
  category: string;
  status: string;
};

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

const UNITS = ['kg', 'piece', 'plate', 'dozen', 'bunch', 'glass'];

export default function VendorAppScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [vendor, setVendor] = useState<Vendor | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [togglingStatus, setTogglingStatus] = useState(false);

  const [itemName, setItemName] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [itemQty, setItemQty] = useState('');
  const [itemUnit, setItemUnit] = useState('kg');
  const [addingItem, setAddingItem] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [vendorRes, itemsRes] = await Promise.all([
        fetch(`${API_BASE_URL}/vendors/${id}`),
        fetch(`${API_BASE_URL}/vendors/${id}/items`),
      ]);
      const vendorData = await vendorRes.json();
      const itemsData = await itemsRes.json();
      setVendor(vendorData);
      setItems(itemsData);
    } catch (err: any) {
      Alert.alert('Error loading data', err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [id]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadAll();
  }, [loadAll]);

  // Heartbeat: keep vendor alive every 60s while open, AND immediately
  // whenever the app comes back to the foreground (e.g. vendor unlocks
  // their phone after a while) — closes the gap left by backgrounded
  // JS timers not firing while the app is minimized/locked.
  useEffect(() => {
    if (!vendor || vendor.status !== 'open') return;

    const sendHeartbeat = () => {
      fetch(`${API_BASE_URL}/vendors/${id}/heartbeat`, { method: 'PATCH' }).catch(() => {});
    };

    const interval = setInterval(sendHeartbeat, 60000);

    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        sendHeartbeat();
      }
    });

    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, [vendor?.status, id]);

  const getCurrentLocation = async (): Promise<{ lat: number; lng: number } | null> => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') return null;
      const pos = await Location.getCurrentPositionAsync({});
      return { lat: pos.coords.latitude, lng: pos.coords.longitude };
    } catch {
      return null;
    }
  };

  const toggleOpenClosed = async () => {
    if (!vendor) return;
    setTogglingStatus(true);
    try {
      if (vendor.status !== 'open') {
        // Going open — grab current GPS and send it
        const loc = await getCurrentLocation();
        const res = await fetch(`${API_BASE_URL}/vendors/${id}/go-open`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(loc ? { lat: loc.lat, lng: loc.lng } : {}),
        });
        const data = await res.json();
        setVendor(data);
        if (loc) {
          Alert.alert('You are live!', `Your location has been updated. Buyers near you can now see your stall.`);
        } else {
          Alert.alert('You are live!', 'Location permission denied — buyers will see your last known location.');
        }
      } else {
        // Going closed
        const res = await fetch(`${API_BASE_URL}/vendors/${id}/go-closed`, { method: 'PATCH' });
        const data = await res.json();
        setVendor(data);
      }
    } catch (err: any) {
      Alert.alert('Error', err.message);
    } finally {
      setTogglingStatus(false);
    }
  };

  const handleAddItem = async () => {
    if (!itemName.trim() || !itemPrice.trim()) {
      Alert.alert('Missing info', 'Enter at least item name and price.');
      return;
    }
    setAddingItem(true);
    try {
      const res = await fetch(`${API_BASE_URL}/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vendor_id: id,
          name: itemName.trim(),
          price: parseFloat(itemPrice),
          unit: itemUnit,
          quantity_available: itemQty ? parseFloat(itemQty) : null,
        }),
      });
      if (!res.ok) {
        const data = await res.json();
        Alert.alert('Could not add item', data.detail || 'Something went wrong');
      } else {
        setItemName('');
        setItemPrice('');
        setItemQty('');
        setItemUnit('kg');
        loadAll();
      }
    } catch (err: any) {
      Alert.alert('Network error', err.message);
    } finally {
      setAddingItem(false);
    }
  };

  const handleMarkSoldOut = async (item: Item) => {
    try {
      await fetch(`${API_BASE_URL}/items/${item.item_id}/sold-out`, { method: 'PATCH' });
      loadAll();
    } catch (err: any) {
      Alert.alert('Error', err.message);
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  const isOpen = vendor?.status === 'open';

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.header}>
        <View style={styles.headerRow}>
          <ThemedText
            type="title"
            style={{ color: '#fff', flex: 1, marginRight: 10 }}
            numberOfLines={1}
          >
            {vendor?.name || 'Your stall'}
          </ThemedText>
          <View style={styles.headerRightGroup}>
            <View style={styles.statusToggle}>
              <ThemedText style={{ color: isOpen ? '#5DCAA5' : '#aaa', fontSize: 12 }}>
                {isOpen ? 'Open' : 'Closed'}
              </ThemedText>
              <Switch
                value={isOpen}
                onValueChange={toggleOpenClosed}
                disabled={togglingStatus}
                trackColor={{ false: '#555', true: '#1D9E75' }}
                thumbColor="#fff"
              />
            </View>
            <Pressable onPress={() => router.push('/vendor-profile')} hitSlop={10}>
              <Ionicons name="person-circle-outline" size={40} color="#5DCAA5" />
            </Pressable>
          </View>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 14 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#1D9E75"
            colors={['#1D9E75']}
          />
        }
      >
        <View style={styles.addCard}>
          <ThemedText type="defaultSemiBold" style={{ marginBottom: 10 }}>
            Add today's item
          </ThemedText>
          <TextInput
            placeholder="Item name (e.g. tomato)"
            placeholderTextColor="#999"
            value={itemName}
            onChangeText={setItemName}
            style={styles.input}
          />
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
            <TextInput
              placeholder="Price"
              placeholderTextColor="#999"
              value={itemPrice}
              onChangeText={setItemPrice}
              keyboardType="numeric"
              style={[styles.input, { flex: 1 }]}
            />
            <TextInput
              placeholder="Quantity"
              placeholderTextColor="#999"
              value={itemQty}
              onChangeText={setItemQty}
              keyboardType="numeric"
              style={[styles.input, { flex: 1 }]}
            />
          </View>

          {/* Unit selector */}
          <View style={styles.unitRow}>
            {UNITS.map((u) => (
              <Pressable
                key={u}
                onPress={() => setItemUnit(u)}
                style={[styles.unitChip, itemUnit === u && styles.unitChipActive]}
              >
                <ThemedText style={{ fontSize: 11, color: itemUnit === u ? '#04342C' : '#fff' }}>
                  {u}
                </ThemedText>
              </Pressable>
            ))}
          </View>

          <Pressable onPress={handleAddItem} disabled={addingItem} style={styles.addButton}>
            {addingItem ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <ThemedText style={{ color: '#fff', fontWeight: '600', fontSize: 13 }}>
                Add / Update item
              </ThemedText>
            )}
          </Pressable>
        </View>

        <ThemedText type="defaultSemiBold">Today's stock</ThemedText>

        {items.map((item) => {
          const s = STATUS_STYLES[item.status] || STATUS_STYLES.available;
          const isSoldOut = item.status === 'sold_out';
          return (
            <View key={item.item_id} style={styles.itemCard}>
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
                <Pressable onPress={() => handleMarkSoldOut(item)} style={styles.soldOutButton}>
                  <Ionicons name="close-circle-outline" size={14} color="#993C1D" />
                  <ThemedText style={{ fontSize: 12, color: '#993C1D' }}>Mark sold out</ThemedText>
                </Pressable>
              )}
            </View>
          );
        })}

        {items.length === 0 && (
          <ThemedText style={{ textAlign: 'center', opacity: 0.6, padding: 16 }}>
            No items added yet today.
          </ThemedText>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: { backgroundColor: '#04342C', paddingTop: 60, paddingHorizontal: 16, paddingBottom: 18 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerRightGroup: { flexDirection: 'row', alignItems: 'center', gap: 14, flexShrink: 0 },
  statusToggle: { alignItems: 'center', gap: 2 },
  addCard: { backgroundColor: 'rgba(150,150,150,0.08)', borderRadius: 12, padding: 14 },
  input: {
    backgroundColor: '#fff', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 9,
    fontSize: 13,
  },
  unitRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  unitChip: {
    paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16,
    borderWidth: 1, borderColor: '#1D9E75',
  },
  unitChipActive: { backgroundColor: '#5DCAA5' },
  addButton: {
    marginTop: 12, backgroundColor: '#1D9E75', borderRadius: 8,
    paddingVertical: 10, alignItems: 'center',
  },
  itemCard: { backgroundColor: 'rgba(150,150,150,0.08)', borderRadius: 12, padding: 14 },
  cardRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  soldOutButton: {
    flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 10, alignSelf: 'flex-start',
  },
});