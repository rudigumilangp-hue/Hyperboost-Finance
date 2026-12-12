import { jsPDF } from 'jspdf';
import { AssetCustomerUsage, AssetItem, AssetReplacementLog } from '../types';

function formatRpPdf(val: number): string {
  const num = Number(val) || 0;
  const hasDecimal = num % 1 !== 0;
  const formatted = new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: hasDecimal ? 2 : 0,
    maximumFractionDigits: 2
  }).format(Math.abs(num));
  return `${num < 0 ? '-Rp ' : 'Rp '}${formatted}`;
}

function formatWibDateTime(): string {
  try {
    return (
      new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).format(new Date()) + ' WIB'
    );
  } catch {
    return new Date().toISOString();
  }
}

export interface AssetPdfSummary {
  totalItems: number;
  totalQtyTerpakai: number;
  totalQtyBelumTerpakai: number;
  totalAssetValue: number;
  totalNormalValue: number;
  totalRusakAktifValue: number;
  totalRusakAllValue: number;
  totalDijualMasukKas: number;
  totalDimusnahkanValue: number;
  totalRusakQty: number;
}

export function computeAssetSummary(
  assets: AssetItem[],
  replacements: AssetReplacementLog[] = []
): AssetPdfSummary {
  let totalQtyTerpakai = 0;
  let totalQtyBelumTerpakai = 0;
  let totalNormalValue = 0;
  let totalRusakAktifValue = 0;
  let totalRusakAllValue = 0;
  let totalDijualMasukKas = 0;
  let totalDimusnahkanValue = 0;
  let totalRusakQty = 0;

  assets.forEach((item) => {
    const qtyT = Math.max(0, Number(item.qtyTerpakai) || 0);
    const qtyB = Math.max(0, Number(item.qtyBelumTerpakai) || 0);
    const harga = Math.max(0, Number(item.hargaSatuan) || 0);
    const total = Number(item.totalHarga) || (qtyT + qtyB) * harga;

    totalQtyTerpakai += qtyT;
    totalQtyBelumTerpakai += qtyB;

    if (item.kondisi === 'Normal') {
      totalNormalValue += total;
    } else {
      totalRusakQty += qtyT + qtyB;
      totalRusakAllValue += total;
      if (item.disposalStatus === 'Dijual') {
        totalDijualMasukKas += Math.max(0, Number(item.disposalNominal) || 0);
      } else if (item.disposalStatus === 'Dimusnahkan') {
        totalDimusnahkanValue += total;
      } else {
        totalRusakAktifValue += total;
      }
    }
  });

  // Damaged units recorded via customer asset replacement (non-overlapping with Normal stock)
  replacements.forEach((rep) => {
    const qty = Math.max(1, Number(rep.qty) || 1);
    const nominalRusak = Math.max(0, Number(rep.nominalRusak) || 0);
    totalRusakQty += qty;
    totalRusakAllValue += nominalRusak;
    if (rep.disposalStatus === 'Dijual') {
      totalDijualMasukKas += Math.max(0, Number(rep.disposalNominal) || 0);
    } else if (rep.disposalStatus === 'Dimusnahkan') {
      totalDimusnahkanValue += nominalRusak;
    } else {
      totalRusakAktifValue += nominalRusak;
    }
  });

  return {
    totalItems: assets.length,
    totalQtyTerpakai,
    totalQtyBelumTerpakai,
    totalAssetValue: totalNormalValue + totalRusakAktifValue,
    totalNormalValue,
    totalRusakAktifValue,
    totalRusakAllValue,
    totalDijualMasukKas,
    totalDimusnahkanValue,
    totalRusakQty
  };
}

