import { useState } from 'react';
import { useApi, formatRp, formatRpShort } from '../hooks/useApi';
import { banksApi, walletsApi, depositsApi } from '../services/api';
import type { Wallet } from '../types';
import WalletCard from '../components/WalletCard';
import WalletFormModal from '../components/modals/WalletFormModal';
import DepositManager from '../components/DepositManager';

interface BankDetailProps {
  bankId: string;
  onBack: () => void;
  onSelectWallet: (id: string) => void;
}

const CLUSTER_LABELS: Record<string, string> = {
  liquid: 'Liquid',
  savings: 'Savings',
  investment: 'Investment',
};

const iconBgMap: Record<string, string> = { liquid: 'bg-secondary-fixed', savings: 'bg-tertiary-fixed', investment: 'bg-primary-fixed' };
const iconTextMap: Record<string, string> = { liquid: 'text-on-secondary-fixed', savings: 'text-on-tertiary-fixed', investment: 'text-on-primary-fixed' };
const badgeBgMap: Record<string, string> = { liquid: 'bg-surface-variant', savings: 'bg-tertiary-fixed', investment: 'bg-primary-fixed' };
const badgeTextMap: Record<string, string> = { liquid: 'text-on-surface-variant', savings: 'text-on-tertiary-fixed', investment: 'text-on-primary-fixed' };

