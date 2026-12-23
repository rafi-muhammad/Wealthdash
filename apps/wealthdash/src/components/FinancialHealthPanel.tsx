import { formatRp } from '../hooks/useApi';
import type { FinancialOverview } from '../types';

interface Props {
  data: FinancialOverview;
}

const STATUS_BAR: Record<string, string> = {
  good: 'bg-secondary',
  fair: 'bg-[#f59e0b]',
  poor: 'bg-error',
};

const STATUS_TEXT: Record<string, string> = {
  good: 'text-secondary',
  fair: 'text-[#b45309]',
  poor: 'text-error',
};

const FinancialHealthPanel = ({ data }: Props) => {
  const { health, netWorth } = data;
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const ringColor = health.score >= 65 ? 'text-secondary' : health.score >= 50 ? 'text-[#f59e0b]' : 'text-error';

  return (
    <div className="bg-surface-container-lowest border border-surface-variant rounded-xl p-6 flex flex-col h-full">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h3 className="font-headline-md text-headline-md text-on-surface">Skor Kesehatan Keuangan</h3>
          <p className="font-body-sm text-[12px] text-on-surface-variant mt-1">Dihitung dari 6 indikator utama.</p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-5">
        <div className="relative w-36 h-36 shrink-0">
          <svg viewBox="0 0 128 128" className="w-full h-full -rotate-90">
            <circle cx="64" cy="64" r={radius} fill="none" stroke="currentColor" strokeWidth="11" className="text-surface-container-high" />
            <circle
              cx="64"
              cy="64"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth="11"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - Math.max(0, Math.min(100, health.score)) / 100)}
              className={`${ringColor} transition-all duration-700`}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-3xl font-bold text-on-surface leading-none">{health.score}</span>
            <span className="text-[11px] text-on-surface-variant mt-0.5">dari 100</span>
            <span className={`mt-1 text-[11px] font-bold ${STATUS_TEXT[health.score >= 65 ? 'good' : health.score >= 50 ? 'fair' : 'poor']}`}>
              Grade {health.grade}
            </span>
          </div>
        </div>

        <div className="flex-1 min-w-0 flex flex-col gap-2">
          <p className="text-base font-semibold text-on-surface">{health.label}</p>
          <p className="text-[12px] text-on-surface-variant leading-relaxed">{health.summary}</p>
          <div className="grid grid-cols-2 gap-2 mt-1">
            <div className="bg-surface-container-low rounded-lg p-2.5">
              <p className="text-[10px] text-on-surface-variant uppercase tracking-wide">Dana darurat</p>
              <p className="text-sm font-semibold text-on-surface mt-0.5">{netWorth.emergencyFundMonths} bulan</p>
              <p className="text-[10px] text-on-surface-variant">{formatRp(netWorth.emergencyFund)}</p>
            </div>
            <div className="bg-surface-container-low rounded-lg p-2.5">
              <p className="text-[10px] text-on-surface-variant uppercase tracking-wide">Aset produktif</p>
              <p className="text-sm font-semibold text-on-surface mt-0.5">{netWorth.productiveRatio}%</p>
              <p className="text-[10px] text-on-surface-variant">{formatRp(netWorth.productiveAssets)}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-5 pt-4 border-t border-outline-variant/40 flex flex-col gap-3">
        {health.factors.map(factor => {
          const pct = factor.maxScore > 0 ? (factor.score / factor.maxScore) * 100 : 0;
          return (
            <div key={factor.key}>
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-[12px] font-medium text-on-surface">{factor.label}</span>
                <span className="text-[12px] text-on-surface-variant">
                  <span className="font-semibold text-on-surface">{factor.value}</span>
                  <span className="ml-1.5 text-[11px]">({factor.score}/{factor.maxScore})</span>
                </span>
              </div>
              <div className="w-full bg-surface-container-high rounded-full h-1.5 overflow-hidden">
                <div className={`h-full rounded-full transition-all duration-500 ${STATUS_BAR[factor.status] || STATUS_BAR.fair}`} style={{ width: `${pct}%` }}></div>
              </div>
              {factor.status !== 'good' && (
                <p className={`text-[11px] mt-1 ${STATUS_TEXT[factor.status] || STATUS_TEXT.fair}`}>{factor.advice}</p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default FinancialHealthPanel;
