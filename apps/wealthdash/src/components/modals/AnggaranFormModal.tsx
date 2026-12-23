import { useState, useEffect } from 'react';
import ModalOverlay from './ModalOverlay';
import { useApi, formatNumberString, parseNumberString } from '../../hooks/useApi';
import { categoriesApi } from '../../services/api';

interface AnggaranFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: 'bill' | 'wishlist';
  initialData?: any;
  wallets?: any[];
  onSave?: (data: any) => void;
}

const inputClass = 'w-full bg-surface-container-lowest border border-outline-variant/50 rounded-lg py-2.5 px-4 focus:outline-none focus:ring-2 focus:ring-secondary/50 text-on-surface text-body-md';

const AnggaranFormModal = ({ isOpen, onClose, mode, initialData, wallets = [], onSave }: AnggaranFormModalProps) => {
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('');
  const [billType, setBillType] = useState('wajib');
  const [dueDate, setDueDate] = useState('');
  const [walletId, setWalletId] = useState('');
  const [note, setNote] = useState('');
  const { data: categoriesData } = useApi(
    () => (isOpen ? categoriesApi.list() : Promise.resolve(null)),
    [isOpen]
  );
  const expenseCategories = categoriesData?.expense || [];

  useEffect(() => {
    if (isOpen) {
      setName(initialData?.name || '');
      setAmount(initialData ? formatNumberString(initialData.estimate) : '');
      setCategory(initialData?.category || '');
      setBillType(initialData?.type === 'langganan' ? 'langganan' : 'wajib');
      setDueDate(initialData?.due_date || '');
      setWalletId(initialData?.wallet_id || '');
      setNote(initialData?.note || '');
    }
  }, [isOpen, initialData]);

  const isWishlist = mode === 'wishlist';
  const isEdit = !!initialData;

  return (
    <ModalOverlay
      isOpen={isOpen}
      onClose={onClose}
      title={isEdit ? (isWishlist ? 'Edit Wishlist' : 'Edit Tagihan') : (isWishlist ? 'Tambah Wishlist Baru' : 'Tambah Tagihan Baru')}
      width="max-w-md"
    >
      <div className="flex flex-col gap-5">
        <div>
          <label className="block font-body-sm text-body-sm text-on-surface-variant mb-1.5">
            Nama {isWishlist ? 'Barang' : 'Tagihan'}
          </label>
          <input
            type="text"
            placeholder={isWishlist ? "Contoh: Sepatu Baru, Meja Kerja" : "Contoh: Uang Kos, Internet, Netflix"}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={inputClass}
          />
        </div>

        <div>
          <label className="block font-body-sm text-body-sm text-on-surface-variant mb-1.5">
            Perkiraan Harga / Biaya
          </label>
          <div className="relative">
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-on-surface-variant font-bold">Rp</span>
            <input
              type="text"
              placeholder="0"
              value={amount}
              onChange={(e) => setAmount(formatNumberString(e.target.value))}
              className={`${inputClass} pl-12`}
            />
          </div>
        </div>

        <div>
          <label className="block font-body-sm text-body-sm text-on-surface-variant mb-1.5">Kategori</label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className={inputClass}
          >
            <option value="">Tanpa kategori</option>
            {category && !expenseCategories.some((c: any) => c.name === category) && (
              <option value={category}>{category}</option>
            )}
            {expenseCategories.map((c: any) => (
              <option key={c.id} value={c.name}>{c.name}</option>
            ))}
          </select>
        </div>

        {!isWishlist && (
          <>
            <div>
              <label className="block font-body-sm text-body-sm text-on-surface-variant mb-1.5">Tipe Pengeluaran</label>
              <div className="flex bg-surface-container-low rounded-lg p-1 border border-outline-variant/30">
                <button
                  type="button"
                  onClick={() => setBillType('wajib')}
                  className={`flex-1 py-2 rounded-md font-label-caps text-[12px] font-semibold transition-colors ${billType === 'wajib' ? 'bg-secondary text-on-secondary shadow-sm' : 'text-on-surface-variant hover:bg-surface-container'}`}
                >
                  Wajib Pokok
                </button>
                <button
                  type="button"
                  onClick={() => setBillType('langganan')}
                  className={`flex-1 py-2 rounded-md font-label-caps text-[12px] font-semibold transition-colors ${billType === 'langganan' ? 'bg-secondary text-on-secondary shadow-sm' : 'text-on-surface-variant hover:bg-surface-container'}`}
                >
                  Langganan
                </button>
              </div>
            </div>
            <div>
              <label className="block font-body-sm text-body-sm text-on-surface-variant mb-1.5">Tanggal Jatuh Tempo (opsional)</label>
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className="block font-body-sm text-body-sm text-on-surface-variant mb-1.5">Dompet Pembayaran (opsional)</label>
              <select value={walletId} onChange={(e) => setWalletId(e.target.value)} className={inputClass}>
                <option value="">Gunakan dompet default</option>
                {wallets.map((w: any) => (
                  <option key={w.id} value={w.id}>{w.name}</option>
                ))}
              </select>
            </div>
          </>
        )}

        <div>
          <label className="block font-body-sm text-body-sm text-on-surface-variant mb-1.5">Catatan (opsional)</label>
          <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Catatan tambahan" className={inputClass} />
        </div>

        <div className="mt-2">
          <button
            onClick={() => {
              if (!name || !amount) return;
              onSave?.({
                name: name.trim(),
                estimate: parseNumberString(amount),
                category: category || null,
                type: isWishlist ? 'wishlist' : billType,
                due_date: dueDate || null,
                wallet_id: walletId || null,
                note: note || null,
              });
            }}
            disabled={!name || !amount}
            className="w-full py-3.5 rounded-lg font-label-caps text-[14px] flex items-center justify-center gap-2 bg-secondary text-on-secondary hover:bg-secondary/90 transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <span className="material-symbols-outlined text-[18px]">save</span>
            Simpan
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default AnggaranFormModal;
