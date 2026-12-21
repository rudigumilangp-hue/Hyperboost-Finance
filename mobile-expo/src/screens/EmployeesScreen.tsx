import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatRupiah, THEME } from '../theme';
import { normalizeWaNumber } from '../api';
import type { MobileEmployee } from '../types';

interface EmployeesScreenProps {
  cabang: string;
  employees: MobileEmployee[];
  refreshing: boolean;
  onRefresh: () => void;
  canManage: boolean;
  onSaveEmployee: (payload: {
    id?: number;
    originalNama?: string;
    nama: string;
    jabatan: string;
    noWa: string;
    status: string;
  }) => Promise<void>;
}

const STATUS_OPTIONS = [
  'Karyawan Tetap',
  'Karyawan Kontrak',
  'Freelance / Harian'
];

export default function EmployeesScreen({
  cabang,
  employees,
  refreshing,
  onRefresh,
  canManage,
  onSaveEmployee
}: EmployeesScreenProps) {
  const insets = useSafeAreaInsets();
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState<MobileEmployee | null>(null);
  const [formNama, setFormNama] = useState('');
  const [formJabatan, setFormJabatan] = useState('');
  const [formNoWa, setFormNoWa] = useState('');
  const [formStatus, setFormStatus] = useState('Karyawan Tetap');
  const [saving, setSaving] = useState(false);

  const summary = useMemo(() => {
    const active = employees.filter(
      (e) => (e.status || 'Karyawan Tetap').toLowerCase() !== 'nonaktif'
    ).length;
    const totalPayroll = employees.reduce(
      (acc, e) => acc + (Number(e.gapok) || 0) + (Number(e.komisi) || 0),
      0
    );
    return { total: employees.length, active, totalPayroll };
  }, [employees]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(
      (e) =>
        e.nama.toLowerCase().includes(q) ||
        e.jabatan.toLowerCase().includes(q) ||
        (e.noWa || '').toLowerCase().includes(q) ||
        (e.status || '').toLowerCase().includes(q)
    );
  }, [employees, search]);

  const waPreview = formNoWa.trim() ? normalizeWaNumber(formNoWa) : null;

  const openAddModal = () => {
    setEditingEmp(null);
    setFormNama('');
    setFormJabatan('');
    setFormNoWa('');
    setFormStatus('Karyawan Tetap');
    setModalOpen(true);
  };

  const openEditModal = (emp: MobileEmployee) => {
    setEditingEmp(emp);
    setFormNama(emp.nama || '');
    setFormJabatan(emp.jabatan || '');
    setFormNoWa(emp.noWa || '');
    setFormStatus(emp.status || 'Karyawan Tetap');
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!formNama.trim() || !formJabatan.trim()) {
      Alert.alert('Input Belum Lengkap', 'Nama dan jabatan karyawan wajib diisi.');
      return;
    }
    const waCheck = normalizeWaNumber(formNoWa);
    if (!waCheck.valid) {
      Alert.alert('Nomor WA Tidak Valid', waCheck.error || 'Periksa nomor WA karyawan.');
      return;
    }
    setSaving(true);
    try {
      await onSaveEmployee({
        id: editingEmp?.id,
        originalNama: editingEmp?.nama,
        nama: formNama.trim(),
        jabatan: formJabatan.trim(),
        noWa: waCheck.value,
        status: formStatus.trim() || 'Karyawan Tetap'
      });
      setModalOpen(false);
      setEditingEmp(null);
    } catch (err: any) {
      Alert.alert('Gagal Menyimpan', err?.message || 'Tidak dapat menyimpan data karyawan.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.flex}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[THEME.orange, THEME.blue]}
          />
        }
      >
        {/* Summary Row */}
        <View style={styles.summaryRow}>
          <View style={[styles.statBox, { borderLeftColor: THEME.blue }]}>
            <Text style={styles.statLabel}>Karyawan Aktif</Text>
            <Text style={[styles.statValue, { color: THEME.blueDark }]}>
              {summary.active} / {summary.total}
            </Text>
          </View>
          <View style={[styles.statBox, { borderLeftColor: THEME.orange }]}>
            <Text style={styles.statLabel}>Est. Total Gaji</Text>
            <Text
              style={[styles.statValue, { color: THEME.orangeDark }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {formatRupiah(summary.totalPayroll)}
            </Text>
          </View>
        </View>

        {/* Search */}
        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color={THEME.textMuted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Cari nama, jabatan, atau nomor WA..."
            placeholderTextColor={THEME.textMuted}
            style={styles.searchInput}
          />
          {search ? (
            <Pressable onPress={() => setSearch('')} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={THEME.textMuted} />
            </Pressable>
          ) : null}
        </View>

        {/* Employee Cards */}
        {filtered.length === 0 ? (
          <View style={styles.emptyCard}>
            <Ionicons name="people-outline" size={30} color={THEME.textMuted} />
            <Text style={styles.emptyText}>Belum ada data karyawan.</Text>
          </View>
        ) : (
          filtered.map((emp, idx) => {
            const rawStatus = emp.status || 'Karyawan Tetap';
            const isNonaktif = rawStatus.toLowerCase() === 'nonaktif';
            const initial = (emp.nama || '?').trim().charAt(0).toUpperCase();
            return (
              <View key={`${emp.id || emp.nama}-${idx}`} style={styles.card}>
                <View style={styles.cardTop}>
                  <View
                    style={[
                      styles.avatar,
                      { backgroundColor: idx % 2 === 0 ? THEME.blueLight : THEME.orangeLight }
                    ]}
                  >
                    <Text
                      style={[
                        styles.avatarText,
                        { color: idx % 2 === 0 ? THEME.blueDark : THEME.orangeDark }
                      ]}
                    >
                      {initial}
                    </Text>
                  </View>

                  <View style={styles.infoCol}>
                    <Text style={styles.name}>{emp.nama}</Text>
                    <Text style={styles.role}>{emp.jabatan}</Text>
                    <Text style={styles.waText}>
                      {emp.noWa ? `WA: ${emp.noWa}` : 'Belum ada nomor WA'}
                    </Text>
                  </View>

                  <View style={styles.rightCol}>
                    <Text
                      style={[
                        styles.statusText,
                        { color: isNonaktif ? THEME.roseDark : THEME.emeraldDark }
                      ]}
                      numberOfLines={1}
                    >
                      {rawStatus}
                    </Text>
                    {canManage ? (
                      <Pressable
                        onPress={() => openEditModal(emp)}
                        style={styles.editBtn}
                        hitSlop={6}
                      >
                        <Ionicons name="create-outline" size={15} color={THEME.blueDark} />
                        <Text style={styles.editBtnText}>Edit</Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>

                <View style={styles.salaryRow}>
                  <View>
                    <Text style={styles.salLabel}>Gaji Pokok</Text>
                    <Text style={styles.salVal}>{formatRupiah(emp.gapok)}</Text>
                  </View>
                  <View style={styles.salRight}>
                    <Text style={styles.salLabel}>Komisi</Text>
                    <Text style={[styles.salVal, { color: THEME.orangeDark }]}>
                      {formatRupiah(emp.komisi)}
                    </Text>
                  </View>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Floating Add Employee Button */}
      {canManage ? (
        <Pressable
          onPress={openAddModal}
          style={({ pressed }) => [styles.fab, pressed && { transform: [{ scale: 0.96 }] }]}
        >
          <Ionicons name="person-add" size={23} color={THEME.white} />
        </Pressable>
      ) : null}

      {/* Add / Edit Employee Modal (matches web EmployeeForm.tsx) */}
      <Modal
        visible={modalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setModalOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View
            style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, 22) }]}
          >
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>
                  {editingEmp ? 'Edit Data Karyawan' : 'Registrasi Karyawan Baru'}
                </Text>
                <Text style={styles.modalSub}>Cabang {cabang} · Sinkron MySQL</Text>
              </View>
              <Pressable onPress={() => setModalOpen(false)} hitSlop={8}>
                <Ionicons name="close" size={24} color={THEME.textSecondary} />
              </Pressable>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled">
              <Text style={styles.fieldLabel}>Nama Lengkap Karyawan *</Text>
              <TextInput
                value={formNama}
                onChangeText={setFormNama}
                placeholder="Nama Lengkap"
                placeholderTextColor={THEME.textMuted}
                style={styles.modalInput}
              />

              <Text style={styles.fieldLabel}>Jabatan / Peran *</Text>
              <TextInput
                value={formJabatan}
                onChangeText={setFormJabatan}
                placeholder="Contoh: Teknisi Senior"
                placeholderTextColor={THEME.textMuted}
                style={styles.modalInput}
              />

              <Text style={styles.fieldLabel}>Status Karyawan</Text>
              <View style={styles.statusRow}>
                {STATUS_OPTIONS.map((st) => {
                  const active = formStatus === st;
                  return (
                    <Pressable
                      key={st}
                      onPress={() => setFormStatus(st)}
                      style={[styles.statusBtn, active && styles.statusBtnActive]}
                    >
                      <Text
                        style={[styles.statusBtnText, active && styles.statusBtnTextActive]}
                      >
                        {st}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={styles.fieldLabel}>Nomor Telepon WhatsApp *</Text>
              <TextInput
                value={formNoWa}
                onChangeText={setFormNoWa}
                keyboardType="phone-pad"
                placeholder="081234567890 atau 6281234567890"
                placeholderTextColor={THEME.textMuted}
                style={[styles.modalInput, styles.monoText]}
              />
              {waPreview ? (
                <Text
                  style={[
                    styles.hintText,
                    { color: waPreview.valid ? THEME.emeraldDark : THEME.roseDark }
                  ]}
                >
                  {waPreview.valid
                    ? `Format WA siap kirim: ${waPreview.value}`
                    : waPreview.error}
                </Text>
              ) : (
                <Text style={styles.hintText}>
                  Nominal gaji dan potongan diinput saat transaksi Gaji Karyawan di Mutasi Kas.
                </Text>
              )}

              <Pressable
                onPress={handleSave}
                disabled={saving}
                style={[styles.saveBtn, saving && { opacity: 0.7 }]}
              >
                {saving ? (
                  <ActivityIndicator color={THEME.white} size="small" />
                ) : (
                  <Text style={styles.saveBtnText}>
                    {editingEmp ? 'Simpan Perubahan Karyawan' : 'Daftarkan Karyawan'}
                  </Text>
                )}
              </Pressable>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, backgroundColor: THEME.bg },
  content: { padding: 16, paddingBottom: 92, gap: 12 },
  summaryRow: { flexDirection: 'row', gap: 12 },
  statBox: {
    flex: 1,
    backgroundColor: THEME.white,
    borderRadius: 16,
    padding: 13,
    borderLeftWidth: 3,
    borderWidth: 1,
    borderColor: THEME.borderSoft
  },
  statLabel: { fontSize: 11.5, color: THEME.textSecondary, fontWeight: '600' },
  statValue: {
    fontSize: 15.5,
    fontWeight: '800',
    marginTop: 4,
    fontVariant: ['tabular-nums']
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: THEME.white,
    borderRadius: 14,
    paddingHorizontal: 14,
    minHeight: 46,
    borderWidth: 1,
    borderColor: THEME.border
  },
  searchInput: { flex: 1, fontSize: 13.5, color: THEME.text },
  emptyCard: {
    backgroundColor: THEME.white,
    borderRadius: 18,
    padding: 32,
    alignItems: 'center',
    gap: 8
  },
  emptyText: { color: THEME.textMuted, fontSize: 13 },
  card: {
    backgroundColor: THEME.white,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: THEME.borderSoft
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center'
  },
  avatarText: { fontSize: 17, fontWeight: '800' },
  infoCol: { flex: 1 },
  name: { fontSize: 14.5, fontWeight: '800', color: THEME.text },
  role: { fontSize: 12, color: THEME.textSecondary, marginTop: 1 },
  waText: { fontSize: 11, color: THEME.blueDark, marginTop: 2, fontWeight: '600' },
  rightCol: { alignItems: 'flex-end', gap: 6 },
  statusText: { fontSize: 10.5, fontWeight: '800', maxWidth: 110 },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: THEME.blueLight,
    borderWidth: 1,
    borderColor: THEME.blueBorder,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8
  },
  editBtnText: { fontSize: 11, fontWeight: '700', color: THEME.blueDark },
  salaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: THEME.borderSoft
  },
  salRight: { alignItems: 'flex-end' },
  salLabel: { fontSize: 11, color: THEME.textMuted, fontWeight: '600' },
  salVal: {
    fontSize: 13.5,
    fontWeight: '800',
    color: THEME.text,
    marginTop: 2,
    fontVariant: ['tabular-nums']
  },
  fab: {
    position: 'absolute',
    right: 18,
    bottom: 18,
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: THEME.blue,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: THEME.blueDark,
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 5 },
    elevation: 6
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.5)',
    justifyContent: 'flex-end'
  },
  modalSheet: {
    maxHeight: '88%',
    backgroundColor: THEME.white,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 18,
    paddingTop: 18
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10
  },
  modalTitle: { fontSize: 17, fontWeight: '800', color: THEME.text },
  modalSub: { fontSize: 11.5, color: THEME.textMuted, marginTop: 2 },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.textSecondary,
    marginTop: 12,
    marginBottom: 6
  },
  modalInput: {
    backgroundColor: THEME.surfaceAlt,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 44,
    fontSize: 13.5,
    color: THEME.text
  },
  monoText: { fontWeight: '700', fontVariant: ['tabular-nums'] },
  statusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  statusBtn: {
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: THEME.surfaceAlt,
    borderWidth: 1,
    borderColor: THEME.border
  },
  statusBtnActive: { backgroundColor: THEME.orangeLight, borderColor: THEME.orange },
  statusBtnText: { fontSize: 11.5, fontWeight: '700', color: THEME.textSecondary },
  statusBtnTextActive: { color: THEME.orangeDark },
  hintText: { fontSize: 11, color: THEME.textMuted, marginTop: 6, fontWeight: '600' },
  saveBtn: {
    marginTop: 20,
    backgroundColor: THEME.blue,
    minHeight: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center'
  },
  saveBtnText: { color: THEME.white, fontSize: 14, fontWeight: '800' }
});
