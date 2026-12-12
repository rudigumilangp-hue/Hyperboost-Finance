import { WaMessageTemplates } from '../types';

export type WaTemplateKey = keyof WaMessageTemplates;

export const DEFAULT_WA_TEMPLATES: WaMessageTemplates = {
  createMutation: [
    '{{judul}}',
    'HYPERBOOST FINANCE · Cabang *{{cabang}}*',
    '━━━━━━━━━━━━━━━━━━━━━━',
    '📌 *Status:* {{status}}',
    '📅 *Tgl Transaksi:* {{tanggal}}',
    '🕒 *Waktu Kirim:* {{waktu}}',
    '🏷️ *Kategori:* {{kategori}}',
    '📝 *Keterangan:* {{keterangan}}',
    '💵 *Nominal:* *{{nominal}}*',
    '{{baris_saldo}}',
    '━━━━━━━━━━━━━━━━━━━━━━',
    '👤 *Operator:* {{operator}}',
    '🆔 *Ref:* {{ref}}',
    '_Notifikasi bukti mutasi kas otomatis via Kirimi WhatsApp API._'
  ].join('\n'),

  deleteMutation: [
    '{{judul}}',
    'HYPERBOOST FINANCE · Cabang *{{cabang}}*',
    '━━━━━━━━━━━━━━━━━━━━━━',
    '📌 *Status:* {{status}}',
    '📅 *Tgl Hapus:* {{tanggal}}',
    '🕒 *Waktu Kirim:* {{waktu}}',
    '🏷️ *Kategori:* {{kategori}}',
    '📝 *Keterangan:* {{keterangan}}',
    '💵 *Nominal Dihapus:* *{{nominal}}*',
    '{{rincian_hapus}}',
    '{{baris_saldo}}',
    '━━━━━━━━━━━━━━━━━━━━━━',
    '👤 *Operator:* {{operator}}',
    '🆔 *Ref:* {{ref}}',
    '_Audit penghapusan mutasi kas otomatis via Kirimi WhatsApp API._'
  ].join('\n'),

  debtMutation: [
    '{{judul}}',
    'HYPERBOOST FINANCE · Cabang *{{cabang}}*',
    '━━━━━━━━━━━━━━━━━━━━━━',
    '📌 *Status:* {{status}}',
    '📅 *Tgl Transaksi:* {{tanggal}}',
    '🕒 *Waktu Kirim:* {{waktu}}',
    '🏷️ *Kategori:* {{kategori}}',
    '📝 *Keterangan:* {{keterangan}}',
    '💵 *Nominal:* *{{nominal}}*',
    '{{baris_saldo}}',
    '━━━━━━━━━━━━━━━━━━━━━━',
    '👤 *Operator:* {{operator}}',
    '🆔 *Ref:* {{ref}}',
    '_Notifikasi mutasi buku hutang otomatis via Kirimi WhatsApp API._'
  ].join('\n'),

  payslip: [
    '📄 *SLIP GAJI KARYAWAN*',
    'HYPERBOOST FINANCE · Cabang *{{cabang}}*',
    '━━━━━━━━━━━━━━━━━━━━━━',
    '👤 *Nama:* {{nama_karyawan}}',
    '💼 *Jabatan:* {{jabatan}}',
    '🗓️ *Periode:* {{periode}}',
    '📅 *Tgl Bayar:* {{tanggal_bayar}}',
    '━━━━━━━━━━━━━━━━━━━━━━',
    '➕ *Total Penghasilan (A):* {{total_penghasilan}}',
    '➖ *Total Potongan (B):* {{total_potongan}}',
    '💵 *Penerimaan Bersih:* *{{penerimaan_bersih}}*',
    '━━━━━━━━━━━━━━━━━━━━━━',
    '📎 Terlampir berkas resmi PDF: *{{nama_file}}*',
    '🆔 *Ref:* {{ref}}',
    '_Slip gaji digital dikirim otomatis via Kirimi WhatsApp API._'
  ].join('\n'),

  plnToken: [
    '⚡ *STRUK TOKEN LISTRIK PLN*',
    'HYPERBOOST FINANCE · Cabang *{{cabang}}*',
    '━━━━━━━━━━━━━━━━━━━━━━',
    '📌 *Status:* {{status}}',
    '📅 *Tanggal:* {{tanggal}}',
    '🕒 *Waktu Kirim:* {{waktu}}',
    '🔌 *ID Pelanggan PLN:* *{{id_pelanggan}}*',
    '💵 *Nominal Token:* *{{nominal}}*',
    '🔑 *Token / Stroom:*',
    '*{{token}}*',
    '━━━━━━━━━━━━━━━━━━━━━━',
    '📝 *Note:* {{catatan}}',
    '🆔 *Ref:* {{ref}}',
    '_Terima kasih telah bertransaksi bersama HYPERBOOST._'
  ].join('\n')
};

