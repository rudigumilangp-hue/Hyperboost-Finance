import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { formatBitsPerSec, formatDataBytes, THEME } from '../theme';
import type { MobileMikrotikRealtime, MobileMikrotikRouter } from '../types';

interface MikrotikScreenProps {
  data: MobileMikrotikRealtime | null;
  loading: boolean;
  errorMsg: string;
  onRefresh: () => void;
  onToggleRouter: (router: MobileMikrotikRouter) => Promise<void>;
}

export default function MikrotikScreen({
  data,
  loading,
  errorMsg,
  onRefresh,
  onToggleRouter
}: MikrotikScreenProps) {
  const [search, setSearch] = useState('');
  const [togglingId, setTogglingId] = useState<number | null>(null);

  const routers = data?.routers || [];
  const branchTraffic = data?.branchTraffic || [];
  const sessions = data?.sessions || [];
  const canManage = Boolean(data?.canManage);

  const filteredSessions = sessions.filter((s) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      s.pppoeUser.toLowerCase().includes(q) ||
      (s.customerLabel || '').toLowerCase().includes(q) ||
      s.cabang.toLowerCase().includes(q) ||
      s.address.toLowerCase().includes(q)
    );
  });

  const handleToggle = (rt: MobileMikrotikRouter) => {
    Alert.alert(
      rt.isEnabled ? 'Matikan Sementara?' : 'Aktifkan Router?',
      rt.isEnabled
        ? `Router "${rt.namaRouter}" akan di-Off sementara (maintenance) tanpa menghapus datanya.`
        : `Aktifkan kembali monitoring untuk "${rt.namaRouter}"?`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: rt.isEnabled ? 'Matikan (Off)' : 'Aktifkan (On)',
          onPress: async () => {
            setTogglingId(rt.id);
            try {
              await onToggleRouter(rt);
            } catch (err: any) {
              Alert.alert('Gagal', err?.message || 'Tidak dapat mengubah status router.');
            } finally {
              setTogglingId(null);
            }
          }
        }
      ]
    );
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={loading}
          onRefresh={onRefresh}
          colors={[THEME.orange, THEME.blue]}
        />
      }
    >
      {errorMsg ? (
        <View style={styles.errorBox}>
          <Ionicons name="alert-circle" size={18} color={THEME.roseDark} />
          <Text style={styles.errorText}>{errorMsg}</Text>
        </View>
      ) : null}

      {/* Summary Banner */}
      <LinearGradient
        colors={[THEME.blueDeep, THEME.blue]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={styles.summaryBanner}
      >
        <View>
          <Text style={styles.summaryLabel}>Total User / IP Aktif</Text>
          <Text style={styles.summaryValue}>
            {data?.totals.totalActivePppoe ?? 0} Aktif
          </Text>
          <Text style={styles.summarySub}>
            {data?.totals.onlineRouters ?? 0} / {data?.totals.totalRouters ?? 0} Router Online
          </Text>
        </View>
        <View style={styles.summaryRight}>
          <Text style={styles.trafficPill}>↓ {formatBitsPerSec(data?.totals.totalTxBps || 0)}</Text>
          <Text style={[styles.trafficPill, { backgroundColor: THEME.orange }]}>
            ↑ {formatBitsPerSec(data?.totals.totalRxBps || 0)}
          </Text>
        </View>
      </LinearGradient>

      {/* Router Indicator Cards (Separated per router with Uptime + Off/On) */}
      <Text style={styles.sectionTitle}>Indikator Router Cabang</Text>
      {routers.length === 0 ? (
        <View style={styles.emptyCard}>
          <Ionicons name="hardware-chip-outline" size={28} color={THEME.textMuted} />
          <Text style={styles.emptyText}>Belum ada router MikroTik terhubung.</Text>
        </View>
      ) : (
        routers.map((rt, idx) => {
          const isDisabled = !rt.isEnabled;
          const isOnline = rt.isEnabled && rt.lastStatus === 'Online';
          const gradColors: [string, string] = isDisabled
            ? ['#475569', '#334155']
            : idx % 2 === 0
            ? [THEME.blue, THEME.blueDark]
            : [THEME.orange, THEME.orangeDark];
          return (
            <LinearGradient
              key={rt.id}
              colors={gradColors}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.routerCard}
            >
              <View style={styles.routerTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.routerName}>{rt.namaRouter}</Text>
                  <Text style={styles.routerMeta}>
                    Cabang {rt.cabang} · {rt.monitoringMode === 'ip_static' ? 'IP Static' : 'PPPoE'} ·{' '}
                    {isDisabled ? 'Maintenance / Off' : isOnline ? `${rt.activeCount} Aktif` : rt.lastStatus}
                  </Text>
                </View>

                {canManage ? (
                  <Pressable
                    onPress={() => handleToggle(rt)}
                    disabled={togglingId === rt.id}
                    style={[
                      styles.toggleBtn,
                      { backgroundColor: rt.isEnabled ? 'rgba(255,255,255,0.22)' : THEME.emerald }
                    ]}
                  >
                    {togglingId === rt.id ? (
                      <ActivityIndicator size="small" color={THEME.white} />
                    ) : (
                      <>
                        <Ionicons name="power" size={13} color={THEME.white} />
                        <Text style={styles.toggleText}>{rt.isEnabled ? 'Off' : 'On'}</Text>
                      </>
                    )}
                  </Pressable>
                ) : null}
              </View>

              <View style={styles.routerStats}>
                <Text style={styles.routerBps}>
                  {isDisabled ? 'Standby Maintenance' : `↓ ${formatBitsPerSec(rt.txBps)}  ·  ↑ ${formatBitsPerSec(rt.rxBps)}`}
                </Text>
              </View>

              <View style={styles.routerUptimeRow}>
                <Ionicons name="time-outline" size={13} color="rgba(255,255,255,0.88)" />
                <Text style={styles.routerUptimeText}>
                  {isDisabled
                    ? 'Server Monitor: Dimatikan sementara'
                    : isOnline
                    ? `Uptime Monitor: ${rt.monitorUptime && rt.monitorUptime !== '-' ? rt.monitorUptime : 'Baru terhubung'}`
                    : 'Server Monitor: Terputus'}
                </Text>
              </View>
            </LinearGradient>
          );
        })
      )}

      {/* Per-Branch Data Usage */}
      {branchTraffic.length > 0 ? (
        <>
          <Text style={styles.sectionTitle}>Data Usage per Cabang</Text>
          {branchTraffic.map((br) => (
            <View key={br.cabang} style={styles.branchCard}>
              <View style={styles.branchHeader}>
                <Text style={styles.branchName}>Cabang {br.cabang}</Text>
                <Text style={styles.branchTotal}>
                  {formatDataBytes(br.totalRxBytes + br.totalTxBytes)}
                </Text>
              </View>
              <Text style={styles.branchSub}>
                {br.totalActiveUsers} aktif · ↓ {formatBitsPerSec(br.currentTxBps)} · ↑{' '}
                {formatBitsPerSec(br.currentRxBps)}
              </Text>
            </View>
          ))}
        </>
      ) : null}

      {/* Active Sessions */}
      <Text style={styles.sectionTitle}>Sesi Aktif ({filteredSessions.length})</Text>
      <View style={styles.searchBox}>
        <Ionicons name="search" size={17} color={THEME.textMuted} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Cari user PPPoE, IP Static, atau cabang..."
          placeholderTextColor={THEME.textMuted}
          style={styles.searchInput}
        />
      </View>

      {filteredSessions.slice(0, 40).map((sess) => (
        <View key={sess.key} style={styles.sessionCard}>
          <View style={styles.sessionTop}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sessionUser}>
                {sess.customerLabel && sess.customerLabel !== sess.pppoeUser
                  ? `${sess.customerLabel} (${sess.pppoeUser})`
                  : sess.pppoeUser}
              </Text>
              <Text style={styles.sessionMeta}>
                {sess.routerName} · Cabang {sess.cabang} · {sess.address}
              </Text>
            </View>
            <Text style={styles.sessionUp}>{sess.uptime}</Text>
          </View>
          <View style={styles.sessionBottom}>
            <Text style={[styles.sessRate, { color: THEME.blueDark }]}>
              ↓ {formatBitsPerSec(sess.txBps)}
            </Text>
            <Text style={[styles.sessRate, { color: THEME.orangeDark }]}>
              ↑ {formatBitsPerSec(sess.rxBps)}
            </Text>
            <Text style={styles.sessUsage}>
              {formatDataBytes(sess.totalBytes)}
            </Text>
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.bg },
  content: { padding: 16, paddingBottom: 32, gap: 11 },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: THEME.roseLight,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#FECACA'
  },
  errorText: { flex: 1, fontSize: 12, color: THEME.roseDark, fontWeight: '600' },
  summaryBanner: {
    borderRadius: 22,
    padding: 18,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  summaryLabel: { color: 'rgba(255,255,255,0.85)', fontSize: 12, fontWeight: '600' },
  summaryValue: {
    color: THEME.white,
    fontSize: 24,
    fontWeight: '800',
    marginTop: 2,
    fontVariant: ['tabular-nums']
  },
  summarySub: { color: 'rgba(255,255,255,0.85)', fontSize: 11.5, marginTop: 2 },
  summaryRight: { gap: 6, alignItems: 'flex-end' },
  trafficPill: {
    backgroundColor: 'rgba(255,255,255,0.2)',
    color: THEME.white,
    fontSize: 11.5,
    fontWeight: '800',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    overflow: 'hidden',
    fontVariant: ['tabular-nums']
  },
  sectionTitle: { fontSize: 14.5, fontWeight: '800', color: THEME.text, marginTop: 4 },
  emptyCard: {
    backgroundColor: THEME.white,
    borderRadius: 18,
    padding: 26,
    alignItems: 'center',
    gap: 6
  },
  emptyText: { fontSize: 12.5, color: THEME.textMuted },
  routerCard: {
    borderRadius: 18,
    padding: 15,
    gap: 8
  },
  routerTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  routerName: { color: THEME.white, fontSize: 15, fontWeight: '800' },
  routerMeta: { color: 'rgba(255,255,255,0.88)', fontSize: 11.5, marginTop: 2 },
  toggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)'
  },
  toggleText: { color: THEME.white, fontSize: 11.5, fontWeight: '800' },
  routerStats: { paddingTop: 2 },
  routerBps: {
    color: THEME.white,
    fontSize: 14,
    fontWeight: '800',
    fontVariant: ['tabular-nums']
  },
  routerUptimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.2)',
    paddingTop: 7
  },
  routerUptimeText: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums']
  },
  branchCard: {
    backgroundColor: THEME.white,
    borderRadius: 14,
    padding: 13,
    borderWidth: 1,
    borderColor: THEME.borderSoft
  },
  branchHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  branchName: { fontSize: 13.5, fontWeight: '800', color: THEME.text },
  branchTotal: {
    fontSize: 13.5,
    fontWeight: '800',
    color: THEME.blueDark,
    fontVariant: ['tabular-nums']
  },
  branchSub: { fontSize: 11.5, color: THEME.textSecondary, marginTop: 3 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: THEME.white,
    borderRadius: 13,
    paddingHorizontal: 12,
    minHeight: 42,
    borderWidth: 1,
    borderColor: THEME.border
  },
  searchInput: { flex: 1, fontSize: 13, color: THEME.text },
  sessionCard: {
    backgroundColor: THEME.white,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: THEME.borderSoft,
    gap: 6
  },
  sessionTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  sessionUser: { fontSize: 13.5, fontWeight: '800', color: THEME.text },
  sessionMeta: { fontSize: 11, color: THEME.textMuted, marginTop: 2 },
  sessionUp: { fontSize: 11, fontWeight: '700', color: THEME.textSecondary, fontVariant: ['tabular-nums'] },
  sessionBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: THEME.borderSoft
  },
  sessRate: { fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  sessUsage: { fontSize: 12, fontWeight: '700', color: THEME.textSecondary, fontVariant: ['tabular-nums'] }
});
