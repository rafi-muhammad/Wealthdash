import { useState, useMemo } from 'react';
import { useApi, formatRp } from '../hooks/useApi';
import { budgetsApi, walletsApi, settingsApi, subscriptionsApi, paylaterApi } from '../services/api';
import type { Budget, FeatureFlags } from '../types';
import AnggaranFormModal from '../components/modals/AnggaranFormModal';
import WalletPickerModal from '../components/modals/WalletPickerModal';
import SubscriptionManager from '../components/SubscriptionManager';
import PaylaterSchedule from '../components/PaylaterSchedule';
import { PieChart, Pie, Cell, Tooltip } from 'recharts';

interface AnggaranProps {
  onOpenTransaction?: () => void;
  onOpenObligations?: () => void;
  onDataChanged?: () => void;
  features?: FeatureFlags;
}

type AnggaranTab = 'ringkasan' | 'anggaran' | 'subscription' | 'cicilan';

const Anggaran = ({ onOpenObligations, onDataChanged, features }: AnggaranProps) => {
  const { data: budgetsData, refetch } = useApi(() => budgetsApi.list(), []);
  const { data: walletsData } = useApi(() => walletsApi.list(), []);
  const { data: settingsData } = useApi(() => settingsApi.get(), []);

  const canSubscriptions = !!features && (features.subscriptions || features.recurring_templates);
  const canPaylater = !!features && features.paylater;

  const { data: subsData } = useApi(
    () => (canSubscriptions ? subscriptionsApi.list() : Promise.resolve([])),
    [canSubscriptions]
  );
  const { data: paylaterAccountsData } = useApi(
    () => (canPaylater ? paylaterApi.accounts() : Promise.resolve([])),
    [canPaylater]
  );
  const { data: paylaterInstallmentsData } = useApi(
    () => (canPaylater ? paylaterApi.installments() : Promise.resolve([])),
    [canPaylater]
  );

  const [activeTab, setActiveTab] = useState<AnggaranTab>('ringkasan');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<'bill' | 'wishlist'>('bill');
  const [editItem, setEditItem] = useState<any>(null);
  const [selectedItemForWallet, setSelectedItemForWallet] = useState<Budget | null>(null);
  const [isWalletPickerOpen, setIsWalletPickerOpen] = useState(false);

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

  // ── Dashboard data ────────────────────────────────────────
  const subscriptions = subsData || [];
  const activeSubscriptions = subscriptions.filter((s: any) => s.kind === 'subscription' && s.is_active !== 0);
  const activeTemplates = subscriptions.filter((s: any) => s.kind === 'recurring_template' && s.is_active !== 0);
  const monthlyCost = (sub: any) => {
    if (sub.billing_cycle === 'yearly') return Math.round(sub.price / 12);
    if (sub.billing_cycle === 'weekly') return Math.round((sub.price * 52) / 12);
    return sub.price;
  };
  const subscriptionMonthlyTotal = activeSubscriptions.reduce((s: number, sub: any) => s + monthlyCost(sub), 0);
  const templateMonthlyTotal = activeTemplates.reduce((s: number, sub: any) => s + monthlyCost(sub), 0);
  const paylaterAccounts = paylaterAccountsData || [];
  const paylaterInstallments = paylaterInstallmentsData || [];
  const paylaterUnpaidTotal = paylaterAccounts.reduce((s: number, a: any) => s + (a.unpaid_total || 0), 0);
  const paylaterDueThisMonth = paylaterAccounts.reduce((s: number, a: any) => s + (a.due_this_month || 0), 0);
  const upcomingInstallments = paylaterInstallments
    .filter((i: any) => i.status !== 'paid')
    .sort((a: any, b: any) => String(a.due_date).localeCompare(String(b.due_date)));

  const totalBills = bills.reduce((s: number, b: any) => s + b.estimate, 0);
  const paidBillsTotal = paidBills.reduce((s: number, b: any) => s + b.estimate, 0);
  const remainingBillsTotal = totalBills - paidBillsTotal;
  const billProgress = totalBills > 0 ? Math.round((paidBillsTotal / totalBills) * 100) : 0;
  const wishlistTotal = activeWishlist.reduce((s: number, w: any) => s + w.estimate, 0);

  const wajibTotal = bills.filter((b: any) => b.type === 'wajib').reduce((s: number, b: any) => s + b.estimate, 0);
  const langgananTotal = bills.filter((b: any) => b.type === 'langganan').reduce((s: number, b: any) => s + b.estimate, 0);
  const recurringTotal = subscriptionMonthlyTotal + templateMonthlyTotal;

  const composition = useMemo(() => {
    const items = [
      { name: 'Tagihan Wajib', value: wajibTotal, color: '#0284c7' },
      { name: 'Langganan', value: langgananTotal, color: '#6366f1' },
      { name: canSubscriptions ? 'Subscription' : null, value: canSubscriptions ? recurringTotal : 0, color: '#10b981' },
      { name: canPaylater ? 'Cicilan Bulan Ini' : null, value: canPaylater ? paylaterDueThisMonth : 0, color: '#f59e0b' },
      { name: 'Wishlist', value: wishlistTotal, color: '#ec4899' },
    ].filter((i): i is { name: string; value: number; color: string } => !!i.name && i.value > 0);
    return items;
  }, [wajibTotal, langgananTotal, recurringTotal, paylaterDueThisMonth, wishlistTotal, canSubscriptions, canPaylater]);

  const compositionTotal = composition.reduce((s, i) => s + i.value, 0);

  const upcomingBills = useMemo(() => {
    return unpaidBills
      .filter((b: any) => !!b.due_date)
      .sort((a: any, b: any) => String(a.due_date).localeCompare(String(b.due_date)))
      .slice(0, 4);
  }, [unpaidBills]);

  const today = new Date().toISOString().split('T')[0];

  const tabs: { id: AnggaranTab; label: string; icon: string }[] = [
    { id: 'ringkasan', label: 'Ringkasan', icon: 'dashboard' },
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
    <div className="flex-1 overflow-y-auto p-margin-mobile md:p-margin-desktop w-full flex flex-col gap-6 mb-20 md:mb-0">
      <header className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 shrink-0">
        <div className="min-w-0">
          <h2 className="font-display-lg-mobile md:font-display-lg text-display-lg-mobile md:text-display-lg text-on-surface">Anggaran & Rencana</h2>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2">
            <p className="font-body-md text-body-md text-on-surface-variant">
              Ringkasan seluruh rencana, tagihan rutin, subscription, cicilan, dan wishlist Anda.
            </p>
            {budgetsData?.period && (
              <div className="flex items-center gap-1.5 bg-[#f0f9ff] text-[#0284c7] px-2.5 py-1 rounded-full text-secondary font-semibold text-[13px] border border-[#bae6fd]">
                <span className="material-symbols-outlined text-[16px] mt-0.5">calendar_month</span>
                <span>{formatPeriodLabel(budgetsData.period)}</span>
              </div>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-3 w-full sm:w-auto sm:shrink-0">
          <button
            onClick={() => handleOpenForm('wishlist')}
            className="flex items-center justify-center gap-2 whitespace-nowrap bg-surface-container border border-outline-variant text-on-surface px-4 py-2 rounded-lg font-label-caps text-label-caps hover:bg-surface-container-high transition-colors shadow-sm flex-1 sm:flex-initial"
          >
            <span className="material-symbols-outlined text-[18px]">add_task</span>
            Wishlist Baru
          </button>
          <button
            onClick={() => handleOpenForm('bill')}
            className="flex items-center justify-center gap-2 whitespace-nowrap bg-secondary text-on-secondary px-4 py-2 rounded-lg font-label-caps text-label-caps hover:bg-secondary-container hover:text-on-secondary-container transition-colors shadow-sm flex-1 sm:flex-initial"
          >
            <span className="material-symbols-outlined text-[18px]">add_circle</span>
            Tagihan Baru
          </button>
        </div>
      </header>

      {/* Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1 shrink-0">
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

      {activeTab === 'ringkasan' && (
        <div className="flex flex-col gap-6">
          {/* Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 min-[1440px]:grid-cols-4 gap-4">
            <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="font-label-caps text-[11px] text-on-surface-variant uppercase">Total Tagihan Bulan Ini</span>
                <span className="material-symbols-outlined text-secondary text-[20px]">request_quote</span>
              </div>
              <p className="font-display-md text-2xl font-bold text-on-surface mt-2">{formatRp(totalBills)}</p>
              <div className="mt-3 h-2 rounded-full bg-surface-container overflow-hidden">
                <div className="h-full rounded-full bg-secondary transition-all" style={{ width: `${billProgress}%` }} />
              </div>
              <p className="text-[11px] text-on-surface-variant mt-2">
                Terbayar {formatRp(paidBillsTotal)} ({billProgress}%) • Sisa <strong className="text-on-surface">{formatRp(remainingBillsTotal)}</strong>
              </p>
            </div>

            <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="font-label-caps text-[11px] text-on-surface-variant uppercase">Subscription / Bulan</span>
                <span className="material-symbols-outlined text-[#10b981] text-[20px]">autorenew</span>
              </div>
              <p className="font-display-md text-2xl font-bold text-on-surface mt-2">{formatRp(recurringTotal)}</p>
              <p className="text-[11px] text-on-surface-variant mt-2">
                {activeSubscriptions.length} subscription aktif
                {activeTemplates.length > 0 ? ` • ${activeTemplates.length} template berulang (${formatRp(templateMonthlyTotal)})` : ''}
              </p>
            </div>

            <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="font-label-caps text-[11px] text-on-surface-variant uppercase">Sisa Cicilan PayLater</span>
                <span className="material-symbols-outlined text-[#f59e0b] text-[20px]">credit_score</span>
              </div>
              <p className="font-display-md text-2xl font-bold text-on-surface mt-2">{formatRp(paylaterUnpaidTotal)}</p>
              <p className="text-[11px] text-on-surface-variant mt-2">
                Jatuh tempo bulan ini: <strong className="text-on-surface">{formatRp(paylaterDueThisMonth)}</strong> • {upcomingInstallments.length} cicilan tersisa
              </p>
            </div>

            <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="font-label-caps text-[11px] text-on-surface-variant uppercase">Wishlist Aktif</span>
                <span className="material-symbols-outlined text-[#ec4899] text-[20px]">shopping_cart_checkout</span>
              </div>
              <p className="font-display-md text-2xl font-bold text-on-surface mt-2">{formatRp(wishlistTotal)}</p>
              <p className="text-[11px] text-on-surface-variant mt-2">
                {activeWishlist.length} item aktif • {boughtWishlist.length} sudah terbeli
              </p>
            </div>
          </div>

          {/* Composition + Progress */}
          <div className="grid grid-cols-1 lg:grid-cols-2 min-[1440px]:grid-cols-3 gap-6">
            <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-6 shadow-sm flex flex-col min-w-0">
              <div className="flex items-center justify-between gap-2 mb-2">
                <h3 className="font-title-md text-base font-semibold text-on-surface">Komposisi Rencana Bulanan</h3>
                <button onClick={() => setActiveTab('anggaran')} className="text-secondary text-xs font-medium hover:underline flex items-center gap-1">
                  Rincian <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                </button>
              </div>
              {composition.length > 0 ? (
                <div className="flex flex-col items-center gap-4">
                  <div className="relative w-[190px] h-[180px] shrink-0">
                    <PieChart width={190} height={180}>
                      <Pie data={composition} cx={95} cy={90} innerRadius={52} outerRadius={78} paddingAngle={2} dataKey="value" stroke="none" isAnimationActive={false}>
                        {composition.map((item, idx) => <Cell key={idx} fill={item.color} />)}
                      </Pie>
                      <Tooltip
                        content={({ active, payload }) => {
                          if (active && payload && payload.length) {
                            const data = payload[0].payload;
                            return (
                              <div className="bg-surface-container-lowest border border-outline-variant p-2 rounded-lg shadow-md text-xs">
                                <p className="font-semibold" style={{ color: data.color }}>{data.name}</p>
                                <p className="text-on-surface">{formatRp(data.value)}</p>
                              </div>
                            );
                          }
                          return null;
                        }}
                      />
                    </PieChart>
                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                      <span className="font-label-caps text-[9px] text-on-surface-variant uppercase">Total</span>
                      <span className="text-sm font-bold text-on-surface">{formatRp(compositionTotal)}</span>
                    </div>
                  </div>
                  <div className="flex-1 w-full flex flex-col gap-2">
                    {composition.map(item => (
                      <div key={item.name} className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: item.color }} />
                          <span className="text-on-surface">{item.name}</span>
                        </div>
                        <div className="text-right">
                          <span className="font-semibold text-on-surface">{formatRp(item.value)}</span>
                          <span className="text-on-surface-variant ml-1.5">{compositionTotal > 0 ? Math.round((item.value / compositionTotal) * 100) : 0}%</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
                  <span className="material-symbols-outlined text-on-surface-variant text-[36px]">donut_large</span>
                  <p className="text-sm text-on-surface-variant mt-2">Belum ada rencana pengeluaran untuk bulan ini.</p>
                </div>
              )}
            </div>

            <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-6 shadow-sm flex flex-col min-w-0">
              <div className="flex items-center justify-between gap-2 mb-4">
                <h3 className="font-title-md text-base font-semibold text-on-surface">Tagihan Belum Dibayar</h3>
                <span className="bg-error/10 text-error font-data-sm px-2 py-0.5 rounded-md text-[11px]">{unpaidBills.length} item</span>
              </div>
              {unpaidBills.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center py-6 text-center">
                  <span className="material-symbols-outlined text-primary text-[32px]">task_alt</span>
                  <p className="text-sm text-on-surface-variant mt-2">Semua tagihan bulan ini sudah dibayar.</p>
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {upcomingBills.length > 0 && (
                    <div className="text-[11px] font-label-caps text-on-surface-variant uppercase">Jatuh Tempo Terdekat</div>
                  )}
                  {upcomingBills.map((b: any) => (
                    <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 bg-surface-container-low rounded-xl px-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-on-surface truncate">{b.name}</p>
                        <p className={`text-[11px] ${b.due_date < today ? 'text-error' : 'text-on-surface-variant'}`}>
                          Tempo {b.due_date}{b.due_date < today ? ' • Terlambat' : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 ml-auto">
                        <span className="text-sm font-semibold text-on-surface">{formatRp(b.estimate)}</span>
                        <button
                          onClick={() => handleToggleStatus(b)}
                          className="px-2.5 py-1 rounded-lg bg-secondary text-on-secondary font-label-caps text-[10px]"
                        >
                          Bayar
                        </button>
                      </div>
                    </div>
                  ))}
                  {upcomingBills.length === 0 && (
                    <p className="text-xs text-on-surface-variant">Tagihan belum diatur tanggal jatuh temponya.</p>
                  )}
                  {unpaidBills.length > upcomingBills.length && (
                    <button onClick={() => setActiveTab('anggaran')} className="text-xs text-secondary font-medium hover:underline text-left mt-1">
                      Lihat {unpaidBills.length - upcomingBills.length} tagihan lainnya →
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-6 shadow-sm flex flex-col min-w-0 lg:col-span-2 min-[1440px]:col-span-1">
              <div className="flex items-center justify-between gap-2 mb-4">
                <h3 className="font-title-md text-base font-semibold text-on-surface">Jadwal Terdekat</h3>
                {canPaylater && (
                  <button onClick={() => setActiveTab('cicilan')} className="text-secondary text-xs font-medium hover:underline flex items-center gap-1">
                    Cicilan <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                  </button>
                )}
              </div>
              {upcomingInstallments.length === 0 && upcomingBills.length === 0 ? (
                <p className="text-sm text-on-surface-variant">Tidak ada jadwal pembayaran mendatang.</p>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {upcomingInstallments.slice(0, 4).map((inst: any) => (
                    <button
                      key={inst.id}
                      onClick={() => setActiveTab('cicilan')}
                      className="flex items-center justify-between gap-3 bg-surface-container-low rounded-xl px-3 py-2.5 text-left hover:bg-surface-container transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-on-surface truncate">{inst.purchase_title} ({inst.installment_no}/{inst.tenor})</p>
                        <p className={`text-[11px] ${inst.due_date < today ? 'text-error' : 'text-on-surface-variant'}`}>
                          {inst.provider} • Tempo {inst.due_date}{inst.due_date < today ? ' • Terlambat' : ''}
                        </p>
                      </div>
                      <span className="text-sm font-semibold text-on-surface shrink-0">{formatRp(inst.total_due - inst.paid_amount)}</span>
                    </button>
                  ))}
                  {canSubscriptions && activeSubscriptions.length > 0 && (
                    <div className="mt-1 pt-2 border-t border-outline-variant/40">
                      <div className="text-[11px] font-label-caps text-on-surface-variant uppercase mb-2">Subscription Aktif</div>
                      <div className="flex flex-col gap-1.5">
                        {activeSubscriptions.slice(0, 3).map((sub: any) => (
                          <button
                            key={sub.id}
                            onClick={() => setActiveTab('subscription')}
                            className="flex items-center justify-between gap-2 text-xs text-left hover:text-secondary"
                          >
                            <span className="text-on-surface truncate">{sub.name}</span>
                            <span className="text-on-surface-variant shrink-0">{formatRp(monthlyCost(sub))}/bln</span>
                          </button>
                        ))}
                        {activeSubscriptions.length > 3 && (
                          <button onClick={() => setActiveTab('subscription')} className="text-xs text-secondary text-left hover:underline">
                            Lihat semua subscription →
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Wishlist highlight */}
          <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-6 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-title-md text-base font-semibold text-on-surface">Wishlist Aktif</h3>
              <button onClick={() => setActiveTab('anggaran')} className="text-secondary text-xs font-medium hover:underline flex items-center gap-1">
                Kelola Wishlist <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
              </button>
            </div>
            {activeWishlist.length === 0 ? (
              <p className="text-sm text-on-surface-variant">Belum ada wishlist aktif. Tambahkan barang yang ingin Anda beli agar lebih terencana.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {activeWishlist.slice(0, 6).map((w: any) => (
                  <div key={w.id} className="flex items-center justify-between gap-3 bg-surface-container-low rounded-xl px-4 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-on-surface truncate">{w.name}</p>
                      {w.category && <span className="text-[11px] text-on-surface-variant">{w.category}</span>}
                    </div>
                    <span className="text-sm font-semibold text-on-surface shrink-0">{formatRp(w.estimate)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'anggaran' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-8 items-start">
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