const BankDetail = ({ bankId, onBack, onSelectWallet }: BankDetailProps) => {
  const { data: walletsData, refetch: refetchWallets } = useApi(() => walletsApi.list(), []);
  const { data: banksData, refetch: refetchBanks } = useApi(() => banksApi.list(), []);
  const { data: depositsData, refetch: refetchDeposits } = useApi(() => depositsApi.list(), []);

  const [isWalletModalOpen, setIsWalletModalOpen] = useState(false);
  const [walletEditData, setWalletEditData] = useState<any>(null);
  const [defaultWalletBankId, setDefaultWalletBankId] = useState<string | null>(null);
  const [isToggling, setIsToggling] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const banks = banksData || [];
  const allWallets = walletsData?.wallets || [];
  const bank = banks.find(b => b.id === bankId) || null;

  if (!bank) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 gap-3">
        <p className="text-on-surface-variant">Memuat detail bank...</p>
        <button type="button" onClick={onBack} className="text-secondary font-label-caps text-label-caps hover:underline">Kembali ke Dompet</button>
      </div>
    );
  }

  const bankWallets = allWallets.filter(w => w.bank_id === bank.id);
  const totalBalance = bankWallets.reduce((sum, w) => sum + Number(w.balance || 0), 0);
  const depositEnabled = Number(bank.deposit_enabled) === 1;
  const depositsPrincipal = Number(walletsData?.depositsPrincipal || 0);
  const hasOpenDeposit = (depositsData?.deposits || []).some((d: any) =>
    (d.status === 'active' || d.status === 'matured') &&
    (d.bank_id === bank.id || (!d.bank_id && String(d.bank_name || '').toLowerCase() === bank.name.toLowerCase()))
  );
  const showDepositSection = depositEnabled || hasOpenDeposit;

  const refreshAll = () => {
    refetchWallets();
    refetchBanks();
    refetchDeposits();
  };

  const handleToggleDeposit = async () => {
    setErrorMsg(null);
    setIsToggling(true);
    try {
      await banksApi.update(bank.id, { deposit_enabled: depositEnabled ? 0 : 1 } as any);
      refreshAll();
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal mengubah pengaturan deposito');
    } finally {
      setIsToggling(false);
    }
  };

  const handleOpenAddWallet = () => {
    setWalletEditData(null);
    setDefaultWalletBankId(bank.id);
    setIsWalletModalOpen(true);
  };

  const handleOpenEditWallet = (wallet: Wallet) => {
    setWalletEditData(wallet);
    setDefaultWalletBankId(wallet.bank_id ?? bank.id);
    setIsWalletModalOpen(true);
  };

  const handleSaveWallet = async (data: any) => {
    try {
      if (walletEditData) {
        await walletsApi.update(walletEditData.id, data);
      } else {
        await walletsApi.create({ ...data, bank_id: data.bank_id || bank.id });
      }
      setIsWalletModalOpen(false);
      setWalletEditData(null);
      refreshAll();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleDeleteWallet = async (id: string) => {
    if (!confirm('Hapus dompet ini?')) return;
    try {
      await walletsApi.delete(id);
      setIsWalletModalOpen(false);
      setWalletEditData(null);
      refreshAll();
    } catch (err: any) {
      alert(err.message);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-margin-mobile md:p-margin-desktop bg-background w-full">
      <div className="w-full flex flex-col gap-6 pb-12">
        {/* Back */}
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-2 text-on-surface-variant hover:text-on-surface transition-colors w-fit font-label-caps text-label-caps"
        >
          <span className="material-symbols-outlined text-[18px]">arrow_back</span>
          Kembali ke Dompet
        </button>

        {/* Header Bank */}
        <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-6 shadow-sm flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="flex items-center gap-4">
            {bank.logo_path ? (
              <div className="w-14 h-14 rounded-2xl border border-outline-variant/40 overflow-hidden bg-white flex items-center justify-center p-1.5 shrink-0 shadow-sm">
                <img src={bank.logo_path} alt={bank.name} className="w-full h-full object-contain" />
              </div>
            ) : (
              <div className="w-14 h-14 rounded-2xl bg-surface-container flex items-center justify-center text-on-surface-variant shrink-0">
                <span className="material-symbols-outlined" style={{ fontSize: '28px' }}>{bank.icon || 'account_balance'}</span>
              </div>
            )}
            <div>
              <h2 className="font-display-lg-mobile md:font-display-lg text-[24px] md:text-[28px] font-bold text-on-surface">{bank.name}</h2>
              <p className="font-body-md text-body-md text-on-surface-variant mt-0.5">
                {bankWallets.length} Dompet · Total saldo bank <span className="font-semibold text-on-surface">{formatRp(totalBalance)}</span>
              </p>
              {depositsPrincipal > 0 && (
                <p className="text-[12px] text-on-surface-variant mt-0.5">Termasuk pokok deposito aktif (semua bank): {formatRp(depositsPrincipal)}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={handleOpenAddWallet}
            className="bg-secondary text-on-secondary hover:bg-on-secondary-fixed-variant transition-colors rounded-lg px-4 py-3 font-label-caps text-label-caps flex items-center justify-center gap-2 shrink-0 shadow-sm"
          >
            <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>add</span>
            Tambah Kantong
          </button>
        </div>

        {/* Semua Dompet */}
        <section>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-headline-md text-headline-md text-on-surface">Semua Dompet</h3>
              <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">Semua kantong dana yang terdaftar di {bank.name}.</p>
            </div>
          </div>
          {bankWallets.length === 0 ? (
            <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-8 text-center">
              <span className="material-symbols-outlined text-on-surface-variant mb-1" style={{ fontSize: '36px' }}>account_balance_wallet</span>
              <p className="font-body-md text-on-surface font-medium">Belum ada dompet di bank ini</p>
              <p className="font-body-sm text-on-surface-variant mt-1">Klik Tambah Kantong untuk membuat dompet baru.</p>
            </div>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
              {bankWallets.map(wallet => (
                <WalletCard
                  key={wallet.id}
                  icon={wallet.icon}
                  name={wallet.name}
                  typeBadge={CLUSTER_LABELS[wallet.cluster] || wallet.cluster}
                  amount={formatRpShort(wallet.balance)}
                  iconBgClass={iconBgMap[wallet.cluster] || 'bg-surface-container'}
                  iconTextClass={iconTextMap[wallet.cluster] || 'text-on-surface-variant'}
                  badgeBgClass={badgeBgMap[wallet.cluster] || 'bg-surface-variant'}
                  badgeTextClass={badgeTextMap[wallet.cluster] || 'text-on-surface-variant'}
                  logoUrl={wallet.logo_path || bank.logo_path || undefined}
                  onEdit={() => handleOpenEditWallet(wallet)}
                  onClick={() => onSelectWallet(wallet.id)}
                />
              ))}
            </div>
          )}
        </section>

        {/* Toggle Deposito per Bank */}
        <div className="flex items-center justify-between gap-4 bg-surface-container-lowest border border-outline-variant rounded-2xl p-5 shadow-sm">
          <div className="flex items-start gap-3">
            {bank.logo_path ? (
              <img src={bank.logo_path} alt={bank.name} className="w-10 h-10 rounded-xl object-cover border border-outline-variant/40 shrink-0" />
            ) : (
              <span className="material-symbols-outlined text-secondary mt-0.5">savings</span>
            )}
            <div>
              <h3 className="font-title-md text-[15px] font-semibold text-on-surface">Fitur Deposito di {bank.name}</h3>
              <p className="text-[13px] text-on-surface-variant mt-0.5 max-w-xl">
                Aktifkan untuk menampilkan bagian Deposito di bank ini. Jika dinonaktifkan, bagian Deposito disembunyikan tanpa menghapus data. Deposito aktif tetap dapat dilihat dan dicairkan.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={depositEnabled}
            aria-label={`Aktivasi Deposito ${bank.name}`}
            disabled={isToggling}
            onClick={handleToggleDeposit}
            className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none disabled:opacity-60 ${
              depositEnabled ? 'bg-secondary' : 'bg-surface-variant'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                depositEnabled ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {errorMsg && <p className="text-xs text-error bg-error-container/20 border border-error/30 rounded-lg px-3 py-2">{errorMsg}</p>}

        {/* Bagian Deposito */}
        {showDepositSection && (
          <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5 md:p-6 shadow-sm">
            <DepositManager
              bankId={bank.id}
              bankName={bank.name}
              bankLogo={bank.logo_path}
              enabled={depositEnabled}
              wallets={allWallets}
              onRefreshWallets={refreshAll}
            />
          </div>
        )}
      </div>

      <WalletFormModal
        isOpen={isWalletModalOpen}
        onClose={() => { setIsWalletModalOpen(false); setWalletEditData(null); }}
        editMode={!!walletEditData}
        initialData={walletEditData}
        banks={banks}
        defaultBankId={defaultWalletBankId}
        onSave={handleSaveWallet}
        onDelete={walletEditData ? () => handleDeleteWallet(walletEditData.id) : undefined}
      />
    </div>
  );
};

export default BankDetail;
