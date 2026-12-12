import { jsPDF } from 'jspdf';
import { PayslipDetails } from '../types';

const BULAN_INDO = [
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

export function normalizeEmployeeWa(raw: string): { valid: boolean; value: string; error?: string } {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { valid: false, value: '', error: 'Nomor WhatsApp karyawan kosong.' };
  }
  let digits = trimmed.replace(/[\s\-()+]/g, '');
  if (!/^\d+$/.test(digits)) {
    return { valid: false, value: trimmed, error: 'Nomor WhatsApp hanya boleh berisi angka (cth: 081234567890 atau 6281234567890).' };
  }
  if (digits.startsWith('0')) {
    digits = '62' + digits.slice(1);
  }
  if (digits.length < 8 || digits.length > 16) {
    return { valid: false, value: digits, error: 'Panjang nomor WhatsApp harus 8–16 digit.' };
  }
  return { valid: true, value: digits };
}

export function formatPeriodeBulan(dateStr: string): string {
  const parts = String(dateStr || '').split('-');
  if (parts.length === 3) {
    const monthIdx = parseInt(parts[1], 10) - 1;
    const year = parts[0];
    if (monthIdx >= 0 && monthIdx < 12) {
      return `${BULAN_INDO[monthIdx]} ${year}`;
    }
  }
  const now = new Date();
  return `${BULAN_INDO[now.getMonth()]} ${now.getFullYear()}`;
}

export function formatTanggalIndoLong(dateStr: string): string {
  const parts = String(dateStr || '').split('-');
  if (parts.length === 3) {
    const year = parts[0];
    const monthIdx = parseInt(parts[1], 10) - 1;
    const day = parseInt(parts[2], 10);
    if (monthIdx >= 0 && monthIdx < 12 && !isNaN(day)) {
      return `${day} ${BULAN_INDO[monthIdx]} ${year}`;
    }
  }
  const now = new Date();
  return `${now.getDate()} ${BULAN_INDO[now.getMonth()]} ${now.getFullYear()}`;
}

function terbilangSegment(n: number): string {
  const satuan = [
    '',
    'Satu',
    'Dua',
    'Tiga',
    'Empat',
    'Lima',
    'Enam',
    'Tujuh',
    'Delapan',
    'Sembilan',
    'Sepuluh',
    'Sebelas'
  ];

  const num = Math.floor(Math.abs(n));
  if (num === 0) return '';
  if (num < 12) return satuan[num];
  if (num < 20) return `${terbilangSegment(num - 10)} Belas`;
  if (num < 100) {
    const depan = terbilangSegment(Math.floor(num / 10));
    const sisa = terbilangSegment(num % 10);
    return `${depan} Puluh${sisa ? ` ${sisa}` : ''}`;
  }
  if (num < 200) {
    const sisa = terbilangSegment(num - 100);
    return `Seratus${sisa ? ` ${sisa}` : ''}`;
  }
  if (num < 1000) {
    const depan = terbilangSegment(Math.floor(num / 100));
    const sisa = terbilangSegment(num % 100);
    return `${depan} Ratus${sisa ? ` ${sisa}` : ''}`;
  }
  if (num < 2000) {
    const sisa = terbilangSegment(num - 1000);
    return `Seribu${sisa ? ` ${sisa}` : ''}`;
  }
  if (num < 1_000_000) {
    const depan = terbilangSegment(Math.floor(num / 1000));
    const sisa = terbilangSegment(num % 1000);
    return `${depan} Ribu${sisa ? ` ${sisa}` : ''}`;
  }
  if (num < 1_000_000_000) {
    const depan = terbilangSegment(Math.floor(num / 1_000_000));
    const sisa = terbilangSegment(num % 1_000_000);
    return `${depan} Juta${sisa ? ` ${sisa}` : ''}`;
  }
  if (num < 1_000_000_000_000) {
    const depan = terbilangSegment(Math.floor(num / 1_000_000_000));
    const sisa = terbilangSegment(num % 1_000_000_000);
    return `${depan} Miliar${sisa ? ` ${sisa}` : ''}`;
  }
  const depan = terbilangSegment(Math.floor(num / 1_000_000_000_000));
  const sisa = terbilangSegment(num % 1_000_000_000_000);
  return `${depan} Triliun${sisa ? ` ${sisa}` : ''}`;
}

