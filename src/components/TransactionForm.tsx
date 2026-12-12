import React, { useState, useEffect } from 'react';
import { Employee, PayslipDetails, PlnTokenDetails, TransactionJenis } from '../types';
import {
  Calendar,
  Tag,
  FileText,
  DollarSign,
  Plus,
  AlertCircle,
  Smartphone,
  FileCheck2,
  Zap,
  KeyRound,
  CheckCircle2
} from 'lucide-react';
import { formatPeriodeBulan, normalizeEmployeeWa } from '../utils/payslipPdf';

interface TransactionFormProps {
  employees: Employee[];
  currentCabang: string;
  signerName: string;
  signerRole: string;
  onSave: (data: {
    tanggal: string;
    ket: string;
    jenis: TransactionJenis;
    nominal: number;
    isEncrypted?: boolean;
    passcodeUsed?: string;
    payslipDetails?: PayslipDetails;
    sendPayslipWa?: boolean;
    updatedEmployeeWa?: { nama: string; cabang: string; noWa: string };
    plnDetails?: PlnTokenDetails;
    sendPlnWa?: boolean;
  }) => Promise<void>;
  isLoading: boolean;
}

export default function TransactionForm({
  employees,
  currentCabang,
  signerName,
  signerRole,
  onSave,
  isLoading
}: TransactionFormProps) {
  const todayDefault = new Date().toISOString().substring(0, 10);
  const [tanggal, setTanggal] = useState(todayDefault);
  const [jenis, setJenis] = useState<TransactionJenis>('Masuk');
  const [karyawanSelect, setKaryawanSelect] = useState('');
  const [ket, setKet] = useState('');
  const [nominal, setNominal] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Payslip breakdown fields for Gaji Karyawan
  const [periodeSlip, setPeriodeSlip] = useState(() => formatPeriodeBulan(todayDefault));
  const [statusKaryawan, setStatusKaryawan] = useState('Karyawan Tetap');
  const [employeeWaInput, setEmployeeWaInput] = useState('');
  const [gapokInput, setGapokInput] = useState('');
  const [tjJabatanInput, setTjJabatanInput] = useState('');
  const [tjKonsumsiInput, setTjKonsumsiInput] = useState('');
  const [bonusTargetInput, setBonusTargetInput] = useState('');
  const [pph21Input, setPph21Input] = useState('');
  const [potonganLainInput, setPotonganLainInput] = useState('');
  const [sendPayslipWa, setSendPayslipWa] = useState(true);

  // PLN Electricity Token fields for Kirim Token Listrik PLN
  const [plnWaInput, setPlnWaInput] = useState('');
  const [plnCustomerId, setPlnCustomerId] = useState('');
  const [plnTokenCode, setPlnTokenCode] = useState('');
  const [plnStatus, setPlnStatus] = useState('SUKSES');
  const [plnNote, setPlnNote] = useState('mohon segera input token ke kWh meter');
  const [sendPlnWa, setSendPlnWa] = useState(true);

  const formatRupiahInput = (value: string): string => {
    if (!value) return '';
    let str = value;
    if (str.endsWith('.')) {
      if (!str.slice(0, -1).includes(',')) {
        str = str.slice(0, -1) + ',';
      } else {
        str = str.slice(0, -1);
      }
    }
    const parts = str.split(',');
    const integerPart = parts[0].replace(/\D/g, '');
    const decimalPart = parts.length > 1 ? parts[1].replace(/\D/g, '').substring(0, 2) : null;
    const formattedInteger = integerPart ? integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : '';
    if (decimalPart !== null) {
      return formattedInteger + ',' + decimalPart;
    }
    return formattedInteger;
  };

  const numberToRupiahInput = (num: number): string => {
    if (!num || num <= 0) return '';
    return new Intl.NumberFormat('id-ID', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2
    }).format(num);
  };

  const parseRupiahInput = (formattedStr: string): number => {
    if (!formattedStr) return 0;
    const strippedDots = formattedStr.replace(/\./g, '');
    const standardDecimal = strippedDots.replace(',', '.');
    const num = parseFloat(standardDecimal);
    return isNaN(num) ? 0 : num;
  };

  const filteredEmployees = employees.filter((emp) => emp.cabang === currentCabang);
  const selectedEmployee = filteredEmployees.find((emp) => emp.nama === karyawanSelect) || null;

  // Sync period when payment date changes
  useEffect(() => {
    if (tanggal) {
      setPeriodeSlip(formatPeriodeBulan(tanggal));
    }
  }, [tanggal]);

  // Populate employee contact & reset salary breakdown for manual input when paying salary
  const handleSelectEmployee = (empName: string) => {
    setKaryawanSelect(empName);
    if (formError) setFormError(null);

    const emp = filteredEmployees.find((e) => e.nama === empName);
    if (!emp) {
      setEmployeeWaInput('');
      setGapokInput('');
      setTjJabatanInput('');
      setTjKonsumsiInput('');
      setBonusTargetInput('');
      setPph21Input('');
      setPotonganLainInput('');
      setNominal('');
      return;
    }

    setEmployeeWaInput(emp.noWa || '');
    setStatusKaryawan(emp.status || 'Karyawan Tetap');
    setGapokInput('');
    setTjJabatanInput('');
    setTjKonsumsiInput('');
    setBonusTargetInput('');
    setPph21Input('');
    setPotonganLainInput('');
    setNominal('');
    if (!ket.trim()) {
      setKet(`Pembayaran Gaji ${formatPeriodeBulan(tanggal)}`);
    }
  };

  const recalcNetSalary = (overrides?: {
    gapok?: string;
    tjJabatan?: string;
    tjKonsumsi?: string;
    bonus?: string;
    pph21?: string;
    potLain?: string;
  }) => {
    const g = parseRupiahInput(overrides?.gapok !== undefined ? overrides.gapok : gapokInput);
    const tj = parseRupiahInput(overrides?.tjJabatan !== undefined ? overrides.tjJabatan : tjJabatanInput);
    const tk = parseRupiahInput(overrides?.tjKonsumsi !== undefined ? overrides.tjKonsumsi : tjKonsumsiInput);
    const b = parseRupiahInput(overrides?.bonus !== undefined ? overrides.bonus : bonusTargetInput);
    const p1 = parseRupiahInput(overrides?.pph21 !== undefined ? overrides.pph21 : pph21Input);
    const p2 = parseRupiahInput(overrides?.potLain !== undefined ? overrides.potLain : potonganLainInput);
    const net = Math.max(0, g + tj + tk + b - (p1 + p2));
    setNominal(numberToRupiahInput(net));
  };

  const totalPenghasilan =
    parseRupiahInput(gapokInput) +
    parseRupiahInput(tjJabatanInput) +
    parseRupiahInput(tjKonsumsiInput) +
    parseRupiahInput(bonusTargetInput);
  const totalPotongan = parseRupiahInput(pph21Input) + parseRupiahInput(potonganLainInput);
  const waStatus = employeeWaInput.trim() ? normalizeEmployeeWa(employeeWaInput) : null;
  const plnWaStatus = plnWaInput.trim() ? normalizeEmployeeWa(plnWaInput) : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const numericNominal = parseRupiahInput(nominal);
    if (!nominal || numericNominal <= 0) {
      setFormError('Masukkan nominal transaksi yang valid (lebih besar dari 0).');
      return;
    }

    let finalKet = ket.trim();
    let payslipDetails: PayslipDetails | undefined;
    let updatedEmployeeWa: { nama: string; cabang: string; noWa: string } | undefined;
    let plnDetails: PlnTokenDetails | undefined;

    if (jenis === 'Gaji Karyawan') {
      if (!karyawanSelect || !selectedEmployee) {
        setFormError('Pilih karyawan penerima pembayaran gaji terlebih dahulu.');
        return;
      }

      let normalizedWa = '';
      if (employeeWaInput.trim()) {
        const check = normalizeEmployeeWa(employeeWaInput);
        if (!check.valid) {
          setFormError(check.error || 'Format nomor WhatsApp karyawan tidak valid.');
          return;
        }
        normalizedWa = check.value;
        if (normalizedWa !== (selectedEmployee.noWa || '')) {
          updatedEmployeeWa = {
            nama: selectedEmployee.nama,
            cabang: currentCabang,
            noWa: normalizedWa
          };
        }
      } else if (sendPayslipWa) {
        setFormError('Isi Nomor Telepon WA karyawan atau matikan opsi kirim WA otomatis.');
        return;
      }

      const gapokVal = parseRupiahInput(gapokInput);
      const tjJabVal = parseRupiahInput(tjJabatanInput);
      const tjKonVal = parseRupiahInput(tjKonsumsiInput);
      const bonusVal = parseRupiahInput(bonusTargetInput);
      const pphVal = parseRupiahInput(pph21Input);
      const potLainVal = parseRupiahInput(potonganLainInput);

      // Ensure earnings reflect nominal even if admin edited nominal directly without breakdown
      const effectiveGapok =
        gapokVal + tjJabVal + tjKonVal + bonusVal === 0 ? numericNominal : gapokVal;

      payslipDetails = {
        periode: periodeSlip.trim() || formatPeriodeBulan(tanggal),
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
        tanggalBayar: tanggal,
        cabang: currentCabang,
        namaPenandatangan: signerName || 'Finance Cabang',
        jabatanPenandatangan: signerRole === 'Superadmin' ? 'Manajer Operasional' : signerRole || 'Manajer Operasional'
      };

      finalKet = `Gaji: ${karyawanSelect} - ${finalKet || `Pembayaran Gaji ${payslipDetails.periode}`}`;
    } else if (jenis === 'Kirim Token Listrik PLN') {
      const cleanCustomerId = plnCustomerId.trim();
      const cleanToken = plnTokenCode.trim();
      const cleanStatus = plnStatus.trim() || 'SUKSES';
      const cleanNote = plnNote.trim() || 'mohon segera input token ke kWh meter';

      if (!cleanCustomerId) {
        setFormError('Masukkan ID Pelanggan PLN terlebih dahulu.');
        return;
      }
      if (!cleanToken) {
        setFormError('Masukkan Kode Token / Stroom PLN terlebih dahulu.');
        return;
      }

      let normalizedPlnWa = '';
      if (plnWaInput.trim()) {
        const waCheck = normalizeEmployeeWa(plnWaInput);
        if (!waCheck.valid) {
          setFormError(waCheck.error || 'Format No WhatsApp penerima token tidak valid.');
          return;
        }
        normalizedPlnWa = waCheck.value;
      } else if (sendPlnWa) {
        setFormError('Isi No WhatsApp tujuan pengiriman Token Listrik PLN atau matikan opsi kirim WA.');
        return;
      }

      plnDetails = {
        noWa: normalizedPlnWa,
        idPelanggan: cleanCustomerId,
        nominalToken: numericNominal,
        tokenStroom: cleanToken,
        status: cleanStatus,
        note: cleanNote,
        tanggal,
        cabang: currentCabang
      };

      finalKet = finalKet
        ? `Token PLN [${cleanCustomerId}] · ${finalKet}`
        : `Token Listrik PLN · IDPEL ${cleanCustomerId} (${cleanStatus})`;
    }

    await onSave({
      tanggal,
      ket: finalKet,
      jenis,
      nominal: numericNominal,
      isEncrypted: false,
      passcodeUsed: undefined,
      payslipDetails,
      sendPayslipWa: jenis === 'Gaji Karyawan' ? sendPayslipWa : false,
      updatedEmployeeWa,
      plnDetails,
      sendPlnWa: jenis === 'Kirim Token Listrik PLN' ? sendPlnWa : false
    });

    setKet('');
    setNominal('');
    setKaryawanSelect('');
    setEmployeeWaInput('');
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
  };

  return (
    <div
      id="quick-transaction-card"
      className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 p-5 sm:p-6 rounded-2xl shadow-xs transition-colors"
    >
      <div className="flex items-center justify-between mb-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-[#5b16f5] text-white flex items-center justify-center shrink-0">
            <DollarSign className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Entri Mutasi Keuangan Baru
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Tersinkronisasi langsung ke buku kas cabang {currentCabang}
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-blue-500" /> Tanggal
            </label>
            <input
              type="date"
              required
              value={tanggal}
              onChange={(e) => setTanggal(e.target.value)}
              className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 transition-colors text-xs font-semibold text-slate-800 dark:text-slate-200 tabular-nums"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5 text-orange-500" /> Jenis Transaksi
            </label>
            <select
              value={jenis}
              onChange={(e) => {
                setJenis(e.target.value as TransactionJenis);
                setKaryawanSelect('');
                setEmployeeWaInput('');
                setFormError(null);
              }}
              className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 transition-colors text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              <option value="Masuk">Masuk (Dana Masuk)</option>
              <option value="Keluar">Keluar (Operasional)</option>
              <option value="Gaji Karyawan">Gaji Karyawan (Slip PDF &amp; WA)</option>
              <option value="Kirim Token Listrik PLN">Kirim Token Listrik PLN (Keluar &amp; Kirim WA)</option>
            </select>
          </div>
        </div>

        {jenis === 'Kirim Token Listrik PLN' && (
          <div className="p-4 sm:p-5 bg-sky-50/75 dark:bg-sky-950/20 border border-sky-200/80 dark:border-sky-900/50 rounded-2xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg bg-[#0ea5e9] text-white flex items-center justify-center shrink-0">
                  <Zap className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-xs font-bold text-sky-950 dark:text-sky-100">
                    Detail Pengiriman Token Listrik PLN
                  </h3>
                  <p className="text-[11px] text-sky-700 dark:text-sky-300">
                    Tercatat sebagai mutasi keluar (otomatis mengurangi saldo kas cabang) &amp; mengirim struk via WhatsApp API
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Status: {plnStatus || 'SUKSES'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  No WhatsApp Penerima Token
                </label>
                <input
                  type="tel"
                  required={sendPlnWa}
                  value={plnWaInput}
                  onChange={(e) => {
                    setPlnWaInput(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="6281234567890 atau 081234567890"
                  className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-sky-200 dark:border-sky-800/70 px-3.5 py-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500 transition-colors text-xs font-mono font-bold text-slate-800 dark:text-slate-200 tabular-nums"
                />
                {plnWaStatus && (
                  <p
                    className={`text-[11px] font-medium ${
                      plnWaStatus.valid
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {plnWaStatus.valid ? `Siap kirim ke WA: ${plnWaStatus.value}` : plnWaStatus.error}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  ID Pelanggan PLN (Input Manual)
                </label>
                <input
                  type="text"
                  required
                  value={plnCustomerId}
                  onChange={(e) => {
                    setPlnCustomerId(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="Contoh: 53829104821"
                  className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-sky-200 dark:border-sky-800/70 px-3.5 py-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500 transition-colors text-xs font-mono font-bold text-slate-800 dark:text-slate-200 tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-[#5b16f5] dark:text-indigo-400" />
                  Token / Stroom PLN (Input Manual)
                </label>
                <input
                  type="text"
                  required
                  value={plnTokenCode}
                  onChange={(e) => {
                    setPlnTokenCode(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="Contoh: 4829-1928-3746-5501-8291"
                  className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-sky-200 dark:border-sky-800/70 px-3.5 py-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500 transition-colors text-xs font-mono font-bold tracking-wider text-slate-900 dark:text-slate-100 tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  Status Transaksi
                </label>
                <input
                  type="text"
                  value={plnStatus}
                  onChange={(e) => setPlnStatus(e.target.value)}
                  placeholder="SUKSES"
                  className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-sky-200 dark:border-sky-800/70 px-3.5 py-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500 transition-colors text-xs font-bold uppercase text-emerald-700 dark:text-emerald-400"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 block">
                Catatan / Note Pesan WhatsApp
              </label>
              <input
                type="text"
                value={plnNote}
                onChange={(e) => setPlnNote(e.target.value)}
                placeholder="mohon segera input token ke kWh meter"
                className="w-full min-h-[40px] bg-white dark:bg-slate-950 border border-sky-200 dark:border-sky-800/70 px-3.5 py-2 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500 transition-colors text-xs font-medium text-slate-800 dark:text-slate-200"
              />
            </div>

            <label className="flex items-center gap-2.5 pt-1 cursor-pointer text-xs">
              <input
                type="checkbox"
                checked={sendPlnWa}
                onChange={(e) => setSendPlnWa(e.target.checked)}
                className="rounded border-sky-300 dark:border-sky-700 text-emerald-600 focus:ring-emerald-500 w-4 h-4"
              />
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                Kirim otomatis kode <span className="text-sky-700 dark:text-sky-400">Token Listrik PLN</span> &amp; status{' '}
                <span className="font-bold text-emerald-700 dark:text-emerald-400">{plnStatus || 'SUKSES'}</span> ke No WhatsApp tujuan via API Kirimi
              </span>
            </label>
          </div>
        )}

        {jenis === 'Gaji Karyawan' && (
          <div className="p-4 sm:p-5 bg-orange-50/70 dark:bg-orange-950/20 border border-orange-200/80 dark:border-orange-900/50 rounded-2xl space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-orange-900 dark:text-orange-200 block">
                  Pilih Penerima Gaji ({currentCabang})
                </label>
                <select
                  required
                  value={karyawanSelect}
                  onChange={(e) => handleSelectEmployee(e.target.value)}
                  className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-orange-200 dark:border-orange-800 px-3.5 py-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 transition-colors text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
                >
                  <option value="">-- Hubungkan ke Kontak Karyawan --</option>
                  {filteredEmployees.map((emp, index) => (
                    <option key={index} value={emp.nama}>
                      {emp.nama} ({emp.jabatan}){emp.noWa ? ` · WA: ${emp.noWa}` : ' · Belum ada WA'}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-orange-900 dark:text-orange-200 flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  Nomor WA Penerima Slip Gaji
                </label>
                <input
                  type="tel"
                  value={employeeWaInput}
                  onChange={(e) => {
                    setEmployeeWaInput(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="6281234567890 atau 081234567890"
                  className="w-full min-h-[42px] bg-white dark:bg-slate-950 border border-orange-200 dark:border-orange-800 px-3.5 py-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 transition-colors text-xs font-mono font-bold text-slate-800 dark:text-slate-200 tabular-nums"
                />
                {waStatus && (
                  <p
                    className={`text-[11px] font-medium ${
                      waStatus.valid
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {waStatus.valid ? `Siap kirim PDF ke: ${waStatus.value}` : waStatus.error}
                  </p>
                )}
              </div>
            </div>

            {filteredEmployees.length === 0 ? (
              <p className="text-xs text-amber-700 dark:text-amber-400 font-medium">
                Belum ada karyawan terdaftar di cabang ini. Tambahkan karyawan di tab Data Karyawan terlebih dahulu.
              </p>
            ) : (
              <div className="space-y-3 pt-2 border-t border-orange-200/70 dark:border-orange-900/50">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-orange-900 dark:text-orange-200 flex items-center gap-1.5">
                    <FileCheck2 className="w-3.5 h-3.5" /> Rincian Komponen PDF Slip Gaji
                  </span>
                  <span className="text-[11px] font-mono font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                    Penghasilan: Rp {totalPenghasilan.toLocaleString('id-ID')} · Potongan: Rp {totalPotongan.toLocaleString('id-ID')}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                      Periode Slip
                    </label>
                    <input
                      type="text"
                      value={periodeSlip}
                      onChange={(e) => setPeriodeSlip(e.target.value)}
                      placeholder="November 2026"
                      className="w-full min-h-[38px] bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-800 dark:text-slate-200"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                      Status Karyawan
                    </label>
                    <select
                      value={statusKaryawan}
                      onChange={(e) => setStatusKaryawan(e.target.value)}
                      className="w-full min-h-[38px] bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-800 dark:text-slate-200"
                    >
                      <option value="Karyawan Tetap">Karyawan Tetap</option>
                      <option value="Karyawan Kontrak">Karyawan Kontrak</option>
                      <option value="Freelance / Harian">Freelance / Harian</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                      Gaji Pokok (Rp)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="0"
                      value={gapokInput}
                      onChange={(e) => {
                        const val = formatRupiahInput(e.target.value);
                        setGapokInput(val);
                        recalcNetSalary({ gapok: val });
                      }}
                      className="w-full min-h-[38px] bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-lg text-xs font-mono font-bold tabular-nums text-slate-800 dark:text-slate-200"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                      Tj. Jabatan (Rp)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="0"
                      value={tjJabatanInput}
                      onChange={(e) => {
                        const val = formatRupiahInput(e.target.value);
                        setTjJabatanInput(val);
                        recalcNetSalary({ tjJabatan: val });
                      }}
                      className="w-full min-h-[38px] bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-lg text-xs font-mono font-bold tabular-nums text-slate-800 dark:text-slate-200"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                      Tj. Konsumsi (Rp)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="0"
                      value={tjKonsumsiInput}
                      onChange={(e) => {
                        const val = formatRupiahInput(e.target.value);
                        setTjKonsumsiInput(val);
                        recalcNetSalary({ tjKonsumsi: val });
                      }}
                      className="w-full min-h-[38px] bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-lg text-xs font-mono font-bold tabular-nums text-slate-800 dark:text-slate-200"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                      Bonus Target / Komisi (Rp)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="0"
                      value={bonusTargetInput}
                      onChange={(e) => {
                        const val = formatRupiahInput(e.target.value);
                        setBonusTargetInput(val);
                        recalcNetSalary({ bonus: val });
                      }}
                      className="w-full min-h-[38px] bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-lg text-xs font-mono font-bold tabular-nums text-slate-800 dark:text-slate-200"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 block mb-1">
                      Potongan PPh 21 (Rp)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="0"
                      value={pph21Input}
                      onChange={(e) => {
                        const val = formatRupiahInput(e.target.value);
                        setPph21Input(val);
                        recalcNetSalary({ pph21: val });
                      }}
                      className="w-full min-h-[38px] bg-white dark:bg-slate-950 border border-rose-200 dark:border-rose-900/50 px-3 py-1.5 rounded-lg text-xs font-mono font-bold tabular-nums text-slate-800 dark:text-slate-200"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 block mb-1">
                      Asuransi / Potongan Lain (Rp)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="0"
                      value={potonganLainInput}
                      onChange={(e) => {
                        const val = formatRupiahInput(e.target.value);
                        setPotonganLainInput(val);
                        recalcNetSalary({ potLain: val });
                      }}
                      className="w-full min-h-[38px] bg-white dark:bg-slate-950 border border-rose-200 dark:border-rose-900/50 px-3 py-1.5 rounded-lg text-xs font-mono font-bold tabular-nums text-slate-800 dark:text-slate-200"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2.5 pt-1 cursor-pointer text-xs">
                  <input
                    type="checkbox"
                    checked={sendPayslipWa}
                    onChange={(e) => setSendPayslipWa(e.target.checked)}
                    className="rounded border-orange-300 dark:border-orange-700 text-emerald-600 focus:ring-emerald-500 w-4 h-4"
                  />
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Kirim otomatis bukti &amp; lampiran <span className="text-emerald-700 dark:text-emerald-400">PDF Slip Gaji</span> ke nomor WA karyawan via API Kirimi
                  </span>
                </label>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-7 space-y-1.5">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-blue-500" /> Keterangan Mutasi
            </label>
            <input
              type="text"
              required={jenis !== 'Gaji Karyawan' && jenis !== 'Kirim Token Listrik PLN'}
              placeholder={
                jenis === 'Masuk'
                  ? 'Contoh: Pembayaran tagihan pelanggan / Setoran kas'
                  : jenis === 'Gaji Karyawan'
                  ? 'Contoh: Pembayaran Gaji Bulan Ini (opsional)'
                  : jenis === 'Kirim Token Listrik PLN'
                  ? 'Catatan tambahan mutasi PLN (opsional, otomatis diisi IDPEL)'
                  : 'Contoh: Pembelian perlengkapan teknis'
              }
              value={ket}
              onChange={(e) => setKet(e.target.value)}
              className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 transition-colors text-xs font-medium text-slate-800 dark:text-slate-200"
            />
          </div>

          <div className="md:col-span-5 space-y-1.5">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <DollarSign className="w-3.5 h-3.5 text-emerald-500" />{' '}
              {jenis === 'Gaji Karyawan'
                ? 'Penerimaan Bersih (A - B)'
                : jenis === 'Kirim Token Listrik PLN'
                ? 'Nominal Token (Potong Kas Otomatis)'
                : 'Nominal (Rupiah)'}
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 dark:text-slate-500">
                Rp
              </span>
              <input
                type="text"
                inputMode="decimal"
                required
                placeholder="0"
                value={nominal}
                onChange={(e) => {
                  setNominal(formatRupiahInput(e.target.value));
                  if (formError) setFormError(null);
                }}
                className="w-full min-h-[42px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 py-2.5 pr-3.5 pl-9 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 transition-colors text-sm font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums"
              />
            </div>
          </div>
        </div>

        {formError && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        <div className="pt-1 flex justify-end">
          <button
            type="submit"
            disabled={isLoading}
            className="w-full sm:w-auto min-h-[44px] bg-[#5b16f5] hover:bg-[#4c13e3] text-white px-6 py-2.5 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>
              {isLoading
                ? 'Menyimpan ke MySQL...'
                : jenis === 'Gaji Karyawan'
                ? 'Simpan Gaji & Proses Slip PDF'
                : jenis === 'Kirim Token Listrik PLN'
                ? 'Simpan Transaksi & Kirim Token PLN'
                : 'Simpan Mutasi Keuangan'}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
}
