import { useEffect, useState } from 'react';
import { StyleSheet, View, TextInput, Pressable, ActivityIndicator, Alert, ScrollView } from 'react-native';
import { useRouter, Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/themed-text';
import { API_BASE_URL } from '@/utils/config';
import { getUser, saveUser, clearUser } from '@/utils/auth-storage';

export default function ProfileScreen() {
  const router = useRouter();
  const [userId, setUserId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [score, setScore] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const stored = await getUser();
      if (!stored) {
        router.replace('/onboarding');
        return;
      }
      setUserId(stored.id);
      fetch(`${API_BASE_URL}/buyers/${stored.id}`)
        .then((r) => r.json())
        .then((data) => {
          setName(data.name || '');
          setPhone(data.phone_number || '');
          setScore(data.reliability_score);
          setLoading(false);
        })
        .catch(() => setLoading(false));
    })();
  }, []);

  const handleSave = async () => {
    if (!userId) return;
    setSaving(true);
    try {
      await fetch(`${API_BASE_URL}/buyers/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() }),
      });
      const stored = await getUser();
      if (stored) await saveUser({ ...stored, name: name.trim() });
      Alert.alert('Saved', 'Your profile has been updated.');
    } catch (err: any) {
      Alert.alert('Error', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = () => {
    Alert.alert('Log out?', 'You can log back in anytime with your phone number.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log out',
        style: 'destructive',
        onPress: async () => {
          await clearUser();
          router.replace('/onboarding');
        },
      },
    ]);
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.header}>
        <Ionicons name="arrow-back" size={22} color="#fff" onPress={() => router.back()} />
        <ThemedText type="title" style={{ color: '#fff', marginTop: 8 }}>
          Your profile
        </ThemedText>
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
        <View style={styles.avatarWrap}>
          <View style={styles.avatar}>
            <ThemedText style={{ fontSize: 26, color: '#fff', fontWeight: '700' }}>
              {(name || phone || '?').charAt(0).toUpperCase()}
            </ThemedText>
          </View>
        </View>

        <View>
          <ThemedText style={{ fontSize: 12, opacity: 0.6, marginBottom: 6 }}>Name</ThemedText>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Your name"
            placeholderTextColor="#999"
            style={styles.input}
          />
        </View>

        <View>
          <ThemedText style={{ fontSize: 12, opacity: 0.6, marginBottom: 6 }}>Phone number</ThemedText>
          <View style={[styles.input, styles.disabledInput]}>
            <ThemedText>{phone}</ThemedText>
          </View>
        </View>

        {score != null && (
          <View>
            <ThemedText style={{ fontSize: 12, opacity: 0.6, marginBottom: 6 }}>Reliability score</ThemedText>
            <ThemedText style={{ fontSize: 16, fontWeight: '600' }}>{score.toFixed(1)} / 1.0</ThemedText>
          </View>
        )}

        <Pressable onPress={handleSave} disabled={saving} style={styles.saveButton}>
          {saving ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <ThemedText style={{ color: '#fff', fontWeight: '600' }}>Save changes</ThemedText>
          )}
        </Pressable>

        <Pressable onPress={handleLogout} style={styles.logoutButton}>
          <Ionicons name="log-out-outline" size={18} color="#fff" />
          <ThemedText style={{ color: '#fff', fontWeight: '600' }}>Log out</ThemedText>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: { backgroundColor: '#04342C', paddingTop: 60, paddingHorizontal: 16, paddingBottom: 18 },
  avatarWrap: { alignItems: 'center', marginVertical: 8 },
  avatar: {
    width: 110, height: 110, borderRadius: 55, backgroundColor: '#1D9E75',
    alignItems: 'center', justifyContent: 'center',
  },
  input: {
    backgroundColor: 'rgba(150,150,150,0.08)', borderRadius: 10,
    paddingHorizontal: 14, paddingVertical: 12, fontSize: 14, color: '#fff',
  },
  disabledInput: { opacity: 0.6 },
  saveButton: {
    backgroundColor: '#1D9E75', borderRadius: 10, paddingVertical: 13,
    alignItems: 'center', marginTop: 8,
  },
  logoutButton: {
    flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6,
    backgroundColor: '#C0392B', borderRadius: 10, paddingVertical: 13, marginTop: 4,
  },
});