import { formatRp } from '../hooks/useApi';
import type { FinancialOverview } from '../types';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';

interface Props {
  data: FinancialOverview;
}

const PALETTE = ['#0284c7', '#f59e0b', '#10b981', '#8b5cf6', '#ef4444', '#14b8a6', '#64748b'];

const SpendingBreakdown = ({ data }: Props) => {
  const { expenseByCategory, incomeByCategory, categoryMovers, expenseByWallet, range } = data;
  const totalExpense = expenseByCategory.reduce((s, c) => s + c.total, 0);

  const topCats = expenseByCategory.slice(0, 5);
  const restTotal = expenseByCategory.slice(5).reduce((s, c) => s + c.total, 0);
  const pieData = [
    ...topCats.map((c, i) => ({ name: c.name, value: c.total, color: PALETTE[i % PALETTE.length] })),
    ...(restTotal > 0 ? [{ name: 'Lainnya', value: restTotal, color: '#94a3b8' }] : []),
  ];

  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const item = payload[0].payload;
      const share = totalExpense > 0 ? ((item.value / totalExpense) * 100).toFixed(1) : '0.0';
      return (
        <div className="bg-surface-container-lowest border border-outline-variant p-3 rounded-lg shadow-md font-body-sm">
          <p className="font-semibold text-on-surface">{item.name}</p>
          <p className="text-on-surface">{formatRp(item.value)}</p>
          <p className="text-on-surface-variant text-[11px]">{share}%</p>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-card-gap">
      {/* Pengeluaran per kategori */}
      <div className="bg-surface-container-lowest border border-surface-variant rounded-xl p-6 flex flex-col">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <h3 className="font-headline-md text-headline-md text-on-surface">Ke Mana Uang Pergi</h3>
            <p className="font-body-sm text-[12px] text-on-surface-variant mt-1">Pengeluaran per kategori · {range.label}</p>
          </div>
          <div className="text-right shrink-0">
            <p className="text-[10px] text-on-surface-variant uppercase">Total</p>
            <p className="text-sm font-bold text-on-surface">{formatRp(totalExpense)}</p>
          </div>
        </div>

        {pieData.length === 0 ? (
          <p className="text-on-surface-variant text-sm text-center py-10">Belum ada data pengeluaran pada periode ini.</p>
        ) : (
          <div className="flex flex-col sm:flex-row items-center gap-4 flex-1">
            <div className="relative w-44 h-44 shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={pieData} cx="50%" cy="50%" innerRadius={52} outerRadius={76} paddingAngle={2} dataKey="value" stroke="none">
                    {pieData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip content={<CustomTooltip />} />
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-[10px] text-on-surface-variant uppercase">Kategori</span>
                <span className="text-lg font-bold text-on-surface">{pieData.length}</span>
              </div>
            </div>

            <div className="flex-1 min-w-0 w-full flex flex-col gap-2">
              {expenseByCategory.slice(0, 7).map((cat, idx) => (
                <div key={cat.name} className="flex items-center gap-2.5">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: PALETTE[idx % PALETTE.length] || '#94a3b8' }}></span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] text-on-surface truncate">{cat.name}</span>
                      <span className="text-[12px] font-semibold text-on-surface shrink-0">{formatRp(cat.total)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex-1 bg-surface-container-high rounded-full h-1.5 overflow-hidden mt-1">
                        <div className="h-full rounded-full" style={{ width: `${cat.share}%`, backgroundColor: PALETTE[idx % PALETTE.length] || '#94a3b8' }}></div>
                      </div>
                      <span className="text-[10px] text-on-surface-variant w-16 text-right shrink-0">{cat.share}% · {cat.count}x</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {expenseByWallet.length > 0 && (
          <div className="mt-5 pt-4 border-t border-outline-variant/40">
            <h4 className="font-label-caps text-[11px] text-on-surface-variant uppercase mb-2">Pengeluaran per Dompet</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-1.5">
              {expenseByWallet.map(w => (
                <div key={`${w.name}-${w.cluster}`} className="flex justify-between gap-2 text-[12px]">
                  <span className="text-on-surface truncate">{w.name} <span className="text-on-surface-variant">· {w.bank_name}</span></span>
                  <span className="shrink-0 text-on-surface font-medium">{formatRp(w.total)} <span className="text-on-surface-variant font-normal">({w.share}%)</span></span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Pemasukan + perubahan kategori */}
      <div className="flex flex-col gap-card-gap">
        <div className="bg-surface-container-lowest border border-surface-variant rounded-xl p-6 flex flex-col">
          <h3 className="font-headline-md text-headline-md text-on-surface mb-1">Sumber Pemasukan</h3>
          <p className="font-body-sm text-[12px] text-on-surface-variant mb-4">{range.label} · tanpa saldo awal</p>

          {incomeByCategory.length === 0 ? (
            <p className="text-[12px] text-on-surface-variant">Belum ada pemasukan pada periode ini.</p>
          ) : (
            <div className="flex flex-col gap-3">
              {incomeByCategory.slice(0, 6).map(cat => (
                <div key={cat.name}>
                  <div className="flex justify-between items-center gap-2 mb-1">
                    <span className="text-[12px] text-on-surface truncate">{cat.name}</span>
                    <span className="text-[12px] font-semibold text-on-surface shrink-0">{formatRp(cat.total)} <span className="text-[11px] text-on-surface-variant font-normal">({cat.share}%)</span></span>
                  </div>
                  <div className="w-full bg-surface-container-high rounded-full h-2 overflow-hidden">
                    <div className="h-full rounded-full bg-secondary" style={{ width: `${cat.share}%` }}></div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-surface-container-lowest border border-surface-variant rounded-xl p-6 flex flex-col flex-1">
          <h3 className="font-headline-md text-headline-md text-on-surface mb-1">Perubahan Kategori</h3>
          <p className="font-body-sm text-[12px] text-on-surface-variant mb-4">Naik/turun pengeluaran vs periode sebelumnya</p>

          {categoryMovers.length === 0 ? (
            <p className="text-[12px] text-on-surface-variant">Belum ada perubahan berarti.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {categoryMovers.map(m => {
                const up = m.change > 0;
                return (
                  <div key={m.name} className="flex items-center justify-between gap-3 border border-outline-variant/40 rounded-lg px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-[12px] font-medium text-on-surface truncate">{m.name}</p>
                      <p className="text-[10px] text-on-surface-variant">
                        {formatRp(m.previous)} → {formatRp(m.current)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className={`material-symbols-outlined text-[16px] ${up ? 'text-error' : 'text-secondary'}`}>
                        {up ? 'trending_up' : 'trending_down'}
                      </span>
                      <div className="text-right">
                        <p className={`text-[12px] font-semibold ${up ? 'text-error' : 'text-secondary'}`}>
                          {up ? '+' : ''}{formatRp(m.change)}
                        </p>
                        <p className="text-[10px] text-on-surface-variant">{up ? '+' : ''}{m.changePct}%</p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default SpendingBreakdown;
