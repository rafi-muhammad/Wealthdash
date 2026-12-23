import { useState } from 'react';
import { useApi, formatRp } from '../hooks/useApi';
import { analyticsApi } from '../services/api';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, Legend } from 'recharts';
import type { TransactionFilters } from '../types';

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const CATEGORY_COLORS = ['#0284c7', '#f87171', '#f59e0b', '#10b981', '#8b5cf6', '#64748b'];

const monthLabel = (period: string) => {
  const [year, month] = String(period || '').split('-');
  if (!year || !month) return period;
  return `${MONTH_SHORT[parseInt(month, 10) - 1] || month} ${year.slice(2)}`;
};

const yAxisFormatter = (value: number) => {
  if (value === 0) return '0';
  if (value >= 1000000) return `${(value / 1000000).toFixed(value % 1000000 === 0 ? 0 : 1)}M`;
  if (value >= 1000) return `${Math.round(value / 1000)}k`;
  return String(value);
};

const renderDot = (color: string) => (props: any) => {
  const { cx, cy, value } = props;
  if (!value) return null;
  return <circle cx={cx} cy={cy} r={3} fill={color} stroke="#ffffff" strokeWidth={1} />;
};

interface TransactionDashboardProps {
  filters?: TransactionFilters;
}

const TransactionDashboard = ({ filters }: TransactionDashboardProps) => {
  const [months, setMonths] = useState(6);
  const filterKey = JSON.stringify(filters || {});
  const { data: cashflow } = useApi(
    () => analyticsApi.cashflow(undefined, months, undefined, undefined, filters),
    [months, filterKey]
  );
  const { data: trend } = useApi(() => analyticsApi.categoryTrend(months, filters), [months, filterKey]);

  const cashData = (cashflow || []).map(d => ({
    label: monthLabel(d.period),
    period: d.period,
    Pemasukan: d.income,
    Pengeluaran: d.expense,
  }));

  const categories = trend?.categories || [];
  const trendData = (trend?.rows || []).map(r => ({
    ...r,
    label: monthLabel(r.period),
  }));

  const CashTooltip = ({ active, payload, label }: any) => {
    if (!active || !payload || payload.length === 0) return null;
    return (
      <div className="bg-surface-container-lowest border border-outline-variant p-3 rounded-lg shadow-md font-body-sm">
        <p className="font-semibold text-on-surface mb-2">{label}</p>
        {payload.map((entry: any, idx: number) => (
          <p key={idx} style={{ color: entry.color }} className="flex justify-between gap-4">
            <span>{entry.name}:</span>
            <span className="font-medium">{formatRp(entry.value)}</span>
          </p>
        ))}
      </div>
    );
  };

  const CategoryTooltip = ({ active, payload, label }: any) => {
    if (!active || !payload || payload.length === 0) return null;
    const items = payload.filter((entry: any) => entry.value > 0);
    return (
      <div className="bg-surface-container-lowest border border-outline-variant p-3 rounded-lg shadow-md font-body-sm">
        <p className="font-semibold text-on-surface mb-2">{label}</p>
        {items.length === 0 ? (
          <p className="text-on-surface-variant">Tidak ada pengeluaran</p>
        ) : (
          items.map((entry: any, idx: number) => (
            <p key={idx} style={{ color: entry.color }} className="flex justify-between gap-4">
              <span>{entry.name}:</span>
              <span className="font-medium">{formatRp(entry.value)}</span>
            </p>
          ))
        )}
      </div>
    );
  };

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-headline-md text-headline-md text-on-surface">Dasbor Arus Kas</h3>
          <p className="font-body-sm text-body-sm text-on-surface-variant">Keluar masuk uang dan tren pengeluaran per kategori tiap bulan.</p>
        </div>
        <select
          value={months}
          onChange={(e) => setMonths(Number(e.target.value))}
          className="bg-surface-container-low text-on-surface text-[12px] font-medium border border-outline-variant rounded-md px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-secondary/50 cursor-pointer"
        >
          <option value={6}>6 Bulan Terakhir</option>
          <option value={12}>12 Bulan Terakhir</option>
        </select>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Chart 1: Monthly cash in/out */}
        <div className="bg-surface-container-lowest border border-outline-variant rounded-xl p-5 shadow-sm flex flex-col min-h-[360px]">
          <div className="flex items-center justify-between gap-2 mb-2">
            <h4 className="font-label-caps text-label-caps text-on-surface-variant uppercase">Keluar Masuk Uang per Bulan</h4>
            <span className="text-[11px] text-on-surface-variant">Pemasukan (kiri) • Pengeluaran (kanan)</span>
          </div>
          <div className="flex-1 w-full min-h-[260px]">
            {cashData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={cashData} margin={{ top: 10, right: 0, left: -20, bottom: 5 }}>
                  <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} dy={8} />
                  <YAxis
                    yAxisId="income"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: '#0284c7' }}
                    tickFormatter={yAxisFormatter}
                    domain={[0, 'auto']}
                  />
                  <YAxis
                    yAxisId="expense"
                    orientation="right"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: '#f87171' }}
                    tickFormatter={yAxisFormatter}
                    domain={[0, 'auto']}
                  />
                  <Tooltip content={<CashTooltip />} />
                  <Legend verticalAlign="bottom" height={32} iconType="circle" wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  <Line
                    yAxisId="income"
                    type="monotone"
                    dataKey="Pemasukan"
                    stroke="#0284c7"
                    strokeWidth={3}
                    dot={renderDot('#0284c7')}
                    activeDot={{ r: 6 }}
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="expense"
                    type="monotone"
                    dataKey="Pengeluaran"
                    stroke="#f87171"
                    strokeWidth={3}
                    strokeDasharray="5 5"
                    dot={renderDot('#f87171')}
                    activeDot={{ r: 6 }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-on-surface-variant text-sm">Loading data...</div>
            )}
          </div>
        </div>

        {/* Chart 2: Monthly expenses by category */}
        <div className="bg-surface-container-lowest border border-outline-variant rounded-xl p-5 shadow-sm flex flex-col min-h-[360px]">
          <div className="flex items-center justify-between gap-2 mb-2">
            <h4 className="font-label-caps text-label-caps text-on-surface-variant uppercase">Pengeluaran per Kategori</h4>
          </div>
          {categories.length === 0 ? (
            <div className="flex flex-1 items-center justify-center text-on-surface-variant text-sm py-10">Belum ada data pengeluaran</div>
          ) : (
            <div className="flex-1 w-full min-h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendData} margin={{ top: 10, right: 10, left: -20, bottom: 5 }}>
                  <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} dy={8} />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    tickFormatter={yAxisFormatter}
                    domain={[0, 'auto']}
                  />
                  <Tooltip content={<CategoryTooltip />} />
                  <Legend verticalAlign="bottom" height={36} iconType="circle" wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  {categories.map((cat: any, idx: number) => {
                    const color = CATEGORY_COLORS[idx % CATEGORY_COLORS.length];
                    return (
                      <Line
                        key={cat.name}
                        type="monotone"
                        dataKey={cat.name}
                        stroke={color}
                        strokeWidth={2.5}
                        dot={renderDot(color)}
                        activeDot={{ r: 5 }}
                        isAnimationActive={false}
                      />
                    );
                  })}
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

export default TransactionDashboard;
