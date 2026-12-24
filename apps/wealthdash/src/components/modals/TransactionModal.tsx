import { useState, useEffect } from 'react';
import ModalOverlay from './ModalOverlay';
import { useApi, formatRp, formatNumberString, parseNumberString } from '../../hooks/useApi';
import { walletsApi, categoriesApi, transactionsApi, obligationsApi, paylaterApi, splitBillsApi, peopleApi } from '../../services/api';
import type { FeatureFlags } from '../../types';

interface TransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultTab?: 'income' | 'expense' | 'transfer';
  editMode?: boolean;
  initialData?: any;
  features?: FeatureFlags;
  lockedWalletId?: string;
  onSaved?: () => void;
}

type OtherActivity = '' | 'debt' | 'receivable' | 'split_bill' | 'paylater';

const inputClass = 'w-full bg-surface-container-lowest border border-outline-variant/50 rounded-lg py-2.5 px-4 focus:outline-none focus:ring-2 focus:ring-secondary/50 text-on-surface text-body-md';
const labelClass = 'block font-body-sm text-body-sm text-on-surface-variant mb-1.5';

const TransactionModal = ({ isOpen, onClose, defaultTab = 'expense', editMode = false, initialData, features, lockedWalletId, onSaved }: TransactionModalProps) => {
  const [activeTab, setActiveTab] = useState<'income' | 'expense' | 'transfer'>(defaultTab);
  const [otherActivity, setOtherActivity] = useState<OtherActivity>('');
  const [saving, setSaving] = useState(false);

  // Basic form state
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [walletId, setWalletId] = useState('');
  const [toWalletId, setToWalletId] = useState('');
  const [note, setNote] = useState('');

  // Obligation state (debt / receivable)
  const [obCounterparty, setObCounterparty] = useState('');
  const [obTitle, setObTitle] = useState('');
  const [obDueDate, setObDueDate] = useState('');
  const [obDescription, setObDescription] = useState('');

  // Split bill state
  const [sbTitle, setSbTitle] = useState('');
  const [sbCategory, setSbCategory] = useState('');
  const [sbMethod, setSbMethod] = useState<'equal' | 'custom'>('equal');
  const [sbPayer, setSbPayer] = useState('self');
  const [sbParticipants, setSbParticipants] = useState<{ name: string; share: string }[]>([
    { name: '', share: '' },
  ]);
  const [sbCharges, setSbCharges] = useState<{ name: string; amount: string }[]>([]);

  // PayLater state
  const [plAccountId, setPlAccountId] = useState('');
  const [plTitle, setPlTitle] = useState('');
  const [plPrincipal, setPlPrincipal] = useState('');
  const [plInterest, setPlInterest] = useState('');
  const [plTenor, setPlTenor] = useState('3');

  // Fetch wallets and categories from API
  const { data: walletsData } = useApi(() => walletsApi.list(), [isOpen]);
  const { data: categoriesData } = useApi(() => categoriesApi.list(), [isOpen]);
  const { data: peopleData } = useApi(
    () => (isOpen ? peopleApi.list() : Promise.resolve([])),
    [isOpen]
  );
  const { data: paylaterAccountsData } = useApi(
    () => (isOpen && features?.paylater && otherActivity === 'paylater' ? paylaterApi.accounts() : Promise.resolve([])),
    [isOpen, otherActivity]
  );

  const wallets = walletsData?.wallets || [];
  const expenseCategories = categoriesData?.expense || [];
  const incomeCategories = categoriesData?.income || [];
  const people = peopleData || [];
  const paylaterAccounts = paylaterAccountsData || [];

  // Effect to populate data when editing
  useEffect(() => {
    if (editMode && initialData && isOpen) {
      setOtherActivity('');
      setActiveTab(initialData.type || 'expense');
      setDate(initialData.date || new Date().toISOString().split('T')[0]);
      setAmount(formatNumberString(initialData.amount));
      setCategoryId(initialData.category_id || '');
      setWalletId(initialData.wallet_id || '');
      setToWalletId(initialData.to_wallet_id || '');
      setNote(initialData.note || '');
    } else if (isOpen) {
      setOtherActivity('');
      setActiveTab(defaultTab);
      setDate(new Date().toISOString().split('T')[0]);
      setAmount('');
      setCategoryId('');
      setWalletId(lockedWalletId || '');
      setToWalletId('');
      setNote('');
      setObCounterparty('');
      setObTitle('');
      setObDueDate('');
      setObDescription('');
      setSbTitle('');
      setSbCategory('');
      setSbMethod('equal');
      setSbPayer('self');
      setSbParticipants([{ name: '', share: '' }]);
      setSbCharges([]);
      setPlAccountId('');
      setPlTitle('');
      setPlPrincipal('');
      setPlInterest('');
      setPlTenor('3');
    }
  }, [editMode, initialData, isOpen, defaultTab, lockedWalletId]);

  useEffect(() => {
    if (otherActivity === 'paylater' && !plAccountId && paylaterAccounts.length > 0) {
      setPlAccountId(paylaterAccounts[0].id);
    }
  }, [otherActivity, paylaterAccounts, plAccountId]);

  const handleClose = () => {
    setAmount('');
    setCategoryId('');
    setWalletId('');
    setToWalletId('');
    setNote('');
    setOtherActivity('');
    onClose();
  };

  const handleSave = async () => {
    if (!amount || !walletId) {
      alert('Nominal dan Dompet harus diisi');
      return;
    }
    if (activeTab !== 'transfer' && !categoryId) {
      alert('Kategori harus dipilih');
      return;
    }
    if (activeTab === 'transfer' && !toWalletId) {
      alert('Dompet tujuan harus dipilih');
      return;
    }

    setSaving(true);
    try {
      const data = {
        date,
        type: activeTab,
        amount: parseNumberString(amount),
        category_id: activeTab !== 'transfer' ? categoryId : null,
        wallet_id: walletId,
        to_wallet_id: activeTab === 'transfer' ? toWalletId : null,
        note: note || undefined,
      };

      if (editMode && initialData?.id) {
        await transactionsApi.update(initialData.id, data);
      } else {
        await transactionsApi.create(data);
      }

      handleClose();
      onSaved?.();
    } catch (err: any) {
      alert(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveOther = async () => {
    setSaving(true);
    try {
      if (otherActivity === 'debt' || otherActivity === 'receivable') {
        if (!obCounterparty.trim() || !obTitle.trim() || !amount) {
          alert('Lengkapi pihak, judul, dan nominal.');
          setSaving(false);
          return;
        }
        await obligationsApi.create({
          direction: otherActivity,
          counterparty: obCounterparty.trim(),
          title: obTitle.trim(),
          description: obDescription.trim() || null,
          total_amount: parseNumberString(amount),
          date,
          due_date: obDueDate || null,
          wallet_id: otherActivity === 'receivable' && walletId ? walletId : null,
          note: note || null,
        });
      } else if (otherActivity === 'split_bill') {
        const subtotal = parseNumberString(amount);
        const cleanCharges = sbCharges
          .map(c => ({ name: c.name.trim() || 'Biaya Lain', amount: parseNumberString(c.amount) }))
          .filter(c => c.amount > 0);
        const total = subtotal + cleanCharges.reduce((s, c) => s + c.amount, 0);
        if (!sbTitle.trim() || !subtotal) {
          alert('Lengkapi nama patungan dan total biaya.');
          setSaving(false);
          return;
        }
        const others = sbParticipants.filter(p => p.name.trim()).map(p => ({
          name: p.name.trim(),
          is_self: false,
          share_amount: sbMethod === 'custom' ? parseNumberString(p.share) : 0,
          paid_amount: 0,
          is_payer: sbPayer === p.name.trim(),
        }));
        const customSelfShare = sbMethod === 'custom'
          ? Math.max(0, total - others.reduce((s, p) => s + p.share_amount, 0))
          : 0;
        await splitBillsApi.create({
          title: sbTitle.trim(),
          category: sbCategory.trim() || null,
          total_amount: subtotal,
          charges: cleanCharges,
          date,
          split_method: sbMethod,
          note: note || null,
          wallet_id: walletId || null,
          participants: [
            { name: 'Saya', is_self: true, share_amount: customSelfShare, paid_amount: 0, is_payer: sbPayer === 'self' },
            ...others,
          ],
        });
      } else if (otherActivity === 'paylater') {
        if (!plAccountId || !plTitle.trim() || !plPrincipal) {
          alert('Lengkapi akun PayLater, nama transaksi, dan nominal pokok.');
          setSaving(false);
          return;
        }
        await paylaterApi.createPurchase({
          account_id: plAccountId,
          title: plTitle.trim(),
          principal_amount: parseNumberString(plPrincipal),
          interest_amount: plInterest ? parseNumberString(plInterest) : 0,
          tenor: parseInt(plTenor, 10) || 1,
          date,
          wallet_id: walletId || null,
          note: note || null,
        });
      }
      handleClose();
      onSaved?.();
    } catch (err: any) {
      alert(err.message);
    } finally {
      setSaving(false);
    }
  };

  const selectedWallet = wallets.find(w => w.id === walletId);

  const otherOptions: { value: OtherActivity; label: string }[] = [
    ...(features?.debts ? [
      { value: 'debt' as OtherActivity, label: 'Utang (pinjam dari orang lain)' },
      { value: 'receivable' as OtherActivity, label: 'Piutang (mengutangkan uang)' },
    ] : []),
    ...(features?.split_bills ? [{ value: 'split_bill' as OtherActivity, label: 'Patungan' }] : []),
    ...(features?.paylater ? [{ value: 'paylater' as OtherActivity, label: 'Penggunaan PayLater' }] : []),
  ];

  const walletLocked = !!lockedWalletId && !editMode;

  const renderWalletSelect = (label: string) => (
    <div>
      <label className={labelClass}>{label}</label>
      {walletLocked ? (
        <div className={`${inputClass} bg-surface-container-low flex items-center justify-between gap-2`}>
          <span className="font-semibold text-on-surface">{selectedWallet?.name || 'Dompet'}</span>
          <span className="text-on-surface-variant">Rp {(selectedWallet?.balance || 0).toLocaleString('id-ID')}</span>
        </div>
      ) : (
        <select value={walletId} onChange={(e) => setWalletId(e.target.value)} className={`${inputClass} appearance-none`}>
          <option value="" disabled>Pilih Dompet</option>
          {wallets.map(w => (
            <option key={w.id} value={w.id}>{w.name} — Rp {w.balance.toLocaleString('id-ID')}</option>
          ))}
        </select>
      )}
      {selectedWallet && (
        <p className="mt-1.5 text-[13px] text-[#b45309] bg-[#fef3c7] p-2 rounded flex items-center gap-1.5">
          <span className="material-symbols-outlined text-[14px]">account_balance_wallet</span>
          Saldo saat ini: Rp {selectedWallet.balance.toLocaleString('id-ID')}
        </p>
      )}
    </div>
  );

  return (
    <ModalOverlay isOpen={isOpen} onClose={handleClose} title={editMode ? "Edit Transaksi" : "Tambah Transaksi"} width="max-w-lg">
      <datalist id="people-list-tx">
        {people.map((p: any) => <option key={p.id} value={p.name} />)}
      </datalist>
      
      {/* Basic type tabs (hidden when recording another activity) */}
      {!otherActivity && (
        <div className="flex bg-surface-container-low p-1 rounded-lg mb-6">
          <button 
            onClick={() => setActiveTab('income')}
            className={`flex-1 py-2 font-label-caps text-[13px] rounded-md transition-all ${activeTab === 'income' ? 'bg-[#dcfce7] text-[#166534] shadow-sm font-bold' : 'text-on-surface-variant hover:text-on-surface'}`}
          >
            Income
          </button>
          <button 
            onClick={() => setActiveTab('expense')}
            className={`flex-1 py-2 font-label-caps text-[13px] rounded-md transition-all ${activeTab === 'expense' ? 'bg-[#fee2e2] text-[#991b1b] shadow-sm font-bold' : 'text-on-surface-variant hover:text-on-surface'}`}
          >
            Expense
          </button>
          <button 
            onClick={() => setActiveTab('transfer')}
            className={`flex-1 py-2 font-label-caps text-[13px] rounded-md transition-all ${activeTab === 'transfer' ? 'bg-[#e0e7ff] text-[#3730a3] shadow-sm font-bold' : 'text-on-surface-variant hover:text-on-surface'}`}
          >
            Transfer
          </button>
        </div>
      )}

      {/* Other activities selector */}
      {!editMode && otherOptions.length > 0 && (
        <div className="mb-5">
          <label className={labelClass}>Aktivitas Keuangan Lain</label>
          <select
            value={otherActivity}
            onChange={(e) => setOtherActivity(e.target.value as OtherActivity)}
            className={`${inputClass} appearance-none`}
          >
            <option value="">— Pemasukan / Pengeluaran / Transfer —</option>
            {otherOptions.map(o => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
      )}

      {!otherActivity && (
        <div className="flex flex-col gap-5">
          {/* Date Field */}
          <div>
            <label className={labelClass}>Tanggal</label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-on-surface-variant material-symbols-outlined text-[18px]">calendar_today</span>
              <input 
                type="date" 
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={`${inputClass} pl-11`}
              />
            </div>
          </div>

          {/* Amount Field */}
          <div>
            <label className={labelClass}>Nominal</label>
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

          {/* Category Field (Only for Income & Expense) */}
          {activeTab !== 'transfer' && (
            <div>
              <label className={labelClass}>Kategori</label>
              <select 
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className={`${inputClass} appearance-none`}
              >
                <option value="" disabled>Pilih Kategori</option>
                {(activeTab === 'expense' ? expenseCategories : incomeCategories).map(cat => (
                  <option key={cat.id} value={cat.id}>{cat.name}</option>
                ))}
              </select>
            </div>
          )}

          {/* Wallet Fields */}
          <div>
            <label className={labelClass}>
              {activeTab === 'income' ? 'Masuk ke Dompet' : activeTab === 'expense' ? 'Bayar dari Dompet' : 'Dari Dompet'}
            </label>
            {walletLocked ? (
              <div className={`${inputClass} bg-surface-container-low flex items-center justify-between gap-2`}>
                <span className="font-semibold text-on-surface">{selectedWallet?.name || 'Dompet'}</span>
                <span className="text-on-surface-variant">Rp {(selectedWallet?.balance || 0).toLocaleString('id-ID')}</span>
              </div>
            ) : (
              <select 
                value={walletId}
                onChange={(e) => setWalletId(e.target.value)}
                className={`${inputClass} appearance-none`}
              >
                <option value="" disabled>Pilih Dompet</option>
                {wallets.map(w => (
                  <option key={w.id} value={w.id}>{w.name} — Rp {w.balance.toLocaleString('id-ID')}</option>
                ))}
              </select>
            )}
            
            {activeTab === 'expense' && selectedWallet && (
              <p className="mt-1.5 text-[13px] text-[#b45309] bg-[#fef3c7] p-2 rounded flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[14px]">account_balance_wallet</span>
                Saldo saat ini: Rp {selectedWallet.balance.toLocaleString('id-ID')}
              </p>
            )}
          </div>

          {/* Transfer To Wallet */}
          {activeTab === 'transfer' && (
            <div>
              <label className={labelClass}>Ke Dompet</label>
              <select 
                value={toWalletId}
                onChange={(e) => setToWalletId(e.target.value)}
                className={`${inputClass} appearance-none`}
              >
                <option value="" disabled>Pilih Dompet Tujuan</option>
                {wallets.filter(w => w.id !== walletId).map(w => (
                  <option key={w.id} value={w.id}>{w.name} — Rp {w.balance.toLocaleString('id-ID')}</option>
                ))}
              </select>
              
              <p className="mt-2 text-[13px] text-on-surface-variant flex items-center gap-1.5 bg-surface-container-low p-2 rounded">
                <span className="material-symbols-outlined text-[14px]">info</span>
                Transfer tidak mengubah Net Worth
              </p>
            </div>
          )}

          {/* Note Field */}
          <div>
            <label className={labelClass}>Keterangan</label>
            <input 
              type="text" 
              placeholder="Opsional"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className={inputClass}
            />
          </div>

          {/* Action Button */}
          <button 
            className={`w-full py-3.5 rounded-lg font-label-caps text-[14px] flex items-center justify-center gap-2 mt-4 transition-opacity hover:opacity-90 shadow-sm disabled:opacity-50
              ${activeTab === 'income' ? 'bg-[#166534] text-white' : 
                activeTab === 'expense' ? 'bg-[#991b1b] text-white' : 
                'bg-[#3730a3] text-white'
              }
            `}
            onClick={handleSave}
            disabled={saving}
          >
            <span className="material-symbols-outlined text-[18px]">save</span>
            {saving ? 'Menyimpan...' : `Simpan ${activeTab === 'income' ? 'Pemasukan' : activeTab === 'expense' ? 'Pengeluaran' : 'Transfer'}`}
          </button>
        </div>
      )}

      {otherActivity === 'debt' || otherActivity === 'receivable' ? (
        <div className="flex flex-col gap-4">
          <div>
            <label className={labelClass}>{otherActivity === 'debt' ? 'Nama Kreditur' : 'Nama Debitur'}</label>
            <input type="text" list="people-list-tx" value={obCounterparty} onChange={e => setObCounterparty(e.target.value)} placeholder="Ketik atau pilih nama" className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Deskripsi / Keperluan</label>
            <input type="text" value={obTitle} onChange={e => setObTitle(e.target.value)} placeholder="Contoh: Pinjam uang makan" className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Nominal</label>
            <input type="text" inputMode="numeric" value={amount ? formatNumberString(amount) : ''} onChange={e => setAmount(e.target.value.replace(/\D/g, ''))} placeholder="0" className={inputClass} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Tanggal</label>
              <input type="date" value={date} onChange={e => setDate(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Jatuh Tempo (opsional)</label>
              <input type="date" value={obDueDate} onChange={e => setObDueDate(e.target.value)} className={inputClass} />
            </div>
          </div>
          {otherActivity === 'receivable' && renderWalletSelect('Dompet Sumber Dana (jika uang sudah dikeluarkan)')}
          <div>
            <label className={labelClass}>Catatan Tambahan</label>
            <input type="text" value={obDescription} onChange={e => setObDescription(e.target.value)} placeholder="Opsional" className={inputClass} />
          </div>
          <button onClick={handleSaveOther} disabled={saving} className="w-full py-3.5 rounded-lg bg-secondary text-on-secondary font-label-caps text-label-caps disabled:opacity-50">
            {saving ? 'Menyimpan...' : otherActivity === 'debt' ? 'Simpan Utang' : 'Simpan Piutang'}
          </button>
        </div>
      ) : null}

      {otherActivity === 'split_bill' ? (
        <div className="flex flex-col gap-4">
          <div>
            <label className={labelClass}>Nama Aktivitas</label>
            <input type="text" value={sbTitle} onChange={e => setSbTitle(e.target.value)} placeholder="Contoh: Makan Malam" className={inputClass} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Kategori</label>
              <select value={sbCategory} onChange={e => setSbCategory(e.target.value)} className={`${inputClass} appearance-none`}>
                <option value="">Tanpa kategori</option>
                {sbCategory && !expenseCategories.some((c: any) => c.name === sbCategory) && (
                  <option value={sbCategory}>{sbCategory}</option>
                )}
                {expenseCategories.map((c: any) => (
                  <option key={c.id} value={c.name}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Subtotal / Total Biaya</label>
              <input type="text" inputMode="numeric" value={amount ? formatNumberString(amount) : ''} onChange={e => setAmount(e.target.value.replace(/\D/g, ''))} placeholder="0" className={inputClass} />
            </div>
          </div>
          <div>
            <div className="flex justify-between items-center mb-1.5">
              <label className={labelClass + ' mb-0'}>Pajak & Biaya Lain (opsional)</label>
              <button
                type="button"
                onClick={() => setSbCharges(prev => [...prev, { name: '', amount: '' }])}
                className="text-xs text-secondary hover:underline"
              >
                + Tambah Pajak / Biaya
              </button>
            </div>
            <div className="flex flex-col gap-2">
              {sbCharges.map((c, idx) => (
                <div key={idx} className="grid grid-cols-[1fr_1fr_auto] gap-2">
                  <input
                    type="text"
                    placeholder="Nama (mis. Pajak 10%, Service, Tip)"
                    value={c.name}
                    onChange={e => { const next = [...sbCharges]; next[idx].name = e.target.value; setSbCharges(next); }}
                    className={`${inputClass} py-2 text-xs`}
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="Nominal (Rp)"
                    value={c.amount ? formatNumberString(c.amount) : ''}
                    onChange={e => { const next = [...sbCharges]; next[idx].amount = e.target.value.replace(/\D/g, ''); setSbCharges(next); }}
                    className={`${inputClass} py-2 text-xs`}
                  />
                  <button type="button" onClick={() => setSbCharges(prev => prev.filter((_, i) => i !== idx))} className="p-1 text-on-surface-variant hover:text-error" title="Hapus biaya">
                    <span className="material-symbols-outlined text-[18px]">close</span>
                  </button>
                </div>
              ))}
              {sbCharges.length === 0 && (
                <p className="text-[11px] text-on-surface-variant">Tambahkan pajak restoran, service charge, tip, atau biaya lain.</p>
              )}
              {(() => {
                const subtotal = parseNumberString(amount);
                const chargesTotal = sbCharges.reduce((s, c) => s + parseNumberString(c.amount), 0);
                const grand = subtotal + chargesTotal;
                if (grand <= 0) return null;
                return (
                  <div className="bg-surface-container-low rounded-lg px-3 py-2 text-xs flex justify-between items-center">
                    <span className="text-on-surface-variant">
                      Subtotal {formatRp(subtotal)} + Biaya {formatRp(chargesTotal)}
                    </span>
                    <strong className="text-on-surface">Total {formatRp(grand)}</strong>
                  </div>
                );
              })()}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Metode Pembagian</label>
              <select value={sbMethod} onChange={e => setSbMethod(e.target.value as any)} className={inputClass}>
                <option value="equal">Bagi Rata</option>
                <option value="custom">Nominal Khusus</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>Pihak yang Membayar</label>
              <select value={sbPayer} onChange={e => setSbPayer(e.target.value)} className={inputClass}>
                <option value="self">Saya</option>
                {sbParticipants.filter(p => p.name.trim()).map((p, i) => (
                  <option key={i} value={p.name}>{p.name}</option>
                ))}
              </select>
            </div>
          </div>
          {renderWalletSelect('Dompet yang Digunakan')}
          <div>
            <div className="flex justify-between items-center mb-1.5">
              <label className="font-body-sm text-body-sm text-on-surface-variant">Peserta Lain</label>
              <button
                type="button"
                onClick={() => setSbParticipants(prev => [...prev, { name: '', share: '' }])}
                className="text-xs text-secondary hover:underline"
              >
                + Tambah Peserta
              </button>
            </div>
            <div className="flex flex-col gap-2">
              {sbParticipants.map((p, idx) => (
                <div key={idx} className="grid grid-cols-[1fr_1fr_auto] gap-2">
                  <input
                    type="text"
                    list="people-list-tx"
                    value={p.name}
                    onChange={e => { const next = [...sbParticipants]; next[idx].name = e.target.value; setSbParticipants(next); }}
                    placeholder="Ketik atau pilih nama"
                    className={`${inputClass} py-2 text-xs`}
                  />
                  <input
                    type="text"
                    disabled={sbMethod === 'equal'}
                    value={p.share}
                    onChange={e => { const next = [...sbParticipants]; next[idx].share = e.target.value.replace(/\D/g, ''); setSbParticipants(next); }}
                    placeholder={sbMethod === 'equal' ? 'Otomatis' : 'Porsi (Rp)'}
                    className={`${inputClass} py-2 text-xs disabled:opacity-50`}
                  />
                  <button type="button" onClick={() => setSbParticipants(prev => prev.filter((_, i) => i !== idx))} className="p-1 text-on-surface-variant hover:text-error">
                    <span className="material-symbols-outlined text-[18px]">close</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
          <div>
            <label className={labelClass}>Tanggal</label>
            <input type="date" value={date} onChange={e => setDate(e.target.value)} className={inputClass} />
          </div>
          <p className="text-[11px] text-on-surface-variant">
            Porsi pribadi dicatat sebagai pengeluaran. Jika Anda membayar, porsi peserta lain menjadi piutang.
          </p>
          <button onClick={handleSaveOther} disabled={saving} className="w-full py-3.5 rounded-lg bg-secondary text-on-secondary font-label-caps text-label-caps disabled:opacity-50">
            {saving ? 'Menyimpan...' : 'Simpan Patungan'}
          </button>
        </div>
      ) : null}

      {otherActivity === 'paylater' ? (
        <div className="flex flex-col gap-4">
          {paylaterAccounts.length === 0 ? (
            <p className="text-sm text-on-surface-variant">
              Belum ada akun PayLater. Tambahkan akun terlebih dahulu di Transaksi → Utang, Piutang & Tagihan → PayLater.
            </p>
          ) : (
            <>
              <div>
                <label className={labelClass}>Akun PayLater</label>
                <select value={plAccountId} onChange={e => setPlAccountId(e.target.value)} className={inputClass}>
                  {paylaterAccounts.map((a: any) => (
                    <option key={a.id} value={a.id}>{a.provider} - {a.account_name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>Nama Transaksi</label>
                <input type="text" value={plTitle} onChange={e => setPlTitle(e.target.value)} placeholder="Contoh: Belanja Elektronik" className={inputClass} />
              </div>
              <div>
                <label className={labelClass}>Nominal Pokok</label>
                <input type="text" inputMode="numeric" value={plPrincipal ? formatNumberString(plPrincipal) : ''} onChange={e => setPlPrincipal(e.target.value.replace(/\D/g, ''))} placeholder="0" className={inputClass} />
              </div>
              <div>
                <label className={labelClass}>Bunga / Biaya Admin (total)</label>
                <input type="text" inputMode="numeric" value={plInterest ? formatNumberString(plInterest) : ''} onChange={e => setPlInterest(e.target.value.replace(/\D/g, ''))} placeholder="0" className={inputClass} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelClass}>Tenor (bulan)</label>
                  <input type="number" min={1} max={36} value={plTenor} onChange={e => setPlTenor(e.target.value)} className={inputClass} />
                </div>
                <div>
                  <label className={labelClass}>Tanggal</label>
                  <input type="date" value={date} onChange={e => setDate(e.target.value)} className={inputClass} />
                </div>
              </div>
              {renderWalletSelect('Dompet Utama PayLater (opsional)')}
              <div>
                <label className={labelClass}>Catatan (opsional)</label>
                <input type="text" value={note} onChange={e => setNote(e.target.value)} className={inputClass} />
              </div>
              <p className="text-[12px] text-on-surface-variant bg-surface-container-low rounded-lg p-3 flex items-start gap-2">
                <span className="material-symbols-outlined text-[16px] mt-0.5">info</span>
                Pembelian PayLater dicatat sebagai tagihan dan belum mengurangi saldo dompet. Saldo dompet berkurang saat cicilan dibayar.
              </p>
              <button onClick={handleSaveOther} disabled={saving} className="w-full py-3.5 rounded-lg bg-secondary text-on-secondary font-label-caps text-label-caps disabled:opacity-50">
                {saving ? 'Menyimpan...' : 'Simpan & Buat Jadwal Cicilan'}
              </button>
            </>
          )}
        </div>
      ) : null}
    </ModalOverlay>
  );
};

export default TransactionModal;
