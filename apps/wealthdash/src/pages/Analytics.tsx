import { useState } from 'react';
import { useApi } from '../hooks/useApi';
import { analyticsApi } from '../services/api';
import FinancialPerformance from '../components/FinancialPerformance';
import FinancialHealthPanel from '../components/FinancialHealthPanel';
import NetWorthPanel from '../components/NetWorthPanel';
import SpendingBreakdown from '../components/SpendingBreakdown';
import SpendingHabits from '../components/SpendingHabits';
import IncomeExpenseChart from '../components/IncomeExpenseChart';
import TopExpenses from '../components/TopExpenses';
import SavingsRateChart from '../components/SavingsRateChart';
import DepositAnalytics from '../components/DepositAnalytics';

interface AnalyticsProps {
  refreshTrigger?: number;
}

const RANGE_OPTIONS = [
  { months: 3, label: '3 Bulan' },
  { months: 6, label: '6 Bulan' },
  { months: 12, label: '12 Bulan' },
];

const Analytics = ({ refreshTrigger = 0 }: AnalyticsProps) => {
  const [months, setMonths] = useState(6);
  const { data: overview } = useApi(
    () => analyticsApi.financialOverview(months),
    [months, refreshTrigger]
  );

  return (
    <div className="flex-1 overflow-y-auto p-margin-mobile md:p-margin-desktop w-full ">
      <div className="flex flex-col gap-card-gap pb-12">
        {/* Page Header */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-4">
          <div>
            <h1 className="font-display-lg text-display-lg hidden md:block">Analitik Keuangan</h1>
            <h1 className="font-display-lg-mobile text-display-lg-mobile md:hidden">Analitik Keuangan</h1>
            <p className="font-body-md text-body-md text-on-surface-variant mt-2">Tinjauan performa finansial komprehensif Anda.</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center bg-surface-container-low border border-outline-variant rounded-lg p-1">
              {RANGE_OPTIONS.map(opt => (
                <button
                  key={opt.months}
                  onClick={() => setMonths(opt.months)}
                  className={`px-3 py-1.5 rounded-md font-label-caps text-[11px] transition-colors ${
                    months === opt.months
                      ? 'bg-secondary text-on-secondary'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button className="flex items-center gap-2 font-label-caps text-label-caps border border-outline-variant text-on-surface px-4 py-2 rounded-lg hover:bg-surface-container-low transition-colors">
              <span className="material-symbols-outlined text-[18px]">download</span>
              Export Data
            </button>
          </div>
        </div>

        {/* Section 1: Ringkasan performa + wawasan */}
        {overview && <FinancialPerformance data={overview} />}

        {/* Section 2: Skor kesehatan + kekayaan bersih */}
        {overview && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-card-gap">
            <div className="lg:col-span-5">
              <FinancialHealthPanel data={overview} />
            </div>
            <div className="lg:col-span-7">
              <NetWorthPanel data={overview} />
            </div>
          </div>
        )}

        {/* Section 3: Monthly Trend */}
        <IncomeExpenseChart months={months} />

        {/* Section 4: Kategori, pemasukan, perubahan */}
        {overview && <SpendingBreakdown data={overview} />}

        {/* Section 5: Ritme belanja, transaksi terbesar, langganan & anggaran */}
        {overview && <SpendingHabits data={overview} />}

        {/* Section 6: Top expenses + Savings rate */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-card-gap">
          <TopExpenses refreshTrigger={refreshTrigger} />
          <SavingsRateChart refreshTrigger={refreshTrigger} months={months} />
        </div>

        {/* Section 7: Deposito */}
        <DepositAnalytics />
      </div>
    </div>
  );
};

export default Analytics;