export function terbilangRupiah(amount: number): string {
  const clean = Math.round(Number(amount) || 0);
  if (clean === 0) return 'Nol Rupiah';
  const prefix = clean < 0 ? 'Minus ' : '';
  const words = terbilangSegment(Math.abs(clean)).replace(/\s+/g, ' ').trim();
  return `${prefix}${words} Rupiah`;
}

function formatNumberDash(value: number): string {
  const num = Number(value) || 0;
  if (num <= 0) return '-';
  const hasDecimal = num % 1 !== 0;
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: hasDecimal ? 2 : 0,
    maximumFractionDigits: 2
  }).format(num);
}

function formatRpTotal(value: number): string {
  const num = Number(value) || 0;
  const hasDecimal = num % 1 !== 0;
  const formatted = new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: hasDecimal ? 2 : 0,
    maximumFractionDigits: 2
  }).format(Math.abs(num));
  return `${num < 0 ? '-Rp ' : 'Rp '}${formatted}`;
}

export interface PayslipPdfOptions {
  websiteLogoUrl?: string | null;
  appName?: string;
}

interface LoadedPdfLogo {
  dataUrl: string;
  width: number;
  height: number;
}

const DEFAULT_HYPERBOOST_LOGO_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="440" height="120" viewBox="0 0 440 120" fill="none">
  <text x="12" y="74" font-family="Arial, Helvetica, sans-serif" font-weight="800" font-size="48" fill="#E11D48">hyper</text>
  <text x="152" y="74" font-family="Arial, Helvetica, sans-serif" font-weight="800" font-size="48" fill="#F97316">boost</text>
  <g transform="translate(310, 10)">
    <path d="M20 50 A 40 40 0 0 1 80 20" stroke="#06B6D4" stroke-width="6" stroke-linecap="round"/>
    <path d="M32 60 A 28 28 0 0 1 75 32" stroke="#0891B2" stroke-width="6" stroke-linecap="round"/>
    <path d="M44 70 A 16 16 0 0 1 70 44" stroke="#14B8A6" stroke-width="6" stroke-linecap="round"/>
    <g transform="translate(10, 10) rotate(15 50 50)">
      <path d="M45 72 C45 85 50 90 50 90 C50 90 55 85 55 72 Z" fill="#F97316"/>
      <path d="M47 72 C47 80 50 83 50 83 C50 83 53 80 53 72 Z" fill="#FBBF24"/>
      <path d="M35 62 L43 65 L43 52 Z" fill="#F97316"/>
      <path d="M65 62 L57 65 L57 52 Z" fill="#F97316"/>
      <path d="M47 62 L53 62 L50 72 Z" fill="#F97316"/>
      <path d="M42 32 C42 32 42 16 50 10 C58 16 58 32 58 32 L58 64 C58 64 54 66 50 66 C46 66 42 64 42 64 Z" fill="#F8FAFC" stroke="#94A3B8" stroke-width="1.8"/>
      <path d="M42 32 C42 32 42 16 50 10 C58 16 58 32 58 32 Z" fill="#F97316"/>
      <circle cx="50" cy="45" r="5" fill="#06B6D4" stroke="#FFFFFF" stroke-width="2"/>
    </g>
  </g>
