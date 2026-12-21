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
  Switch,
  Text,
  TextInput,
  View
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatRupiah, THEME } from '../theme';
import { normalizeWaNumber } from '../api';
import type {
  MobileEmployee,
  MobilePayslipDetails,
  MobilePlnTokenDetails,
  MobileTransaction,
  MobileUser,
  TransactionJenis
} from '../types';

interface MutationsScreenProps {
  user: MobileUser;
  employees: MobileEmployee[];
  transactions: MobileTransaction[];
  refreshing: boolean;
  onRefresh: () => void;
  canCreate: boolean;
  onCreateTransaction: (payload: {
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
  }) => Promise<void>;
}

const JENIS_OPTIONS: Array<'Semua' | TransactionJenis> = [
  'Semua',
  'Masuk',
  'Keluar',
  'Gaji Karyawan',
  'Kirim Token Listrik PLN'
];

const STATUS_KARYAWAN_OPTIONS = [
  'Karyawan Tetap',
  'Karyawan Kontrak',
  'Freelance / Harian'
];

const MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember'
];

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatPeriodeBulan(isoDate: string): string {
  const match = String(isoDate || '').match(/^(\d{4})-(\d{2})/);
  if (!match) {
    const now = new Date();
    return `${MONTH_NAMES[now.getMonth()]} ${now.getFullYear()}`;
  }
  const year = match[1];
  const monthIdx = Math.max(0, Math.min(11, Number(match[2]) - 1));
  return `${MONTH_NAMES[monthIdx]} ${year}`;
}