export function generateAssetReportPdf(params: {
  assets: AssetItem[];
  usages?: AssetCustomerUsage[];
  replacements?: AssetReplacementLog[];
  cabang: string;
  operatorName?: string;
}): {
  blob: Blob;
  base64: string;
  fileName: string;
  summary: AssetPdfSummary;
} {
  const { assets, usages = [], replacements = [], cabang, operatorName } = params;
  const summary = computeAssetSummary(assets, replacements);

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 297mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 210mm
  const marginX = 14;
  const contentRight = pageWidth - marginX;
  const contentWidth = contentRight - marginX;
  const printTime = formatWibDateTime();

  const drawPageHeader = (isContinuation: boolean) => {
    let y = 14;
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.text('HYPERBOOST · LAPORAN INVENTARIS ASSET BARANG', marginX, y);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(`Cabang: ${cabang || 'Pusat'} · Dicetak: ${printTime}`, contentRight, y, { align: 'right' });

    y += 4.5;
    doc.setFontSize(8.5);
    doc.text(
      isContinuation
        ? `Lanjutan Laporan Asset Barang & Pelanggan · Operator: ${operatorName || 'Admin'}`
        : `Pendataan Stok, Pemakaian Pelanggan, Pergantian Rusak & Tindak Lanjut · Operator: ${operatorName || 'Admin'}`,
      marginX,
      y
    );

    y += 3;
    doc.setDrawColor(30, 41, 59);
    doc.setLineWidth(0.5);
    doc.line(marginX, y, contentRight, y);
    return y + 5;
  };

  let y = drawPageHeader(false);

  // Summary strip
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.rect(marginX, y, contentWidth, 16, 'FD');

  const colW = contentWidth / 5;
  const kpis = [
    { label: 'TOTAL ITEM / UNIT NORMAL', value: `${summary.totalItems} Jenis · ${summary.totalQtyTerpakai + summary.totalQtyBelumTerpakai} PCS` },
    { label: 'TERPAKAI / BELUM', value: `${summary.totalQtyTerpakai} / ${summary.totalQtyBelumTerpakai} PCS` },
    { label: 'TOTAL NILAI ASSET AKTIF', value: formatRpPdf(summary.totalAssetValue) },
    { label: 'RUSAK (PERGANTIAN & STOK)', value: formatRpPdf(summary.totalRusakAllValue) },
    { label: 'DIJUAL (MASUK KAS)', value: formatRpPdf(summary.totalDijualMasukKas) }
  ];

  kpis.forEach((kpi, idx) => {
    const kx = marginX + idx * colW + 3;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(kpi.label, kx, y + 5.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(kpi.value, kx, y + 11.8);
  });

  y += 21;

  // Section 1: Stock Table columns (total 269mm)
  const columns = [
    { header: 'No', width: 9, align: 'center' as const },
    { header: 'Nama Asset Barang', width: 58, align: 'left' as const },
    { header: 'MAC Address', width: 34, align: 'left' as const },
    { header: 'Kondisi', width: 20, align: 'center' as const },
    { header: 'Terpakai', width: 18, align: 'right' as const },
    { header: 'Belum', width: 18, align: 'right' as const },
    { header: 'Harga/PCS', width: 32, align: 'right' as const },
    { header: 'Total Harga', width: 36, align: 'right' as const },
    { header: 'Tindak Lanjut / Ket', width: 44, align: 'left' as const }
  ];

  const drawTableHeader = (startY: number) => {
    doc.setFillColor(15, 23, 42);
    doc.rect(marginX, startY, contentWidth, 8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(255, 255, 255);

    let cx = marginX;
    columns.forEach((col) => {
      const tx = col.align === 'right' ? cx + col.width - 2 : col.align === 'center' ? cx + col.width / 2 : cx + 2;
      doc.text(col.header, tx, startY + 5.4, { align: col.align });
      cx += col.width;
    });

    return startY + 8;
  };

  y = drawTableHeader(y);

  if (assets.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text('Belum ada data asset barang yang tercatat pada cabang ini.', marginX + 4, y + 8);
    y += 14;
  } else {
    assets.forEach((item, index) => {
      const qtyT = Math.max(0, Number(item.qtyTerpakai) || 0);
      const qtyB = Math.max(0, Number(item.qtyBelumTerpakai) || 0);
      const harga = Math.max(0, Number(item.hargaSatuan) || 0);
      const total = Number(item.totalHarga) || (qtyT + qtyB) * harga;

      let statusAction = item.kondisi === 'Normal' ? 'Operasional' : 'Rusak (Aktif)';
      if (item.kondisi === 'Rusak' && item.disposalStatus === 'Dijual') {
        statusAction = `Dijual (${formatRpPdf(item.disposalNominal)})`;
      } else if (item.kondisi === 'Rusak' && item.disposalStatus === 'Dimusnahkan') {
        statusAction = 'Dimusnahkan';
      }

      const nameLines = doc.splitTextToSize(
        item.kategori ? `${item.namaAsset} [${item.kategori}]` : item.namaAsset,
        columns[1].width - 4
      ) as string[];
      const actionLines = doc.splitTextToSize(
        item.catatan ? `${statusAction} · ${item.catatan}` : statusAction,
        columns[8].width - 4
      ) as string[];
      const lineCount = Math.max(nameLines.length, actionLines.length, 1);
      const rowHeight = Math.max(7.5, lineCount * 4 + 3.2);

      if (y + rowHeight > pageHeight - 16) {
        doc.addPage();
        y = drawPageHeader(true);
        y = drawTableHeader(y);
      }

      if (index % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(marginX, y, contentWidth, rowHeight, 'F');
      }

      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(marginX, y + rowHeight, contentRight, y + rowHeight);

      let cx = marginX;
      const textY = y + 4.8;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(51, 65, 85);
      doc.text(String(index + 1), cx + columns[0].width / 2, textY, { align: 'center' });
      cx += columns[0].width;

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(nameLines, cx + 2, textY);
      cx += columns[1].width;

      doc.setFont('courier', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(71, 85, 105);
      doc.text(item.macAddress || '-', cx + 2, textY);
      cx += columns[2].width;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      if (item.kondisi === 'Rusak') {
        doc.setTextColor(220, 38, 38);
      } else {
        doc.setTextColor(22, 163, 74);
      }
      doc.text(item.kondisi, cx + columns[3].width / 2, textY, { align: 'center' });
      cx += columns[3].width;

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(15, 23, 42);
      doc.text(`${qtyT}`, cx + columns[4].width - 2, textY, { align: 'right' });
      cx += columns[4].width;

      doc.text(`${qtyB}`, cx + columns[5].width - 2, textY, { align: 'right' });
      cx += columns[5].width;

      doc.text(formatRpPdf(harga), cx + columns[6].width - 2, textY, { align: 'right' });
      cx += columns[6].width;

      doc.setFont('helvetica', 'bold');
      doc.text(formatRpPdf(total), cx + columns[7].width - 2, textY, { align: 'right' });
      cx += columns[7].width;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(71, 85, 105);
      doc.text(actionLines, cx + 2, textY);

      y += rowHeight;
    });
  }

  // Section 2: Active Customer Asset Usages
  const activeUsages = usages.filter((u) => u.replacementStatus === 'Aktif');
  if (activeUsages.length > 0) {
    if (y + 24 > pageHeight - 16) {
      doc.addPage();
      y = drawPageHeader(true);
    } else {
      y += 8;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(`DATA ASSET TERPAKAI PELANGGAN (${activeUsages.length} Pemakaian Aktif)`, marginX, y);
    y += 4;

    const uCols = [
      { header: 'No', width: 9, align: 'center' as const },
      { header: 'Nama Pelanggan', width: 52, align: 'left' as const },
      { header: 'Nama Asset Terpakai', width: 64, align: 'left' as const },
      { header: 'MAC Address', width: 38, align: 'left' as const },
      { header: 'PCS', width: 16, align: 'right' as const },
      { header: 'Tgl Pasang', width: 26, align: 'center' as const },
      { header: 'Kondisi', width: 22, align: 'center' as const },
      { header: 'Nilai Asset', width: 42, align: 'right' as const }
    ];

    const drawUsageHeader = (sy: number) => {
      doc.setFillColor(30, 58, 138);
      doc.rect(marginX, sy, contentWidth, 7.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(255, 255, 255);
      let cx = marginX;
      uCols.forEach((col) => {
        const tx = col.align === 'right' ? cx + col.width - 2 : col.align === 'center' ? cx + col.width / 2 : cx + 2;
        doc.text(col.header, tx, sy + 5.1, { align: col.align });
        cx += col.width;
      });
      return sy + 7.5;
    };

    y = drawUsageHeader(y);
    activeUsages.forEach((u, idx) => {
      const rowH = 7;
      if (y + rowH > pageHeight - 16) {
        doc.addPage();
        y = drawPageHeader(true);
        y = drawUsageHeader(y);
      }
      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(marginX, y, contentWidth, rowH, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.line(marginX, y + rowH, contentRight, y + rowH);

      let cx = marginX;
      const ty = y + 4.7;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(51, 65, 85);
      doc.text(String(idx + 1), cx + uCols[0].width / 2, ty, { align: 'center' });
      cx += uCols[0].width;

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(u.namaPelanggan.slice(0, 34), cx + 2, ty);
      cx += uCols[1].width;

      doc.setFont('helvetica', 'normal');
      doc.text(u.namaAsset.slice(0, 40), cx + 2, ty);
      cx += uCols[2].width;

      doc.setFont('courier', 'normal');
      doc.setFontSize(7.2);
      doc.text(u.macAddress || '-', cx + 2, ty);
      cx += uCols[3].width;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.text(`${u.qty}`, cx + uCols[4].width - 2, ty, { align: 'right' });
      cx += uCols[4].width;

      doc.text(u.tanggalPasang, cx + uCols[5].width / 2, ty, { align: 'center' });
      cx += uCols[5].width;

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(22, 163, 74);
      doc.text(u.kondisi, cx + uCols[6].width / 2, ty, { align: 'center' });
      cx += uCols[6].width;

      doc.setTextColor(15, 23, 42);
      doc.text(formatRpPdf(u.totalNominal), cx + uCols[7].width - 2, ty, { align: 'right' });

      y += rowH;
    });
  }

  // Section 3: Damaged Customer Asset Replacement History
  if (replacements.length > 0) {
    if (y + 24 > pageHeight - 16) {
      doc.addPage();
      y = drawPageHeader(true);
    } else {
      y += 8;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(153, 27, 27);
    doc.text(`RIWAYAT PERGANTIAN ASSET PELANGGAN & PENANGANAN RUSAK (${replacements.length} Catatan)`, marginX, y);
    y += 4;

    const rCols = [
      { header: 'No', width: 9, align: 'center' as const },
      { header: 'Tgl Ganti', width: 24, align: 'center' as const },
      { header: 'Nama Pelanggan', width: 42, align: 'left' as const },
      { header: 'Asset Rusak (Lama)', width: 56, align: 'left' as const },
      { header: 'Diganti Asset Baru', width: 56, align: 'left' as const },
      { header: 'PCS', width: 14, align: 'right' as const },
      { header: 'Nominal Rusak', width: 32, align: 'right' as const },
      { header: 'Status Rusak', width: 36, align: 'left' as const }
    ];

    const drawRepHeader = (sy: number) => {
      doc.setFillColor(153, 27, 27);
      doc.rect(marginX, sy, contentWidth, 7.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(255, 255, 255);
      let cx = marginX;
      rCols.forEach((col) => {
        const tx = col.align === 'right' ? cx + col.width - 2 : col.align === 'center' ? cx + col.width / 2 : cx + 2;
        doc.text(col.header, tx, sy + 5.1, { align: col.align });
        cx += col.width;
      });
      return sy + 7.5;
    };

    y = drawRepHeader(y);
    replacements.forEach((rep, idx) => {
      const rowH = 7;
      if (y + rowH > pageHeight - 16) {
        doc.addPage();
        y = drawPageHeader(true);
        y = drawRepHeader(y);
      }
      if (idx % 2 === 1) {
        doc.setFillColor(254, 242, 242);
        doc.rect(marginX, y, contentWidth, rowH, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.line(marginX, y + rowH, contentRight, y + rowH);

      let cx = marginX;
      const ty = y + 4.7;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(51, 65, 85);
      doc.text(String(idx + 1), cx + rCols[0].width / 2, ty, { align: 'center' });
      cx += rCols[0].width;

      doc.text(rep.tanggalGanti, cx + rCols[1].width / 2, ty, { align: 'center' });
      cx += rCols[1].width;

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(rep.namaPelanggan.slice(0, 26), cx + 2, ty);
      cx += rCols[2].width;

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(185, 28, 28);
      doc.text(rep.oldNamaAsset.slice(0, 34), cx + 2, ty);
      cx += rCols[3].width;

      doc.setTextColor(21, 128, 61);
      doc.text(rep.newNamaAsset.slice(0, 34), cx + 2, ty);
      cx += rCols[4].width;

      doc.setTextColor(15, 23, 42);
      doc.text(`${rep.qty}`, cx + rCols[5].width - 2, ty, { align: 'right' });
      cx += rCols[5].width;

      doc.setFont('helvetica', 'bold');
      doc.text(formatRpPdf(rep.nominalRusak), cx + rCols[6].width - 2, ty, { align: 'right' });
      cx += rCols[6].width;

      doc.setFont('helvetica', 'normal');
      const statusText =
        rep.disposalStatus === 'Dijual'
          ? `Dijual (${formatRpPdf(rep.disposalNominal)})`
          : rep.disposalStatus === 'Dimusnahkan'
          ? 'Dimusnahkan'
          : 'Menunggu Tindak Lanjut';
      doc.text(statusText, cx + 2, ty);

      y += rowH;
    });
  }

  // Footer page numbering
  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Dokumen Laporan Inventaris Asset Barang · HYPERBOOST Cabang ${cabang || 'Pusat'} · Halaman ${p}/${pageCount}`,
      marginX,
      pageHeight - 8
    );
  }

  const safeCabang = (cabang || 'Pusat').replace(/[^a-zA-Z0-9]+/g, '_');
  const todayStr = new Date().toISOString().slice(0, 10);
  const fileName = `Laporan_Asset_HYPERBOOST_${safeCabang}_${todayStr}.pdf`;

  const arrayBuffer = doc.output('arraybuffer');
  const blob = new Blob([arrayBuffer], { type: 'application/pdf' });
  const dataUriString = doc.output('datauristring');
  const commaIdx = dataUriString.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUriString.slice(commaIdx + 1) : dataUriString;

  return {
    blob,
    base64,
    fileName,
    summary
  };
}
