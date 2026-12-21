import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Platform,
  Pressable,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  View
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  clearSession,
  createTransactionApi,
  DEFAULT_SERVER_URL,
  fetchFinanceSnapshotApi,
  fetchMikrotikRealtimeApi,
  getSavedSession,
  loginApi,
  saveEmployeeApi,
  saveServerUrl,
  saveSession,
  sendPlnTokenWaApi,
  toggleMikrotikRouterApi
} from './src/api';
import type {
  MobileDebt,
  MobileEmployee,
  MobileMikrotikRealtime,
  MobileMikrotikRouter,
  MobilePayslipDetails,
  MobilePlnTokenDetails,
  MobileTransaction,
  MobileUser,
  TransactionJenis
} from './src/types';
import { THEME } from './src/theme';
import LoginScreen from './src/screens/LoginScreen';
import DashboardScreen from './src/screens/DashboardScreen';
import MutationsScreen from './src/screens/MutationsScreen';
import EmployeesScreen from './src/screens/EmployeesScreen';
import MikrotikScreen from './src/screens/MikrotikScreen';

type TabKey = 'dasbor' | 'mutasi' | 'karyawan' | 'mikrotik';

const TAB_ITEMS: Array<{
  key: TabKey;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  iconActive: keyof typeof Ionicons.glyphMap;
}> = [
  { key: 'dasbor', label: 'Dasbor', icon: 'grid-outline', iconActive: 'grid' },
  {
    key: 'mutasi',
    label: 'Mutasi Kas',
    icon: 'swap-horizontal-outline',
    iconActive: 'swap-horizontal'
  },
  { key: 'karyawan', label: 'Karyawan', icon: 'people-outline', iconActive: 'people' },
  {
    key: 'mikrotik',
    label: 'MikroTik',
    icon: 'hardware-chip-outline',
    iconActive: 'hardware-chip'
  }
];