function formatNumberInput(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function parseNumberInput(formatted: string): number {
  const digits = String(formatted || '').replace(/\D/g, '');
  const n = Number(digits);
  return Number.isFinite(n) ? n : 0;
}

export default function MutationsScreen({
  user,
  employees,
  transactions,
  refreshing,
  onRefresh,
  canCreate,
  onCreateTransaction
}: MutationsScreenProps) {
  const insets = useSafeAreaInsets();
  const [search, setSearch] = useState('');
  const [filterJenis, setFilterJenis] = useState<'Semua' | TransactionJenis>('Semua');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Common fields
  const [formTanggal, setFormTanggal] = useState(getTodayIso());
  const [formJenis, setFormJenis] = useState<TransactionJenis>('Masuk');
  const [formKet, setFormKet] = useState('');
  const [formNominal, setFormNominal] = useState('');

  // Gaji Karyawan fields (matches website TransactionForm.tsx)
  const [karyawanSelect, setKaryawanSelect] = useState('');
  const [empPickerOpen, setEmpPickerOpen] = useState(false);
  const [employeeWaInput, setEmployeeWaInput] = useState('');
  const [periodeSlip, setPeriodeSlip] = useState(formatPeriodeBulan(getTodayIso()));
  const [statusKaryawan, setStatusKaryawan] = useState('Karyawan Tetap');
  const [gapokInput, setGapokInput] = useState('');
  const [tjJabatanInput, setTjJabatanInput] = useState('');
  const [tjKonsumsiInput, setTjKonsumsiInput] = useState('');
  const [bonusTargetInput, setBonusTargetInput] = useState('');
  const [pph21Input, setPph21Input] = useState('');
  const [potonganLainInput, setPotonganLainInput] = useState('');

  // Kirim Token Listrik PLN fields (matches website TransactionForm.tsx)
  const [plnWaInput, setPlnWaInput] = useState('');
  const [plnCustomerId, setPlnCustomerId] = useState('');
  const [plnTokenCode, setPlnTokenCode] = useState('');
  const [plnStatus, setPlnStatus] = useState('SUKSES');
  const [plnNote, setPlnNote] = useState('mohon segera input token ke kWh meter');
  const [sendPlnWa, setSendPlnWa] = useState(true);

  const branchEmployees = useMemo(
    () => employees.filter((e) => !e.cabang || e.cabang === user.cabang),
    [employees, user.cabang]
  );

  const selectedEmployee = useMemo(
    () => branchEmployees.find((e) => e.nama === karyawanSelect) || null,
    [branchEmployees, karyawanSelect]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((t) => {
      if (filterJenis !== 'Semua' && t.jenis !== filterJenis) return false;
      if (q && !t.ket.toLowerCase().includes(q) && !t.tanggal.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [transactions, search, filterJenis]);

  const totalPenghasilan =
    parseNumberInput(gapokInput) +
    parseNumberInput(tjJabatanInput) +
    parseNumberInput(tjKonsumsiInput) +
    parseNumberInput(bonusTargetInput);
  const totalPotongan =
    parseNumberInput(pph21Input) + parseNumberInput(potonganLainInput);

  const waEmpPreview = employeeWaInput.trim() ? normalizeWaNumber(employeeWaInput) : null;
  const waPlnPreview = plnWaInput.trim() ? normalizeWaNumber(plnWaInput) : null;

  const recalcNetSalary = (overrides?: {
    gapok?: string;
    tjJabatan?: string;
    tjKonsumsi?: string;
    bonus?: string;
    pph21?: string;
    potLain?: string;
  }) => {
    const g = parseNumberInput(overrides?.gapok !== undefined ? overrides.gapok : gapokInput);
    const tj = parseNumberInput(
      overrides?.tjJabatan !== undefined ? overrides.tjJabatan : tjJabatanInput
    );
    const tk = parseNumberInput(
      overrides?.tjKonsumsi !== undefined ? overrides.tjKonsumsi : tjKonsumsiInput
    );
    const b = parseNumberInput(
      overrides?.bonus !== undefined ? overrides.bonus : bonusTargetInput
    );
    const p1 = parseNumberInput(overrides?.pph21 !== undefined ? overrides.pph21 : pph21Input);
    const p2 = parseNumberInput(
      overrides?.potLain !== undefined ? overrides.potLain : potonganLainInput
    );
    const net = Math.max(0, g + tj + tk + b - (p1 + p2));
    setFormNominal(net > 0 ? formatNumberInput(String(net)) : '');
  };

  const resetForm = () => {
    const today = getTodayIso();
    setFormTanggal(today);
    setPeriodeSlip(formatPeriodeBulan(today));
    setFormKet('');
    setFormNominal('');
    setKaryawanSelect('');
    setEmployeeWaInput('');
    setStatusKaryawan('Karyawan Tetap');
    setGapokInput('');
    setTjJabatanInput('');
    setTjKonsumsiInput('');
    setBonusTargetInput('');
    setPph21Input('');
    setPotonganLainInput('');
    setPlnWaInput('');
    setPlnCustomerId('');
    setPlnTokenCode('');
    setPlnStatus('SUKSES');
    setPlnNote('mohon segera input token ke kWh meter');
    setSendPlnWa(true);
  };

  const handleSelectEmployee = (emp: MobileEmployee) => {
    setKaryawanSelect(emp.nama);
    setEmployeeWaInput(emp.noWa || '');
    setStatusKaryawan(
      emp.status && STATUS_KARYAWAN_OPTIONS.includes(emp.status)
        ? emp.status
        : 'Karyawan Tetap'
    );
    setGapokInput('');
    setTjJabatanInput('');
    setTjKonsumsiInput('');
    setBonusTargetInput('');
    setPph21Input('');
    setPotonganLainInput('');
    setFormNominal('');
    if (!formKet.trim()) {
      setFormKet(`Pembayaran Gaji ${formatPeriodeBulan(formTanggal)}`);
    }
    setEmpPickerOpen(false);
  };

  const handleSave = async () => {
    const numericNominal = parseNumberInput(formNominal);
    if (!Number.isFinite(numericNominal) || numericNominal <= 0) {
      Alert.alert('Input Belum Lengkap', 'Masukkan nominal transaksi lebih dari 0.');
      return;
    }

    const tanggalFinal = formTanggal.trim() || getTodayIso();
    let finalKet = formKet.trim();
    let payslipDetails: MobilePayslipDetails | undefined;
    let updatedEmployeeWa: { nama: string; cabang: string; noWa: string } | undefined;
    let plnDetails: MobilePlnTokenDetails | undefined;

    if (formJenis === 'Gaji Karyawan') {
      if (!selectedEmployee) {
        Alert.alert('Input Belum Lengkap', 'Pilih karyawan penerima pembayaran gaji.');
        return;
      }

      let normalizedWa = '';
      if (employeeWaInput.trim()) {
        const waCheck = normalizeWaNumber(employeeWaInput);
        if (!waCheck.valid) {
          Alert.alert('Nomor WA Tidak Valid', waCheck.error || 'Periksa nomor WA karyawan.');
          return;
        }
        normalizedWa = waCheck.value;
        if (normalizedWa !== (selectedEmployee.noWa || '')) {
          updatedEmployeeWa = {
            nama: selectedEmployee.nama,
            cabang: user.cabang,
            noWa: normalizedWa
          };
        }
      }

      const gapokVal = parseNumberInput(gapokInput);
      const tjJabVal = parseNumberInput(tjJabatanInput);
      const tjKonVal = parseNumberInput(tjKonsumsiInput);
      const bonusVal = parseNumberInput(bonusTargetInput);
      const pphVal = parseNumberInput(pph21Input);
      const potLainVal = parseNumberInput(potonganLainInput);
      const effectiveGapok =
        gapokVal + tjJabVal + tjKonVal + bonusVal === 0 ? numericNominal : gapokVal;
      const periodeFinal = periodeSlip.trim() || formatPeriodeBulan(tanggalFinal);

      payslipDetails = {
        periode: periodeFinal,
        namaKaryawan: selectedEmployee.nama,
        jabatan: selectedEmployee.jabatan || 'Staf',
        statusKaryawan: statusKaryawan || 'Karyawan Tetap',
        noWa: normalizedWa,
        gapok: effectiveGapok,
        tunjanganJabatan: tjJabVal,
        tunjanganKonsumsi: tjKonVal,
        bonusTarget: bonusVal,
        potonganPph21: pphVal,
        potonganLain: potLainVal,
        penerimaanBersih: numericNominal,
        tanggalBayar: tanggalFinal,
        cabang: user.cabang,
        namaPenandatangan: user.username || 'Finance Cabang',
        jabatanPenandatangan:
          user.role === 'Superadmin' ? 'Manajer Operasional' : user.role || 'Manajer Operasional'
      };

      finalKet = `Gaji: ${selectedEmployee.nama} - ${
        finalKet || `Pembayaran Gaji ${periodeFinal}`
      }`;
    } else if (formJenis === 'Kirim Token Listrik PLN') {
      const cleanCustomerId = plnCustomerId.trim();
      const cleanToken = plnTokenCode.trim();
      const cleanStatus = plnStatus.trim().toUpperCase() || 'SUKSES';
      const cleanNote = plnNote.trim() || 'mohon segera input token ke kWh meter';

      if (!cleanCustomerId) {
        Alert.alert('Input Belum Lengkap', 'Masukkan ID Pelanggan PLN terlebih dahulu.');
        return;
      }
      if (!cleanToken) {
        Alert.alert('Input Belum Lengkap', 'Masukkan Kode Token / Stroom PLN terlebih dahulu.');
        return;
      }

      let normalizedPlnWa = '';
      if (plnWaInput.trim()) {
        const waCheck = normalizeWaNumber(plnWaInput);
        if (!waCheck.valid) {
          Alert.alert('Nomor WA Tidak Valid', waCheck.error || 'Periksa nomor WA penerima.');
          return;
        }
        normalizedPlnWa = waCheck.value;
      } else if (sendPlnWa) {
        Alert.alert(
          'Nomor WA Wajib Diisi',
          'Isi No WhatsApp penerima token atau matikan opsi kirim WA otomatis.'
        );
        return;
      }

      plnDetails = {
        noWa: normalizedPlnWa,
        idPelanggan: cleanCustomerId,
        nominalToken: numericNominal,
        tokenStroom: cleanToken,
        status: cleanStatus,
        note: cleanNote,
        tanggal: tanggalFinal,
        cabang: user.cabang
      };

      finalKet = finalKet
        ? `Token PLN [${cleanCustomerId}] · ${finalKet}`
        : `Token Listrik PLN · IDPEL ${cleanCustomerId} (${cleanStatus})`;
    } else if (!finalKet) {
      Alert.alert('Input Belum Lengkap', 'Masukkan keterangan mutasi terlebih dahulu.');
      return;
    }

    setSaving(true);
    try {
      await onCreateTransaction({
        tanggal: tanggalFinal,
        ket: finalKet,
        jenis: formJenis,
        nominal: numericNominal,
        isEncrypted: false,
        payslipDetails,
        sendPayslipWa: false,
        updatedEmployeeWa,
        plnDetails,
        sendPlnWa: formJenis === 'Kirim Token Listrik PLN' ? sendPlnWa : false
      });
      resetForm();
      setModalOpen(false);
    } catch (err: any) {
      Alert.alert('Gagal Menyimpan', err?.message || 'Tidak dapat mencatat mutasi kas.');
    } finally {
      setSaving(false);
    }
  };

  const jenisIcon = (jenis: TransactionJenis) => {
    if (jenis === 'Masuk') return 'arrow-down';
    if (jenis === 'Gaji Karyawan') return 'wallet-outline';
    if (jenis === 'Kirim Token Listrik PLN') return 'flash-outline';
    return 'arrow-up';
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
        {/* Search Bar */}
        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color={THEME.textMuted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Cari keterangan atau tanggal..."
            placeholderTextColor={THEME.textMuted}
            style={styles.searchInput}
          />
          {search ? (
            <Pressable onPress={() => setSearch('')} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={THEME.textMuted} />
            </Pressable>
          ) : null}
        </View>

        {/* Horizontal Filter Chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
        >
          {JENIS_OPTIONS.map((opt) => {
            const active = filterJenis === opt;
            return (
              <Pressable
                key={opt}
                onPress={() => setFilterJenis(opt)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{opt}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <Text style={styles.countText}>
          Menampilkan {filtered.length} dari {transactions.length} transaksi
        </Text>

        {/* List */}
        {filtered.length === 0 ? (
          <View style={styles.emptyCard}>
            <Ionicons name="receipt-outline" size={32} color={THEME.textMuted} />
            <Text style={styles.emptyText}>Tidak ada mutasi kas yang cocok.</Text>
          </View>
        ) : (
          filtered.map((item, idx) => {
            const isMasuk = item.jenis === 'Masuk';
            return (
              <View key={`${item.id}-${idx}`} style={styles.rowCard}>
                <View
                  style={[
                    styles.iconWrap,
                    { backgroundColor: isMasuk ? THEME.blueLight : THEME.orangeLight }
                  ]}
                >
                  <Ionicons
                    name={jenisIcon(item.jenis)}
                    size={18}
                    color={isMasuk ? THEME.blueDark : THEME.orangeDark}
                  />
                </View>
                <View style={styles.rowBody}>
                  <Text style={styles.rowTitle}>{item.ket}</Text>
                  <Text style={styles.rowSub}>
                    {item.tanggal} · {item.jenis}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.rowAmount,
                    { color: isMasuk ? THEME.blueDark : THEME.orangeDark }
                  ]}
                >
                  {isMasuk ? '+' : '-'}
                  {formatRupiah(item.nominal)}
                </Text>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Floating Add Button */}
      {canCreate ? (
        <Pressable
          onPress={() => {
            const today = getTodayIso();
            setFormTanggal(today);
            setPeriodeSlip(formatPeriodeBulan(today));
            setModalOpen(true);
          }}
          style={({ pressed }) => [styles.fab, pressed && { transform: [{ scale: 0.96 }] }]}
        >
          <Ionicons name="add" size={26} color={THEME.white} />
        </Pressable>
      ) : null}

      {/* Create Transaction Modal (Web-parity fields) */}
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
            style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, 20) }]}
          >
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Catat Mutasi Kas Baru</Text>
                <Text style={styles.modalSub}>Cabang {user.cabang} · Sinkron MySQL</Text>
              </View>
              <Pressable onPress={() => setModalOpen(false)} hitSlop={8}>
                <Ionicons name="close" size={24} color={THEME.textSecondary} />
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.modalScroll}
            >
              {/* Tanggal */}
              <Text style={styles.fieldLabel}>Tanggal (YYYY-MM-DD)</Text>
              <TextInput
                value={formTanggal}
                onChangeText={(val) => {
                  setFormTanggal(val);
                  setPeriodeSlip(formatPeriodeBulan(val));
                }}
                style={styles.modalInput}
                placeholder="2026-12-19"
                placeholderTextColor={THEME.textMuted}
              />

              {/* Jenis Mutasi */}
              <Text style={styles.fieldLabel}>Jenis Transaksi</Text>
              <View style={styles.jenisGrid}>
                {(
                  ['Masuk', 'Keluar', 'Gaji Karyawan', 'Kirim Token Listrik PLN'] as TransactionJenis[]
                ).map((j) => {
                  const active = formJenis === j;
                  return (
                    <Pressable
                      key={j}
                      onPress={() => {
                        setFormJenis(j);
                        if (j !== 'Gaji Karyawan') setKaryawanSelect('');
                      }}
                      style={[styles.jenisBtn, active && styles.jenisBtnActive]}
                    >
                      <Text style={[styles.jenisBtnText, active && styles.jenisBtnTextActive]}>
                        {j}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Dynamic Form: Kirim Token Listrik PLN */}
              {formJenis === 'Kirim Token Listrik PLN' ? (
                <View style={styles.plnBox}>
                  <View style={styles.sectionBoxHeader}>
                    <Ionicons name="flash" size={16} color={THEME.blueDark} />
                    <Text style={styles.plnBoxTitle}>Detail Pengiriman Token Listrik PLN</Text>
                  </View>

                  <Text style={styles.subLabel}>No WhatsApp Penerima Token</Text>
                  <TextInput
                    value={plnWaInput}
                    onChangeText={setPlnWaInput}
                    keyboardType="phone-pad"
                    style={styles.boxInput}
                    placeholder="081234567890 atau 6281234567890"
                    placeholderTextColor={THEME.textMuted}
                  />
                  {waPlnPreview ? (
                    <Text
                      style={[
                        styles.hintText,
                        { color: waPlnPreview.valid ? THEME.emeraldDark : THEME.roseDark }
                      ]}
                    >
                      {waPlnPreview.valid
                        ? `Siap kirim ke WA: ${waPlnPreview.value}`
                        : waPlnPreview.error}
                    </Text>
                  ) : null}

                  <Text style={styles.subLabel}>ID Pelanggan PLN (Input Manual) *</Text>
                  <TextInput
                    value={plnCustomerId}
                    onChangeText={setPlnCustomerId}
                    style={[styles.boxInput, styles.monoText]}
                    placeholder="Contoh: 53829104821"
                    placeholderTextColor={THEME.textMuted}
                  />

                  <Text style={styles.subLabel}>Token / Stroom PLN (Input Manual) *</Text>
                  <TextInput
                    value={plnTokenCode}
                    onChangeText={setPlnTokenCode}
                    style={[styles.boxInput, styles.monoText]}
                    placeholder="4829-1928-3746-5501-8291"
                    placeholderTextColor={THEME.textMuted}
                  />

                  <Text style={styles.subLabel}>Status Transaksi</Text>
                  <TextInput
                    value={plnStatus}
                    onChangeText={setPlnStatus}
                    autoCapitalize="characters"
                    style={[styles.boxInput, { color: THEME.emeraldDark, fontWeight: '700' }]}
                    placeholder="SUKSES"
                    placeholderTextColor={THEME.textMuted}
                  />

                  <Text style={styles.subLabel}>Catatan / Note Pesan WhatsApp</Text>
                  <TextInput
                    value={plnNote}
                    onChangeText={setPlnNote}
                    style={styles.boxInput}
                    placeholder="mohon segera input token ke kWh meter"
                    placeholderTextColor={THEME.textMuted}
                  />

                  <View style={styles.switchRow}>
                    <Text style={styles.switchLabel}>
                      Kirim otomatis kode Token PLN ke No WhatsApp tujuan via API Kirimi
                    </Text>
                    <Switch
                      value={sendPlnWa}
                      onValueChange={setSendPlnWa}
                      trackColor={{ false: '#CBD5E1', true: '#93C5FD' }}
                      thumbColor={sendPlnWa ? THEME.blue : '#F8FAFC'}
                    />
                  </View>
                </View>
              ) : null}

              {/* Dynamic Form: Gaji Karyawan */}
              {formJenis === 'Gaji Karyawan' ? (
                <View style={styles.gajiBox}>
                  <View style={styles.sectionBoxHeader}>
                    <Ionicons name="document-text" size={16} color={THEME.orangeDark} />
                    <Text style={styles.gajiBoxTitle}>Rincian Pembayaran Gaji Karyawan</Text>
                  </View>

                  <Text style={styles.subLabel}>Pilih Penerima Gaji ({user.cabang}) *</Text>
                  <Pressable
                    onPress={() => setEmpPickerOpen(true)}
                    style={styles.pickerBtn}
                  >
                    <Text
                      style={[
                        styles.pickerBtnText,
                        !selectedEmployee && { color: THEME.textMuted }
                      ]}
                      numberOfLines={1}
                    >
                      {selectedEmployee
                        ? `${selectedEmployee.nama} (${selectedEmployee.jabatan})`
                        : '-- Pilih Kontak Karyawan --'}
                    </Text>
                    <Ionicons name="chevron-down" size={18} color={THEME.textSecondary} />
                  </Pressable>
                  {branchEmployees.length === 0 ? (
                    <Text style={[styles.hintText, { color: THEME.orangeDark }]}>
                      Belum ada karyawan di cabang ini. Tambahkan di tab Karyawan dahulu.
                    </Text>
                  ) : null}

                  <Text style={styles.subLabel}>Nomor WA Penerima Slip Gaji</Text>
                  <TextInput
                    value={employeeWaInput}
                    onChangeText={setEmployeeWaInput}
                    keyboardType="phone-pad"
                    style={styles.boxInput}
                    placeholder="081234567890 atau 6281234567890"
                    placeholderTextColor={THEME.textMuted}
                  />
                  {waEmpPreview ? (
                    <Text
                      style={[
                        styles.hintText,
                        { color: waEmpPreview.valid ? THEME.emeraldDark : THEME.roseDark }
                      ]}
                    >
                      {waEmpPreview.valid
                        ? `Nomor WA valid & akan disinkronkan: ${waEmpPreview.value}`
                        : waEmpPreview.error}
                    </Text>
                  ) : null}

                  <Text style={styles.subLabel}>Periode Slip</Text>
                  <TextInput
                    value={periodeSlip}
                    onChangeText={setPeriodeSlip}
                    style={styles.boxInput}
                    placeholder="Desember 2026"
                    placeholderTextColor={THEME.textMuted}
                  />

                  <Text style={styles.subLabel}>Status Karyawan</Text>
                  <View style={styles.statusChipRow}>
                    {STATUS_KARYAWAN_OPTIONS.map((st) => {
                      const active = statusKaryawan === st;
                      return (
                        <Pressable
                          key={st}
                          onPress={() => setStatusKaryawan(st)}
                          style={[styles.miniChip, active && styles.miniChipActive]}
                        >
                          <Text
                            style={[styles.miniChipText, active && styles.miniChipTextActive]}
                          >
                            {st}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {/* 2-Column Salary Breakdown */}
                  <View style={styles.twoCol}>
                    <View style={styles.col}>
                      <Text style={styles.subLabel}>Gaji Pokok (Rp)</Text>
                      <TextInput
                        value={gapokInput}
                        onChangeText={(v) => {
                          const f = formatNumberInput(v);
                          setGapokInput(f);
                          recalcNetSalary({ gapok: f });
                        }}
                        keyboardType="numeric"
                        style={[styles.boxInput, styles.monoText]}
                        placeholder="0"
                        placeholderTextColor={THEME.textMuted}
                      />
                    </View>
                    <View style={styles.col}>
                      <Text style={styles.subLabel}>Tj. Jabatan (Rp)</Text>
                      <TextInput
                        value={tjJabatanInput}
                        onChangeText={(v) => {
                          const f = formatNumberInput(v);
                          setTjJabatanInput(f);
                          recalcNetSalary({ tjJabatan: f });
                        }}
                        keyboardType="numeric"
                        style={[styles.boxInput, styles.monoText]}
                        placeholder="0"
                        placeholderTextColor={THEME.textMuted}
                      />
                    </View>
                  </View>

                  <View style={styles.twoCol}>
                    <View style={styles.col}>
                      <Text style={styles.subLabel}>Tj. Konsumsi (Rp)</Text>
                      <TextInput
                        value={tjKonsumsiInput}
                        onChangeText={(v) => {
                          const f = formatNumberInput(v);
                          setTjKonsumsiInput(f);
                          recalcNetSalary({ tjKonsumsi: f });
                        }}
                        keyboardType="numeric"
                        style={[styles.boxInput, styles.monoText]}
                        placeholder="0"
                        placeholderTextColor={THEME.textMuted}
                      />
                    </View>
                    <View style={styles.col}>
                      <Text style={styles.subLabel}>Bonus / Komisi (Rp)</Text>
                      <TextInput
                        value={bonusTargetInput}
                        onChangeText={(v) => {
                          const f = formatNumberInput(v);
                          setBonusTargetInput(f);
                          recalcNetSalary({ bonus: f });
                        }}
                        keyboardType="numeric"
                        style={[styles.boxInput, styles.monoText]}
                        placeholder="0"
                        placeholderTextColor={THEME.textMuted}
                      />
                    </View>
                  </View>

                  <View style={styles.twoCol}>
                    <View style={styles.col}>
                      <Text style={[styles.subLabel, { color: THEME.roseDark }]}>
                        Potongan PPh 21 (Rp)
                      </Text>
                      <TextInput
                        value={pph21Input}
                        onChangeText={(v) => {
                          const f = formatNumberInput(v);
                          setPph21Input(f);
                          recalcNetSalary({ pph21: f });
                        }}
                        keyboardType="numeric"
                        style={[styles.boxInput, styles.monoText, styles.deductInput]}
                        placeholder="0"
                        placeholderTextColor={THEME.textMuted}
                      />
                    </View>
                    <View style={styles.col}>
                      <Text style={[styles.subLabel, { color: THEME.roseDark }]}>
                        Potongan Lain (Rp)
                      </Text>
                      <TextInput
                        value={potonganLainInput}
                        onChangeText={(v) => {
                          const f = formatNumberInput(v);
                          setPotonganLainInput(f);
                          recalcNetSalary({ potLain: f });
                        }}
                        keyboardType="numeric"
                        style={[styles.boxInput, styles.monoText, styles.deductInput]}
                        placeholder="0"
                        placeholderTextColor={THEME.textMuted}
                      />
                    </View>
                  </View>

                  <Text style={styles.summaryStrip}>
                    Penghasilan: {formatRupiah(totalPenghasilan)} · Potongan:{' '}
                    {formatRupiah(totalPotongan)}
                  </Text>
                  <Text style={styles.hintText}>
                    Rincian slip gaji tersimpan ke MySQL &amp; dapat dicetak/kirim PDF dari versi website.
                  </Text>
                </View>
              ) : null}

              {/* Keterangan */}
              <Text style={styles.fieldLabel}>
                {formJenis === 'Gaji Karyawan' || formJenis === 'Kirim Token Listrik PLN'
                  ? 'Keterangan Tambahan (Opsional)'
                  : 'Keterangan Mutasi *'}
              </Text>
              <TextInput
                value={formKet}
                onChangeText={setFormKet}
                style={styles.modalInput}
                placeholder={
                  formJenis === 'Masuk'
                    ? 'Contoh: Pembayaran tagihan pelanggan'
                    : formJenis === 'Gaji Karyawan'
                    ? 'Contoh: Pembayaran Gaji Bulan Ini'
                    : formJenis === 'Kirim Token Listrik PLN'
                    ? 'Otomatis diisi IDPEL bila dikosongkan'
                    : 'Contoh: Pembelian perlengkapan teknis'
                }
                placeholderTextColor={THEME.textMuted}
              />

              {/* Nominal */}
              <Text style={styles.fieldLabel}>
                {formJenis === 'Gaji Karyawan'
                  ? 'Penerimaan Bersih (A - B)'
                  : formJenis === 'Kirim Token Listrik PLN'
                  ? 'Nominal Token (Potong Kas Otomatis)'
                  : 'Nominal (Rupiah) *'}
              </Text>
              <View style={styles.nominalRow}>
                <Text style={styles.rpPrefix}>Rp</Text>
                <TextInput
                  value={formNominal}
                  onChangeText={(v) => setFormNominal(formatNumberInput(v))}
                  keyboardType="numeric"
                  style={styles.nominalInput}
                  placeholder="0"
                  placeholderTextColor={THEME.textMuted}
                />
              </View>

              <Pressable
                onPress={handleSave}
                disabled={saving}
                style={[styles.saveBtn, saving && { opacity: 0.7 }]}
              >
                {saving ? (
                  <ActivityIndicator color={THEME.white} size="small" />
                ) : (
                  <Text style={styles.saveBtnText}>
                    {formJenis === 'Gaji Karyawan'
                      ? 'Simpan Gaji & Rincian Slip'
                      : formJenis === 'Kirim Token Listrik PLN'
                      ? 'Simpan Transaksi & Kirim Token PLN'
                      : 'Simpan Mutasi Keuangan'}
                  </Text>
                )}
              </Pressable>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Employee Selector Sub-Modal */}
      <Modal
        visible={empPickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setEmpPickerOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.pickerSheet, { paddingBottom: Math.max(insets.bottom, 18) }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Pilih Karyawan ({user.cabang})</Text>
              <Pressable onPress={() => setEmpPickerOpen(false)} hitSlop={8}>
                <Ionicons name="close" size={22} color={THEME.textSecondary} />
              </Pressable>
            </View>
            <ScrollView style={{ maxHeight: 340 }}>
              {branchEmployees.length === 0 ? (
                <Text style={styles.emptyText}>Belum ada data karyawan terdaftar.</Text>
              ) : (
                branchEmployees.map((emp, idx) => (
                  <Pressable
                    key={`${emp.id || emp.nama}-${idx}`}
                    onPress={() => handleSelectEmployee(emp)}
                    style={[
                      styles.pickerOption,
                      karyawanSelect === emp.nama && styles.pickerOptionActive
                    ]}
                  >
                    <View style={styles.flex}>
                      <Text style={styles.pickerOptName}>{emp.nama}</Text>
                      <Text style={styles.pickerOptMeta}>
                        {emp.jabatan} · {emp.noWa ? `WA: ${emp.noWa}` : 'Belum ada WA'}
                      </Text>
                    </View>
                    {karyawanSelect === emp.nama ? (
                      <Ionicons name="checkmark-circle" size={20} color={THEME.orange} />
                    ) : null}
                  </Pressable>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, backgroundColor: THEME.bg },
  content: { padding: 16, paddingBottom: 92, gap: 10 },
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
  chipRow: { gap: 8, paddingVertical: 4 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: THEME.white,
    borderWidth: 1,
    borderColor: THEME.border
  },
  chipActive: { backgroundColor: THEME.blue, borderColor: THEME.blue },
  chipText: { fontSize: 12, fontWeight: '700', color: THEME.textSecondary },
  chipTextActive: { color: THEME.white },
  countText: { fontSize: 11.5, color: THEME.textMuted, fontWeight: '600', marginBottom: 2 },
  emptyCard: {
    backgroundColor: THEME.white,
    borderRadius: 18,
    padding: 32,
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: THEME.borderSoft
  },
  emptyText: { color: THEME.textMuted, fontSize: 13, textAlign: 'center', paddingVertical: 12 },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: THEME.white,
    borderRadius: 16,
    padding: 13,
    borderWidth: 1,
    borderColor: THEME.borderSoft
  },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center'
  },
  rowBody: { flex: 1 },
  rowTitle: { fontSize: 13.5, fontWeight: '700', color: THEME.text },
  rowSub: { fontSize: 11.5, color: THEME.textMuted, marginTop: 2 },
  rowAmount: {
    fontSize: 13.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums']
  },
  fab: {
    position: 'absolute',
    right: 18,
    bottom: 18,
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: THEME.orange,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: THEME.orangeDark,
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
    maxHeight: '90%',
    backgroundColor: THEME.white,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 18,
    paddingTop: 18
  },
  pickerSheet: {
    backgroundColor: THEME.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 16
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10
  },
  modalTitle: { fontSize: 17, fontWeight: '800', color: THEME.text },
  modalSub: { fontSize: 11.5, color: THEME.textMuted, marginTop: 2 },
  modalScroll: { paddingBottom: 14 },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.textSecondary,
    marginTop: 12,
    marginBottom: 6
  },
  subLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: THEME.text,
    marginTop: 10,
    marginBottom: 5
  },
  jenisGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  jenisBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: THEME.surfaceAlt,
    borderWidth: 1,
    borderColor: THEME.border
  },
  jenisBtnActive: {
    backgroundColor: THEME.orangeLight,
    borderColor: THEME.orange
  },
  jenisBtnText: { fontSize: 12, fontWeight: '700', color: THEME.textSecondary },
  jenisBtnTextActive: { color: THEME.orangeDark },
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
  boxInput: {
    backgroundColor: THEME.white,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 10,
    paddingHorizontal: 11,
    minHeight: 42,
    fontSize: 13,
    color: THEME.text
  },
  deductInput: {
    borderColor: '#FECACA'
  },
  monoText: {
    fontWeight: '700',
    fontVariant: ['tabular-nums']
  },
  plnBox: {
    marginTop: 12,
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderRadius: 16,
    padding: 13
  },
  gajiBox: {
    marginTop: 12,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 16,
    padding: 13
  },
  sectionBoxHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2
  },
  plnBoxTitle: { fontSize: 13, fontWeight: '800', color: THEME.blueDeep },
  gajiBoxTitle: { fontSize: 13, fontWeight: '800', color: THEME.orangeDark },
  hintText: { fontSize: 11, color: THEME.textMuted, marginTop: 4, fontWeight: '600' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 12
  },
  switchLabel: { flex: 1, fontSize: 11.5, fontWeight: '700', color: THEME.text },
  pickerBtn: {
    backgroundColor: THEME.white,
    borderWidth: 1,
    borderColor: '#FDBA74',
    borderRadius: 10,
    paddingHorizontal: 12,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  pickerBtnText: { flex: 1, fontSize: 13, fontWeight: '700', color: THEME.text },
  pickerOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: THEME.borderSoft,
    borderRadius: 10
  },
  pickerOptionActive: {
    backgroundColor: THEME.orangeLight
  },
  pickerOptName: { fontSize: 13.5, fontWeight: '700', color: THEME.text },
  pickerOptMeta: { fontSize: 11.5, color: THEME.textMuted, marginTop: 2 },
  statusChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  miniChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: THEME.white,
    borderWidth: 1,
    borderColor: THEME.border
  },
  miniChipActive: {
    backgroundColor: THEME.blue,
    borderColor: THEME.blue
  },
  miniChipText: { fontSize: 11, fontWeight: '700', color: THEME.textSecondary },
  miniChipTextActive: { color: THEME.white },
  twoCol: { flexDirection: 'row', gap: 8 },
  col: { flex: 1 },
  summaryStrip: {
    marginTop: 10,
    fontSize: 11.5,
    fontWeight: '800',
    color: THEME.blueDeep,
    fontVariant: ['tabular-nums']
  },
  nominalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.surfaceAlt,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 46
  },
  rpPrefix: { fontSize: 13.5, fontWeight: '800', color: THEME.textMuted, marginRight: 6 },
  nominalInput: {
    flex: 1,
    fontSize: 15,
    fontWeight: '800',
    color: THEME.text,
    fontVariant: ['tabular-nums']
  },
  saveBtn: {
    marginTop: 18,
    backgroundColor: THEME.blue,
    minHeight: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center'
  },
  saveBtnText: { color: THEME.white, fontSize: 14, fontWeight: '800' }
});
