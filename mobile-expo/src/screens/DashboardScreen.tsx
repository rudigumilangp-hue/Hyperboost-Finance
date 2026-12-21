import React, { useMemo } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { formatRupiah, THEME } from '../theme';
import type { MobileDebt, MobileTransaction, MobileUser } from '../types';

interface DashboardScreenProps {
  user: MobileUser;
  transactions: MobileTransaction[];
  debts: MobileDebt[];
  refreshing: boolean;
  onRefresh: () => void;
  onOpenMutations: () => void;
  onOpenMikrotik: () => void;
}

export default function DashboardScreen({
  user,
  transactions,
  debts,
  refreshing,
  onRefresh,
  onOpenMutations,
  onOpenMikrotik
}: DashboardScreenProps) {
  const branchTransactions = useMemo(
    () => transactions.filter((t) => !t.cabang || t.cabang === user.cabang),
    [transactions, user.cabang]
  );

  const summary = useMemo(() => {
    let masuk = 0;
    let keluar = 0;
    for (const t of branchTransactions) {
      const val = Number(t.nominal) || 0;
      if (t.jenis === 'Masuk') masuk += val;
      else keluar += val;
    }
    const saldo = masuk - keluar;

    // Sama persis dengan versi web: server mengirim field `jumlah` (fallback `jumlahPokok`).
    const activeCabangDebts = debts.filter((d) => !d.cabang || d.cabang === user.cabang);
    let activeDebtCount = 0;
    const sisaHutang = activeCabangDebts.reduce((acc, d) => {
      const pokok = Number(d.jumlah ?? d.jumlahPokok) || 0;
      const paid = Number(d.terbayar) || 0;
      const sisa = pokok - paid;
      if (sisa > 0) {
        activeDebtCount += 1;
        return acc + sisa;
      }
      return acc;
    }, 0);

    return { masuk, keluar, saldo, sisaHutang, activeDebtCount };
  }, [branchTransactions, debts, user.cabang]);

  const recentMutations = useMemo(() => branchTransactions.slice(0, 6), [branchTransactions]);

  const flowRatio = useMemo(() => {
    const total = summary.masuk + summary.keluar;
    if (total <= 0) return { masukPct: 50, keluarPct: 50 };
    const masukPct = Math.round((summary.masuk / total) * 100);
    return { masukPct, keluarPct: 100 - masukPct };
  }, [summary]);

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={THEME.blue}
          colors={[THEME.orange, THEME.blue]}
        />
      }
    >
      {/* Hero Balance Card */}
      <LinearGradient
        colors={[THEME.blueDark, THEME.blue, THEME.orange]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.heroCard}
      >
        <View style={styles.heroTopRow}>
          <View style={styles.heroTextCol}>
            <Text style={styles.heroLabel}>Saldo Kas Cabang {user.cabang}</Text>
            <Text style={styles.heroValue} numberOfLines={1} adjustsFontSizeToFit>
              {formatRupiah(summary.saldo)}
            </Text>
          </View>
          <View style={styles.heroIconWrap}>
            <Ionicons name="wallet" size={26} color={THEME.white} />
          </View>
        </View>

        <View style={styles.ratioTrack}>
          <View style={[styles.ratioFillMasuk, { width: `${flowRatio.masukPct}%` }]} />
        </View>
        <View style={styles.ratioLegend}>
          <Text style={styles.ratioText}>Masuk {flowRatio.masukPct}%</Text>
          <Text style={styles.ratioText}>Keluar {flowRatio.keluarPct}%</Text>
        </View>
      </LinearGradient>

      {/* KPI Grid */}
      <View style={styles.kpiRow}>
        <View style={[styles.kpiCard, { borderTopColor: THEME.blue }]}>
          <View style={[styles.kpiIcon, { backgroundColor: THEME.blueLight }]}>
            <Ionicons name="arrow-down" size={18} color={THEME.blueDark} />
          </View>
          <Text style={styles.kpiLabel}>Total Pemasukan</Text>
          <Text style={[styles.kpiValue, { color: THEME.blueDark }]} numberOfLines={1} adjustsFontSizeToFit>
            {formatRupiah(summary.masuk)}
          </Text>
        </View>

        <View style={[styles.kpiCard, { borderTopColor: THEME.orange }]}>
          <View style={[styles.kpiIcon, { backgroundColor: THEME.orangeLight }]}>
            <Ionicons name="arrow-up" size={18} color={THEME.orangeDark} />
          </View>
          <Text style={styles.kpiLabel}>Total Pengeluaran</Text>
          <Text style={[styles.kpiValue, { color: THEME.orangeDark }]} numberOfLines={1} adjustsFontSizeToFit>
            {formatRupiah(summary.keluar)}
          </Text>
        </View>
      </View>

      {/* Quick Actions */}
      <View style={styles.actionRow}>
        <Pressable
          onPress={onOpenMutations}
          style={({ pressed }) => [styles.actionBtn, styles.actionBlue, pressed && { opacity: 0.9 }]}
        >
          <Ionicons name="swap-horizontal" size={18} color={THEME.white} />
          <Text style={styles.actionBtnText}>Kelola Mutasi</Text>
        </Pressable>
        <Pressable
          onPress={onOpenMikrotik}
          style={({ pressed }) => [styles.actionBtn, styles.actionOrange, pressed && { opacity: 0.9 }]}
        >
          <Ionicons name="hardware-chip-outline" size={18} color={THEME.white} />
          <Text style={styles.actionBtnText}>Cek MikroTik</Text>
        </Pressable>
      </View>

      {/* Debt Info Card */}
      <View style={styles.debtCard}>
        <View style={styles.debtLeft}>
          <View style={styles.debtIcon}>
            <Ionicons name="receipt-outline" size={20} color={THEME.orangeDark} />
          </View>
          <View>
            <Text style={styles.debtLabel}>
              Sisa Hutang Aktif ({summary.activeDebtCount} catatan)
            </Text>
            <Text style={styles.debtValue}>{formatRupiah(summary.sisaHutang)}</Text>
          </View>
        </View>
        <Text style={styles.debtCount}>{branchTransactions.length} Transaksi</Text>
      </View>

      {/* Recent Mutations */}
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Mutasi Kas Terbaru</Text>
          <Pressable onPress={onOpenMutations}>
            <Text style={styles.sectionLink}>Lihat Semua</Text>
          </Pressable>
        </View>

        {recentMutations.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="file-tray-outline" size={28} color={THEME.textMuted} />
            <Text style={styles.emptyText}>Belum ada mutasi tercatat.</Text>
          </View>
        ) : (
          recentMutations.map((trx, idx) => {
            const isMasuk = trx.jenis === 'Masuk';
            return (
              <View
                key={`${trx.id}-${idx}`}
                style={[styles.mutRow, idx < recentMutations.length - 1 && styles.mutDivider]}
              >
                <View
                  style={[
                    styles.mutBadge,
                    { backgroundColor: isMasuk ? THEME.blueLight : THEME.orangeLight }
                  ]}
                >
                  <Ionicons
                    name={isMasuk ? 'trending-up' : 'trending-down'}
                    size={16}
                    color={isMasuk ? THEME.blueDark : THEME.orangeDark}
                  />
                </View>
                <View style={styles.mutInfo}>
                  <Text style={styles.mutKet} numberOfLines={1}>
                    {trx.ket}
                  </Text>
                  <Text style={styles.mutMeta}>
                    {trx.tanggal} · {trx.jenis}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.mutNominal,
                    { color: isMasuk ? THEME.blueDark : THEME.orangeDark }
                  ]}
                >
                  {isMasuk ? '+' : '-'}
                  {formatRupiah(trx.nominal)}
                </Text>
              </View>
            );
          })
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.bg },
  content: { padding: 16, paddingBottom: 32, gap: 14 },
  heroCard: {
    borderRadius: 24,
    padding: 20,
    shadowColor: THEME.blueDark,
    shadowOpacity: 0.22,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6
  },
  heroTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12
  },
  heroTextCol: { flex: 1 },
  heroLabel: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 12.5,
    fontWeight: '600'
  },
  heroValue: {
    color: THEME.white,
    fontSize: 27,
    fontWeight: '800',
    marginTop: 6,
    fontVariant: ['tabular-nums']
  },
  heroIconWrap: {
    width: 46,
    height: 46,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  ratioTrack: {
    height: 7,
    borderRadius: 99,
    backgroundColor: 'rgba(255,255,255,0.28)',
    marginTop: 18,
    overflow: 'hidden'
  },
  ratioFillMasuk: {
    height: '100%',
    borderRadius: 99,
    backgroundColor: '#FFFFFF'
  },
  ratioLegend: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6
  },
  ratioText: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 11,
    fontWeight: '700'
  },
  kpiRow: { flexDirection: 'row', gap: 12 },
  kpiCard: {
    flex: 1,
    backgroundColor: THEME.white,
    borderRadius: 20,
    padding: 14,
    borderTopWidth: 3,
    borderWidth: 1,
    borderColor: THEME.borderSoft,
    shadowColor: '#0F172A',
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2
  },
  kpiIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8
  },
  kpiLabel: { fontSize: 11.5, color: THEME.textSecondary, fontWeight: '600' },
  kpiValue: {
    fontSize: 15.5,
    fontWeight: '800',
    marginTop: 3,
    fontVariant: ['tabular-nums']
  },
  actionRow: { flexDirection: 'row', gap: 12 },
  actionBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  actionBlue: { backgroundColor: THEME.blue },
  actionOrange: { backgroundColor: THEME.orange },
  actionBtnText: { color: THEME.white, fontSize: 13.5, fontWeight: '700' },
  debtCard: {
    backgroundColor: THEME.white,
    borderRadius: 18,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderWidth: 1,
    borderColor: THEME.orangeBorder
  },
  debtLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  debtIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: THEME.orangeLight,
    alignItems: 'center',
    justifyContent: 'center'
  },
  debtLabel: { fontSize: 11.5, color: THEME.textSecondary, fontWeight: '600' },
  debtValue: {
    fontSize: 16,
    fontWeight: '800',
    color: THEME.text,
    marginTop: 1,
    fontVariant: ['tabular-nums']
  },
  debtCount: { fontSize: 11.5, fontWeight: '700', color: THEME.blueDark },
  sectionCard: {
    backgroundColor: THEME.white,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: THEME.borderSoft
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10
  },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: THEME.text },
  sectionLink: { fontSize: 12, fontWeight: '700', color: THEME.blue },
  emptyBox: { alignItems: 'center', paddingVertical: 22, gap: 6 },
  emptyText: { fontSize: 12.5, color: THEME.textMuted },
  mutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 10
  },
  mutDivider: {
    borderBottomWidth: 1,
    borderBottomColor: THEME.borderSoft
  },
  mutBadge: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center'
  },
  mutInfo: { flex: 1 },
  mutKet: { fontSize: 13, fontWeight: '700', color: THEME.text },
  mutMeta: { fontSize: 11, color: THEME.textMuted, marginTop: 2 },
  mutNominal: {
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums']
  }
});
