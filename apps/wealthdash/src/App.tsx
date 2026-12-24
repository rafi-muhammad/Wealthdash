import { useState, useCallback, useEffect } from 'react';
import Sidebar from './components/Sidebar';
import MobileHeader from './components/MobileHeader';
import Dashboard from './pages/Dashboard';
import Analytics from './pages/Analytics';
import Investasi from './pages/Investasi';
import Tabungan from './pages/Tabungan';
import Transaksi from './pages/Transaksi';
import Dompet from './pages/Dompet';
import Settings from './pages/Settings';
import WalletDetail from './pages/WalletDetail';
import BankDetail from './pages/BankDetail';
import Kategori from './pages/Kategori';
import Anggaran from './pages/Anggaran';
import TransactionModal from './components/modals/TransactionModal';
import { settingsApi } from './services/api';
import { featuresFromSettings, type FeatureFlags } from './types';

const DEFAULT_FEATURES: FeatureFlags = {
  debts: true,
  split_bills: true,
  paylater: true,
  subscriptions: true,
  recurring_templates: true,
  reminders: true,
};

function App() {
  const [activeTab, setActiveTab] = useState('Dashboard');
  const [selectedWalletId, setSelectedWalletId] = useState<string | null>(null);
  const [selectedBankId, setSelectedBankId] = useState<string | null>(null);
  const [isTransactionModalOpen, setIsTransactionModalOpen] = useState(false);
  const [transactionEditData, setTransactionEditData] = useState<any>(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [features, setFeatures] = useState<FeatureFlags>(DEFAULT_FEATURES);
  const [transaksiSection, setTransaksiSection] = useState<'riwayat' | 'kewajiban'>('riwayat');

  useEffect(() => {
    settingsApi.get().then(s => {
      if (s) setFeatures(featuresFromSettings(s));
    }).catch(() => {});
  }, []);

  const handleSelectWallet = (id: string) => {
    setSelectedWalletId(id);
    setActiveTab('WalletDetail');
  };

  const handleSelectBank = (id: string) => {
    setSelectedBankId(id);
    setActiveTab('BankDetail');
  };

  const handleOpenTransaction = (txData?: any) => {
    setTransactionEditData(txData || null);
    setIsTransactionModalOpen(true);
  };

  const handleTransactionSaved = useCallback(() => {
    setRefreshTrigger(k => k + 1);
  }, []);

  const handleOpenObligations = () => {
    setTransaksiSection('kewajiban');
    setActiveTab('Transaksi');
  };

  return (
    <>
      <Sidebar activeTab={activeTab} setActiveTab={setActiveTab} />
      <main className="flex-1 flex flex-col min-w-0 md:ml-[280px] overflow-hidden bg-background">
        <MobileHeader onOpenTransaction={() => handleOpenTransaction()} />
        
        {activeTab === 'Dashboard' && (
          <Dashboard
            key={`d-${refreshTrigger}`}
            onOpenTransaction={() => handleOpenTransaction()}
            onViewAllTransactions={() => { setTransaksiSection('riwayat'); setActiveTab('Transaksi'); }}
            onOpenObligations={handleOpenObligations}
            features={features}
          />
        )}
        {activeTab === 'Analitik' && <Analytics key={`a-${refreshTrigger}`} />}
        {activeTab === 'Investasi' && <Investasi key={`inv-${refreshTrigger}`} />}
        {activeTab === 'Anggaran' && (
          <Anggaran
            key={`ag-${refreshTrigger}`}
            features={features}
            onOpenTransaction={() => handleOpenTransaction()}
            onOpenObligations={handleOpenObligations}
            onDataChanged={handleTransactionSaved}
          />
        )}
        {activeTab === 'Tabungan' && <Tabungan key={`tab-${refreshTrigger}`} />}
        {activeTab === 'Transaksi' && (
          <Transaksi
            refreshTrigger={refreshTrigger}
            features={features}
            section={transaksiSection}
            onSectionChange={setTransaksiSection}
            onOpenTransaction={() => handleOpenTransaction()}
            onEditTransaction={handleOpenTransaction}
            onViewCategories={() => setActiveTab('Kategori')}
            onDataChanged={handleTransactionSaved}
          />
        )}
        {activeTab === 'Kategori' && <Kategori onBack={() => setActiveTab('Transaksi')} />}
        {activeTab === 'Dompet' && <Dompet key={`dm-${refreshTrigger}`} onSelectWallet={handleSelectWallet} onSelectBank={handleSelectBank} />}
        {activeTab === 'BankDetail' && selectedBankId && (
          <BankDetail
            key={`bd-${selectedBankId}-${refreshTrigger}`}
            bankId={selectedBankId}
            onBack={() => setActiveTab('Dompet')}
            onSelectWallet={handleSelectWallet}
          />
        )}
        {activeTab === 'WalletDetail' && selectedWalletId && (
          <WalletDetail 
            key={`wd-${refreshTrigger}`}
            walletId={selectedWalletId} 
            onBack={() => setActiveTab('Dompet')} 
            onOpenTransaction={() => handleOpenTransaction()} 
            onEditTransaction={handleOpenTransaction}
          />
        )}
        {activeTab === 'Settings' && (
          <Settings onFeaturesChange={setFeatures} />
        )}
        {activeTab !== 'Dashboard' && activeTab !== 'Analitik' && activeTab !== 'Investasi' && activeTab !== 'Tabungan' && activeTab !== 'Transaksi' && activeTab !== 'Dompet' && activeTab !== 'WalletDetail' && activeTab !== 'BankDetail' && activeTab !== 'Kategori' && activeTab !== 'Anggaran' && activeTab !== 'Settings' && (
          <div className="flex-1 flex items-center justify-center p-8 text-on-surface-variant">
            <p>Halaman {activeTab} sedang dalam pengembangan.</p>
          </div>
        )}
      </main>

      <TransactionModal 
        isOpen={isTransactionModalOpen} 
        onClose={() => setIsTransactionModalOpen(false)} 
        editMode={!!transactionEditData}
        initialData={transactionEditData}
        features={features}
        lockedWalletId={activeTab === 'WalletDetail' && selectedWalletId ? selectedWalletId : undefined}
        onSaved={handleTransactionSaved}
      />
    </>
  );
}

export default App;