function MainApp() {
  const insets = useSafeAreaInsets();
  const [booting, setBooting] = useState(true);
  const [serverUrl, setServerUrl] = useState(DEFAULT_SERVER_URL);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<MobileUser | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('dasbor');

  const [transactions, setTransactions] = useState<MobileTransaction[]>([]);
  const [employees, setEmployees] = useState<MobileEmployee[]>([]);
  const [debts, setDebts] = useState<MobileDebt[]>([]);
  const [refreshingFinance, setRefreshingFinance] = useState(false);

  const [mikrotikData, setMikrotikData] = useState<MobileMikrotikRealtime | null>(null);
  const [loadingMikrotik, setLoadingMikrotik] = useState(false);
  const [mikrotikError, setMikrotikError] = useState('');

  const fadeAnim = useRef(new Animated.Value(1)).current;

  const headerTopPad =
    Math.max(insets.top, Platform.OS === 'android' ? RNStatusBar.currentHeight || 24 : 0) + 12;
  const tabBottomPad = Math.max(insets.bottom, 10);

  const switchTab = (next: TabKey) => {
    if (next === activeTab) return;
    fadeAnim.setValue(0.35);
    setActiveTab(next);
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 210,
      useNativeDriver: true
    }).start();
  };

  const handleLogout = useCallback(async () => {
    await clearSession();
    setToken(null);
    setUser(null);
    setTransactions([]);
    setEmployees([]);
    setDebts([]);
    setMikrotikData(null);
  }, []);

  const loadFinance = useCallback(
    async (baseUrl: string, authToken: string) => {
      setRefreshingFinance(true);
      try {
        const res = await fetchFinanceSnapshotApi(baseUrl, authToken);
        setTransactions(Array.isArray(res.transactions) ? res.transactions : []);
        setEmployees(Array.isArray(res.employees) ? res.employees : []);
        setDebts(Array.isArray(res.debts) ? res.debts : []);
      } catch (err: any) {
        if (err?.status === 401) {
          await handleLogout();
        }
      } finally {
        setRefreshingFinance(false);
      }
    },
    [handleLogout]
  );

  const loadMikrotik = useCallback(
    async (baseUrl: string, authToken: string) => {
      setLoadingMikrotik(true);
      setMikrotikError('');
      try {
        const res = await fetchMikrotikRealtimeApi(baseUrl, authToken);
        setMikrotikData(res);
      } catch (err: any) {
        if (err?.status === 401) {
          await handleLogout();
        } else {
          setMikrotikError(err?.message || 'Tidak dapat memuat sesi MikroTik.');
        }
      } finally {
        setLoadingMikrotik(false);
      }
    },
    [handleLogout]
  );

  useEffect(() => {
    (async () => {
      try {
        const saved = await getSavedSession();
        setServerUrl(saved.serverUrl);
        if (saved.token && saved.user) {
          setToken(saved.token);
          setUser(saved.user);
          await loadFinance(saved.serverUrl, saved.token);
        }
      } finally {
        setBooting(false);
      }
    })();
  }, [loadFinance]);

  useEffect(() => {
    if (!token || activeTab !== 'mikrotik') return;
    void loadMikrotik(serverUrl, token);
    const timer = setInterval(() => {
      void loadMikrotik(serverUrl, token);
    }, 6000);
    return () => clearInterval(timer);
  }, [activeTab, loadMikrotik, serverUrl, token]);

  const handleLogin = async (nextUrl: string, username: string, password: string) => {
    const cleanUrl = await saveServerUrl(nextUrl);
    setServerUrl(cleanUrl);
    const res = await loginApi(cleanUrl, username, password);
    await saveSession(res.token, res.user);
    setToken(res.token);
    setUser(res.user);
    setTransactions(Array.isArray(res.transactions) ? res.transactions : []);
    setEmployees(Array.isArray(res.employees) ? res.employees : []);
    setDebts(Array.isArray(res.debts) ? res.debts : []);
    setActiveTab('dasbor');
  };

  const handleCreateTransaction = async (payload: {
    tanggal: string;
    ket: string;
    jenis: TransactionJenis;
    nominal: number;
    isEncrypted?: boolean;
    payslipDetails?: MobilePayslipDetails;
    sendPayslipWa?: boolean;
    updatedEmployeeWa?: { nama: string; cabang: string; noWa: string };
    plnDetails?: MobilePlnTokenDetails;
    sendPlnWa?: boolean;
  }) => {
    if (!token) return;
    await createTransactionApi(serverUrl, token, payload);
    await loadFinance(serverUrl, token);

    if (
      payload.jenis === 'Kirim Token Listrik PLN' &&
      payload.sendPlnWa &&
      payload.plnDetails?.noWa
    ) {
      try {
        await sendPlnTokenWaApi(serverUrl, token, {
          receiver: payload.plnDetails.noWa,
          tanggal: payload.tanggal,
          keterangan: payload.ket,
          plnDetails: payload.plnDetails
        });
        Alert.alert(
          'Berhasil & WA Terkirim',
          `Transaksi tersimpan & Token PLN dikirim ke WA ${payload.plnDetails.noWa}.`
        );
      } catch (err: any) {
        Alert.alert(
          'Mutasi Tersimpan (WA Gagal)',
          err?.message || 'Mutasi sudah tercatat di MySQL, namun pengiriman WA gagal.'
        );
      }
    }
  };

  const handleSaveEmployee = async (payload: {
    id?: number;
    originalNama?: string;
    nama: string;
    jabatan: string;
    noWa: string;
    status: string;
  }) => {
    if (!token) return;
    await saveEmployeeApi(serverUrl, token, payload);
    await loadFinance(serverUrl, token);
  };

  const handleToggleRouter = async (router: MobileMikrotikRouter) => {
    if (!token) return;
    await toggleMikrotikRouterApi(serverUrl, token, router.id, !router.isEnabled);
    await loadMikrotik(serverUrl, token);
  };

  if (booting) {
    return (
      <View style={styles.bootWrap}>
        <StatusBar style="dark" />
        <ActivityIndicator size="large" color={THEME.orange} />
        <Text style={styles.bootText}>Memuat HYPERBOOST Finance...</Text>
      </View>
    );
  }

  if (!token || !user) {
    return (
      <View style={styles.flex}>
        <StatusBar style="light" backgroundColor={THEME.blueDeep} />
        <LoginScreen onLogin={handleLogin} />
      </View>
    );
  }

  const headerTitle =
    activeTab === 'dasbor'
      ? 'Dasbor Saldo & Mutasi'
      : activeTab === 'mutasi'
      ? 'Mutasi Kas'
      : activeTab === 'karyawan'
      ? 'Data Karyawan'
      : 'MikroTik Session';

  const canCreateTransaction =
    user.role.toLowerCase() === 'superadmin' ||
    user.permissions?.actions?.createTransaction !== false;

  const canManageEmployees =
    user.role.toLowerCase() === 'superadmin' ||
    user.permissions?.actions?.manageEmployees !== false;

  return (
    <View style={styles.root}>
      <StatusBar style="light" backgroundColor={THEME.blueDark} />
      {/* Top Orange-Blue Header with Safe Area Padding */}
      <LinearGradient
        colors={[THEME.blueDark, THEME.blue]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={[styles.header, { paddingTop: headerTopPad }]}
      >
        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {headerTitle}
          </Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            {user.username} · {user.role} · Cabang {user.cabang}
          </Text>
        </View>
        <Pressable
          onPress={() =>
            Alert.alert('Keluar Akun?', 'Anda yakin ingin logout dari aplikasi?', [
              { text: 'Batal', style: 'cancel' },
              { text: 'Logout', style: 'destructive', onPress: () => void handleLogout() }
            ])
          }
          style={styles.logoutBtn}
        >
          <Ionicons name="log-out-outline" size={20} color={THEME.white} />
        </Pressable>
      </LinearGradient>

      {/* Animated Content */}
      <Animated.View style={[styles.body, { opacity: fadeAnim }]}>
        {activeTab === 'dasbor' ? (
          <DashboardScreen
            user={user}
            transactions={transactions}
            debts={debts}
            refreshing={refreshingFinance}
            onRefresh={() => void loadFinance(serverUrl, token)}
            onOpenMutations={() => switchTab('mutasi')}
            onOpenMikrotik={() => switchTab('mikrotik')}
          />
        ) : activeTab === 'mutasi' ? (
          <MutationsScreen
            user={user}
            employees={employees}
            transactions={transactions}
            refreshing={refreshingFinance}
            onRefresh={() => void loadFinance(serverUrl, token)}
            canCreate={canCreateTransaction}
            onCreateTransaction={handleCreateTransaction}
          />
        ) : activeTab === 'karyawan' ? (
          <EmployeesScreen
            cabang={user.cabang}
            employees={employees}
            refreshing={refreshingFinance}
            onRefresh={() => void loadFinance(serverUrl, token)}
            canManage={canManageEmployees}
            onSaveEmployee={handleSaveEmployee}
          />
        ) : (
          <MikrotikScreen
            data={mikrotikData}
            loading={loadingMikrotik}
            errorMsg={mikrotikError}
            onRefresh={() => void loadMikrotik(serverUrl, token)}
            onToggleRouter={handleToggleRouter}
          />
        )}
      </Animated.View>

      {/* Bottom Tab Navigation */}
      <View style={[styles.tabBar, { paddingBottom: tabBottomPad }]}>
        {TAB_ITEMS.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              onPress={() => switchTab(tab.key)}
              style={styles.tabItem}
            >
              <View style={[styles.tabIconWrap, active && styles.tabIconWrapActive]}>
                <Ionicons
                  name={active ? tab.iconActive : tab.icon}
                  size={20}
                  color={active ? THEME.white : THEME.textMuted}
                />
              </View>
              <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <MainApp />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  root: { flex: 1, backgroundColor: THEME.blueDark },
  bootWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.bg,
    gap: 10
  },
  bootText: { fontSize: 13.5, fontWeight: '700', color: THEME.textSecondary },
  header: {
    paddingHorizontal: 18,
    paddingBottom: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12
  },
  headerTextWrap: { flex: 1 },
  headerTitle: { color: THEME.white, fontSize: 18.5, fontWeight: '800' },
  headerSub: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 11.5,
    marginTop: 2,
    fontWeight: '500'
  },
  logoutBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  body: { flex: 1, backgroundColor: THEME.bg },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: THEME.white,
    borderTopWidth: 1,
    borderTopColor: THEME.border,
    paddingHorizontal: 8,
    paddingTop: 8
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4
  },
  tabIconWrap: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 12
  },
  tabIconWrapActive: {
    backgroundColor: THEME.orange
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.textMuted
  },
  tabLabelActive: {
    color: THEME.blueDark
  }
});
