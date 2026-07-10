import { useEffect, useState, useCallback, useRef } from 'react';
import {
  StyleSheet, View, ScrollView, ActivityIndicator,
  Pressable, TextInput, Alert, Switch, RefreshControl,
  AppState, AppStateStatus, KeyboardAvoidingView, Platform,
} from 'react-native';
import { useLocalSearchParams, useRouter, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import * as Speech from 'expo-speech';
import * as Haptics from 'expo-haptics';
import { ThemedText } from '@/components/themed-text';
import { API_BASE_URL } from '@/utils/config';
import {
  startVoiceRecording, stopAndExtract, confirmAndSave,
  cancelRecording, ExtractedItem,
} from '@/utils/vendor-agent';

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

const STATUS_STYLES: Record<string, { bg: string; text: string; dot: string }> = {
  available: { bg: '#EAF3DE', text: '#27500A', dot: '#4C9A2A' },
  low_stock: { bg: '#FAEEDA', text: '#633806', dot: '#D98E1E' },
  sold_out: { bg: '#F1EFE8', text: '#5F5E5A', dot: '#9A9890' },
};

const ITEM_ICONS: Record<string, string> = {
  tomato: '🍅', onion: '🧅', potato: '🥔', mango: '🥭', chai: '☕',
  banana: '🍌', grapes: '🍇', cauliflower: '🥦', spinach: '🥬',
  coriander: '🌿', chilli: '🌶️', ginger: '🫚', garlic: '🧄',
  okra: '🫛', 'bitter gourd': '🥒', brinjal: '🍆',
};

function getIcon(name: string): string {
  return ITEM_ICONS[name?.toLowerCase()] || '🧺';
}

// iOS supports a small set of offline TTS voices — these are the ones
// reliably available on most Indian iOS devices without extra downloads.
// Android has broader native TTS support via its built-in engine.
// We always pass the locale — if the device doesn't have that voice
// installed, iOS falls back gracefully rather than erroring.
const TTS_LOCALE_MAP: Record<string, string> = {
  hi: 'hi-IN',   // Hindi
  ta: 'ta-IN',   // Tamil
  te: 'te-IN',   // Telugu
  kn: 'kn-IN',   // Kannada
  mr: 'mr-IN',   // Marathi
  bn: 'bn-IN',   // Bengali
  gu: 'gu-IN',   // Gujarati
  pa: 'pa-IN',   // Punjabi
  en: 'en-IN',   // English (Indian)
  ml: 'ml-IN',   // Malayalam
};

function speak(text: string, langCode?: string) {
  if (!text?.trim()) return;
  const locale = TTS_LOCALE_MAP[langCode || ''] || 'hi-IN';
  Speech.stop();
  Speech.speak(text, {
    language: locale,
    rate: 0.85,      // slightly slower than default — easier to follow
    pitch: 1.05,     // slightly warmer than monotone default
    onError: () => {
      // If the locale isn't available, retry with English India
      Speech.speak(text, { language: 'en-IN', rate: 0.85 });
    },
  });
}

const UNITS = ['kg', 'piece', 'plate', 'dozen', 'bunch', 'glass'];

type AgentState = 'idle' | 'recording' | 'processing' | 'confirming' | 'saving' | 'done';

export default function VendorAppScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const scrollRef = useRef<ScrollView>(null);

  const [vendor, setVendor] = useState<Vendor | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [togglingStatus, setTogglingStatus] = useState(false);

  const [showManualAdd, setShowManualAdd] = useState(false);
  const [itemName, setItemName] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [itemQty, setItemQty] = useState('');
  const [itemUnit, setItemUnit] = useState('kg');
  const [addingItem, setAddingItem] = useState(false);

  const [agentState, setAgentState] = useState<AgentState>('idle');
  const [agentFeedback, setAgentFeedback] = useState<string | null>(null);
  const [lastTranscript, setLastTranscript] = useState<string | null>(null);
  const [pendingItems, setPendingItems] = useState<ExtractedItem[]>([]);
  const [unclearNote, setUnclearNote] = useState<string | null>(null);
  const [confirmationSpeech, setConfirmationSpeech] = useState<string | null>(null);
  const [detectedLanguage, setDetectedLanguage] = useState<string>('hi');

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

  useEffect(() => { loadAll(); }, [loadAll]);

  useEffect(() => {
    return () => { Speech.stop(); };
  }, []);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!vendor || vendor.status !== 'open') return;
    const sendHeartbeat = () => {
      fetch(`${API_BASE_URL}/vendors/${id}/heartbeat`, { method: 'PATCH' }).catch(() => {});
    };
    const interval = setInterval(sendHeartbeat, 60000);
    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') sendHeartbeat();
    });
    return () => { clearInterval(interval); subscription.remove(); };
  }, [vendor?.status, id]);

  // Scroll to manual add form when it opens so keyboard doesn't hide it
  const handleManualAddToggle = () => {
    const next = !showManualAdd;
    setShowManualAdd(next);
    if (next) {
      setTimeout(() => {
        scrollRef.current?.scrollToEnd({ animated: true });
      }, 150);
    }
  };

  const getCurrentLocation = async (): Promise<{ lat: number; lng: number } | null> => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') return null;
      const pos = await Location.getCurrentPositionAsync({});
      return { lat: pos.coords.latitude, lng: pos.coords.longitude };
    } catch { return null; }
  };

  const toggleOpenClosed = async () => {
    if (!vendor) return;
    setTogglingStatus(true);
    try {
      if (vendor.status !== 'open') {
        const loc = await getCurrentLocation();
        const res = await fetch(`${API_BASE_URL}/vendors/${id}/go-open`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(loc ? { lat: loc.lat, lng: loc.lng } : {}),
        });
        const data = await res.json();
        setVendor(data);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        Alert.alert('You are live!', loc
          ? 'Your location has been updated. Buyers near you can now see your stall.'
          : 'Location permission denied — buyers will see your last known location.');
      } else {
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

  const resetAgent = () => {
    Speech.stop();
    setAgentState('idle');
    setAgentFeedback(null);
    setLastTranscript(null);
    setPendingItems([]);
    setUnclearNote(null);
    setConfirmationSpeech(null);
  };

  const handleMicPress = async () => {
    if (agentState === 'recording') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      setAgentState('processing');
      setAgentFeedback('Transcribing and understanding your voice...');
      try {
        const result = await stopAndExtract();

        // ← Now language comes through correctly from vendor-agent.ts
        const lang = result.language || 'hi';
        setLastTranscript(result.transcript || null);
        setDetectedLanguage(lang);

        if (result.status === 'nothing_found') {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          setAgentFeedback(result.message);
          setAgentState('done');
          return;
        }

        setPendingItems(result.items || []);
        setUnclearNote(result.unclear || null);
        setConfirmationSpeech(result.confirmation_speech || null);
        setAgentState('confirming');
        setAgentFeedback(null);

        // Speak confirmation in the vendor's actual detected language
        if (result.confirmation_speech) {
          speak(result.confirmation_speech, lang);
        }
      } catch (err: any) {
        cancelRecording();
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setAgentFeedback(err.message);
        setAgentState('done');
      }
      return;
    }

    resetAgent();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setAgentState('recording');
    try {
      await startVoiceRecording();
    } catch (err: any) {
      setAgentState('idle');
      setAgentFeedback(err.message);
    }
  };

  const replayConfirmation = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (confirmationSpeech) speak(confirmationSpeech, detectedLanguage);
  };

  const speakItem = (item: ExtractedItem) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (item.speech) speak(item.speech, detectedLanguage);
  };

  const removeItem = (index: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setPendingItems((prev) => prev.filter((_, i) => i !== index));
  };

  const handleConfirm = async () => {
    if (pendingItems.length === 0) {
      Alert.alert('Nothing to add', 'All items were removed. Try speaking again.');
      resetAgent();
      return;
    }
    Speech.stop();
    setAgentState('saving');
    try {
      const result = await confirmAndSave(id as string, pendingItems);
      const savedList = result.saved?.join(', ') || '';
      const skippedMsg = result.skipped?.length
        ? `\nSkipped: ${result.skipped.join(', ')}`
        : '';
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setAgentFeedback(`✅ Added: ${savedList}${skippedMsg}`);
      setAgentState('done');
      loadAll();
    } catch (err: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setAgentFeedback(err.message);
      setAgentState('done');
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
        setItemName(''); setItemPrice(''); setItemQty(''); setItemUnit('kg');
        setShowManualAdd(false);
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
    return <View style={styles.center}><ActivityIndicator size="large" /></View>;
  }

  const isOpen = vendor?.status === 'open';

  const micIcon = agentState === 'recording'
    ? 'stop-circle'
    : agentState === 'processing'
    ? 'hourglass-outline'
    : 'mic';

  const micBg = agentState === 'recording' ? '#C0392B' : '#1D9E75';

  const micLabel = agentState === 'recording'
    ? 'Tap to stop'
    : agentState === 'processing'
    ? 'Processing...'
    : 'Tap and speak your stock';

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={0}
    >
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
        ref={scrollRef}
        contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh}
            tintColor="#1D9E75" colors={['#1D9E75']} />
        }
      >
        {/* ── AI Voice Agent card ──────────────────────── */}
        <View style={styles.agentCard}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4, justifyContent: 'center' }}>
            <Ionicons name="sparkles" size={16} color="#1D9E75" />
            <ThemedText type="defaultSemiBold">AI Voice Update</ThemedText>
          </View>
          <ThemedText style={{ fontSize: 12, opacity: 0.6, marginBottom: 18, textAlign: 'center' }}>
            Speak in any language — Hindi, English, Tamil, or mixed.
          </ThemedText>

          {agentState !== 'confirming' && agentState !== 'saving' && (
            <>
              <Pressable
                onPress={handleMicPress}
                disabled={agentState === 'processing'}
                style={[
                  styles.micCircle,
                  { backgroundColor: micBg },
                  agentState === 'processing' && { opacity: 0.7 },
                ]}
              >
                {agentState === 'processing' ? (
                  <ActivityIndicator size="large" color="#fff" />
                ) : (
                  <Ionicons name={micIcon as any} size={48} color="#fff" />
                )}
              </Pressable>

              <ThemedText style={{
                textAlign: 'center', marginTop: 12, fontSize: 13, fontWeight: '600',
                color: agentState === 'recording' ? '#C0392B' : '#1D9E75',
              }}>
                {micLabel}
              </ThemedText>

              {agentState === 'recording' && (
                <View style={[styles.recordingIndicator, { justifyContent: 'center' }]}>
                  <View style={styles.recordingDot} />
                  <ThemedText style={{ fontSize: 12, color: '#C0392B' }}>
                    Recording... tap to stop
                  </ThemedText>
                </View>
              )}
            </>
          )}

          {lastTranscript && (
            <View style={styles.transcriptBox}>
              <ThemedText style={{ fontSize: 10, opacity: 0.5, marginBottom: 2 }}>Heard:</ThemedText>
              <ThemedText style={{ fontSize: 12, fontStyle: 'italic' }}>"{lastTranscript}"</ThemedText>
            </View>
          )}

          {(agentState === 'confirming' || agentState === 'saving') && (
            <View style={{ width: '100%' }}>
              <Pressable onPress={replayConfirmation} style={styles.replayButton}>
                <Ionicons name="volume-high" size={22} color="#1D9E75" />
                <ThemedText style={{ color: '#1D9E75', fontWeight: '700', fontSize: 13 }}>
                  🔊 Play again
                </ThemedText>
              </Pressable>

              <ThemedText type="defaultSemiBold" style={{ marginBottom: 4, marginTop: 10, textAlign: 'center' }}>
                Is this correct?
              </ThemedText>

              {unclearNote ? (
                <View style={styles.warningBox}>
                  <Ionicons name="warning-outline" size={14} color="#633806" />
                  <ThemedText style={{ fontSize: 12, color: '#633806', flex: 1 }}>
                    {unclearNote}
                  </ThemedText>
                </View>
              ) : null}

              {pendingItems.map((item, index) => {
                const statusStyle = STATUS_STYLES[item.status] || STATUS_STYLES.available;
                const hasLowConfidence = item.confidence === 'low';
                return (
                  <View
                    key={index}
                    style={[
                      styles.confirmItemCard,
                      hasLowConfidence && styles.confirmItemCardWarn,
                    ]}
                  >
                    <View style={styles.confirmItemHeader}>
                      <Pressable onPress={() => speakItem(item)} style={styles.iconCircle} hitSlop={6}>
                        <ThemedText style={{ fontSize: 34 }}>{getIcon(item.name)}</ThemedText>
                      </Pressable>
                      <View style={{ flex: 1, marginLeft: 10 }}>
                        <ThemedText type="defaultSemiBold" style={{ textTransform: 'capitalize' }}>
                          {item.name}
                        </ThemedText>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
                          <View style={[styles.statusDot, { backgroundColor: statusStyle.dot }]} />
                          <ThemedText style={{ fontSize: 11, color: statusStyle.text }}>
                            {item.status.replace('_', ' ')}
                          </ThemedText>
                        </View>
                      </View>
                      <Pressable onPress={() => removeItem(index)} hitSlop={10} style={styles.removeButton}>
                        <Ionicons name="close-circle" size={30} color="#C0392B" />
                      </Pressable>
                    </View>

                    <View style={styles.confirmItemDetails}>
                      {item.price != null && (
                        <View style={styles.detailChip}>
                          <ThemedText style={{ fontSize: 16, fontWeight: '700', color: '#1D9E75' }}>
                            ₹{item.price}
                          </ThemedText>
                          <ThemedText style={{ fontSize: 12, opacity: 0.6 }}>/{item.unit}</ThemedText>
                        </View>
                      )}
                      {item.quantity != null && (
                        <View style={styles.detailChip}>
                          <ThemedText style={{ fontSize: 16, fontWeight: '700' }}>
                            {item.quantity}
                          </ThemedText>
                          <ThemedText style={{ fontSize: 12, opacity: 0.6 }}>{item.unit}</ThemedText>
                        </View>
                      )}
                      {item.quantity == null && item.status === 'low_stock' && (
                        <View style={styles.detailChip}>
                          <ThemedText style={{ fontSize: 12, color: '#633806' }}>limited stock</ThemedText>
                        </View>
                      )}
                    </View>

                    {hasLowConfidence && item.note && (
                      <ThemedText style={{ fontSize: 11, color: '#BA7517', marginTop: 4 }}>
                        ⚠ {item.note}
                      </ThemedText>
                    )}
                    {item.price == null && item.status !== 'sold_out' && (
                      <ThemedText style={{ fontSize: 11, color: '#C0392B', marginTop: 4 }}>
                        Price missing — this item will be skipped unless you add it manually.
                      </ThemedText>
                    )}
                  </View>
                );
              })}

              {pendingItems.length === 0 && (
                <ThemedText style={{ textAlign: 'center', opacity: 0.6, marginVertical: 12 }}>
                  All items removed. Try speaking again.
                </ThemedText>
              )}

              <Pressable
                onPress={handleConfirm}
                disabled={agentState === 'saving' || pendingItems.length === 0}
                style={[
                  styles.confirmButton,
                  (agentState === 'saving' || pendingItems.length === 0) && { opacity: 0.6 },
                ]}
              >
                {agentState === 'saving' ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <ActivityIndicator size="small" color="#fff" />
                    <ThemedText style={{ color: '#fff', fontWeight: '700' }}>Adding to stock...</ThemedText>
                  </View>
                ) : (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Ionicons name="checkmark-circle" size={26} color="#fff" />
                    <ThemedText style={{ color: '#fff', fontWeight: '700', fontSize: 16 }}>
                      Yes, add {pendingItems.length}
                    </ThemedText>
                  </View>
                )}
              </Pressable>

              <Pressable onPress={resetAgent} style={styles.retryButton}>
                <Ionicons name="mic-outline" size={22} color="#C0392B" />
                <ThemedText style={{ color: '#C0392B', fontWeight: '700', fontSize: 15 }}>
                  No, try again
                </ThemedText>
              </Pressable>
            </View>
          )}

          {agentFeedback && agentState === 'done' && (
            <View style={styles.agentFeedback}>
              <ThemedText style={{ fontSize: 13 }}>{agentFeedback}</ThemedText>
            </View>
          )}
          {agentState === 'done' && (
            <Pressable onPress={resetAgent} style={{ marginTop: 10, alignSelf: 'center' }}>
              <ThemedText style={{ fontSize: 12, color: '#1D9E75' }}>Tap mic to speak again</ThemedText>
            </Pressable>
          )}
        </View>

        {/* ── Manual add toggle ────────────────────────── */}
        <Pressable onPress={handleManualAddToggle} style={styles.manualToggle}>
          <Ionicons name={showManualAdd ? 'chevron-up' : 'chevron-down'} size={16} color="#1D9E75" />
          <ThemedText style={{ fontSize: 13, color: '#1D9E75', fontWeight: '600' }}>
            {showManualAdd ? 'Hide manual add' : 'Add item manually'}
          </ThemedText>
        </Pressable>

        {showManualAdd && (
          <View style={styles.addCard}>
            <ThemedText type="defaultSemiBold" style={{ marginBottom: 10 }}>Add manually</ThemedText>
            <TextInput
              placeholder="Item name (e.g. tomato)"
              placeholderTextColor="#999"
              value={itemName}
              onChangeText={setItemName}
              style={styles.input}
              returnKeyType="next"
            />
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
              <TextInput
                placeholder="Price (₹)"
                placeholderTextColor="#999"
                value={itemPrice}
                onChangeText={setItemPrice}
                keyboardType="numeric"
                style={[styles.input, { flex: 1 }]}
                returnKeyType="next"
              />
              <TextInput
                placeholder="Quantity"
                placeholderTextColor="#999"
                value={itemQty}
                onChangeText={setItemQty}
                keyboardType="numeric"
                style={[styles.input, { flex: 1 }]}
                returnKeyType="done"
                onSubmitEditing={handleAddItem}
              />
            </View>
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
        )}

        {/* ── Today's stock ────────────────────────────── */}
        <ThemedText type="defaultSemiBold">Today's stock</ThemedText>

        {items.map((item) => {
          const s = STATUS_STYLES[item.status] || STATUS_STYLES.available;
          const isSoldOut = item.status === 'sold_out';
          return (
            <View key={item.item_id} style={styles.itemCard}>
              <View style={styles.cardRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <ThemedText style={{ fontSize: 28 }}>{getIcon(item.name)}</ThemedText>
                  <ThemedText type="defaultSemiBold" style={{ textTransform: 'capitalize' }}>
                    {item.name}
                  </ThemedText>
                </View>
                <View style={[styles.badge, { backgroundColor: s.bg }]}>
                  <View style={[styles.statusDot, { backgroundColor: s.dot }]} />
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
            No items added yet today — use voice or manual form above.
          </ThemedText>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: { backgroundColor: '#04342C', paddingTop: 60, paddingHorizontal: 16, paddingBottom: 18 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerRightGroup: { flexDirection: 'row', alignItems: 'center', gap: 14, flexShrink: 0 },
  statusToggle: { alignItems: 'center', gap: 2 },
  agentCard: {
    backgroundColor: 'rgba(29,158,117,0.1)', borderRadius: 12,
    padding: 18, borderWidth: 1, borderColor: '#1D9E75', alignItems: 'center',
  },
  micCircle: {
    width: 120, height: 120, borderRadius: 60,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2, shadowRadius: 6, elevation: 5,
  },
  recordingIndicator: {
    flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10,
  },
  recordingDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#C0392B' },
  transcriptBox: {
    marginTop: 10, padding: 10, width: '100%',
    backgroundColor: 'rgba(150,150,150,0.06)',
    borderRadius: 8, borderLeftWidth: 2, borderLeftColor: '#1D9E75',
  },
  replayButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 8, backgroundColor: 'rgba(29,158,117,0.15)',
    borderRadius: 30, paddingVertical: 12, width: '100%',
    borderWidth: 1.5, borderColor: '#1D9E75',
  },
  warningBox: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 6,
    backgroundColor: '#FAEEDA', borderRadius: 8, padding: 10,
    marginTop: 10, marginBottom: 10, width: '100%',
  },
  confirmItemCard: {
    width: '100%', backgroundColor: 'rgba(150,150,150,0.08)',
    borderRadius: 10, padding: 12, marginBottom: 8,
    borderLeftWidth: 3, borderLeftColor: '#1D9E75',
  },
  confirmItemCardWarn: { borderLeftColor: '#BA7517' },
  confirmItemHeader: { flexDirection: 'row', alignItems: 'center' },
  iconCircle: {
    width: 54, height: 54, borderRadius: 27,
    backgroundColor: 'rgba(29,158,117,0.12)',
    alignItems: 'center', justifyContent: 'center',
  },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  removeButton: { marginLeft: 6 },
  confirmItemDetails: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 10 },
  detailChip: {
    flexDirection: 'row', alignItems: 'baseline', gap: 3,
    backgroundColor: 'rgba(29,158,117,0.1)',
    paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10,
  },
  badge: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8,
  },
  confirmButton: {
    width: '100%', backgroundColor: '#1D9E75', borderRadius: 12,
    paddingVertical: 16, alignItems: 'center', marginTop: 12,
  },
  retryButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 8, marginTop: 12, paddingVertical: 10,
  },
  agentFeedback: {
    marginTop: 10, padding: 10, width: '100%',
    backgroundColor: 'rgba(150,150,150,0.08)', borderRadius: 8,
  },
  manualToggle: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 6, paddingVertical: 10,
  },
  addCard: { backgroundColor: 'rgba(150,150,150,0.08)', borderRadius: 12, padding: 14 },
  input: {
    backgroundColor: '#fff', borderRadius: 8,
    paddingHorizontal: 12, paddingVertical: 9, fontSize: 13,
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
  soldOutButton: {
    flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 10, alignSelf: 'flex-start',
  },
});