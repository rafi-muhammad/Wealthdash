import { formatRp } from '../hooks/useApi';
import type { FinancialOverview } from '../types';

interface Props {
  data: FinancialOverview;
}

const ASSET_COLORS: Record<string, string> = {
  liquid: '#0284c7',
  savings: '#f59e0b',
  investment_cash: '#64748b',
  investment: '#10b981',
  deposit: '#8b5cf6',
  receivable: '#14b8a6',
};

const NetWorthPanel = ({ data }: Props) => {
  const { netWorth, obligations, investments, deposits } = data;

  return (
    <div className="bg-surface-container-lowest border border-surface-variant rounded-xl p-6 flex flex-col h-full">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h3 className="font-headline-md text-headline-md text-on-surface">Kekayaan Bersih</h3>
          <p className="font-body-sm text-[12px] text-on-surface-variant mt-1">Total aset dikurangi total kewajiban.</p>
        </div>
        <div className="text-right">
          <p className={`text-2xl font-bold ${netWorth.netWorth >= 0 ? 'text-on-surface' : 'text-error'}`}>{formatRp(netWorth.netWorth)}</p>
          <p className="text-[11px] text-on-surface-variant">Aset {formatRp(netWorth.totalAssets)} · Utang {formatRp(netWorth.totalLiabilities)}</p>
        </div>
      </div>

      {/* Komposisi aset */}
      <div className="w-full h-3 rounded-full overflow-hidden bg-surface-container-high flex">
        {netWorth.assets.map(item => (
          <div
            key={item.key}
            title={`${item.label}: ${formatRp(item.value)} (${item.share}%)`}
            style={{ width: `${item.share}%`, backgroundColor: ASSET_COLORS[item.key] || '#94a3b8' }}
          ></div>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 mt-4">
        {netWorth.assets.length === 0 && (
          <p className="text-[12px] text-on-surface-variant">Belum ada aset tercatat.</p>
        )}
        {netWorth.assets.map(item => (
          <div key={item.key} className="flex items-center justify-between gap-2 py-1.5 border-b border-outline-variant/25">
            <span className="flex items-center gap-2 text-[12px] text-on-surface min-w-0">
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: ASSET_COLORS[item.key] || '#94a3b8' }}></span>
              <span className="truncate">{item.label}</span>
            </span>
            <span className="text-right shrink-0">
              <span className="text-[12px] font-semibold text-on-surface">{formatRp(item.value)}</span>
              <span className="text-[11px] text-on-surface-variant ml-1.5">{item.share}%</span>
            </span>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-5 pt-4 border-t border-outline-variant/40">
        {/* Kewajiban */}
        <div className="bg-surface-container-low rounded-xl p-3.5">
          <p className="font-label-caps text-[10px] text-on-surface-variant uppercase">Kewajiban</p>
          <p className="text-base font-bold text-error mt-1">{formatRp(obligations.totalDebt)}</p>
          <div className="text-[11px] text-on-surface-variant mt-1 flex flex-col gap-0.5">
            <span>PayLater: {formatRp(obligations.paylaterTotal)}</span>
            <span>Jatuh tempo bulan ini: {formatRp(obligations.dueThisMonth)}</span>
            {obligations.overdueDebt > 0 && <span className="text-error font-medium">Terlambat: {formatRp(obligations.overdueDebt)}</span>}
            <span>Piutang: {formatRp(obligations.totalReceivable)}</span>
          </div>
        </div>

        {/* Investasi */}
        <div className="bg-surface-container-low rounded-xl p-3.5">
          <p className="font-label-caps text-[10px] text-on-surface-variant uppercase">Investasi Saham</p>
          <p className="text-base font-bold text-on-surface mt-1">{formatRp(investments.marketValue)}</p>
          <div className="text-[11px] text-on-surface-variant mt-1 flex flex-col gap-0.5">
            <span>{investments.holdingsCount} saham aktif</span>
            <span>Modal: {formatRp(investments.totalModal)}</span>
            <span className={investments.floatingPnl >= 0 ? 'text-secondary font-medium' : 'text-error font-medium'}>
              Floating P/L: {investments.floatingPnl >= 0 ? '+' : ''}{formatRp(investments.floatingPnl)} ({investments.floatingPnlPercent}%)
            </span>
          </div>
        </div>

        {/* Deposito */}
        <div className="bg-surface-container-low rounded-xl p-3.5">
          <p className="font-label-caps text-[10px] text-on-surface-variant uppercase">Deposito</p>
          <p className="text-base font-bold text-on-surface mt-1">{formatRp(deposits.activePrincipal)}</p>
          <div className="text-[11px] text-on-surface-variant mt-1 flex flex-col gap-0.5">
            <span>{deposits.activeCount} deposito aktif</span>
            <span>Estimasi bunga bersih: {formatRp(deposits.estimatedNetTotal)}</span>
            {deposits.nearestMaturity && (
              <span>Terdekat: {deposits.nearestMaturity.name} ({deposits.nearestMaturity.maturity_date})</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default NetWorthPanel;
