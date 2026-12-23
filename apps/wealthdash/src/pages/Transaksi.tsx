import { useState, useEffect } from 'react';
import { useApi } from '../hooks/useApi';
import { transactionsApi } from '../services/api';
import type { TransactionFilters, FeatureFlags } from '../types';
import TransactionFilterBar from '../components/TransactionFilterBar';
import TransactionCharts from '../components/TransactionCharts';
import TransactionDashboard from '../components/TransactionDashboard';
import TransactionFullTable from '../components/TransactionFullTable';
import TransactionEmptyState from '../components/TransactionEmptyState';
import ObligationManager from '../components/ObligationManager';

interface TransaksiProps {
  onOpenTransaction: () => void;
  onEditTransaction: (tx: any) => void;
  onViewCategories: () => void;
  refreshTrigger?: number;
  features: FeatureFlags;
  section: 'riwayat' | 'kewajiban';
  onSectionChange: (section: 'riwayat' | 'kewajiban') => void;
  onDataChanged?: () => void;
}

const Transaksi = ({
  onOpenTransaction,
  onEditTransaction,
  onViewCategories,
  refreshTrigger,
  features,
  section,
  onSectionChange,
  onDataChanged,
}: TransaksiProps) => {
  const [filters, setFilters] = useState<TransactionFilters>({ page: 1, limit: 20 });

  const { data: txData, refetch } = useApi(
    () => transactionsApi.list(filters),
    [JSON.stringify(filters)]
  );

  // Refetch when refreshTrigger changes (e.g. after saving a transaction from modal)
  useEffect(() => {
    if (refreshTrigger !== undefined && refreshTrigger > 0) {
      refetch();
    }
  }, [refreshTrigger]);

  const handleDelete = async (id: string) => {
    if (!confirm('Hapus transaksi ini? Saldo dompet akan dihitung ulang.')) return;
    try {
      await transactionsApi.delete(id);
      refetch();
      onDataChanged?.();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleFilterChange = (newFilters: Partial<TransactionFilters>) => {
    setFilters(prev => ({ ...prev, ...newFilters, page: 1 }));
  };

  const handlePageChange = (page: number) => {
    setFilters(prev => ({ ...prev, page }));
  };

  const hasObligationFeatures = features.debts || features.split_bills || features.paylater;

  return (
    <div className="flex-1 overflow-y-auto p-margin-mobile md:p-margin-desktop mb-20 md:mb-0 w-full flex flex-col gap-5">
      {/* Header */}
      <header className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="font-display-lg-mobile md:font-display-lg text-display-lg-mobile md:text-display-lg text-on-surface">Transaksi</h2>
          <p className="font-body-md text-body-md text-on-surface-variant mt-1">
            Pusat pencatatan seluruh aktivitas keuangan Anda.
          </p>
        </div>
        <button 
          onClick={onOpenTransaction}
          className="hidden md:flex items-center gap-2 bg-secondary hover:bg-secondary-container transition-colors text-on-secondary hover:text-on-secondary-container font-label-caps text-label-caps px-5 py-2.5 rounded-lg font-semibold shadow-sm"
        >
          <span className="material-symbols-outlined text-[18px]">add</span>
          Tambah Transaksi
        </button>
      </header>

      {/* Section Tabs */}
      {hasObligationFeatures && (
        <div className="flex gap-2 border-b border-outline-variant/40 pb-2">
          <button
            onClick={() => onSectionChange('riwayat')}
            className={`px-4 py-2 rounded-lg font-label-caps text-label-caps flex items-center gap-2 transition-colors ${
              section === 'riwayat'
                ? 'bg-secondary text-on-secondary shadow-sm'
                : 'text-on-surface-variant hover:bg-surface-container'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">receipt_long</span>
            Riwayat Transaksi
          </button>
          <button
            onClick={() => onSectionChange('kewajiban')}
            className={`px-4 py-2 rounded-lg font-label-caps text-label-caps flex items-center gap-2 transition-colors ${
              section === 'kewajiban'
                ? 'bg-secondary text-on-secondary shadow-sm'
                : 'text-on-surface-variant hover:bg-surface-container'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">handshake</span>
            Utang, Piutang & Tagihan
          </button>
        </div>
      )}

      {section === 'kewajiban' && hasObligationFeatures ? (
        <ObligationManager features={features} onDataChanged={onDataChanged} />
      ) : (
        <>
          {/* Summary Charts */}
          <TransactionCharts onViewCategories={onViewCategories} filters={filters} />

          {/* Monthly Cash Flow & Category Trend Dashboard */}
          <TransactionDashboard filters={filters} />

          {/* Filter Bar */}
          <TransactionFilterBar 
            filters={filters}
            onFilterChange={handleFilterChange}
          />

          {/* Content */}
          <div className="flex-1">
            {txData && txData.transactions.length > 0 ? (
              <TransactionFullTable 
                transactions={txData.transactions}
                pagination={txData.pagination}
                onEdit={onEditTransaction} 
                onDelete={handleDelete}
                onPageChange={handlePageChange}
              />
            ) : (
              <TransactionEmptyState />
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default Transaksi;
