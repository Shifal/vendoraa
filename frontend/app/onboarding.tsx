import { useState } from 'react';
import { StyleSheet, View, TextInput, Pressable, ActivityIndicator, Alert, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { ThemedText } from '@/components/themed-text';
import { API_BASE_URL } from '@/utils/config';
import { saveUser } from '@/utils/auth-storage';
import VendoraaLogo from '@/components/vendoraa-logo';

const CATEGORIES = ['vegetables', 'fruits', 'food', 'chai', 'other'];

export default function OnboardingScreen() {
  const router = useRouter();
  const [role, setRole] = useState<'buyer' | 'vendor' | null>(null);
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('vegetables');
  const [loading, setLoading] = useState(false);

  const handleContinue = async () => {
    if (!role) {
      Alert.alert('Pick one', 'Are you a buyer or a vendor?');
      return;
    }
    if (phone.trim().length < 10) {
      Alert.alert('Invalid number', 'Enter a valid phone number.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/identify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone_number: phone.trim(),
          role,
          name: name.trim() || undefined,
          category: role === 'vendor' ? category : undefined,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        Alert.alert('Could not continue', data.detail || 'Something went wrong');
        setLoading(false);
        return;
      }

      await saveUser({ id: data.id, role: data.role, name: data.name });

      if (data.role === 'buyer') {
        router.replace('/(tabs)');
      } else {
        router.replace(`/vendor-app/${data.id}`);
      }
    } catch (err: any) {
      Alert.alert('Network error', err.message);
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: '#04342C' }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Logo — always visible at top, never moves */}
        <View style={styles.logoSection}>
          <VendoraaLogo size={82} />
          <ThemedText type="title" style={{ color: '#fff', marginTop: 14, marginBottom: 4 }}>
            vendoraa
          </ThemedText>
          <ThemedText style={{ color: '#5DCAA5', fontSize: 13 }}>
            your street market, live
          </ThemedText>
        </View>

        {/* Divider */}
        <View style={styles.divider} />

        {/* Role selection */}
        <ThemedText style={{ color: '#fff', marginBottom: 10 }}>I am a...</ThemedText>
        <View style={styles.roleRow}>
          <Pressable
            onPress={() => setRole('buyer')}
            style={[styles.roleCard, role === 'buyer' && styles.roleCardActive]}
          >
            <ThemedText style={{ color: role === 'buyer' ? '#04342C' : '#fff', fontWeight: '600' }}>
              🛒 Buyer
            </ThemedText>
            <ThemedText style={{ color: role === 'buyer' ? '#04342C' : '#9FE1CB', fontSize: 11, marginTop: 4 }}>
              Find vendors near me
            </ThemedText>
          </Pressable>
          <Pressable
            onPress={() => setRole('vendor')}
            style={[styles.roleCard, role === 'vendor' && styles.roleCardActive]}
          >
            <ThemedText style={{ color: role === 'vendor' ? '#04342C' : '#fff', fontWeight: '600' }}>
              🛖 Vendor
            </ThemedText>
            <ThemedText style={{ color: role === 'vendor' ? '#04342C' : '#9FE1CB', fontSize: 11, marginTop: 4 }}>
              Sell at my stall
            </ThemedText>
          </Pressable>
        </View>

        {/* Form — only shows after role picked */}
        {role && (
          <View style={styles.formSection}>
            <TextInput
              placeholder="Phone number"
              placeholderTextColor="#888"
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              style={styles.input}
            />

            {role === 'vendor' && (
              <>
                <TextInput
                  placeholder="Stall name (optional)"
                  placeholderTextColor="#888"
                  value={name}
                  onChangeText={setName}
                  style={styles.input}
                />
                <ThemedText style={{ color: '#fff', marginTop: 4, marginBottom: 10 }}>
                  What do you sell?
                </ThemedText>
                <View style={styles.categoryRow}>
                  {CATEGORIES.map((cat) => (
                    <Pressable
                      key={cat}
                      onPress={() => setCategory(cat)}
                      style={[styles.categoryChip, category === cat && styles.categoryChipActive]}
                    >
                      <ThemedText
                        style={{
                          fontSize: 12,
                          color: category === cat ? '#04342C' : '#fff',
                          textTransform: 'capitalize',
                        }}
                      >
                        {cat}
                      </ThemedText>
                    </Pressable>
                  ))}
                </View>
              </>
            )}

            <Pressable onPress={handleContinue} disabled={loading} style={styles.continueButton}>
              {loading ? (
                <ActivityIndicator size="small" color="#04342C" />
              ) : (
                <ThemedText style={{ color: '#04342C', fontWeight: '700', fontSize: 14 }}>
                  Continue →
                </ThemedText>
              )}
            </Pressable>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    flexGrow: 1,
    padding: 24,
    paddingTop: 80,
    paddingBottom: 40,
  },
  logoSection: {
    alignItems: 'center',
    marginBottom: 28,
  },
  divider: {
    height: 1,
    backgroundColor: 'rgba(93,202,165,0.2)',
    marginBottom: 24,
  },
  roleRow: { flexDirection: 'row', gap: 12, marginBottom: 24 },
  roleCard: {
    flex: 1, paddingVertical: 16, borderRadius: 12, alignItems: 'center',
    borderWidth: 1, borderColor: '#1D9E75',
  },
  roleCardActive: { backgroundColor: '#5DCAA5' },
  formSection: { gap: 0 },
  input: {
    backgroundColor: '#fff', borderRadius: 10, paddingHorizontal: 14,
    paddingVertical: 12, fontSize: 14, marginBottom: 12,
  },
  categoryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 20 },
  categoryChip: {
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20,
    borderWidth: 1, borderColor: '#1D9E75',
  },
  categoryChipActive: { backgroundColor: '#5DCAA5' },
  continueButton: {
    backgroundColor: '#5DCAA5', borderRadius: 10, paddingVertical: 14,
    alignItems: 'center', marginTop: 8,
  },
});