export interface WaTemplateMeta {
  key: WaTemplateKey;
  label: string;
  description: string;
  placeholders: Array<{ token: string; desc: string }>;
}

export const WA_TEMPLATE_METADATA: WaTemplateMeta[] = [
  {
    key: 'createMutation',
    label: 'Mutasi Kas Baru',
    description: 'Dipakai saat mencatat mutasi Masuk, Keluar, Gaji Karyawan, atau kirim ulang bukti.',
    placeholders: [
      { token: '{{judul}}', desc: 'Judul mutasi otomatis' },
      { token: '{{cabang}}', desc: 'Nama cabang aktif' },
      { token: '{{status}}', desc: 'Status kejadian' },
      { token: '{{tanggal}}', desc: 'Tanggal transaksi' },
      { token: '{{waktu}}', desc: 'Jam kirim WIB' },
      { token: '{{kategori}}', desc: 'Masuk / Keluar / Gaji' },
      { token: '{{keterangan}}', desc: 'Deskripsi mutasi' },
      { token: '{{nominal}}', desc: 'Nominal Rupiah' },
      { token: '{{baris_saldo}}', desc: 'Baris saldo (jika aktif)' },
      { token: '{{saldo}}', desc: 'Nominal saldo terkini' },
      { token: '{{operator}}', desc: 'Username & role' },
      { token: '{{ref}}', desc: 'ID referensi pesan' }
    ]
  },
  {
    key: 'deleteMutation',
    label: 'Penghapusan Mutasi Kas',
    description: 'Dipakai sebagai log audit WA saat catatan mutasi dihapus.',
    placeholders: [
      { token: '{{judul}}', desc: 'Judul penghapusan' },
      { token: '{{cabang}}', desc: 'Nama cabang aktif' },
      { token: '{{status}}', desc: 'Jumlah data dihapus' },
      { token: '{{tanggal}}', desc: 'Tanggal hapus' },
      { token: '{{waktu}}', desc: 'Jam kirim WIB' },
      { token: '{{kategori}}', desc: 'Kategori terhapus' },
      { token: '{{keterangan}}', desc: 'Ringkasan penghapusan' },
      { token: '{{nominal}}', desc: 'Total nominal dihapus' },
      { token: '{{rincian_hapus}}', desc: 'Daftar rincian item' },
      { token: '{{baris_saldo}}', desc: 'Baris saldo setelah hapus' },
      { token: '{{saldo}}', desc: 'Nominal saldo terkini' },
      { token: '{{operator}}', desc: 'Username & role' },
      { token: '{{ref}}', desc: 'ID referensi pesan' }
    ]
  },
  {
    key: 'debtMutation',
    label: 'Mutasi Buku Hutang',
    description: 'Dipakai saat pencairan pinjaman masuk kas atau pembayaran angsuran hutang.',
    placeholders: [
      { token: '{{judul}}', desc: 'Judul mutasi hutang' },
      { token: '{{cabang}}', desc: 'Nama cabang aktif' },
      { token: '{{status}}', desc: 'Pinjaman / Pembayaran' },
      { token: '{{tanggal}}', desc: 'Tanggal transaksi' },
      { token: '{{waktu}}', desc: 'Jam kirim WIB' },
      { token: '{{kategori}}', desc: 'Masuk / Keluar' },
      { token: '{{keterangan}}', desc: 'Nama kreditur & ket.' },
      { token: '{{nominal}}', desc: 'Nominal pinjaman/bayar' },
      { token: '{{baris_saldo}}', desc: 'Baris saldo (jika aktif)' },
      { token: '{{saldo}}', desc: 'Nominal saldo terkini' },
      { token: '{{operator}}', desc: 'Username & role' },
      { token: '{{ref}}', desc: 'ID referensi pesan' }
    ]
  },
  {
    key: 'payslip',
    label: 'Slip Gaji PDF',
    description: 'Dipakai sebagai caption pesan WhatsApp saat mengirim lampiran PDF slip gaji karyawan.',
    placeholders: [
      { token: '{{cabang}}', desc: 'Nama cabang' },
      { token: '{{nama_karyawan}}', desc: 'Nama karyawan' },
      { token: '{{jabatan}}', desc: 'Jabatan karyawan' },
      { token: '{{status_karyawan}}', desc: 'Tetap / Kontrak' },
      { token: '{{periode}}', desc: 'Periode gaji' },
      { token: '{{tanggal_bayar}}', desc: 'Tanggal bayar' },
      { token: '{{gaji_pokok}}', desc: 'Nominal gaji pokok' },
      { token: '{{tunjangan_jabatan}}', desc: 'Nominal tj. jabatan' },
      { token: '{{tunjangan_konsumsi}}', desc: 'Nominal tj. konsumsi' },
      { token: '{{bonus_target}}', desc: 'Bonus / komisi' },
      { token: '{{total_penghasilan}}', desc: 'Total penghasilan (A)' },
      { token: '{{potongan_pph21}}', desc: 'Potongan PPh 21' },
      { token: '{{potongan_lain}}', desc: 'Potongan lain' },
      { token: '{{total_potongan}}', desc: 'Total potongan (B)' },
      { token: '{{penerimaan_bersih}}', desc: 'Gaji bersih diterima' },
      { token: '{{nama_file}}', desc: 'Nama file PDF' },
      { token: '{{ref}}', desc: 'ID referensi pesan' }
    ]
  },
  {
    key: 'plnToken',
    label: 'Kirim Token Listrik PLN',
    description: 'Dipakai saat mengirim struk kode token/stroom listrik PLN ke nomor WhatsApp pelanggan.',
    placeholders: [
      { token: '{{cabang}}', desc: 'Nama cabang aktif' },
      { token: '{{status}}', desc: 'Status transaksi (SUKSES)' },
      { token: '{{tanggal}}', desc: 'Tanggal transaksi' },
      { token: '{{waktu}}', desc: 'Jam kirim WIB' },
      { token: '{{id_pelanggan}}', desc: 'ID Pelanggan PLN' },
      { token: '{{nominal}}', desc: 'Nominal Token (Rupiah)' },
      { token: '{{token}}', desc: 'Kode Token / Stroom PLN' },
      { token: '{{catatan}}', desc: 'Catatan (input ke kWh meter)' },
      { token: '{{no_wa}}', desc: 'No WhatsApp penerima' },
      { token: '{{keterangan}}', desc: 'Keterangan mutasi' },
      { token: '{{operator}}', desc: 'Operator pencatat' },
      { token: '{{ref}}', desc: 'ID referensi pesan' }
    ]
  }
];

export function renderWaTemplatePreview(
  template: string,
  variables: Record<string, string>
): string {
  const rendered = String(template || '').replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_match, rawKey) => {
    const key = String(rawKey || '').toLowerCase();
    return Object.prototype.hasOwnProperty.call(variables, key) ? variables[key] : '';
  });
  return rendered.replace(/\n{3,}/g, '\n\n').trim();
}
