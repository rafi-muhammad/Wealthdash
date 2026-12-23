import { useState } from 'react';
import { useApi, formatRp } from '../hooks/useApi';
import { budgetsApi, walletsApi, settingsApi } from '../services/api';
import type { Budget, FeatureFlags } from '../types';
import AnggaranFormModal from '../components/modals/AnggaranFormModal';
import WalletPickerModal from '../components/modals/WalletPickerModal';
import SubscriptionManager from '../components/SubscriptionManager';
import PaylaterSchedule from '../components/PaylaterSchedule';

interface AnggaranProps {
  onOpenTransaction?: () => void;
  onOpenObligations?: () => void;
  onDataChanged?: () => void;
  features?: FeatureFlags;
}

type AnggaranTab = 'anggaran' | 'subscription' | 'cicilan';

const Anggaran = ({ onOpenObligations, onDataChanged, features }: AnggaranProps) => {
  const { data: budgetsData, refetch } = useApi(() => budgetsApi.list(), []);
  const { data: walletsData } = useApi(() => walletsApi.list(), []);
  const { data: settingsData } = useApi(() => settingsApi.get(), []);

  const [activeTab, setActiveTab] = useState<AnggaranTab>('anggaran');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<'bill' | 'wishlist'>('bill');
  const [editItem, setEditItem] = useState<any>(null);
  const [selectedItemForWallet, setSelectedItemForWallet] = useState<Budget | null>(null);
  const [isWalletPickerOpen, setIsWalletPickerOpen] = useState(false);

  const canSubscriptions = !!features && (features.subscriptions || features.recurring_templates);
  const canPaylater = !!features && features.paylater;

  const handleOpenForm = (mode: 'bill' | 'wishlist', item?: any) => {
    setFormMode(mode);
    setEditItem(item || null);
    setIsFormOpen(true);
  };

  const handleToggleStatus = async (item: Budget) => {
    if (!item.is_done) {
      setSelectedItemForWallet(item);
      setIsWalletPickerOpen(true);
    } else {
      try {
        await budgetsApi.toggle(item.id);
        refetch();
        onDataChanged?.();
      } catch (err: any) {
        alert(err.message);
      }
    }
  };

  const handleConfirmPayment = async (walletId: string) => {
    if (!selectedItemForWallet) return;
    try {
      await budgetsApi.toggle(selectedItemForWallet.id, walletId);
      refetch();
      onDataChanged?.();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleSave = async (data: any) => {
    try {
      if (editItem) {
        await budgetsApi.update(editItem.id, { ...data, details: editItem.details });
      } else {
        await budgetsApi.create(data);
      }
      setIsFormOpen(false);
      setEditItem(null);
      refetch();
      onDataChanged?.();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const deleteItem = async (id: string) => {
    if (!confirm('Hapus item ini? Jika sudah dibayar, transaksi terkait akan dibatalkan dan saldo dikembalikan.')) return;
    try {
      await budgetsApi.delete(id);
      refetch();
      onDataChanged?.();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const formatPeriodLabel = (periodStr?: string) => {
    if (!periodStr) return '';
    const [year, month] = periodStr.split('-');
    const monthNames = [
      'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
      'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
    ];
    const monthIdx = parseInt(month, 10) - 1;
    return `${monthNames[monthIdx] || ''} ${year}`;
  };

  const bills = budgetsData?.bills || [];
  const wishlist = budgetsData?.wishlist || [];
  const unpaidBills = bills.filter(b => !b.is_done);
  const paidBills = bills.filter(b => b.is_done);
  const activeWishlist = wishlist.filter(w => !w.is_done);
  const boughtWishlist = wishlist.filter(w => w.is_done);
  const wallets = walletsData?.wallets || [];
  const walletName = (id?: string | null) => wallets.find((w: any) => w.id === id)?.name;

  const tabs: { id: AnggaranTab; label: string; icon: string }[] = [
    { id: 'anggaran', label: 'Tagihan & Wishlist', icon: 'event_repeat' },
    ...(canSubscriptions ? [{ id: 'subscription' as AnggaranTab, label: 'Subscription & Berulang', icon: 'autorenew' }] : []),
    ...(canPaylater ? [{ id: 'cicilan' as AnggaranTab, label: 'Cicilan PayLater', icon: 'credit_score' }] : []),
  ];

  const renderBudgetItem = (item: Budget, isWishlist: boolean) => (
    <div
      key={item.id}
      className={`bg-surface-container-lowest border border-outline-variant rounded-xl p-4 flex flex-col gap-2 transition-colors ${
        item.is_done ? 'opacity-70 border-outline-variant/50' : isWishlist ? 'hover:border-[#f59e0b]/50' : 'hover:border-secondary/50'
      }`}
    >
      <div className="flex items-start gap-3">
        <button
          onClick={() => handleToggleStatus(item)}
          className={`mt-0.5 w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-colors ${
            item.is_done
              ? `text-white ${isWishlist ? 'bg-[#f59e0b]' : 'bg-primary text-on-primary'}`
              : `border-2 border-outline-variant bg-transparent text-transparent ${isWishlist ? 'hover:border-[#f59e0b]' : 'hover:border-secondary'}`
          }`}
          title={item.is_done ? 'Tandai belum dibayar' : 'Tandai sudah dibayar'}
        >
          <span className="material-symbols-outlined text-[14px]">check</span>
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex justify-between items-start gap-2">
            <h4 className={`font-body-md text-body-md font-semibold text-on-surface ${item.is_done ? 'line-through decoration-outline-variant' : ''}`}>
              {item.name}
            </h4>
            <div className="flex items-center gap-1 shrink-0">
              <span className={`font-data-md text-data-md font-bold text-on-surface ${item.is_done ? 'line-through' : ''}`}>{formatRp(item.estimate)}</span>
              <button
                onClick={() => handleOpenForm(isWishlist ? 'wishlist' : 'bill', item)}
                className="p-1 text-on-surface-variant hover:text-secondary hover:bg-secondary/10 rounded transition-colors"
                title="Edit"
              >
                <span className="material-symbols-outlined text-[16px]">edit</span>
              </button>
              <button
                onClick={() => deleteItem(item.id)}
                className="p-1 text-on-surface-variant hover:text-error hover:bg-error/10 rounded transition-colors"
                title="Hapus"
              >
                <span className="material-symbols-outlined text-[16px]">delete</span>
              </button>
            </div>
          </div>
          <div className="flex gap-2 items-center mt-2 flex-wrap">
            <span className="bg-surface-container px-2 py-0.5 rounded text-[11px] font-label-caps text-on-surface-variant uppercase">{item.type}</span>
            {item.category && <span className="bg-surface-container px-2 py-0.5 rounded text-[11px] font-label-caps text-on-surface-variant uppercase">{item.category}</span>}
            {item.due_date && <span className="bg-surface-container px-2 py-0.5 rounded text-[11px] text-on-surface-variant">Tempo {item.due_date}</span>}
            {item.wallet_id && walletName(item.wallet_id) && (
              <span className="bg-surface-container px-2 py-0.5 rounded text-[11px] text-on-surface-variant">{walletName(item.wallet_id)}</span>
            )}
          </div>
          {item.note && <p className="text-[12px] text-on-surface-variant mt-2">{item.note}</p>}
          {item.details && (() => {
            try {
              const details = JSON.parse(item.details);
              return (
                <ul className="mt-2 list-disc list-inside text-[13px] text-on-surface-variant pl-1 space-y-1">
                  {details.map((d: string, i: number) => <li key={i}>{d}</li>)}
                </ul>
              );
            } catch { return null; }
          })()}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex-1 overflow-y-auto p-margin-mobile md:p-margin-desktop max-w-container-max-width mx-auto w-full flex flex-col gap-6 mb-20 md:mb-0">
      <header className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="font-display-lg-mobile md:font-display-lg text-display-lg-mobile md:text-display-lg text-on-surface">Anggaran & Rencana</h2>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2">
            <p className="font-body-md text-body-md text-on-surface-variant">
              Kelola pengeluaran rutin, tagihan, cicilan, subscription, dan wishlist Anda.
            </p>
            {budgetsData?.period && (
              <div className="flex items-center gap-1.5 bg-[#f0f9ff] text-[#0284c7] px-2.5 py-1 rounded-full text-secondary font-semibold text-[13px] border border-[#bae6fd]">
                <span className="material-symbols-outlined text-[16px] mt-0.5">calendar_month</span>
                <span>{formatPeriodLabel(budgetsData.period)}</span>
              </div>
            )}
          </div>
        </div>
        {activeTab === 'anggaran' && (
          <div className="flex gap-3">
            <button
              onClick={() => handleOpenForm('wishlist')}
              className="flex items-center gap-2 bg-surface-container border border-outline-variant text-on-surface px-4 py-2 rounded-lg font-label-caps text-label-caps hover:bg-surface-container-high transition-colors shadow-sm"
            >
              <span className="material-symbols-outlined text-[18px]">add_task</span>
              Wishlist Baru
            </button>
            <button
              onClick={() => handleOpenForm('bill')}
              className="flex items-center gap-2 bg-secondary text-on-secondary px-4 py-2 rounded-lg font-label-caps text-label-caps hover:bg-secondary-container hover:text-on-secondary-container transition-colors shadow-sm"
            >
              <span className="material-symbols-outlined text-[18px]">add_circle</span>
              Tagihan Baru
            </button>
          </div>
        )}
      </header>

      {/* Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {tabs.map(t => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className={`px-4 py-2.5 rounded-xl font-label-caps text-label-caps flex items-center gap-2 whitespace-nowrap transition-colors ${
              activeTab === t.id
                ? 'bg-secondary-fixed text-on-secondary-fixed border border-secondary/30'
                : 'bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:bg-surface-container-low'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">{t.icon}</span>
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'anggaran' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
          {/* SECTION 1: Pengeluaran Wajib */}
          <section className="flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-outline-variant/30 pb-3">
              <h3 className="font-headline-md text-headline-md text-on-surface flex items-center gap-2">
                <span className="material-symbols-outlined text-secondary">event_repeat</span>
                Pengeluaran Wajib Bulanan
              </h3>
              <span className="bg-error/10 text-error font-data-sm px-2 py-1 rounded-md">{unpaidBills.length} Belum Dibayar</span>
            </div>

            <div className="flex flex-col gap-3">
              {unpaidBills.map(bill => renderBudgetItem(bill, false))}
              {unpaidBills.length === 0 && (
                <p className="text-sm text-on-surface-variant">Tidak ada tagihan yang belum dibayar.</p>
              )}
            </div>

            {paidBills.length > 0 && (
              <div className="mt-4 flex flex-col gap-3">
                <h4 className="font-label-caps text-label-caps text-on-surface-variant uppercase pl-1">Sudah Dibayar Bulan Ini</h4>
                {paidBills.map(bill => renderBudgetItem(bill, false))}
              </div>
            )}
          </section>

          {/* SECTION 2: Wishlist */}
          <section className="flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-outline-variant/30 pb-3">
              <h3 className="font-headline-md text-headline-md text-on-surface flex items-center gap-2">
                <span className="material-symbols-outlined text-[#f59e0b]">shopping_cart_checkout</span>
                List Yang Mau Dibeli
              </h3>
              <span className="bg-surface-container text-on-surface-variant font-data-sm px-2 py-1 rounded-md">{activeWishlist.length} Item</span>
            </div>

            <div className="flex flex-col gap-3">
              {activeWishlist.map(item => renderBudgetItem(item, true))}
              {activeWishlist.length === 0 && (
                <p className="text-sm text-on-surface-variant">Belum ada wishlist.</p>
              )}
            </div>

            {boughtWishlist.length > 0 && (
              <div className="mt-4 flex flex-col gap-3">
                <h4 className="font-label-caps text-label-caps text-on-surface-variant uppercase pl-1">Sudah Terbeli</h4>
                {boughtWishlist.map(item => renderBudgetItem(item, true))}
              </div>
            )}
          </section>
        </div>
      )}

      {activeTab === 'subscription' && canSubscriptions && (
        <SubscriptionManager features={features as FeatureFlags} onDataChanged={onDataChanged} />
      )}

      {activeTab === 'cicilan' && canPaylater && (
        <PaylaterSchedule onDataChanged={onDataChanged} onOpenObligations={onOpenObligations} />
      )}

      <AnggaranFormModal
        isOpen={isFormOpen}
        onClose={() => { setIsFormOpen(false); setEditItem(null); }}
        mode={formMode}
        initialData={editItem}
        wallets={wallets}
        onSave={handleSave}
      />
      <WalletPickerModal
        isOpen={isWalletPickerOpen}
        onClose={() => setIsWalletPickerOpen(false)}
        budgetItem={selectedItemForWallet}
        wallets={wallets}
        defaultWalletId={settingsData?.default_wallet || selectedItemForWallet?.wallet_id || undefined}
        onConfirm={handleConfirmPayment}
      />
    </div>
  );
};

export default Anggaran;
