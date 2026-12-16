import { useState, useEffect, useMemo } from 'react';
import ModalOverlay from './ModalOverlay';
import { formatNumberString, parseNumberString, formatRp } from '../../hooks/useApi';
import { transactionsApi } from '../../services/api';
import type { Wallet } from '../../types';

interface TransferModalProps {
  isOpen: boolean;
  onClose: () => void;
  wallets: Wallet[];
  defaultFromWalletId?: string | null;
  onSuccess?: () => void;
}

const formatWalletLabel = (w: Wallet) =>
  w.bank_name && w.bank_name.toLowerCase() !== w.name.toLowerCase()
    ? `${w.bank_name} - ${w.name}`
    : w.name;

const TransferModal = ({
  isOpen,
  onClose,
  wallets,
  defaultFromWalletId,
  onSuccess,
}: TransferModalProps) => {
  const [fromWalletId, setFromWalletId] = useState('');
  const [toWalletId, setToWalletId] = useState('');
  const [amount, setAmount] = useState('');
  const [fee, setFee] = useState('');
  const [note, setNote] = useState('');
  const [isConfirming, setIsConfirming] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      const initialFrom = defaultFromWalletId || wallets[0]?.id || '';
      const initialTo = wallets.find(w => w.id !== initialFrom)?.id || '';
      setFromWalletId(initialFrom);
      setToWalletId(initialTo);
      setAmount('');
      setFee('');
      setNote('');
      setIsConfirming(false);
      setErrorMsg(null);
    }
  }, [isOpen, defaultFromWalletId, wallets]);

  const fromWallet = useMemo(() => wallets.find(w => w.id === fromWalletId), [wallets, fromWalletId]);
  const toWallet = useMemo(() => wallets.find(w => w.id === toWalletId), [wallets, toWalletId]);

  const parsedAmount = parseNumberString(amount) || 0;
  const parsedFee = parseNumberString(fee) || 0;
  const totalDeduction = parsedAmount + parsedFee;

  const validationError = useMemo(() => {
    if (!fromWallet || !toWallet) return 'Pilih dompet sumber dan tujuan.';
    if (fromWallet.id === toWallet.id) return 'Dompet sumber dan tujuan harus berbeda.';
    if (parsedAmount <= 0) return 'Jumlah transfer harus lebih besar dari Rp0.';
    if (fromWallet.balance < totalDeduction) {
      return `Saldo ${formatWalletLabel(fromWallet)} tidak mencukupi (tersedia ${formatRp(fromWallet.balance)}).`;
    }
    return null;
  }, [fromWallet, toWallet, parsedAmount, totalDeduction]);

  const handleProceed = () => {
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }
    setErrorMsg(null);
    setIsConfirming(true);
  };

  const handleConfirmTransfer = async () => {
    if (validationError || !fromWallet || !toWallet) return;
    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const today = new Date().toISOString().split('T')[0];
      await transactionsApi.create({
        date: today,
        type: 'transfer',
        amount: parsedAmount,
        wallet_id: fromWallet.id,
        to_wallet_id: toWallet.id,
        note: note.trim() || null,
        fee: parsedFee > 0 ? parsedFee : undefined,
      } as any);
      onSuccess?.();
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal memproses transfer.');
      setIsConfirming(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ModalOverlay
      isOpen={isOpen}
      onClose={onClose}
      title={isConfirming ? 'Konfirmasi Transfer' : 'Transfer Antar-Dompet'}
      width="max-w-md"
    >
      {wallets.length < 2 ? (
        <div className="py-6 text-center">
          <span className="material-symbols-outlined text-on-surface-variant mb-2" style={{ fontSize: '36px' }}>swap_horiz</span>
          <p className="font-body-md text-on-surface font-medium">Minimal 2 dompet diperlukan</p>
          <p className="font-body-sm text-on-surface-variant mt-1">Tambahkan dompet lain terlebih dahulu untuk melakukan transfer.</p>
        </div>
      ) : isConfirming && fromWallet && toWallet ? (
        <div className="flex flex-col gap-5">
          <div className="bg-surface-container-low border border-outline-variant/60 rounded-xl p-4 flex flex-col gap-3">
            <div className="flex justify-between items-center text-sm">
              <span className="text-on-surface-variant">Dari</span>
              <span className="font-semibold text-on-surface">{formatWalletLabel(fromWallet)}</span>
            </div>
            <div className="flex justify-between items-center text-sm">
              <span className="text-on-surface-variant">Ke</span>
              <span className="font-semibold text-on-surface">{formatWalletLabel(toWallet)}</span>
            </div>
            <div className="border-t border-outline-variant/40 my-1" />
            <div className="flex justify-between items-center text-sm">
              <span className="text-on-surface-variant">Jumlah Transfer</span>
              <span className="font-bold text-on-surface">{formatRp(parsedAmount)}</span>
            </div>
            {parsedFee > 0 && (
              <div className="flex justify-between items-center text-sm">
                <span className="text-on-surface-variant">Biaya Admin (Pengeluaran)</span>
                <span className="font-semibold text-error">{formatRp(parsedFee)}</span>
              </div>
            )}
            {note.trim() && (
              <div className="flex justify-between items-center text-sm">
                <span className="text-on-surface-variant">Catatan</span>
                <span className="text-on-surface">{note.trim()}</span>
              </div>
            )}
          </div>

          <div className="bg-surface-container-lowest border border-outline-variant/60 rounded-xl p-4 flex flex-col gap-2.5 text-xs">
            <p className="font-label-caps text-label-caps text-on-surface-variant uppercase">Proyeksi Saldo Setelah Transfer</p>
            <div className="flex justify-between items-center">
              <span className="text-on-surface-variant">{formatWalletLabel(fromWallet)}</span>
              <span className="text-on-surface">
                {formatRp(fromWallet.balance)} → <strong className="text-error">{formatRp(fromWallet.balance - totalDeduction)}</strong>
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-on-surface-variant">{formatWalletLabel(toWallet)}</span>
              <span className="text-on-surface">
                {formatRp(toWallet.balance)} → <strong className="text-secondary">{formatRp(toWallet.balance + parsedAmount)}</strong>
              </span>
            </div>
          </div>

          {errorMsg && (
            <p className="text-xs text-error bg-error-container/20 border border-error/30 rounded-lg px-3 py-2">{errorMsg}</p>
          )}

          <div className="flex gap-3 pt-1">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setIsConfirming(false)}
              className="flex-1 py-2.5 px-4 rounded-lg border border-outline-variant font-label-caps text-label-caps text-on-surface hover:bg-surface-container-low transition-colors"
            >
              Kembali
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleConfirmTransfer}
              className="flex-1 py-2.5 px-4 rounded-lg bg-secondary text-on-secondary hover:bg-on-secondary-fixed-variant font-label-caps text-label-caps transition-colors disabled:opacity-60"
            >
              {isSubmitting ? 'Memproses...' : 'Konfirmasi Transfer'}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {/* Source Wallet */}
          <div>
            <label className="block font-body-sm text-body-sm text-on-surface-variant mb-1.5">Dari Dompet</label>
            <select
              value={fromWalletId}
              onChange={(e) => {
                const nextFrom = e.target.value;
                setFromWalletId(nextFrom);
                if (nextFrom === toWalletId) {
                  const alt = wallets.find(w => w.id !== nextFrom);
                  if (alt) setToWalletId(alt.id);
                }
              }}
              className="w-full bg-surface-container-lowest border border-outline-variant/50 rounded-lg py-2.5 px-4 focus:outline-none focus:ring-2 focus:ring-secondary/50 text-on-surface text-body-md"
            >
              {wallets.map(w => (
                <option key={w.id} value={w.id}>
                  {formatWalletLabel(w)} ({formatRp(w.balance)})
                </option>
              ))}
            </select>
          </div>

          {/* Destination Wallet */}
          <div>
            <label className="block font-body-sm text-body-sm text-on-surface-variant mb-1.5">Ke Dompet</label>
            <select
              value={toWalletId}
              onChange={(e) => setToWalletId(e.target.value)}
              className="w-full bg-surface-container-lowest border border-outline-variant/50 rounded-lg py-2.5 px-4 focus:outline-none focus:ring-2 focus:ring-secondary/50 text-on-surface text-body-md"
            >
              {wallets
                .filter(w => w.id !== fromWalletId)
                .map(w => (
                  <option key={w.id} value={w.id}>
                    {formatWalletLabel(w)} ({formatRp(w.balance)})
                  </option>
                ))}
            </select>
          </div>

          {/* Amount */}
          <div>
            <label className="block font-body-sm text-body-sm text-on-surface-variant mb-1.5">Jumlah Transfer (Rp)</label>
            <input
              type="text"
              inputMode="numeric"
              placeholder="0"
              value={amount ? formatNumberString(amount) : ''}
              onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))}
              className="w-full bg-surface-container-lowest border border-outline-variant/50 rounded-lg py-2.5 px-4 focus:outline-none focus:ring-2 focus:ring-secondary/50 text-on-surface text-body-md font-semibold"
            />
          </div>

          {/* Admin Fee */}
          <div>
            <label className="block font-body-sm text-body-sm text-on-surface-variant mb-1.5">Biaya Admin (Opsional)</label>
            <input
              type="text"
              inputMode="numeric"
              placeholder="0"
              value={fee ? formatNumberString(fee) : ''}
              onChange={(e) => setFee(e.target.value.replace(/\D/g, ''))}
              className="w-full bg-surface-container-lowest border border-outline-variant/50 rounded-lg py-2.5 px-4 focus:outline-none focus:ring-2 focus:ring-secondary/50 text-on-surface text-body-md"
            />
          </div>

          {/* Note */}
          <div>
            <label className="block font-body-sm text-body-sm text-on-surface-variant mb-1.5">Catatan (Opsional)</label>
            <input
              type="text"
              placeholder="Contoh: Pindah dana ke tabungan"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full bg-surface-container-lowest border border-outline-variant/50 rounded-lg py-2.5 px-4 focus:outline-none focus:ring-2 focus:ring-secondary/50 text-on-surface text-body-md"
            />
          </div>

          {errorMsg && (
            <p className="text-xs text-error bg-error-container/20 border border-error/30 rounded-lg px-3 py-2">{errorMsg}</p>
          )}

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 px-4 rounded-lg border border-outline-variant font-label-caps text-label-caps text-on-surface hover:bg-surface-container-low transition-colors"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleProceed}
              className="flex-1 py-2.5 px-4 rounded-lg bg-secondary text-on-secondary hover:bg-on-secondary-fixed-variant font-label-caps text-label-caps transition-colors"
            >
              Lanjutkan
            </button>
          </div>
        </div>
      )}
    </ModalOverlay>
  );
};

export default TransferModal;
