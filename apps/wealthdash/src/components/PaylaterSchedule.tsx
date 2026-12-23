import { useState } from 'react';
import { useApi, formatRp, formatNumberString, parseNumberString } from '../hooks/useApi';
import { paylaterApi, obligationsApi, walletsApi } from '../services/api';
import ModalOverlay from './modals/ModalOverlay';

interface PaylaterScheduleProps {
  onDataChanged?: () => void;
  onOpenObligations?: () => void;
}

const statusBadge = (status: string, dueDate?: string | null) => {
  const today = new Date().toISOString().split('T')[0];
  if (status === 'paid') return <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-primary-fixed text-on-primary-fixed">Lunas</span>;
  if (dueDate && dueDate < today) return <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-error-container text-on-error-container">Terlambat</span>;
  if (dueDate && dueDate === today) return <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-tertiary-fixed text-on-tertiary-fixed">Jatuh Tempo</span>;
  if (status === 'partial') return <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-secondary-fixed text-on-secondary-fixed">Dibayar Sebagian</span>;
  return <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-surface-variant text-on-surface-variant">Belum Dibayar</span>;
};

const inputClass = 'w-full bg-surface-container-lowest border border-outline-variant/50 rounded-lg py-2.5 px-3 text-sm';

const PaylaterSchedule = ({ onDataChanged, onOpenObligations }: PaylaterScheduleProps) => {
  const { data: accountsData, refetch: refetchAccounts } = useApi(() => paylaterApi.accounts(), []);
  const { data: installmentsData, refetch: refetchInstallments } = useApi(() => paylaterApi.installments(), []);
  const { data: walletsData } = useApi(() => walletsApi.list(), []);
  const accounts = accountsData || [];
  const installments = installmentsData || [];
  const wallets = walletsData?.wallets || [];

  const [payTarget, setPayTarget] = useState<any>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payWallet, setPayWallet] = useState('');

  const refetchAll = () => {
    refetchAccounts();
    refetchInstallments();
    onDataChanged?.();
  };

  const handlePay = async () => {
    if (!payTarget) return;
    const amt = parseNumberString(payAmount);
    if (!amt || amt <= 0) {
      alert('Nominal tidak valid');
      return;
    }
    try {
      await obligationsApi.pay(payTarget.id, { amount: amt, wallet_id: payWallet || null });
      setPayTarget(null);
      refetchAll();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const today = new Date().toISOString().split('T')[0];
  const upcoming = installments.filter((i: any) => i.status !== 'paid');
  const totalUnpaid = accounts.reduce((s: number, a: any) => s + (a.unpaid_total || 0), 0);
  const dueThisMonth = accounts.reduce((s: number, a: any) => s + (a.due_this_month || 0), 0);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-3">
          <div className="bg-surface-container-lowest border border-outline-variant rounded-xl px-4 py-3">
            <span className="block font-label-caps text-[10px] text-on-surface-variant uppercase">Total Cicilan Tersisa</span>
            <strong className="text-error">{formatRp(totalUnpaid)}</strong>
          </div>
          <div className="bg-surface-container-lowest border border-outline-variant rounded-xl px-4 py-3">
            <span className="block font-label-caps text-[10px] text-on-surface-variant uppercase">Jatuh Tempo Bulan Ini</span>
            <strong className="text-on-surface">{formatRp(dueThisMonth)}</strong>
          </div>
        </div>
        {onOpenObligations && (
          <button onClick={onOpenObligations} className="px-4 py-2.5 rounded-lg border border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low font-label-caps text-label-caps text-on-surface flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[18px]">add</span>
            Kelola PayLater di Transaksi
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {accounts.map((acc: any) => (
          <div key={acc.id} className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5 shadow-sm">
            <span className="font-label-caps text-[11px] text-secondary uppercase">{acc.provider}</span>
            <h4 className="font-title-md text-base font-bold text-on-surface">{acc.account_name}</h4>
            <p className="font-display-md text-xl font-bold text-error mt-2">{formatRp(acc.unpaid_total || 0)}</p>
            <p className="text-xs text-on-surface-variant mt-1">
              Tempo tgl {acc.due_day} • Bulan ini {formatRp(acc.due_this_month || 0)}
              {(acc.overdue_total || 0) > 0 ? ` • Terlambat ${formatRp(acc.overdue_total)}` : ''}
            </p>
          </div>
        ))}
        {accounts.length === 0 && (
          <p className="text-sm text-on-surface-variant md:col-span-3">
            Belum ada akun PayLater. Tambahkan akun dan catat pembelian melalui halaman Transaksi → Utang, Piutang & Tagihan.
          </p>
        )}
      </div>

      <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-6 shadow-sm">
        <h3 className="font-title-md text-base font-semibold text-on-surface mb-4">Tagihan Cicilan Rutin</h3>
        {upcoming.length === 0 ? (
          <p className="text-sm text-on-surface-variant">Tidak ada tagihan cicilan yang belum dibayar.</p>
        ) : (
          <div className="divide-y divide-outline-variant/40">
            {upcoming.map((inst: any) => (
              <div key={inst.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-on-surface">
                    {inst.purchase_title} (Cicilan {inst.installment_no}/{inst.tenor})
                  </p>
                  <p className="text-xs text-on-surface-variant">
                    {inst.provider} • Jatuh tempo: {inst.due_date}{inst.due_date < today ? ' • Terlambat' : ''}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <p className="text-sm font-semibold text-on-surface">{formatRp(inst.total_due - inst.paid_amount)}</p>
                    {statusBadge(inst.status, inst.due_date)}
                  </div>
                  {inst.obligation_id && (
                    <button
                      onClick={() => {
                        setPayTarget({ id: inst.obligation_id });
                        setPayAmount(String(inst.total_due - inst.paid_amount));
                        setPayWallet(wallets[0]?.id || '');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-secondary text-on-secondary font-label-caps text-[11px]"
                    >
                      Bayar
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <ModalOverlay isOpen={!!payTarget} onClose={() => setPayTarget(null)} title="Bayar Cicilan" width="max-w-md">
        <div className="flex flex-col gap-3">
          <input type="text" inputMode="numeric" placeholder="Nominal" value={payAmount ? formatNumberString(payAmount) : ''} onChange={e => setPayAmount(e.target.value.replace(/\D/g, ''))} className={inputClass} />
          <select value={payWallet} onChange={e => setPayWallet(e.target.value)} className={inputClass}>
            <option value="">Tanpa dompet</option>
            {wallets.map(w => <option key={w.id} value={w.id}>{w.name} ({formatRp(w.balance)})</option>)}
          </select>
          <p className="text-[11px] text-on-surface-variant">
            Pembayaran cicilan mengurangi saldo dompet dan kewajiban tanpa mencatat pengeluaran baru.
          </p>
          <button onClick={handlePay} className="w-full py-2.5 rounded-lg bg-secondary text-on-secondary font-label-caps text-label-caps">Konfirmasi</button>
        </div>
      </ModalOverlay>
    </div>
  );
};

export default PaylaterSchedule;
