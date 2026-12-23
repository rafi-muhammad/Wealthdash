import { useApi, formatRp } from '../hooks/useApi';
import { depositsApi, banksApi } from '../services/api';

const STATUS_STYLE: Record<string, string> = {
  active: 'bg-secondary-fixed text-on-secondary-fixed',
  due_soon: 'bg-tertiary-fixed text-on-tertiary-fixed',
  matured: 'bg-error-container/50 text-on-error-container',
};

const DepositAnalytics = () => {
  const { data: banks } = useApi(() => banksApi.list(), []);
  const { data } = useApi(() => depositsApi.list(), []);

  if (!data) return null;
  const deposits = data.deposits || [];
  const summary = data.summary;
  const anyBankEnabled = (banks || []).some((b: any) => Number(b.deposit_enabled) === 1);
  if (!anyBankEnabled && deposits.length === 0) return null;

  const activeDeposits = deposits.filter((d: any) => d.status === 'active' || d.status === 'matured');
  const dueSoon = activeDeposits.filter((d: any) => d.display_status === 'due_soon' || d.display_status === 'matured');
  const interestHistory = summary?.interestHistory || [];

  return (
    <section className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-6 shadow-sm flex flex-col gap-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-headline-md text-headline-md text-on-surface flex items-center gap-2">
            <span className="material-symbols-outlined text-secondary">savings</span>
            Deposito
          </h2>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
            Penempatan dana ke deposito adalah perpindahan aset, bukan pengeluaran. Total aset bertambah hanya ketika bunga bersih diterima.
          </p>
        </div>
      </div>

      {/* Ringkasan */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-surface-container-low rounded-xl p-4">
          <p className="font-label-caps text-[10px] text-on-surface-variant uppercase">Total Pokok Deposito Aktif</p>
          <p className="font-display-md text-lg font-bold text-on-surface mt-1">{formatRp(summary?.activePrincipal || 0)}</p>
          <p className="text-[11px] text-on-surface-variant mt-1">{summary?.activeCount || 0} deposito aktif</p>
        </div>
        <div className="bg-surface-container-low rounded-xl p-4">
          <p className="font-label-caps text-[10px] text-on-surface-variant uppercase">Total Estimasi Bunga Bersih</p>
          <p className="font-display-md text-lg font-bold text-secondary mt-1">{formatRp(summary?.estimatedNetTotal || 0)}</p>
          <p className="text-[11px] text-on-surface-variant mt-1">Estimasi bunga kotor {formatRp(summary?.estimatedGrossTotal || 0)}</p>
        </div>
        <div className="bg-surface-container-low rounded-xl p-4">
          <p className="font-label-caps text-[10px] text-on-surface-variant uppercase">Bunga Bersih Diterima</p>
          <p className="font-display-md text-lg font-bold text-on-surface mt-1">{formatRp(summary?.receivedNetTotal || 0)}</p>
          <p className="text-[11px] text-on-surface-variant mt-1">Pajak tercatat {formatRp(summary?.receivedTaxTotal || 0)}</p>
        </div>
        <div className="bg-surface-container-low rounded-xl p-4">
          <p className="font-label-caps text-[10px] text-on-surface-variant uppercase">Segera / Sudah Jatuh Tempo</p>
          <p className="font-display-md text-lg font-bold text-on-surface mt-1">{summary?.dueSoonCount || 0}</p>
          <p className="text-[11px] text-on-surface-variant mt-1">
            {summary?.nearestMaturity ? `Terdekat: ${summary.nearestMaturity.name} (${summary.nearestMaturity.maturity_date})` : 'Tidak ada'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Daftar Deposito Aktif */}
        <div>
          <h3 className="font-label-caps text-label-caps text-on-surface-variant uppercase mb-2">Daftar Deposito Aktif</h3>
          {activeDeposits.length === 0 ? (
            <p className="text-[12px] text-on-surface-variant">Belum ada deposito aktif.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {activeDeposits.map((dep: any) => (
                <div key={dep.id} className="flex items-center justify-between gap-3 border border-outline-variant/50 rounded-xl px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-on-surface truncate">{dep.name} <span className="text-on-surface-variant font-normal">· {dep.bank_name}</span></p>
                    <p className="text-[11px] text-on-surface-variant">
                      Pokok {formatRp(Number(dep.principal || 0))} · {dep.annual_rate}% · jatuh tempo {dep.maturity_date}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-semibold text-secondary">{formatRp(Number(dep.effective_net_interest ?? dep.net_interest ?? 0))}</p>
                    <span className={`inline-block mt-0.5 px-2 py-0.5 rounded-md font-label-caps text-[10px] ${STATUS_STYLE[dep.display_status] || 'bg-surface-variant text-on-surface-variant'}`}>
                      {dep.status_label}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {dueSoon.length > 0 && (
            <div className="mt-4">
              <h3 className="font-label-caps text-label-caps text-on-surface-variant uppercase mb-2">Segera Jatuh Tempo</h3>
              <div className="flex flex-wrap gap-2">
                {dueSoon.map((dep: any) => (
                  <span key={dep.id} className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] bg-tertiary-fixed text-on-tertiary-fixed">
                    <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>schedule</span>
                    {dep.name} · {dep.days_left > 0 ? `${dep.days_left} hari lagi` : 'jatuh tempo'}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Riwayat Bunga */}
        <div>
          <h3 className="font-label-caps text-label-caps text-on-surface-variant uppercase mb-2">Riwayat Bunga Diperoleh</h3>
          {interestHistory.length === 0 ? (
            <p className="text-[12px] text-on-surface-variant">Belum ada bunga deposito yang diterima.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {interestHistory.map((item: any) => (
                <div key={`${item.deposit_id}-${item.date}`} className="flex items-center justify-between gap-3 border border-outline-variant/50 rounded-xl px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-on-surface truncate">{item.name} <span className="text-on-surface-variant font-normal">· {item.bank_name}</span></p>
                    <p className="text-[11px] text-on-surface-variant">
                      {item.date} · kotor {formatRp(Number(item.gross_interest || 0))} · pajak {formatRp(Number(item.tax_amount || 0))}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-semibold text-secondary">{formatRp(Number(item.net_interest || 0))}</p>
                    <p className="text-[10px] text-on-surface-variant">{item.status_label}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

export default DepositAnalytics;