</svg>`.trim();

function rasterizeImageSourceToPng(src: string): Promise<LoadedPdfLogo | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    const timer = setTimeout(() => resolve(null), 5000);

    img.onload = () => {
      clearTimeout(timer);
      try {
        const w = img.naturalWidth || img.width || 320;
        const h = img.naturalHeight || img.height || 100;
        const maxDim = 640;
        const scale = Math.min(1, maxDim / Math.max(w, h));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const pngDataUrl = canvas.toDataURL('image/png');
        resolve({
          dataUrl: pngDataUrl,
          width: canvas.width,
          height: canvas.height
        });
      } catch {
        resolve(null);
      }
    };

    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };

    img.src = src;
  });
}

async function loadWebsiteLogoForPdf(websiteLogoUrl?: string | null): Promise<LoadedPdfLogo | null> {
  // 1. Try custom uploaded Website Logo first
  if (websiteLogoUrl && typeof window !== 'undefined') {
    try {
      const res = await fetch(websiteLogoUrl, { mode: 'cors', cache: 'force-cache' });
      if (res.ok) {
        const blob = await res.blob();
        const objectUrl = URL.createObjectURL(blob);
        try {
          const loaded = await rasterizeImageSourceToPng(objectUrl);
          if (loaded) return loaded;
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      }
    } catch {
      const directLoaded = await rasterizeImageSourceToPng(websiteLogoUrl);
      if (directLoaded) return directLoaded;
    }
  }

  // 2. Fallback to built-in default Hyperboost website logo SVG
  if (typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
    const svgBlob = new Blob([DEFAULT_HYPERBOOST_LOGO_SVG], { type: 'image/svg+xml;charset=utf-8' });
    const svgUrl = URL.createObjectURL(svgBlob);
    try {
      const loadedSvg = await rasterizeImageSourceToPng(svgUrl);
      if (loadedSvg) return loadedSvg;
    } finally {
      URL.revokeObjectURL(svgUrl);
    }
  }

  return null;
}

export async function generatePayslipPdf(
  details: PayslipDetails,
  options?: PayslipPdfOptions
): Promise<{
  blob: Blob;
  base64: string;
  fileName: string;
  totalPenghasilan: number;
  totalPotongan: number;
  penerimaanBersih: number;
}> {
  const gapok = Number(details.gapok) || 0;
  const tjJabatan = Number(details.tunjanganJabatan) || 0;
  const tjKonsumsi = Number(details.tunjanganKonsumsi) || 0;
  const bonusTarget = Number(details.bonusTarget) || 0;
  const pph21 = Number(details.potonganPph21) || 0;
  const potLain = Number(details.potonganLain) || 0;

  const totalPenghasilan = gapok + tjJabatan + tjKonsumsi + bonusTarget;
  const totalPotongan = pph21 + potLain;
  const penerimaanBersih =
    typeof details.penerimaanBersih === 'number' && !isNaN(details.penerimaanBersih)
      ? details.penerimaanBersih
      : totalPenghasilan - totalPotongan;

  const loadedLogo = await loadWebsiteLogoForPdf(options?.websiteLogoUrl);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const marginX = 16;
  const contentRight = pageWidth - marginX; // 194mm
  const contentWidth = contentRight - marginX; // 178mm
  const centerX = pageWidth / 2;

  let y = 19;

  // 1. Company Header with Website Logo on top-left & Kop Surat text
  const defaultBrandTitle = options?.appName
    ? `${options.appName.toUpperCase()} INDONESIA`
    : 'HYPERBOOST FINANCE INDONESIA';
  const companyTitle = (details.namaPerusahaan || defaultBrandTitle).toUpperCase();
  const companySubtitle = details.subJudulPerusahaan || 'Sistem Keuangan & Manajemen Operasional Cabang';
  const companyAddress = details.alamatPerusahaan || `Cabang Operasional ${details.cabang || 'Pusat'}`;

  let headerTextCenterX = centerX;
  let logoBottomY = 0;

  if (loadedLogo) {
    const maxLogoW = 36;
    const maxLogoH = 14;
    const ratio = loadedLogo.width / Math.max(1, loadedLogo.height);
    let drawW = maxLogoH * ratio;
    let drawH = maxLogoH;
    if (drawW > maxLogoW) {
      drawW = maxLogoW;
      drawH = drawW / Math.max(0.1, ratio);
    }
    const logoX = marginX;
    const logoY = 13.5 + (maxLogoH - drawH) / 2;
    doc.addImage(loadedLogo.dataUrl, 'PNG', logoX, logoY, drawW, drawH, undefined, 'FAST');
    logoBottomY = logoY + drawH;

    // Ensure centered kop surat text stays clear of logo right edge
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    const titleW = doc.getTextWidth(companyTitle);
    const minTextLeft = marginX + drawW + 5;
    if (centerX - titleW / 2 < minTextLeft) {
      headerTextCenterX = minTextLeft + (contentRight - minTextLeft) / 2;
    }
  }

  doc.setTextColor(15, 15, 15);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.text(companyTitle, headerTextCenterX, y, { align: 'center' });
  y += 5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(companySubtitle, headerTextCenterX, y, { align: 'center' });
  y += 4.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(companyAddress, headerTextCenterX, y, { align: 'center' });
  y = Math.max(y + 3.5, logoBottomY + 2.5);

  // Thick black horizontal rule
  doc.setDrawColor(15, 15, 15);
  doc.setLineWidth(0.75);
  doc.line(marginX, y, contentRight, y);
  y += 8.5;

  // 2. Document Title: SLIP GAJI KARYAWAN (centered & underlined)
  const titleText = 'SLIP GAJI KARYAWAN';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(titleText, centerX, y, { align: 'center' });
  const titleWidth = doc.getTextWidth(titleText);
  doc.setLineWidth(0.35);
  doc.line(centerX - titleWidth / 2, y + 1, centerX + titleWidth / 2, y + 1);
  y += 8;

  // 3. Employee Info Metadata Block
  const metaLabelX = marginX;
  const metaValueX = marginX + 26;
  doc.setFontSize(9.5);

  const metaRows: Array<{ label: string; value: string; boldValue?: boolean }> = [
    { label: 'Periode', value: `: ${details.periode || formatPeriodeBulan(details.tanggalBayar)}`, boldValue: true },
    { label: 'Nama', value: `: ${(details.namaKaryawan || '-').toUpperCase()}`, boldValue: true },
    { label: 'Jabatan', value: `: ${details.jabatan || '-'}`, boldValue: true },
    { label: 'Status', value: `: ${details.statusKaryawan || 'Karyawan Tetap'}`, boldValue: true }
  ];

  metaRows.forEach((row) => {
    doc.setFont('helvetica', 'normal');
    doc.text(row.label, metaLabelX, y);
    doc.setFont('helvetica', row.boldValue ? 'bold' : 'normal');
    doc.text(row.value, metaValueX, y);
    y += 5;
  });

  y += 5.5;

  // 4. Two-column Breakdown: PENGHASILAN (Left) vs POTONGAN (Right)
  const leftLabelX = marginX;
  const leftEqX = marginX + 35;
  const leftValRightX = marginX + 76; // 92mm

  const rightLabelX = marginX + 94; // 110mm
  const rightEqX = marginX + 131; // 147mm
  const rightValRightX = contentRight; // 194mm

  const sectionTopY = y;

  // Left Column Header: PENGHASILAN
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('PENGHASILAN', leftLabelX, y);
  const penghasilanW = doc.getTextWidth('PENGHASILAN');
  doc.setLineWidth(0.3);
  doc.line(leftLabelX, y + 0.9, leftLabelX + penghasilanW, y + 0.9);

  // Right Column Header: POTONGAN
  doc.text('POTONGAN', rightLabelX, y);
  const potonganW = doc.getTextWidth('POTONGAN');
  doc.line(rightLabelX, y + 0.9, rightLabelX + potonganW, y + 0.9);

  y += 5.2;
  const rowsStartY = y;

  const earningsRows = [
    { label: 'Gaji Pokok', value: gapok },
    { label: 'Tj. Jabatan', value: tjJabatan },
    { label: 'Tj. Konsumsi', value: tjKonsumsi },
    { label: 'Bonus Target', value: bonusTarget }
  ];

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  earningsRows.forEach((row) => {
    doc.text(row.label, leftLabelX, y);
    doc.text('=', leftEqX, y);
    doc.text(formatNumberDash(row.value), leftValRightX, y, { align: 'right' });
    y += 5;
  });

  const leftLineY = y - 1.4;
  doc.setLineWidth(0.3);
  doc.line(leftValRightX - 24, leftLineY, leftValRightX, leftLineY);
  const leftTotalY = y + 3.2;
  doc.setFont('helvetica', 'bold');
  doc.text(formatRpTotal(totalPenghasilan), leftValRightX, leftTotalY, { align: 'right' });

  // Right Column Rows aligned with sectionTopY
  let ry = rowsStartY;
  const deductionRows = [
    { label: 'PPh 21', value: pph21 },
    { label: 'Asuransi / Lainnya', value: potLain }
  ];

  doc.setFont('helvetica', 'normal');
  deductionRows.forEach((row) => {
    doc.text(row.label, rightLabelX, ry);
    doc.text('=', rightEqX, ry);
    doc.text(formatNumberDash(row.value), rightValRightX, ry, { align: 'right' });
    ry += 5;
  });

  // Match total row horizontal alignment at leftTotalY
  doc.setLineWidth(0.3);
  doc.line(rightValRightX - 24, leftLineY, rightValRightX, leftLineY);
  doc.setFont('helvetica', 'bold');
  doc.text('Total (B)', rightLabelX + 16, leftTotalY);
  doc.text(formatRpTotal(totalPotongan), rightValRightX, leftTotalY, { align: 'right' });

  void sectionTopY;

  y = leftTotalY + 7.5;

  // 5. Shaded Summary Banner (2 Rows, Gray #dadada Fill + Top/Bottom Solid Borders)
  const row1Height = 7;
  const terbilangText = `Terbilang: # ${terbilangRupiah(penerimaanBersih)} #`;
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(9);
  const terbilangLines = doc.splitTextToSize(terbilangText, contentWidth - 10) as string[];
  const row2Height = Math.max(7, terbilangLines.length * 4.5 + 2.5);
  const bannerHeight = row1Height + row2Height;

  doc.setFillColor(218, 218, 218);
  doc.rect(marginX, y, contentWidth, bannerHeight, 'F');

  doc.setDrawColor(40, 40, 40);
  doc.setLineWidth(0.35);
  doc.line(marginX, y, contentRight, y); // Top border
  doc.setLineWidth(0.2);
  doc.line(marginX, y + row1Height, contentRight, y + row1Height); // Inner divider
  doc.setLineWidth(0.35);
  doc.line(marginX, y + bannerHeight, contentRight, y + bannerHeight); // Bottom border

  // Row 1 text: PENERIMAAN BERSIH (A - B) = Rp ...
  doc.setTextColor(15, 15, 15);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('PENERIMAAN BERSIH (A - B)', marginX + 18, y + 4.8);
  doc.text('=', centerX + 5, y + 4.8, { align: 'center' });
  doc.text(formatRpTotal(penerimaanBersih), centerX + 26, y + 4.8);

  // Row 2 text: Terbilang
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(9);
  doc.text(terbilangLines, centerX, y + row1Height + 4.7, { align: 'center' });

  y += bannerHeight + 11;

  // 6. Signature Block on Bottom-Right
  const signX = centerX + 4;
  const formattedDate = formatTanggalIndoLong(details.tanggalBayar);
  const signerName = details.namaPenandatangan || 'Finance / Admin Cabang';
  const signerRole = details.jabatanPenandatangan || 'Manajer Operasional';

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`${details.cabang || 'Pusat'}, ${formattedDate}`, signX, y);
  y += 5;
  doc.text(signerRole, signX, y);
  y += 22;

  doc.setFont('helvetica', 'bold');
  doc.text(signerName, signX, y);
  const signerW = doc.getTextWidth(signerName);
  doc.setLineWidth(0.3);
  doc.line(signX, y + 0.9, signX + signerW, y + 0.9);

  // Optional subtle footer metadata
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(120, 120, 120);
  doc.text(
    `Dokumen Slip Gaji Resmi · ${options?.appName || 'HYPERBOOST Finance'} · Cabang ${details.cabang || 'Pusat'}`,
    marginX,
    282
  );

  const safeEmp = (details.namaKaryawan || 'Karyawan')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  const safePeriod = (details.periode || details.tanggalBayar || 'Gaji')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  const fileName = `Slip_Gaji_${safeEmp}_${safePeriod}.pdf`;

  const arrayBuffer = doc.output('arraybuffer');
  const blob = new Blob([arrayBuffer], { type: 'application/pdf' });

  const dataUriString = doc.output('datauristring');
  const commaIdx = dataUriString.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUriString.slice(commaIdx + 1) : dataUriString;

  return {
    blob,
    base64,
    fileName,
    totalPenghasilan,
    totalPotongan,
    penerimaanBersih
  };
}
