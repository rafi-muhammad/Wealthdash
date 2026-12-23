import { useState, useMemo, useRef, useEffect } from 'react';
import { useApi, formatRp, formatRpShort } from '../hooks/useApi';
import { walletsApi, banksApi } from '../services/api';
import type { Wallet } from '../types';
import WalletCard from '../components/WalletCard';
import WalletFormModal from '../components/modals/WalletFormModal';
import TransferModal from '../components/modals/TransferModal';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';

interface DompetProps {
  onSelectWallet: (id: string) => void;
  onSelectBank: (id: string) => void;
}

const Dompet = ({ onSelectWallet, onSelectBank }: DompetProps) => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isTransferOpen, setIsTransferOpen] = useState(false);
  const [defaultBankId, setDefaultBankId] = useState<string | null>(null);
  const [editData, setEditData] = useState<any>(null);
  const [selectedBankIds, setSelectedBankIds] = useState<string[] | null>(null);
  const [isBankFilterOpen, setIsBankFilterOpen] = useState(false);
  const bankFilterRef = useRef<HTMLDivElement>(null);
  const [selectedWalletIds, setSelectedWalletIds] = useState<string[] | null>(null);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);

  const { data: walletsData, refetch } = useApi(() => walletsApi.list(), []);
  const { data: banksData, refetch: refetchBanks } = useApi(() => banksApi.list(), []);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (filterRef.current && !filterRef.current.contains(event.target as Node)) {
        setIsFilterOpen(false);
      }
      if (bankFilterRef.current && !bankFilterRef.current.contains(event.target as Node)) {
        setIsBankFilterOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleOpenAdd = (bankId?: string | null) => {
    setEditData(null);
    setDefaultBankId(bankId ?? null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (wallet: Wallet) => {
    setEditData(wallet);
    setDefaultBankId(wallet.bank_id ?? null);
    setIsModalOpen(true);
  };

  const handleSave = async (data: any) => {
    try {
      if (editData) {
        await walletsApi.update(editData.id, data);
      } else {
        await walletsApi.create(data);
      }
      setIsModalOpen(false);
      refetch();
      refetchBanks();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Hapus dompet ini?')) return;
    try {
      await walletsApi.delete(id);
      setIsModalOpen(false);
      refetch();
      refetchBanks();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const wallets = walletsData?.wallets || [];
  const banks = banksData || [];

  const bankFilteredWallets = useMemo(() => {
    if (selectedBankIds === null) return wallets;
    const bankSet = new Set(selectedBankIds);
    return wallets.filter(w => w.bank_id && bankSet.has(w.bank_id));
  }, [wallets, selectedBankIds]);

  const filteredWallets = useMemo(() => {
    if (selectedWalletIds === null) return bankFilteredWallets;
    const idSet = new Set(selectedWalletIds);
    return bankFilteredWallets.filter(w => idSet.has(w.id));
  }, [bankFilteredWallets, selectedWalletIds]);

  // Pokok deposito aktif ikut dihitung sebagai bagian dari total aset.
  const depositsPrincipal = Number(walletsData?.depositsPrincipal || 0);

  const totalAset = useMemo(() => {
    return filteredWallets.reduce((sum, w) => sum + Number(w.balance || 0), 0) + depositsPrincipal;
  }, [filteredWallets, depositsPrincipal]);

  const filteredAllocation = useMemo(() => {
    const clusterOrder: Array<'liquid' | 'savings' | 'investment' | 'deposit'> = ['liquid', 'savings', 'investment', 'deposit'];
    const totals: Record<string, number> = { liquid: 0, savings: 0, investment: 0, deposit: depositsPrincipal };

    for (const w of filteredWallets) {
      const bal = Number(w.balance || 0);
      if (bal > 0) {
        totals[w.cluster] = (totals[w.cluster] || 0) + bal;
      }
    }

    return clusterOrder
      .filter(cluster => totals[cluster] > 0)
      .map(cluster => ({
        cluster,
        total: totals[cluster],
        percentage: totalAset > 0 ? (totals[cluster] / totalAset) * 100 : 0,
      }));
  }, [filteredWallets, totalAset, depositsPrincipal]);

  const isAllBanksSelected = selectedBankIds === null || (banks.length > 0 && selectedBankIds.length === banks.length);

  const handleToggleAllBanks = () => {
    if (isAllBanksSelected) {
      setSelectedBankIds([]);
    } else {
      setSelectedBankIds(null);
    }
  };

  const handleToggleBank = (bankId: string) => {
    if (selectedBankIds === null) {
      setSelectedBankIds(banks.filter(b => b.id !== bankId).map(b => b.id));
      return;
    }
    if (selectedBankIds.includes(bankId)) {
      setSelectedBankIds(selectedBankIds.filter(id => id !== bankId));
    } else {
      const next = [...selectedBankIds, bankId];
      if (next.length === banks.length) {
        setSelectedBankIds(null);
      } else {
        setSelectedBankIds(next);
      }
    }
  };

  const bankFilterSummaryText = useMemo(() => {
    if (isAllBanksSelected) return 'Semua Bank';
    if (!selectedBankIds || selectedBankIds.length === 0) return 'Tidak ada bank';
    const selectedBanks = banks.filter(b => selectedBankIds.includes(b.id));
    if (selectedBanks.length === 1) return selectedBanks[0].name;
    if (selectedBanks.length === 2) return `${selectedBanks[0].name}, ${selectedBanks[1].name}`;
    return `${selectedBanks.length} Bank Dipilih`;
  }, [isAllBanksSelected, selectedBankIds, banks]);

  const isAllSelected = selectedWalletIds === null || (bankFilteredWallets.length > 0 && bankFilteredWallets.every(w => selectedWalletIds.includes(w.id)));

  const handleToggleAll = () => {
    if (isAllSelected) {
      setSelectedWalletIds([]);
    } else {
      setSelectedWalletIds(null);
    }
  };

  const handleToggleWallet = (walletId: string) => {
    if (selectedWalletIds === null) {
      // Currently all selected; unchecking one leaves the rest of bankFilteredWallets
      setSelectedWalletIds(bankFilteredWallets.filter(w => w.id !== walletId).map(w => w.id));
      return;
    }
    if (selectedWalletIds.includes(walletId)) {
      setSelectedWalletIds(selectedWalletIds.filter(id => id !== walletId));
    } else {
      const next = [...selectedWalletIds, walletId];
      if (bankFilteredWallets.every(w => next.includes(w.id))) {
        setSelectedWalletIds(null);
      } else {
        setSelectedWalletIds(next);
      }
    }
  };

  const groupedByBank = useMemo(() => {
    const groups = new Map<string, {
      bankId: string | null;
      bankName: string;
      bankIcon: string;
      bankLogo: string | null;
      totalBalance: number;
      wallets: Wallet[];
    }>();

    for (const w of filteredWallets) {
      const key = w.bank_id || `standalone-${w.id}`;
      const existing = groups.get(key);
      if (existing) {
        existing.wallets.push(w);
        existing.totalBalance += Number(w.balance || 0);
      } else {
        groups.set(key, {
          bankId: w.bank_id || null,
          bankName: w.bank_name || w.name,
          bankIcon: w.bank_icon || w.icon || 'account_balance',
          bankLogo: w.bank_logo_path || w.logo_path || null,
          totalBalance: Number(w.balance || 0),
          wallets: [w],
        });
      }
    }

    return Array.from(groups.values());
  }, [filteredWallets]);

  const filterSummaryText = useMemo(() => {
    if (isAllSelected) return 'Semua Dompet';
    if (filteredWallets.length === 0) return 'Tidak ada dompet';
    if (filteredWallets.length === 1) return filteredWallets[0].name;
    if (filteredWallets.length === 2) return `${filteredWallets[0].name}, ${filteredWallets[1].name}`;
    return `${filteredWallets.length} Dompet Dipilih`;
  }, [isAllSelected, filteredWallets]);

  // Compute change from last month (simplified — using totals)
  const iconBgMap: Record<string, string> = { liquid: 'bg-secondary-fixed', savings: 'bg-tertiary-fixed', investment: 'bg-primary-fixed', deposit: 'bg-primary-fixed' };
  const iconTextMap: Record<string, string> = { liquid: 'text-on-secondary-fixed', savings: 'text-on-tertiary-fixed', investment: 'text-on-primary-fixed', deposit: 'text-on-primary-fixed' };
  const badgeBgMap: Record<string, string> = { liquid: 'bg-surface-variant', savings: 'bg-tertiary-fixed', investment: 'bg-primary-fixed', deposit: 'bg-primary-fixed' };
  const badgeTextMap: Record<string, string> = { liquid: 'text-on-surface-variant', savings: 'text-on-tertiary-fixed', investment: 'text-on-primary-fixed', deposit: 'text-on-primary-fixed' };
  const badgeLabelMap: Record<string, string> = { liquid: 'Liquid', savings: 'Savings', investment: 'Investment', deposit: 'Deposito' };

  return (
    <div className="flex-1 overflow-y-auto p-margin-mobile md:p-margin-desktop bg-background">
      <div className="w-full">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
          <div>
            <h2 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-on-surface">Dompet Saya</h2>
            <p className="font-body-md text-body-md text-on-surface-variant mt-2">Manage your liquid assets, savings, and investment accounts.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {/* Multi-select Bank Filter */}
            <div className="relative" ref={bankFilterRef}>
              <button
                type="button"
                onClick={() => setIsBankFilterOpen(prev => !prev)}
                className={`border rounded-lg px-4 py-3 font-label-caps text-label-caps flex items-center gap-2 transition-colors shadow-sm ${
                  !isAllBanksSelected
                    ? 'bg-secondary-fixed border-secondary/30 text-on-secondary-fixed'
                    : 'bg-surface-container-lowest border-outline-variant text-on-surface hover:bg-surface-container-low'
                }`}
              >
                <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>account_balance</span>
                <span className="max-w-[140px] truncate">{bankFilterSummaryText}</span>
                <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>
                  {isBankFilterOpen ? 'expand_less' : 'expand_more'}
                </span>
              </button>

              {isBankFilterOpen && (
                <div className="absolute right-0 mt-2 w-64 bg-surface-container-lowest border border-outline-variant rounded-2xl shadow-lg z-40 overflow-hidden">
                  <div className="px-4 py-3 border-b border-outline-variant/50 flex items-center justify-between bg-surface-container-low/50">
                    <span className="font-label-caps text-label-caps text-on-surface-variant uppercase">Filter Bank</span>
                    {!isAllBanksSelected && (
                      <button
                        type="button"
                        onClick={() => setSelectedBankIds(null)}
                        className="font-label-caps text-label-caps text-secondary hover:underline"
                      >
                        Reset
                      </button>
                    )}
                  </div>

                  <div className="max-h-64 overflow-y-auto p-2 flex flex-col gap-0.5">
                    <button
                      type="button"
                      onClick={handleToggleAllBanks}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-surface-container-low transition-colors text-left"
                    >
                      <span
                        className={`material-symbols-outlined shrink-0 ${isAllBanksSelected ? 'text-secondary' : 'text-on-surface-variant'}`}
                        style={{ fontSize: '20px' }}
                      >
                        {isAllBanksSelected ? 'check_box' : 'check_box_outline_blank'}
                      </span>
                      <span className="font-body-md text-sm font-medium text-on-surface">Semua Bank</span>
                    </button>

                    <div className="my-1 border-t border-outline-variant/40 mx-2" />

                    {banks.length === 0 ? (
                      <p className="px-3 py-2.5 font-body-sm text-xs text-on-surface-variant">Belum ada bank.</p>
                    ) : (
                      banks.map(bank => {
                        const checked = isAllBanksSelected || (selectedBankIds?.includes(bank.id) ?? false);
                        return (
                          <button
                            key={bank.id}
                            type="button"
                            onClick={() => handleToggleBank(bank.id)}
                            className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl hover:bg-surface-container-low transition-colors text-left"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span
                                className={`material-symbols-outlined shrink-0 ${checked ? 'text-secondary' : 'text-on-surface-variant'}`}
                                style={{ fontSize: '20px' }}
                              >
                                {checked ? 'check_box' : 'check_box_outline_blank'}
                              </span>
                              <span className="font-body-md text-sm text-on-surface truncate">{bank.name}</span>
                            </div>
                            <span className="font-body-sm text-[11px] text-on-surface-variant shrink-0">
                              {bank.wallet_count ?? 0}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Multi-select Wallet Filter */}
            <div className="relative" ref={filterRef}>
              <button
                type="button"
                onClick={() => setIsFilterOpen(prev => !prev)}
                className={`border rounded-lg px-4 py-3 font-label-caps text-label-caps flex items-center gap-2 transition-colors shadow-sm ${
                  !isAllSelected
                    ? 'bg-secondary-fixed border-secondary/30 text-on-secondary-fixed'
                    : 'bg-surface-container-lowest border-outline-variant text-on-surface hover:bg-surface-container-low'
                }`}
              >
                <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>filter_list</span>
                <span className="max-w-[160px] truncate">{filterSummaryText}</span>
                <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>
                  {isFilterOpen ? 'expand_less' : 'expand_more'}
                </span>
              </button>

              {isFilterOpen && (
                <div className="absolute right-0 mt-2 w-72 bg-surface-container-lowest border border-outline-variant rounded-2xl shadow-lg z-40 overflow-hidden">
                  <div className="px-4 py-3 border-b border-outline-variant/50 flex items-center justify-between bg-surface-container-low/50">
                    <span className="font-label-caps text-label-caps text-on-surface-variant uppercase">Filter Dompet</span>
                    {!isAllSelected && (
                      <button
                        type="button"
                        onClick={() => setSelectedWalletIds(null)}
                        className="font-label-caps text-label-caps text-secondary hover:underline"
                      >
                        Reset
                      </button>
                    )}
                  </div>

                  <div className="max-h-64 overflow-y-auto p-2 flex flex-col gap-0.5">
                    <button
                      type="button"
                      onClick={handleToggleAll}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-surface-container-low transition-colors text-left"
                    >
                      <span
                        className={`material-symbols-outlined shrink-0 ${isAllSelected ? 'text-secondary' : 'text-on-surface-variant'}`}
                        style={{ fontSize: '20px' }}
                      >
                        {isAllSelected ? 'check_box' : 'check_box_outline_blank'}
                      </span>
                      <span className="font-body-md text-sm font-medium text-on-surface">Semua Dompet</span>
                    </button>

                    <div className="my-1 border-t border-outline-variant/40 mx-2" />

                    {bankFilteredWallets.length === 0 ? (
                      <p className="px-3 py-2.5 font-body-sm text-xs text-on-surface-variant">Tidak ada dompet pada bank terpilih.</p>
                    ) : (
                      bankFilteredWallets.map(wallet => {
                        const checked = isAllSelected || (selectedWalletIds?.includes(wallet.id) ?? false);
                        return (
                          <button
                            key={wallet.id}
                            type="button"
                            onClick={() => handleToggleWallet(wallet.id)}
                            className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl hover:bg-surface-container-low transition-colors text-left"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span
                                className={`material-symbols-outlined shrink-0 ${checked ? 'text-secondary' : 'text-on-surface-variant'}`}
                                style={{ fontSize: '20px' }}
                              >
                                {checked ? 'check_box' : 'check_box_outline_blank'}
                              </span>
                              <span className="font-body-md text-sm text-on-surface truncate">{wallet.name}</span>
                            </div>
                            <span className={`px-2 py-0.5 rounded-md font-label-caps text-[10px] shrink-0 ${badgeBgMap[wallet.cluster] || 'bg-surface-variant'} ${badgeTextMap[wallet.cluster] || 'text-on-surface-variant'}`}>
                              {badgeLabelMap[wallet.cluster] || wallet.cluster}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setIsTransferOpen(true)}
              className="bg-surface-container-lowest border border-outline-variant text-on-surface hover:bg-surface-container-low transition-colors rounded-lg px-4 py-3 font-label-caps text-label-caps flex items-center justify-center gap-2 shrink-0 shadow-sm"
            >
              <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>swap_horiz</span>
              Transfer
            </button>

            <button 
              onClick={() => handleOpenAdd(null)}
              className="bg-secondary text-on-secondary hover:bg-on-secondary-fixed-variant transition-colors rounded-lg px-4 py-3 font-label-caps text-label-caps flex items-center justify-center gap-2 shrink-0 shadow-sm"
            >
              <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>add</span>
              Tambah Dompet
            </button>
          </div>
        </div>

        {/* Active Filter Indicator */}
        {!isAllSelected && (
          <div className="flex flex-wrap items-center gap-2 mb-6">
            <span className="font-label-caps text-label-caps text-on-surface-variant uppercase">Filter Aktif:</span>
            {filteredWallets.length === 0 ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg font-body-sm text-xs bg-surface-container text-on-surface-variant border border-outline-variant/60">
                Tidak ada dompet dipilih
              </span>
            ) : (
              filteredWallets.map(w => (
                <span
                  key={w.id}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg font-body-sm text-xs font-medium bg-secondary-fixed text-on-secondary-fixed"
                >
                  {w.name}
                  <button
                    type="button"
                    onClick={() => handleToggleWallet(w.id)}
                    className="hover:opacity-70 transition-opacity leading-none flex items-center"
                    aria-label={`Hapus filter ${w.name}`}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>close</span>
                  </button>
                </span>
              ))
            )}
            <button
              type="button"
              onClick={() => setSelectedWalletIds(null)}
              className="font-label-caps text-label-caps text-secondary hover:underline ml-1"
            >
              Tampilkan Semua
            </button>
          </div>
        )}

        {/* Wallet Summary */}
        <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-6 md:p-8 mb-8 flex flex-col md:flex-row gap-8 justify-between items-center shadow-sm">
          <div className="flex-1 w-full">
            <h3 className="font-label-caps text-label-caps text-on-surface-variant uppercase mb-2">Total Aset</h3>
            <p className="font-display-lg text-[32px] md:text-[40px] font-bold text-on-surface tracking-tight">{formatRp(totalAset)}</p>
          </div>
          
          <div className="w-full md:w-[320px] flex flex-col gap-4 border-t md:border-t-0 md:border-l border-outline-variant/50 pt-6 md:pt-0 md:pl-8">
            <h4 className="font-label-caps text-label-caps text-on-surface-variant uppercase">Komposisi Aset</h4>
            
            <div className="relative flex-1 min-h-[160px] flex items-center justify-center">
              {filteredAllocation.length > 0 ? (
                <>
                  <ResponsiveContainer width="100%" height={160}>
                    <PieChart>
                      <Pie
                        data={filteredAllocation}
                        cx="50%"
                        cy="50%"
                        innerRadius={50}
                        outerRadius={70}
                        paddingAngle={2}
                        dataKey="total"
                        stroke="none"
                      >
                        {filteredAllocation.map((item, index) => {
                          const colors: Record<string, string> = {
                            liquid: '#0284c7', // Blue
                            savings: '#f59e0b', // Yellow
                            investment: '#10b981', // Green
                            deposit: '#8b5cf6', // Purple
                          };
                          return <Cell key={`cell-${index}`} fill={colors[item.cluster] || '#94a3b8'} />;
                        })}
                      </Pie>
                      <Tooltip 
                        content={({ active, payload }) => {
                          if (active && payload && payload.length) {
                            const data = payload[0].payload;
                            return (
                              <div className="bg-surface-container-lowest border border-outline-variant p-2 rounded-lg shadow-md font-body-sm flex flex-col gap-1 z-50">
                                <p className="font-semibold" style={{ color: payload[0].payload.fill }}>{badgeLabelMap[data.cluster] || data.cluster}</p>
                                <p className="text-on-surface">{formatRp(data.total)}</p>
                              </div>
                            );
                          }
                          return null;
                        }} 
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  
                  {/* Center Text */}
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="font-display-md text-xl font-bold text-on-surface">{filteredAllocation.length}</span>
                    <span className="font-label-caps text-[9px] text-on-surface-variant uppercase">Classes</span>
                  </div>
                </>
              ) : (
                <p className="text-[12px] text-on-surface-variant text-center w-full">Belum ada data komposisi aset.</p>
              )}
            </div>
            
            <div className="flex flex-col gap-2 mt-1">
              {filteredAllocation.map(item => {
                const colors: Record<string, string> = {
                  liquid: '#0284c7', // Blue
                  savings: '#f59e0b', // Yellow
                  investment: '#10b981', // Green
                  deposit: '#8b5cf6', // Purple
                };
                return (
                  <div key={item.cluster} className="flex justify-between items-center font-body-sm text-[12px]">
                    <div className="flex items-center gap-2">
                      <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: colors[item.cluster] || '#94a3b8' }}></div> 
                      <span className="text-on-surface">{badgeLabelMap[item.cluster] || item.cluster}</span>
                    </div>
                    <span className="font-semibold text-[13px] text-on-surface">{item.percentage.toFixed(0)}%</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Grid of Wallets */}
        {wallets.length === 0 ? (
          <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-10 text-center">
            <span className="material-symbols-outlined text-on-surface-variant mb-2" style={{ fontSize: '40px' }}>account_balance_wallet</span>
            <p className="font-body-md text-on-surface font-medium">Belum ada dompet</p>
            <p className="font-body-sm text-on-surface-variant mt-1">Tambahkan dompet pertama Anda untuk mulai mencatat aset.</p>
          </div>
        ) : filteredWallets.length === 0 ? (
          <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-10 text-center">
            <span className="material-symbols-outlined text-on-surface-variant mb-2" style={{ fontSize: '40px' }}>filter_alt_off</span>
            <p className="font-body-md text-on-surface font-medium">Tidak ada dompet yang dipilih</p>
            <p className="font-body-sm text-on-surface-variant mt-1">Pilih minimal satu dompet pada filter untuk menampilkan data.</p>
            <button
              type="button"
              onClick={() => {
                setSelectedBankIds(null);
                setSelectedWalletIds(null);
              }}
              className="mt-4 bg-secondary text-on-secondary hover:bg-on-secondary-fixed-variant transition-colors rounded-lg px-4 py-2 font-label-caps text-label-caps"
            >
              Tampilkan Semua Dompet
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-6">
            {groupedByBank.map(group => (
              <div
                key={group.bankId || group.bankName}
                onClick={() => { if (group.bankId) onSelectBank(group.bankId); }}
                className={`bg-surface-container-lowest border border-outline-variant rounded-2xl p-5 md:p-6 shadow-sm transition-all ${group.bankId ? 'cursor-pointer hover:shadow-[0px_8px_24px_rgba(15,23,42,0.06)] hover:border-outline' : ''}`}
              >
                {/* Bank Group Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 mb-5 border-b border-outline-variant/50">
                  <div className="flex items-center gap-3">
                    {group.bankLogo ? (
                      <img src={group.bankLogo} alt={group.bankName} className="w-10 h-10 rounded-xl object-cover border border-outline-variant/50" />
                    ) : (
                      <div className="w-10 h-10 rounded-xl bg-surface-container flex items-center justify-center text-on-surface-variant">
                        <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>{group.bankIcon}</span>
                      </div>
                    )}
                    <div>
                      <h3 className="font-display-md text-lg font-bold text-on-surface">{group.bankName}</h3>
                      <p className="font-body-sm text-xs text-on-surface-variant">
                        {group.wallets.length} Dompet
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-4">
                    <div className="sm:text-right">
                      <span className="block font-label-caps text-[10px] text-on-surface-variant uppercase">Total Saldo Bank</span>
                      <span className="font-display-md text-base font-bold text-on-surface">{formatRp(group.totalBalance)}</span>
                    </div>
                    {group.bankId && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); handleOpenAdd(group.bankId); }}
                        className="px-3 py-2 rounded-lg border border-outline-variant hover:bg-surface-container-low font-label-caps text-[11px] text-on-surface flex items-center gap-1 transition-colors shrink-0"
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>add</span>
                        Kantong
                      </button>
                    )}
                  </div>
                </div>

                {/* Wallets inside this Bank */}
                <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
                  {group.wallets.map(wallet => (
                    <div key={wallet.id} onClick={(e) => e.stopPropagation()}>
                      <WalletCard 
                        icon={wallet.icon}
                        name={wallet.name}
                        typeBadge={badgeLabelMap[wallet.cluster] || wallet.cluster}
                        amount={formatRpShort(wallet.balance)}
                        iconBgClass={iconBgMap[wallet.cluster] || 'bg-surface-container'}
                        iconTextClass={iconTextMap[wallet.cluster] || 'text-on-surface-variant'}
                        badgeBgClass={badgeBgMap[wallet.cluster] || 'bg-surface-variant'}
                        badgeTextClass={badgeTextMap[wallet.cluster] || 'text-on-surface-variant'}
                        logoUrl={wallet.logo_path || wallet.bank_logo_path || undefined}
                        onEdit={() => handleOpenEdit(wallet)}
                        onClick={() => onSelectWallet(wallet.id)}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      
      <WalletFormModal 
        isOpen={isModalOpen} 
        onClose={() => setIsModalOpen(false)} 
        editMode={!!editData}
        initialData={editData}
        banks={banks}
        defaultBankId={defaultBankId}
        onSave={handleSave}
        onDelete={editData ? () => handleDelete(editData.id) : undefined}
      />

      <TransferModal
        isOpen={isTransferOpen}
        onClose={() => setIsTransferOpen(false)}
        wallets={wallets}
        onSuccess={() => {
          refetch();
          refetchBanks();
        }}
      />
    </div>
  );
};

export default Dompet;
