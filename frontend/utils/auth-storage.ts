import * as SecureStore from 'expo-secure-store';

export type StoredUser = {
  id: string;
  role: 'buyer' | 'vendor';
  name?: string;
};

const KEY = 'vendoraa_user';

export async function saveUser(user: StoredUser) {
  await SecureStore.setItemAsync(KEY, JSON.stringify(user));
}

export async function getUser(): Promise<StoredUser | null> {
  const raw = await SecureStore.getItemAsync(KEY);
  return raw ? JSON.parse(raw) : null;
}

export async function clearUser() {
  await SecureStore.deleteItemAsync(KEY);
}