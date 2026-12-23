import { formatRp } from '../hooks/useApi';
import type { FinancialOverview } from '../types';

interface Props {
  data: FinancialOverview;
}

const SpendingHabits = ({ data }: Props) => {
  const { weekdaySpending, dailyBurn, projection, topExpenses, subscriptions, budgets, expenseByCluster } = data;

  const maxWeekday = Math.max(...weekdaySpending.map(d => d.total), 1);
  const busiest = [...weekdaySpending].sort((a, b) => b.total - a.total)[0];
  const billsPct = budgets.billTotal > 0 ? Math.round((budgets.billDone / budgets.billTotal) * 100) : 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-card-gap">
      {/* Ritme belanja */}
      <div className="bg-surface-container-lowest border border-surface-variant rounded-xl p-6 flex flex-col">
        <h3 className="font-headline-md text-headline-md text-on-surface mb-1">Ritme Belanja</h3>
        <p className="font-body-sm text-[12px] text-on-surface-variant mb-4">Total pengeluaran per hari dalam seminggu</p>

        <div className="flex items-end justify-between gap-2 h-32">
          {weekdaySpending.map(day => (
            <div key={day.name} className="flex-1 flex flex-col items-center justify-end h-full gap-1.5" title={`${day.name}: ${formatRp(day.total)} (${day.count} transaksi)`}>
              <span className="text-[9px] text-on-surface-variant">{day.total > 0 ? `${Math.round(day.total / 1000)}rb` : ''}</span>
              <div
                className={`w-full rounded-t-md transition-all duration-500 ${day.name === busiest?.name && day.total > 0 ? 'bg-secondary' : 'bg-secondary/35'}`}
                style={{ height: `${Math.max(day.total > 0 ? 4 : 1, (day.total / maxWeekday) * 100)}%` }}
              ></div>
              <span className="text-[10px] text-on-surface-variant">{day.short}</span>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2 mt-5 pt-4 border-t border-outline-variant/40">
          <div>
            <p className="text-[10px] text-on-surface-variant uppercase">Rata-rata harian</p>
            <p className="text-sm font-semibold text-on-surface">{formatRp(dailyBurn.avgPerDay)}</p>
          </div>
          <div>
            <p className="text-[10px] text-on-surface-variant uppercase">Hari paling boros</p>
            <p className="text-sm font-semibold text-on-surface">{dailyBurn.highestDay ? formatRp(dailyBurn.highestDay.amount) : '-'}</p>
            <p className="text-[10px] text-on-surface-variant">{dailyBurn.highestDay ? dailyBurn.highestDay.date : ''}</p>
          </div>
          <div>
            <p className="text-[10px] text-on-surface-variant uppercase">Hari aktif belanja</p>
            <p className="text-sm font-semibold text-on-surface">{dailyBurn.activeDays} <span className="text-[11px] font-normal text-on-surface-variant">dari {dailyBurn.elapsedDays} hari</span></p>
          </div>
          <div>
            <p className="text-[10px] text-on-surface-variant uppercase">Proyeksi bulan ini</p>
            <p className="text-sm font-semibold text-error">{formatRp(projection.projectedExpense)}</p>
            <p className="text-[10px] text-on-surface-variant">Hari ke-{projection.dayOfMonth} dari {projection.daysInMonth}</p>
          </div>
        </div>

        {expenseByCluster.length > 0 && (
          <div className="mt-4 pt-3 border-t border-outline-variant/40 flex flex-col gap-2">
            {expenseByCluster.map(c => (
              <div key={c.cluster} className="flex items-center gap-2">
                <span className="text-[11px] text-on-surface-variant w-16 shrink-0">{c.label}</span>
                <div className="flex-1 bg-surface-container-high rounded-full h-1.5 overflow-hidden">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${c.share}%` }}></div>
                </div>
                <span className="text-[11px] text-on-surface w-24 text-right shrink-0">{formatRp(c.total)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Transaksi terbesar */}
      <div className="bg-surface-container-lowest border border-surface-variant rounded-xl p-6 flex flex-col">
        <h3 className="font-headline-md text-headline-md text-on-surface mb-1">Pengeluaran Terbesar</h3>
        <p className="font-body-sm text-[12px] text-on-surface-variant mb-4">Lima transaksi terbesar pada periode ini</p>

        {topExpenses.length === 0 ? (
          <p className="text-[12px] text-on-surface-variant">Belum ada data pengeluaran.</p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {topExpenses.map((tx, idx) => (
              <div key={`${tx.date}-${idx}`} className="flex items-start justify-between gap-3 border border-outline-variant/40 rounded-lg px-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-[12px] font-medium text-on-surface truncate">{tx.note || tx.category}</p>
                  <p className="text-[10px] text-on-surface-variant">
                    {tx.date} · {tx.category} · {tx.wallet_name}{tx.bank_name && tx.bank_name !== tx.wallet_name ? ` (${tx.bank_name})` : ''}
                  </p>
                </div>
                <span className="text-[12px] font-semibold text-error shrink-0">{formatRp(tx.amount)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Langganan & anggaran */}
      <div className="bg-surface-container-lowest border border-surface-variant rounded-xl p-6 flex flex-col">
        <h3 className="font-headline-md text-headline-md text-on-surface mb-1">Langganan & Anggaran</h3>
        <p className="font-body-sm text-[12px] text-on-surface-variant mb-4">Biaya rutin dan tagihan bulan berjalan</p>

        <div className="bg-surface-container-low rounded-xl p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-on-surface-variant uppercase tracking-wide">Langganan aktif</span>
            <span className="text-sm font-bold text-on-surface">{formatRp(subscriptions.monthlyTotal)}<span className="text-[10px] font-normal text-on-surface-variant">/bln</span></span>
          </div>
          <p className="text-[11px] text-on-surface-variant mt-0.5">{subscriptions.count} langganan · {formatRp(subscriptions.yearlyTotal)} per tahun</p>
          {subscriptions.items.length > 0 && (
            <div className="mt-2 flex flex-col gap-1">
              {subscriptions.items.map((s, i) => (
                <div key={`${s.name}-${i}`} className="flex justify-between gap-2 text-[11px]">
                  <span className="text-on-surface truncate">{s.name}</span>
                  <span className="text-on-surface-variant shrink-0">{formatRp(s.monthlyEquivalent)}/bln</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="mt-3 bg-surface-container-low rounded-xl p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-on-surface-variant uppercase tracking-wide">Tagihan bulan ini</span>
            <span className="text-sm font-bold text-on-surface">{budgets.billDone}/{budgets.billTotal} lunas</span>
          </div>
          <div className="w-full bg-surface-container-high rounded-full h-2 overflow-hidden mt-2">
            <div className="h-full rounded-full bg-secondary transition-all duration-500" style={{ width: `${billsPct}%` }}></div>
          </div>
          <p className="text-[11px] text-on-surface-variant mt-1.5">
            Sisa {formatRp(budgets.billRemaining)} · {budgets.billUnpaid} tagihan belum dibayar
          </p>
        </div>

        {budgets.overruns.length > 0 && (
          <div className="mt-3 flex flex-col gap-2">
            {budgets.overruns.map(b => (
              <div key={b.name} className="flex items-start gap-2 rounded-lg border border-error/30 bg-error-container/30 px-3 py-2">
                <span className="material-symbols-outlined text-[16px] text-error">warning</span>
                <div className="min-w-0">
                  <p className="text-[12px] font-medium text-on-surface truncate">{b.name} melebihi anggaran</p>
                  <p className="text-[10px] text-on-surface-variant">{formatRp(b.spent)} dari {formatRp(b.budget)}</p>
                </div>
              </div>
            ))}
          </div>
        )}

        {subscriptions.count === 0 && budgets.billTotal === 0 && budgets.overruns.length === 0 && (
          <p className="text-[12px] text-on-surface-variant mt-3">Belum ada langganan atau tagihan bulan ini.</p>
        )}
      </div>
    </div>
  );
};

export default SpendingHabits;
