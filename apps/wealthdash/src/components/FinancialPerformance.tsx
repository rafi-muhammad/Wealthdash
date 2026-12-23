import { formatRp } from '../hooks/useApi';
import type { FinancialOverview } from '../types';

interface Props {
  data: FinancialOverview;
}

const TONE_BOX: Record<string, string> = {
  positive: 'border-secondary/30 bg-secondary/5',
  warning: 'border-error/30 bg-error-container/30',
  neutral: 'border-outline-variant/50 bg-surface-container-low',
};

const TONE_TEXT: Record<string, string> = {
  positive: 'text-secondary',
  warning: 'text-error',
  neutral: 'text-on-surface-variant',
};

const deltaText = (pct: number) => `${pct > 0 ? '+' : ''}${pct}%`;

const FinancialPerformance = ({ data }: Props) => {
  const { comparison, insights, range } = data;
  const cur = comparison.current;
  const prev = comparison.previous;
  const ch = comparison.changes;

  const cards = [
    {
      label: 'Pemasukan',
      value: formatRp(cur.income),
      delta: deltaText(ch.incomePct),
      deltaClass: ch.incomePct >= 0 ? 'text-secondary bg-secondary/10' : 'text-error bg-error-container/40',
      sub: `Sebelumnya ${formatRp(prev.income)}`,
      icon: 'south_west',
      iconClass: 'text-secondary bg-secondary/10',
    },
    {
      label: 'Pengeluaran',
      value: formatRp(cur.expense),
      delta: deltaText(ch.expensePct),
      deltaClass: ch.expensePct <= 0 ? 'text-secondary bg-secondary/10' : 'text-error bg-error-container/40',
      sub: `Sebelumnya ${formatRp(prev.expense)}`,
      icon: 'north_east',
      iconClass: 'text-error bg-error-container/40',
    },
    {
      label: 'Arus Kas Bersih',
      value: formatRp(cur.net),
      delta: deltaText(ch.netPct),
      deltaClass: ch.netPct >= 0 ? 'text-secondary bg-secondary/10' : 'text-error bg-error-container/40',
      sub: `Sebelumnya ${formatRp(prev.net)}`,
      icon: cur.net >= 0 ? 'trending_up' : 'trending_down',
      iconClass: cur.net >= 0 ? 'text-secondary bg-secondary/10' : 'text-error bg-error-container/40',
    },
    {
      label: 'Rasio Tabungan',
      value: `${cur.savingsRate}%`,
      delta: `${ch.savingsRateDelta > 0 ? '+' : ''}${ch.savingsRateDelta} poin`,
      deltaClass: ch.savingsRateDelta >= 0 ? 'text-secondary bg-secondary/10' : 'text-error bg-error-container/40',
      sub: `Sebelumnya ${prev.savingsRate}%`,
      icon: 'savings',
      iconClass: 'text-on-surface-variant bg-surface-container-high',
    },
  ];

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="font-headline-md text-headline-md text-on-surface">Performa Keuangan</h2>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
            {range.label} ({range.start} s/d {range.end}) dibanding periode sebelumnya. Saldo awal dan pembelian saham tidak dihitung sebagai pemasukan/pengeluaran.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-card-gap">
        {cards.map(card => (
          <div key={card.label} className="bg-surface-container-lowest border border-surface-variant rounded-xl p-5 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="font-label-caps text-[11px] text-on-surface-variant uppercase tracking-wide">{card.label}</span>
              <span className={`w-8 h-8 rounded-lg flex items-center justify-center ${card.iconClass}`}>
                <span className="material-symbols-outlined text-[18px]">{card.icon}</span>
              </span>
            </div>
            <p className="font-display-md text-xl font-bold text-on-surface">{card.value}</p>
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${card.deltaClass}`}>{card.delta}</span>
              <span className="text-[11px] text-on-surface-variant">{card.sub}</span>
            </div>
          </div>
        ))}
      </div>

      {insights.length > 0 && (
        <div className="bg-surface-container-lowest border border-surface-variant rounded-xl p-5 sm:p-6">
          <h3 className="font-label-caps text-label-caps text-on-surface-variant uppercase mb-4">Wawasan Otomatis</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {insights.map((ins, idx) => (
              <div key={idx} className={`flex items-start gap-3 rounded-xl border p-3.5 ${TONE_BOX[ins.tone] || TONE_BOX.neutral}`}>
                <span className={`material-symbols-outlined text-[20px] ${TONE_TEXT[ins.tone] || TONE_TEXT.neutral}`}>{ins.icon}</span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-on-surface">{ins.title}</p>
                  <p className="text-[12px] text-on-surface-variant mt-0.5 leading-relaxed">{ins.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};

export default FinancialPerformance;
