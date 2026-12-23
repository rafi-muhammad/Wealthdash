import { useState, useMemo } from 'react';
import { useApi, formatRp, formatRpShort } from '../hooks/useApi';
import { depositsApi } from '../services/api';
import type { Wallet } from '../types';
import DepositFormModal from './modals/DepositFormModal';
import DepositDetailModal from './modals/DepositDetailModal';
import type { PreviewRule } from '../services/depositCalc';

interface DepositManagerProps {
  bankId: string;
  bankName: string;
  bankLogo?: string | null;
  enabled: boolean;
  wallets: Wallet[];
  onRefreshWallets: () => void;
}

const STATUS_STYLE: Record<string, string> = {
  active: 'bg-secondary-fixed text-on-secondary-fixed',
  due_soon: 'bg-tertiary-fixed text-on-tertiary-fixed',
  matured: 'bg-error-container/50 text-on-error-container',
  redeemed: 'bg-surface-variant text-on-surface-variant',
  rolled_over: 'bg-primary-fixed text-on-primary-fixed',
};

const DepositManager = ({ bankId, bankName, bankLogo, enabled, wallets, onRefreshWallets }: DepositManagerProps) => {
  const { data, refetch } = useApi(() => depositsApi.list(), []);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editData, setEditData] = useState<any | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);

  const allDeposits = data?.deposits || [];
  const taxRules = (data?.taxRules || []) as PreviewRule[];

  // Hanya tampilkan deposito milik bank yang sedang dibuka.
  const deposits = useMemo(
    () => allDeposits.filter((d: any) => d.bank_id === bankId || (!d.bank_id && String(d.bank_name || '').toLowerCase() === bankName.toLowerCase())),
    [allDeposits, bankId, bankName]
  );

  const openDeposits = deposits.filter((d: any) => d.status === 'active' || d.status === 'matured');
  const closedDeposits = deposits.filter((d: any) => d.status !== 'active' && d.status !== 'matured');

  const summary = useMemo(() => {
    const activePrincipal = openDeposits.reduce((s: number, d: any) => s + Number(d.principal || 0), 0);
    const estimatedNetTotal = openDeposits.reduce((s: number, d: any) => s + Number(d.effective_net_interest ?? d.net_interest ?? 0), 0);
    const estimatedTaxTotal = openDeposits.reduce((s: number, d: any) => s + Number(d.effective_tax_amount ?? d.tax_amount ?? 0), 0);
    const nearest = openDeposits.slice().sort((a: any, b: any) => String(a.maturity_date).localeCompare(String(b.maturity_date)))[0] || null;
    const dueSoonCount = openDeposits.filter((d: any) => d.display_status === 'due_soon' || d.display_status === 'matured').length;
    return { activePrincipal, estimatedNetTotal, estimatedTaxTotal, nearest, dueSoonCount, activeCount: openDeposits.length };
  }, [openDeposits]);

  const shouldShow = enabled || openDeposits.length > 0;
  if (!shouldShow) return null;

  const refreshAll = () => {
    refetch();
    onRefreshWallets();
  };

  const handleOpenAdd = () => {
    if (!enabled) return;
    setEditData(null);
    setIsFormOpen(true);
  };

  const handleOpenEdit = (dep: any) => {
    if (!enabled) return;
    setEditData(dep);
    setDetailId(null);
    setIsFormOpen(true);
  };

  const handleSave = async (payload: any) => {
    if (editData) {
      await depositsApi.update(editData.id, payload);
    } else {
      await depositsApi.create(payload);
    }
    setIsFormOpen(false);
    setEditData(null);
    refreshAll();
  };

  const handleDeleteFromForm = async () => {
    if (!editData) return;
    if (!confirm('Hapus deposito ini? Saldo dompet sumber akan dipulihkan.')) return;
    try {
      await depositsApi.delete(editData.id);
      setIsFormOpen(false);
      setEditData(null);
      refreshAll();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleDeleteFromDetail = async (dep: any) => {
    if (!confirm('Hapus deposito ini? Saldo dompet sumber akan dipulihkan.')) return;
    try {
      await depositsApi.delete(dep.id);
      setDetailId(null);
      refreshAll();
    } catch (err: any) {
      alert(err.message);
    }
  };

  return (
    <section className="mt-2 pt-5 border-t border-outline-variant/50">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          {bankLogo ? (
            <div className="w-9 h-9 rounded-xl border border-outline-variant/40 overflow-hidden bg-white flex items-center justify-center p-1 shrink-0">
              <img src={bankLogo} alt={bankName} className="w-full h-full object-contain" />
            </div>
          ) : (
            <div className="w-9 h-9 rounded-xl bg-primary-fixed text-on-primary-fixed flex items-center justify-center">
              <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>savings</span>
            </div>
          )}
          <div>
            <h3 className="font-display-md text-base font-bold text-on-surface">Deposito di {bankName}</h3>
            <p className="font-body-sm text-xs text-on-surface-variant">Penempatan dana di produk deposito bank ini. Terintegrasi dengan dompet dan total aset.</p>
          </div>
        </div>
        {enabled && (
          <button
            type="button"
            onClick={handleOpenAdd}
            className="bg-secondary text-on-secondary hover:bg-on-secondary-fixed-variant transition-colors rounded-lg px-4 py-2.5 font-label-caps text-label-caps flex items-center justify-center gap-2 shrink-0 shadow-sm"
          >
            <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>add</span>
            Tambah Deposito
          </button>
        )}
      </div>

      {!enabled && (
        <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mb-4">
          Deposito di bank ini sedang nonaktif. Data deposito aktif tetap dapat dilihat dan dicairkan. Aktifkan toggle Deposito di atas untuk menambah deposito baru.
        </p>
      )}

      {/* Ringkasan */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-4 shadow-sm">
          <p className="font-label-caps text-[10px] text-on-surface-variant uppercase">Total Pokok Aktif</p>
          <p className="font-display-md text-base font-bold text-on-surface mt-1">{formatRp(summary.activePrincipal)}</p>
          <p className="text-[11px] text-on-surface-variant mt-1">Bagian dari total aset</p>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-4 shadow-sm">
          <p className="font-label-caps text-[10px] text-on-surface-variant uppercase">Estimasi Bunga Bersih</p>
          <p className="font-display-md text-base font-bold text-secondary mt-1">{formatRp(summary.estimatedNetTotal)}</p>
          <p className="text-[11px] text-on-surface-variant mt-1">Estimasi pajak {formatRp(summary.estimatedTaxTotal)}</p>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-4 shadow-sm">
          <p className="font-label-caps text-[10px] text-on-surface-variant uppercase">Deposito Aktif</p>
          <p className="font-display-md text-base font-bold text-on-surface mt-1">{summary.activeCount}</p>
          <p className="text-[11px] text-on-surface-variant mt-1">{summary.dueSoonCount} segera/jatuh tempo</p>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-4 shadow-sm">
          <p className="font-label-caps text-[10px] text-on-surface-variant uppercase">Terdekat Jatuh Tempo</p>
          {summary.nearest ? (
            <>
              <p className="font-display-md text-sm font-bold text-on-surface mt-1 truncate">{summary.nearest.name}</p>
              <p className="text-[11px] text-on-surface-variant mt-1">{summary.nearest.maturity_date} · {summary.nearest.days_left} hari lagi</p>
            </>
          ) : (
            <p className="font-display-md text-base font-bold text-on-surface-variant mt-1">-</p>
          )}
        </div>
      </div>

      {/* Daftar Deposito Aktif */}
      {openDeposits.length === 0 ? (
        enabled ? (
          <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-6 text-center">
            <span className="material-symbols-outlined text-on-surface-variant mb-1" style={{ fontSize: '32px' }}>savings</span>
            <p className="font-body-md text-on-surface font-medium text-sm">Belum ada deposito di bank ini</p>
            <p className="font-body-sm text-on-surface-variant mt-1 text-xs">Klik Tambah Deposito untuk mencatat penempatan dana, estimasi bunga, dan pajak.</p>
          </div>
        ) : null
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {openDeposits.map((dep: any) => (
            <div
              key={dep.id}
              onClick={() => setDetailId(dep.id)}
              className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-4 shadow-sm hover:shadow-[0px_8px_24px_rgba(15,23,42,0.06)] hover:border-outline transition-all cursor-pointer flex flex-col gap-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  {bankLogo ? (
                    <div className="w-9 h-9 rounded-xl border border-outline-variant/40 overflow-hidden bg-white flex items-center justify-center p-1 shrink-0">
                      <img src={bankLogo} alt={dep.bank_name} className="w-full h-full object-contain" />
                    </div>
                  ) : (
                    <div className="w-9 h-9 rounded-xl bg-surface-container flex items-center justify-center text-on-surface-variant shrink-0">
                      <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>savings</span>
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-on-surface truncate">{dep.name}</p>
                    <p className="text-[12px] text-on-surface-variant truncate">{dep.bank_name}</p>
                  </div>
                </div>
                <span className={`px-2 py-0.5 rounded-md font-label-caps text-[10px] shrink-0 ${STATUS_STYLE[dep.display_status] || 'bg-surface-variant text-on-surface-variant'}`}>
                  {dep.status_label}
                </span>
              </div>
              <div>
                <p className="text-[11px] text-on-surface-variant">Nominal Pokok</p>
                <p className="font-bold text-on-surface text-lg">{formatRpShort(Number(dep.principal || 0))}</p>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[12px]">
                <div>
                  <p className="text-[11px] text-on-surface-variant">Suku Bunga</p>
                  <p className="font-semibold text-on-surface">{dep.annual_rate}% / thn</p>
                </div>
                <div>
                  <p className="text-[11px] text-on-surface-variant">Bunga Bersih (est.)</p>
                  <p className="font-semibold text-secondary">{formatRpShort(Number(dep.effective_net_interest ?? dep.net_interest ?? 0))}</p>
                </div>
                <div>
                  <p className="text-[11px] text-on-surface-variant">Jatuh Tempo</p>
                  <p className="font-semibold text-on-surface">{dep.maturity_date}</p>
                </div>
                <div>
                  <p className="text-[11px] text-on-surface-variant">Sisa Waktu</p>
                  <p className="font-semibold text-on-surface">{dep.days_left} hari</p>
                </div>
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-outline-variant/40">
                <span className="text-[11px] text-on-surface-variant">Pajak {dep.tax_exempt ? 'dikecualikan' : `${dep.tax_rate_applied}%`}</span>
                <span className="text-[11px] text-secondary font-medium flex items-center gap-0.5">
                  Detail
                  <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>chevron_right</span>
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Riwayat Deposito Selesai */}
      {closedDeposits.length > 0 && (
        <div className="mt-5">
          <h4 className="font-label-caps text-label-caps text-on-surface-variant uppercase mb-2">Riwayat Deposito Selesai</h4>
          <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl overflow-hidden">
            {closedDeposits.map((dep: any) => (
              <button
                key={dep.id}
                type="button"
                onClick={() => setDetailId(dep.id)}
                className="w-full flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-left hover:bg-surface-container-low/60 transition-colors border-b last:border-b-0 border-outline-variant/40"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-on-surface truncate">{dep.name} <span className="text-on-surface-variant font-normal">· {dep.bank_name}</span></p>
                  <p className="text-[11px] text-on-surface-variant">{dep.start_date} → {dep.maturity_date} · {dep.redeemed_at || '-'}</p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right">
                    <p className="text-[11px] text-on-surface-variant">Pokok</p>
                    <p className="text-sm font-semibold text-on-surface">{formatRp(Number(dep.principal || 0))}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-on-surface-variant">Bunga Bersih</p>
                    <p className="text-sm font-semibold text-secondary">{formatRp(Number(dep.redeemed_net_interest ?? dep.effective_net_interest ?? 0))}</p>
                  </div>
                  <span className={`px-2 py-0.5 rounded-md font-label-caps text-[10px] ${STATUS_STYLE[dep.display_status] || 'bg-surface-variant text-on-surface-variant'}`}>
                    {dep.status_label}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      <DepositFormModal
        isOpen={isFormOpen}
        onClose={() => { setIsFormOpen(false); setEditData(null); }}
        editData={editData}
        wallets={wallets}
        taxRules={taxRules}
        deposits={allDeposits}
        bankId={bankId}
        defaultBankName={bankName}
        onSave={handleSave}
        onDelete={editData ? handleDeleteFromForm : undefined}
      />

      <DepositDetailModal
        isOpen={!!detailId}
        onClose={() => setDetailId(null)}
        depositId={detailId}
        bankLogo={bankLogo}
        canManage={enabled}
        onChanged={refreshAll}
        onEdit={handleOpenEdit}
        onDelete={handleDeleteFromDetail}
      />
    </section>
  );
};

export default DepositManager;
