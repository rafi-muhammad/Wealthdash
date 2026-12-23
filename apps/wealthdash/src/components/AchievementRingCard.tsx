import { formatRp } from '../hooks/useApi';
import type { SavingsProgress } from '../types';

interface AchievementRingCardProps {
  progress?: SavingsProgress | null;
  onSetor?: () => void;
}

const AchievementRingCard = ({ progress, onSetor }: AchievementRingCardProps) => {
  const percentage = progress?.percentage || 0;
  const circumference = 2 * Math.PI * 45; // radius = 45
  const strokeDashoffset = circumference - (percentage / 100) * circumference;
  const ringColor = percentage >= 100 ? '#10b981' : percentage >= 50 ? '#3B82F6' : '#f59e0b';

  return (
    <div className="lg:col-span-5 h-full bg-surface-container-lowest border border-outline-variant rounded-2xl p-6 flex flex-col gap-5 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-headline-md text-headline-md text-on-surface">Pencapaian Bulan Ini</h3>
        <span
          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
            percentage >= 100
              ? 'bg-[#dcfce7] text-[#166534]'
              : percentage > 0
                ? 'bg-secondary/10 text-secondary'
                : 'bg-surface-container text-on-surface-variant'
          }`}
        >
          {percentage >= 100 ? 'Tercapai' : percentage > 0 ? 'Berjalan' : 'Belum mulai'}
        </span>
      </div>

      {/* Ring + Stats */}
      <div className="flex-1 flex flex-col items-center justify-center gap-4 py-2">
        <div className="relative w-36 h-36">
          <svg viewBox="0 0 100 100" className="w-full h-full transform -rotate-90">
            <circle cx="50" cy="50" r="45" fill="none" stroke="currentColor" strokeWidth="8" className="text-surface-container-high" />
            <circle cx="50" cy="50" r="45" fill="none" stroke={ringColor} strokeWidth="8" strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={strokeDashoffset}
              className="transition-all duration-1000 ease-out"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-data-lg text-[28px] font-bold leading-none" style={{ color: ringColor }}>{percentage.toFixed(0)}%</span>
            <span className="font-label-caps text-[10px] text-on-surface-variant uppercase mt-1">Tercapai</span>
          </div>
        </div>

        <div className="flex flex-col gap-1.5 w-full text-center">
          <p className="font-title-md text-base font-semibold text-on-surface">
            {progress ? formatRp(progress.totalDeposited) : '...'}
          </p>
          <p className="font-body-sm text-[13px] text-on-surface-variant">
            dari target {progress ? formatRp(progress.effectiveTarget) : '...'}
          </p>
          {progress && progress.remaining > 0 && (
            <span className="inline-flex self-center mt-1 items-center gap-1 bg-surface-container-low px-2.5 py-1 rounded-full text-[11px] text-on-surface-variant">
              <span className="material-symbols-outlined text-[14px]">flag</span>
              Sisa {formatRp(progress.remaining)}
            </span>
          )}
        </div>
      </div>

      <button
        onClick={onSetor}
        className="w-full py-2.5 border border-secondary text-secondary rounded-lg font-label-caps text-label-caps hover:bg-secondary hover:text-on-secondary transition-colors flex items-center justify-center gap-1.5 shrink-0"
      >
        <span className="material-symbols-outlined text-[16px]">payments</span>
        Setor Tabungan
      </button>
    </div>
  );
};

export default AchievementRingCard;
