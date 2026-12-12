import React, { useState, useMemo, useEffect } from 'react';
import { Transaction } from '../types';
import { ArrowUpRight, TrendingUp, TrendingDown } from 'lucide-react';
import { motion } from 'motion/react';
import { getTodayStr, normalizeDate } from '../utils';

interface DashboardChartProps {
  transactions: Transaction[];
  theme: 'light' | 'dark';
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const MONTHS_FULL = [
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

export default function DashboardChart({ transactions }: DashboardChartProps) {
  const currentYear = useMemo(() => {
    return getTodayStr().slice(0, 4);
  }, []);

  const availableYears = useMemo(() => {
    const set = new Set<string>([currentYear]);
    transactions.forEach((trx) => {
      const norm = normalizeDate(trx.tanggal);
      if (/^\d{4}-\d{2}-\d{2}$/.test(norm)) {
        set.add(norm.slice(0, 4));
      }
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [transactions, currentYear]);

  const [selectedYear, setSelectedYear] = useState<string>(currentYear);
  const [showTrendLine, setShowTrendLine] = useState<boolean>(true);
  const [hoveredMonthIndex, setHoveredMonthIndex] = useState<number | null>(null);

  // If transactions only exist in another year and none in currentYear, select the newest active year automatically
  useEffect(() => {
    if (transactions.length === 0) return;
    const hasCurrentYear = transactions.some((t) => normalizeDate(t.tanggal).startsWith(currentYear));
    if (!hasCurrentYear && availableYears.length > 0 && selectedYear === currentYear) {
      setSelectedYear(availableYears[0]);
    }
  }, [transactions, availableYears, currentYear, selectedYear]);

  const monthlyData = useMemo(() => {
    const buckets = MONTHS_SHORT.map((shortLabel, idx) => ({
      monthIndex: idx,
      shortLabel,
      fullLabel: MONTHS_FULL[idx],
      income: 0,
      expense: 0,
      transactions: [] as Transaction[]
    }));

    transactions.forEach((trx) => {
      const norm = normalizeDate(trx.tanggal);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(norm)) return;
      const year = norm.slice(0, 4);
      if (selectedYear !== 'ALL' && year !== selectedYear) return;

      const monthIdx = parseInt(norm.slice(5, 7), 10) - 1;
      if (monthIdx < 0 || monthIdx > 11) return;

      const nominalVal = Number(trx.nominal) || 0;
      if (trx.jenis === 'Masuk') {
        buckets[monthIdx].income += nominalVal;
      } else {
        buckets[monthIdx].expense += nominalVal;
      }
      buckets[monthIdx].transactions.push(trx);
    });

    return buckets;
  }, [transactions, selectedYear]);

  const width = 660;
  const height = 265;
  const padding = { top: 26, right: 16, bottom: 36, left: 64 };

  const bounds = useMemo(() => {
    let maxVal = 0;
    monthlyData.forEach((d) => {
      const highest = Math.max(d.income, d.expense);
      if (highest > maxVal) maxVal = highest;
    });

    if (maxVal === 0) maxVal = 1_000_000;
    maxVal = maxVal * 1.15;

    const chartWidth = width - padding.left - padding.right;
    const chartHeight = height - padding.top - padding.bottom;
    const clusterWidth = chartWidth / 12;
    const chartBaseY = padding.top + chartHeight;

    const points = monthlyData.map((d, index) => {
      const x = padding.left + index * clusterWidth + clusterWidth / 2;
      const incomeHeight = (d.income / maxVal) * chartHeight;
      const expenseHeight = (d.expense / maxVal) * chartHeight;

      const yIncome = chartBaseY - incomeHeight;
      const yExpense = chartBaseY - expenseHeight;

      const netVal = d.income - d.expense;
      const middleY = padding.top + chartHeight / 2;
      const netRatio = netVal / maxVal;
      const yNet = middleY - netRatio * (chartHeight / 2) * 0.85;

      return {
        ...d,
        x,
        yIncome,
        yExpense,
        yNet,
        incomeHeight,
        expenseHeight,
        chartBaseY,
        clusterWidth
      };
    });

    return { maxVal, points };
  }, [monthlyData]);

  const splinePath = useMemo(() => {
    if (bounds.points.length < 2) return '';
    const pts = bounds.points;
    let path = `M ${pts[0].x} ${pts[0].yNet}`;

    for (let i = 0; i < pts.length - 1; i++) {
      const curr = pts[i];
      const next = pts[i + 1];
      const cpX1 = curr.x + (next.x - curr.x) / 2;
      const cpY1 = curr.yNet;
      const cpX2 = curr.x + (next.x - curr.x) / 2;
      const cpY2 = next.yNet;
      path += ` C ${cpX1} ${cpY1}, ${cpX2} ${cpY2}, ${next.x} ${next.yNet}`;
    }
    return path;
  }, [bounds.points]);

  const formatCompact = (num: number) => {
    if (num >= 1e9) return `Rp ${(num / 1e9).toFixed(1)}M`;
    if (num >= 1e6) return `Rp ${(num / 1e6).toFixed(1)}jt`;
    if (num >= 1e3) return `Rp ${(num / 1e3).toFixed(0)}rb`;
    return `Rp ${Math.round(num)}`;
  };

  const formatFull = (num: number) => {
    const hasDecimal = num % 1 !== 0;
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: hasDecimal ? 2 : 0,
      maximumFractionDigits: 2
    }).format(num);
  };

  const hoveredPoint = hoveredMonthIndex !== null ? bounds.points[hoveredMonthIndex] : null;
  const yearHasAnyActivity = monthlyData.some((m) => m.transactions.length > 0);

  return (
    <div
      id="financial-analysis-chart"
      className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 p-5 sm:p-6 rounded-2xl shadow-xs transition-colors relative h-full flex flex-col justify-between"
    >
      <div>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Analitik Arus Kas Bulanan
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Perbandingan kas masuk &amp; keluar per bulan (Januari – Desember {selectedYear === 'ALL' ? 'Semua Tahun' : selectedYear})
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowTrendLine(!showTrendLine)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors border flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                showTrendLine
                  ? 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800/70'
                  : 'bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${showTrendLine ? 'bg-indigo-600 dark:bg-indigo-400' : 'bg-slate-400'}`} />
              <span>Tren Netto</span>
            </button>

            <div className="flex items-center bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200/80 dark:border-slate-800">
              {availableYears.slice(0, 3).map((yr) => {
                const isActive = selectedYear === yr;
                return (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => setSelectedYear(yr)}
                    className={`relative z-10 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                      isActive
                        ? 'text-slate-900 dark:text-white'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="chartYearSelector"
                        transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                        className="absolute inset-0 bg-white dark:bg-slate-800 rounded-lg shadow-xs border border-slate-200/70 dark:border-slate-700 -z-10"
                      />
                    )}
                    {yr}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setSelectedYear('ALL')}
                className={`relative z-10 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  selectedYear === 'ALL'
                    ? 'text-slate-900 dark:text-white'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {selectedYear === 'ALL' && (
                  <motion.span
                    layoutId="chartYearSelector"
                    transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                    className="absolute inset-0 bg-white dark:bg-slate-800 rounded-lg shadow-xs border border-slate-200/70 dark:border-slate-700 -z-10"
                  />
                )}
                Semua
              </button>
            </div>
          </div>
        </div>

        <div className="relative overflow-visible">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto overflow-visible"
            onMouseLeave={() => setHoveredMonthIndex(null)}
          >
            <defs>
              <linearGradient id="incomeBarGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#4f46e5" />
                <stop offset="100%" stopColor="#6366f1" />
              </linearGradient>
              <linearGradient id="expenseBarGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fb5252" />
                <stop offset="100%" stopColor="#ef4444" />
              </linearGradient>
              <linearGradient id="netLineGrad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#1d8cf8" />
                <stop offset="50%" stopColor="#5b16f5" />
                <stop offset="100%" stopColor="#f97316" />
              </linearGradient>
            </defs>

            {[0, 0.25, 0.5, 0.75, 1].map((ratio, index) => {
              const y = padding.top + (height - padding.top - padding.bottom) * ratio;
              const value = bounds.maxVal * (1 - ratio);
              return (
                <g key={index}>
                  <line
                    x1={padding.left}
                    y1={y}
                    x2={width - padding.right}
                    y2={y}
                    stroke="currentColor"
                    className="text-slate-200/70 dark:text-slate-800"
                    strokeDasharray="4 4"
                    strokeWidth={1}
                  />
                  <text
                    x={padding.left - 10}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-slate-400 dark:fill-slate-500 font-mono text-[9px] font-medium tabular-nums"
                  >
                    {formatCompact(value)}
                  </text>
                </g>
              );
            })}

            {bounds.points.map((pt, index) => {
              const active = hoveredMonthIndex === index;
              const barWidth = Math.max(8, Math.min(14, (pt.clusterWidth - 10) / 2));

              return (
                <g key={`month-bar-${pt.shortLabel}`} className="cursor-pointer">
                  {active && (
                    <rect
                      x={pt.x - pt.clusterWidth / 2 + 2}
                      y={padding.top - 4}
                      width={pt.clusterWidth - 4}
                      height={height - padding.top - padding.bottom + 8}
                      fill="currentColor"
                      className="text-indigo-500/8 dark:text-indigo-400/10"
                      rx={8}
                    />
                  )}

                  {/* Baseline stub so every month Jan-Dec visibly aligns */}
                  <line
                    x1={pt.x - barWidth - 1}
                    y1={pt.chartBaseY}
                    x2={pt.x + barWidth + 1}
                    y2={pt.chartBaseY}
                    stroke="currentColor"
                    className="text-slate-200 dark:text-slate-800"
                    strokeWidth={1.5}
                  />

                  {pt.income > 0 && (
                    <rect
                      x={pt.x - barWidth - 1.5}
                      y={pt.yIncome}
                      width={barWidth}
                      height={Math.max(3, pt.incomeHeight)}
                      fill="url(#incomeBarGrad)"
                      rx={Math.min(4, barWidth / 2)}
                      className="transition-opacity duration-150"
                      opacity={hoveredMonthIndex !== null && !active ? 0.35 : 1}
                    />
                  )}

                  {pt.expense > 0 && (
                    <rect
                      x={pt.x + 1.5}
                      y={pt.yExpense}
                      width={barWidth}
                      height={Math.max(3, pt.expenseHeight)}
                      fill="url(#expenseBarGrad)"
                      rx={Math.min(4, barWidth / 2)}
                      className="transition-opacity duration-150"
                      opacity={hoveredMonthIndex !== null && !active ? 0.35 : 1}
                    />
                  )}

                  <rect
                    x={pt.x - pt.clusterWidth / 2}
                    y={padding.top}
                    width={pt.clusterWidth}
                    height={height - padding.top - padding.bottom}
                    fill="transparent"
                    onMouseEnter={() => setHoveredMonthIndex(index)}
                    onClick={() => setHoveredMonthIndex(hoveredMonthIndex === index ? null : index)}
                  />

                  {/* Always show all 12 month labels Jan - Des */}
                  <text
                    x={pt.x}
                    y={height - 12}
                    textAnchor="middle"
                    className={`font-sans text-[10px] font-semibold transition-colors ${
                      active
                        ? 'fill-indigo-600 dark:fill-indigo-400 font-bold'
                        : 'fill-slate-500 dark:fill-slate-400'
                    }`}
                  >
                    {pt.shortLabel}
                  </text>
                </g>
              );
            })}

            {showTrendLine && splinePath && yearHasAnyActivity && (
              <g className="pointer-events-none">
                <path
                  d={splinePath}
                  fill="none"
                  stroke="url(#netLineGrad)"
                  strokeWidth={2.25}
                  strokeLinecap="round"
                  className="transition-opacity duration-150"
                  opacity={hoveredMonthIndex !== null ? 0.3 : 0.85}
                />

                {bounds.points.map((pt, idx) => {
                  const active = hoveredMonthIndex === idx;
                  return (
                    <circle
                      key={`net-node-${idx}`}
                      cx={pt.x}
                      cy={pt.yNet}
                      r={active ? 5 : 2.8}
                      className={
                        active
                          ? 'fill-orange-500 stroke-white dark:stroke-slate-900 stroke-2'
                          : 'fill-indigo-600 dark:fill-indigo-400'
                      }
                      opacity={hoveredMonthIndex !== null && !active ? 0.25 : 1}
                    />
                  );
                })}
              </g>
            )}
          </svg>

          {hoveredPoint && (
            <div
              style={{
                left: `${Math.max(20, Math.min(80, (hoveredPoint.x / width) * 100))}%`,
                transform: 'translateX(-50%)'
              }}
              className="absolute top-1 z-30 w-64 bg-slate-950/95 backdrop-blur-md text-white p-4 rounded-xl border border-slate-800 shadow-2xl pointer-events-none text-xs flex flex-col gap-2"
            >
              <div className="flex items-center justify-between border-b border-slate-800 pb-2 text-[11px]">
                <span className="font-bold text-white">
                  {hoveredPoint.fullLabel} {selectedYear === 'ALL' ? '' : selectedYear}
                </span>
                <span className="text-orange-400 font-mono font-semibold tabular-nums">
                  {hoveredPoint.transactions.length} mutasi
                </span>
              </div>

              <div className="flex flex-col gap-1.5 tabular-nums">
                <div className="flex justify-between items-center text-[11px]">
                  <span className="text-slate-400">Dana Masuk</span>
                  <span className="font-mono font-semibold text-indigo-400">{formatFull(hoveredPoint.income)}</span>
                </div>
                <div className="flex justify-between items-center text-[11px]">
                  <span className="text-slate-400">Pengeluaran</span>
                  <span className="font-mono font-semibold text-rose-400">{formatFull(hoveredPoint.expense)}</span>
                </div>
                <div className="flex justify-between items-center border-t border-slate-800 pt-1.5 text-[11px]">
                  <span className="text-slate-300 font-semibold">Selisih Bersih</span>
                  <span
                    className={`font-mono font-bold ${
                      hoveredPoint.income - hoveredPoint.expense >= 0 ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    {hoveredPoint.income - hoveredPoint.expense >= 0 ? '+' : ''}
                    {formatFull(hoveredPoint.income - hoveredPoint.expense)}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row gap-2.5 items-start sm:items-center justify-between">
        <div className="flex flex-wrap items-center gap-4 text-xs font-semibold">
          <div className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400">
            <TrendingUp className="w-3.5 h-3.5" />
            <span>Dana Masuk</span>
          </div>

          <div className="flex items-center gap-1.5 text-rose-600 dark:text-rose-400">
            <TrendingDown className="w-3.5 h-3.5" />
            <span>Pengeluaran</span>
          </div>

          {showTrendLine && (
            <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span className="w-4 h-0.5 bg-gradient-to-r from-blue-500 via-indigo-600 to-orange-500 rounded-full" />
              <span>Tren Netto</span>
            </div>
          )}
        </div>

        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex gap-1.5 items-center">
          <ArrowUpRight className="w-3.5 h-3.5 text-orange-500 shrink-0" />
          <span>Ketuk atau arahkan kursor ke bulan Jan–Des</span>
        </div>
      </div>
    </div>
  );
}

export function CashflowCompositionCard({ transactions }: { transactions: Transaction[] }) {
  const breakdown = useMemo(() => {
    let masuk = 0;
    let operasional = 0;
    let gaji = 0;

    transactions.forEach((t) => {
      const val = Number(t.nominal) || 0;
      if (t.jenis === 'Masuk') {
        masuk += val;
      } else if (t.jenis === 'Gaji Karyawan') {
        gaji += val;
      } else {
        operasional += val;
      }
    });

    const total = masuk + operasional + gaji;
    const pctMasuk = total > 0 ? Math.round((masuk / total) * 100) : 0;
    const pctOperasional = total > 0 ? Math.round((operasional / total) * 100) : 0;
    const pctGaji = total > 0 ? Math.max(0, 100 - pctMasuk - pctOperasional) : 0;

    return { masuk, operasional, gaji, total, pctMasuk, pctOperasional, pctGaji };
  }, [transactions]);

  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  const seg1 = (breakdown.pctMasuk / 100) * circumference;
  const seg2 = (breakdown.pctOperasional / 100) * circumference;
  const seg3 = (breakdown.pctGaji / 100) * circumference;

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 p-5 sm:p-6 rounded-2xl shadow-xs h-full flex flex-col justify-between">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Komposisi Arus Kas</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Proporsi volume mutasi cabang</p>
        </div>
      </div>

      <div className="my-5 flex items-center justify-center relative">
        <svg viewBox="0 0 160 160" className="w-44 h-44 -rotate-90">
          <circle
            cx="80"
            cy="80"
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth="22"
            className="text-slate-100 dark:text-slate-800"
          />
          {breakdown.total > 0 && (
            <>
              <circle
                cx="80"
                cy="80"
                r={radius}
                fill="none"
                stroke="#5b16f5"
                strokeWidth="22"
                strokeDasharray={`${seg1} ${circumference}`}
                strokeDashoffset={0}
              />
              <circle
                cx="80"
                cy="80"
                r={radius}
                fill="none"
                stroke="#f59e0b"
                strokeWidth="22"
                strokeDasharray={`${seg2} ${circumference}`}
                strokeDashoffset={-seg1}
              />
              <circle
                cx="80"
                cy="80"
                r={radius}
                fill="none"
                stroke="#fb5252"
                strokeWidth="22"
                strokeDasharray={`${seg3} ${circumference}`}
                strokeDashoffset={-(seg1 + seg2)}
              />
            </>
          )}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
          <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500">Total Trx</span>
          <span className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {transactions.length}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 dark:border-slate-800 text-center">
        <div>
          <p className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {breakdown.pctMasuk}%
          </p>
          <p className="text-[11px] font-semibold text-[#5b16f5] dark:text-indigo-400 mt-0.5">Masuk</p>
        </div>
        <div>
          <p className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {breakdown.pctOperasional}%
          </p>
          <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 mt-0.5">Keluar</p>
        </div>
        <div>
          <p className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {breakdown.pctGaji}%
          </p>
          <p className="text-[11px] font-semibold text-rose-500 dark:text-rose-400 mt-0.5">Gaji</p>
        </div>
      </div>
    </div>
  );
}
