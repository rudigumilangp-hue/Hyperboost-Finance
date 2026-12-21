import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { THEME } from '../theme';
import { DEFAULT_SERVER_URL } from '../api';

interface LoginScreenProps {
  onLogin: (serverUrl: string, username: string, password: string) => Promise<void>;
}

export default function LoginScreen({ onLogin }: LoginScreenProps) {
  const insets = useSafeAreaInsets();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const topPad = Math.max(insets.top, Platform.OS === 'android' ? RNStatusBar.currentHeight || 24 : 0) + 20;
  const bottomPad = Math.max(insets.bottom, 24) + 12;

  const handleSubmit = async () => {
    setErrorMsg('');
    if (!username.trim() || !password) {
      setErrorMsg('Username dan password wajib diisi.');
      return;
    }
    setLoading(true);
    try {
      await onLogin(DEFAULT_SERVER_URL, username.trim(), password);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal masuk ke server. Periksa koneksi internet Anda.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <LinearGradient
        colors={[THEME.blueDeep, THEME.blueDark, THEME.orange]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.gradientBg}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingTop: topPad, paddingBottom: bottomPad }
          ]}
          keyboardShouldPersistTaps="handled"
        >
          {/* Brand Header */}
          <View style={styles.brandHeader}>
            <View style={styles.logoCircle}>
              <Image
                source={require('../../assets/icon.png')}
                style={styles.logoImg}
                resizeMode="cover"
              />
            </View>
            <Text style={styles.brandTitle}>
              HYPER<Text style={{ color: '#FFD1A9' }}>BOOST</Text>
            </Text>
            <Text style={styles.brandSubtitle}>
              Finance &amp; MikroTik Monitoring Mobile
            </Text>
          </View>

          {/* Login Card */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Masuk ke Akun Anda</Text>
            <Text style={styles.cardDesc}>
              Gunakan username dan password akun cabang Anda.
            </Text>

            {errorMsg ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={18} color={THEME.roseDark} />
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            ) : null}

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Username</Text>
              <View style={styles.inputRow}>
                <Ionicons name="person-outline" size={18} color={THEME.textMuted} />
                <TextInput
                  value={username}
                  onChangeText={setUsername}
                  placeholder="Contoh: admin_garut"
                  placeholderTextColor={THEME.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={styles.input}
                />
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Password</Text>
              <View style={styles.inputRow}>
                <Ionicons name="lock-closed-outline" size={18} color={THEME.textMuted} />
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  placeholder="Masukkan password"
                  placeholderTextColor={THEME.textMuted}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  style={styles.input}
                />
                <Pressable onPress={() => setShowPassword((prev) => !prev)} hitSlop={8}>
                  <Ionicons
                    name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                    size={19}
                    color={THEME.textSecondary}
                  />
                </Pressable>
              </View>
            </View>

            <Pressable
              onPress={handleSubmit}
              disabled={loading}
              style={({ pressed }) => [
                styles.submitWrap,
                pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] }
              ]}
            >
              <LinearGradient
                colors={[THEME.orange, THEME.orangeDark]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.submitBtn}
              >
                {loading ? (
                  <ActivityIndicator color={THEME.white} size="small" />
                ) : (
                  <>
                    <Text style={styles.submitText}>Masuk ke Aplikasi</Text>
                    <Ionicons name="arrow-forward" size={18} color={THEME.white} />
                  </>
                )}
              </LinearGradient>
            </Pressable>
          </View>
        </ScrollView>
      </LinearGradient>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gradientBg: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20
  },
  brandHeader: {
    alignItems: 'center',
    marginBottom: 24
  },
  logoCircle: {
    width: 78,
    height: 78,
    borderRadius: 22,
    overflow: 'hidden',
    backgroundColor: THEME.blueDark,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.65)',
    marginBottom: 14,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6
  },
  logoImg: {
    width: '100%',
    height: '100%'
  },
  brandTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: THEME.white,
    letterSpacing: 1
  },
  brandSubtitle: {
    fontSize: 13,
    color: 'rgba(255,255,255,0.88)',
    marginTop: 4,
    fontWeight: '500'
  },
  card: {
    backgroundColor: THEME.white,
    borderRadius: 26,
    padding: 22,
    shadowColor: '#0F172A',
    shadowOpacity: 0.18,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8
  },
  cardTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: THEME.text
  },
  cardDesc: {
    fontSize: 12.5,
    color: THEME.textSecondary,
    marginTop: 4,
    marginBottom: 18
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: THEME.roseLight,
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 12,
    padding: 10,
    marginBottom: 14
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    color: THEME.roseDark,
    fontWeight: '600'
  },
  fieldGroup: {
    marginBottom: 14
  },
  label: {
    fontSize: 12.5,
    fontWeight: '700',
    color: THEME.text,
    marginBottom: 6
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: THEME.surfaceAlt,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    minHeight: 48
  },
  input: {
    flex: 1,
    fontSize: 14,
    color: THEME.text,
    paddingVertical: 10
  },
  submitWrap: {
    marginTop: 6,
    borderRadius: 16,
    overflow: 'hidden'
  },
  submitBtn: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  submitText: {
    color: THEME.white,
    fontSize: 15,
    fontWeight: '800'
  }
});
