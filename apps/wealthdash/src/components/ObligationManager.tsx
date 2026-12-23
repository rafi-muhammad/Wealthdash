import { useState, useMemo } from 'react';
import { useApi, formatRp, formatNumberString, parseNumberString } from '../hooks/useApi';
import { obligationsApi, paylaterApi, splitBillsApi, walletsApi, categoriesApi, peopleApi } from '../services/api';
import type { FeatureFlags } from '../types';
import ModalOverlay from './modals/ModalOverlay';

type SubTab = 'utang' | 'piutang' | 'patungan' | 'paylater' | 'riwayat';

interface ObligationManagerProps {
  features: FeatureFlags;
  onDataChanged?: () => void;
  focusDirection?: 'debt' | 'receivable';
}

const sourceLabelMap: Record<string, string> = {
  personal: 'Personal',
  split_bill: 'Patungan',
  paylater: 'PayLater',
  subscription: 'Subscription',
};

const obligationStatusLabel = (status?: string | null) => {
  if (status === 'paid') return 'Lunas';
  if (status === 'partial') return 'Dibayar Sebagian';
  return 'Belum Dibayar';
};

const obligationStatusPill = (status?: string | null) => {
  if (status === 'paid') return 'bg-primary-fixed text-on-primary-fixed';
  if (status === 'partial') return 'bg-secondary-fixed text-on-secondary-fixed';
  return 'bg-tertiary-fixed text-on-tertiary-fixed';
};

const directionPill = (direction?: string | null) =>
  direction === 'debt'
    ? 'bg-error-container text-on-error-container'
    : 'bg-secondary-fixed text-on-secondary-fixed';

/**
 * Patungan dianggap lunas jika semua peserta sudah selesai:
 * pembayar dianggap beres, peserta dengan kewajiban harus berstatus lunas,
 * dan peserta tanpa kewajiban harus sudah membayar porsinya.
 */
const isSplitBillSettled = (sb: any): boolean => {
  const participants = sb?.participants || [];
  if (participants.length === 0) return false;
  return participants.every((p: any) => {
    const isPayer = sb.payer_is_self ? !!p.is_self : p.name === sb.payer_name;
    if (isPayer) return true;
    if (p.obligation_id) {
      return p.ob_status === 'paid' || (p.ob_total_amount != null && p.ob_paid_amount >= p.ob_total_amount);
    }
    return p.share_amount > 0 ? p.paid_amount >= p.share_amount : true;
  });
};

/** Nama kategori pengeluaran yang dipakai sebuah kewajiban. */
const obligationCategoryLabel = (ob: any): string | null => {
  if (!ob) return null;
  if (ob.category_name) return ob.category_name;
  if (ob.source_type === 'paylater') return 'Cicilan & PayLater';
  if (ob.source_type === 'split_bill') return 'Patungan';
  if (ob.source_type === 'subscription') return 'Langganan';
  if (ob.source_type === 'personal' && ob.direction === 'debt') return 'Pembayaran Utang';
  if (ob.source_type === 'personal' && ob.direction === 'receivable') return 'Pemberian Piutang';
  return null;
};

const statusBadge = (status: string, dueDate?: string | null) => {
  const today = new Date().toISOString().split('T')[0];
  if (status === 'paid') {
    return <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-primary-fixed text-on-primary-fixed">Lunas</span>;
  }
  if (dueDate && dueDate < today) {
    return <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-error-container text-on-error-container">Terlambat</span>;
  }
  if (dueDate && dueDate === today) {
    return <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-tertiary-fixed text-on-tertiary-fixed">Jatuh Tempo</span>;
  }
  if (status === 'partial') {
    return <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-secondary-fixed text-on-secondary-fixed">Dibayar Sebagian</span>;
  }
  return <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-surface-variant text-on-surface-variant">Belum Dibayar</span>;
};

const inputClass = 'w-full bg-surface-container-lowest border border-outline-variant/50 rounded-lg py-2.5 px-4 text-sm';
const primaryBtn = 'px-4 py-2.5 rounded-lg bg-secondary text-on-secondary hover:opacity-90 font-label-caps text-label-caps';
const secondaryBtn = 'px-4 py-2.5 rounded-lg border border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low font-label-caps text-label-caps text-on-surface';

const ObligationManager = ({ features, onDataChanged, focusDirection = 'debt' }: ObligationManagerProps) => {
  const availableTabs = useMemo(() => {
    const tabs: { id: SubTab; label: string; icon: string }[] = [];
    if (features.debts) {
      tabs.push({ id: 'utang', label: 'Utang', icon: 'arrow_upward' });
      tabs.push({ id: 'piutang', label: 'Piutang', icon: 'arrow_downward' });
    }
    if (features.split_bills) tabs.push({ id: 'patungan', label: 'Patungan', icon: 'groups' });
    if (features.paylater) tabs.push({ id: 'paylater', label: 'PayLater & Cicilan', icon: 'credit_score' });
    tabs.push({ id: 'riwayat', label: 'Riwayat Pembayaran', icon: 'history' });
    return tabs;
  }, [features]);

  const initialTab: SubTab = focusDirection === 'receivable' && features.debts ? 'piutang' : (availableTabs[0]?.id || 'riwayat');
  const [activeSubTab, setActiveSubTab] = useState<SubTab>(initialTab);

  const { data: debtsData, refetch: refetchDebts } = useApi(() => obligationsApi.list({ direction: 'debt' }), []);
  const { data: receivablesData, refetch: refetchReceivables } = useApi(() => obligationsApi.list({ direction: 'receivable' }), []);
  const { data: paymentsData, refetch: refetchPayments } = useApi(() => obligationsApi.payments(), []);
  const { data: paylaterAccountsData, refetch: refetchPaylaterAccounts } = useApi(() => paylaterApi.accounts(), []);
  const { data: paylaterInstallmentsData, refetch: refetchInstallments } = useApi(() => paylaterApi.installments(), []);
  const { data: paylaterPurchasesData, refetch: refetchPurchases } = useApi(() => paylaterApi.purchases(), []);
  const { data: splitBillsData, refetch: refetchSplitBills } = useApi(() => splitBillsApi.list(), []);
  const { data: walletsData, refetch: refetchWallets } = useApi(() => walletsApi.list(), []);
  const { data: categoriesData } = useApi(() => categoriesApi.list(), []);
  const { data: peopleData, refetch: refetchPeople } = useApi(() => peopleApi.list(), []);

  const debts = debtsData || [];
  const receivables = receivablesData || [];
  const payments = paymentsData || [];
  const paylaterAccounts = paylaterAccountsData || [];
  const paylaterInstallments = paylaterInstallmentsData || [];
  const paylaterPurchases = paylaterPurchasesData || [];
  const splitBills = splitBillsData || [];
  const wallets = walletsData?.wallets || [];
  const expenseCategories = categoriesData?.expense || [];
  const people = peopleData || [];

  const refetchAll = () => {
    refetchDebts();
    refetchReceivables();
    refetchPayments();
    refetchPaylaterAccounts();
    refetchInstallments();
    refetchPurchases();
    refetchSplitBills();
    refetchWallets();
    refetchPeople();
    onDataChanged?.();
  };

  // ── Category filter ───────────────────────────────────────
  const [statusFilter, setStatusFilter] = useState('');
  const filterByStatus = (list: any[]) => {
    if (!statusFilter) return list;
    const today = new Date().toISOString().split('T')[0];
    if (statusFilter === 'overdue') return list.filter(o => o.status !== 'paid' && o.due_date && o.due_date < today);
    return list.filter(o => o.status === statusFilter);
  };

  // ── Selection / batch pay ─────────────────────────────────
  const [selectedDebtIds, setSelectedDebtIds] = useState<string[]>([]);
  const [batchWalletId, setBatchWalletId] = useState('');
  const [isBatchModalOpen, setIsBatchModalOpen] = useState(false);

  const selectedDebts = useMemo(
    () => debts.filter((d: any) => selectedDebtIds.includes(d.id) && d.status !== 'paid'),
    [debts, selectedDebtIds]
  );
  const selectedDebtsTotal = useMemo(
    () => selectedDebts.reduce((s: number, d: any) => s + (d.total_amount - d.paid_amount), 0),
    [selectedDebts]
  );
  const batchGroups = useMemo(() => {
    const map = new Map<string, { counterparty: string; total: number; items: any[] }>();
    for (const d of selectedDebts) {
      const key = String(d.counterparty || '');
      const g = map.get(key) || { counterparty: key, total: 0, items: [] as any[] };
      g.total += d.total_amount - d.paid_amount;
      g.items.push(d);
      map.set(key, g);
    }
    return Array.from(map.values());
  }, [selectedDebts]);

  // ── Single pay modal ──────────────────────────────────────
  const [payTarget, setPayTarget] = useState<any>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payFee, setPayFee] = useState('');
  const [payWalletId, setPayWalletId] = useState('');
  const [payNote, setPayNote] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().split('T')[0]);

  const openPay = (target: any) => {
    setPayTarget(target);
    setPayAmount(String(target.total_amount - target.paid_amount));
    setPayFee('');
    setPayWalletId(wallets[0]?.id || '');
    setPayNote('');
    setPayDate(new Date().toISOString().split('T')[0]);
  };

  const handleSinglePay = async () => {
    if (!payTarget) return;
    const amt = parseNumberString(payAmount);
    if (!amt || amt <= 0) {
      alert('Nominal tidak valid');
      return;
    }
    try {
      await obligationsApi.pay(payTarget.id, {
        amount: amt,
        fee: parseNumberString(payFee) || 0,
        wallet_id: payWalletId || null,
        date: payDate,
        note: payNote.trim() || undefined,
      });
      setPayTarget(null);
      refetchAll();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleBatchPay = async () => {
    if (selectedDebts.length === 0) return;
    try {
      await obligationsApi.batchPay({
        items: selectedDebts.map((d: any) => ({
          obligation_id: d.id,
          amount: d.total_amount - d.paid_amount,
        })),
        wallet_id: batchWalletId || null,
      });
      setSelectedDebtIds([]);
      setIsBatchModalOpen(false);
      refetchAll();
    } catch (err: any) {
      alert(err.message);
    }
  };

  // ── Obligation create/edit modal ──────────────────────────
  const [obModalDir, setObModalDir] = useState<'debt' | 'receivable' | null>(null);
  const [obEditId, setObEditId] = useState<string | null>(null);
  const [obCounterparty, setObCounterparty] = useState('');
  const [obTitle, setObTitle] = useState('');
  const [obAmount, setObAmount] = useState('');
  const [obDate, setObDate] = useState(new Date().toISOString().split('T')[0]);
  const [obDueDate, setObDueDate] = useState('');
  const [obWalletId, setObWalletId] = useState('');
  const [obDescription, setObDescription] = useState('');
  const [obNote, setObNote] = useState('');
  const [obCategoryId, setObCategoryId] = useState('');
  const [obCanEditCategory, setObCanEditCategory] = useState(false);
  const [obEditSourceType, setObEditSourceType] = useState<string | null>(null);

  const openObligationModal = (direction: 'debt' | 'receivable', existing?: any) => {
    if (existing && existing.source_type !== 'personal') return;
    setObModalDir(direction);
    setObEditId(existing?.id || null);
    setObCounterparty(existing?.counterparty || '');
    setObTitle(existing?.title || '');
    setObAmount(existing ? String(existing.total_amount) : '');
    setObDate(existing?.date || new Date().toISOString().split('T')[0]);
    setObDueDate(existing?.due_date || '');
    setObWalletId(existing?.wallet_id || '');
    setObDescription(existing?.description || '');
    setObNote(existing?.note || '');
    setObCategoryId(existing?.category_id || '');
    setObEditSourceType(existing?.source_type || null);
    setObCanEditCategory(direction === 'debt' && (!existing || existing.source_type === 'personal'));
  };

  const handleSaveObligation = async () => {
    if (!obModalDir || !obCounterparty.trim() || !obTitle.trim() || !obAmount) {
      alert('Lengkapi pihak, judul, dan nominal.');
      return;
    }
    const payload: any = {
      direction: obModalDir,
      counterparty: obCounterparty.trim(),
      title: obTitle.trim(),
      description: obDescription.trim() || null,
      note: obNote.trim() || null,
      total_amount: parseNumberString(obAmount),
      date: obDate,
      due_date: obDueDate || null,
      wallet_id: obWalletId || null,
    };
    if (obCanEditCategory) {
      payload.category_id = obCategoryId || null;
    }
    try {
      if (obEditId) {
        await obligationsApi.update(obEditId, payload);
      } else {
        await obligationsApi.create(payload);
      }
      setObModalDir(null);
      refetchAll();
    } catch (err: any) {
      alert(err.message);
    }
  };

  // ── Detail modal ──────────────────────────────────────────
  const [detailData, setDetailData] = useState<any>(null);
  const [splitDetail, setSplitDetail] = useState<any>(null);
  const [showSettledSplitBills, setShowSettledSplitBills] = useState(false);
  const openDetail = async (id: string) => {
    try {
      const data = await obligationsApi.get(id);
      setDetailData(data);
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleDeleteObligation = async (ob: any) => {
    if (ob.source_type !== 'personal') {
      alert(`Data ini berasal dari ${sourceLabelMap[ob.source_type] || 'fitur lain'}. Ubah atau hapus melalui menu sumbernya.`);
      return;
    }
    const hasPayments = ob.payment_count > 0 || ob.paid_amount > 0;
    const message = hasPayments
      ? `Hapus "${ob.title}"? Riwayat pembayaran dan transaksi terkait akan dibalik dan saldo dompet dihitung ulang.`
      : `Hapus "${ob.title}"?`;
    if (!confirm(message)) return;
    try {
      await obligationsApi.delete(ob.id);
      setDetailData(null);
      setSelectedDebtIds(prev => prev.filter(id => id !== ob.id));
      refetchAll();
    } catch (err: any) {
      alert(err.message);
    }
  };

  // ── PayLater accounts ─────────────────────────────────────
  const [isPlAccOpen, setIsPlAccOpen] = useState(false);
  const [plAccEditId, setPlAccEditId] = useState<string | null>(null);
  const [plProvider, setPlProvider] = useState('');
  const [plAccName, setPlAccName] = useState('');
  const [plLimit, setPlLimit] = useState('');
  const [plDueDay, setPlDueDay] = useState('15');
  const [plAccWalletId, setPlAccWalletId] = useState('');

  const openPlAccountModal = (acc?: any) => {
    setPlAccEditId(acc?.id || null);
    setPlProvider(acc?.provider || '');
    setPlAccName(acc?.account_name || '');
    setPlLimit(acc?.credit_limit ? String(acc.credit_limit) : '');
    setPlDueDay(String(acc?.due_day || 15));
    setPlAccWalletId(acc?.wallet_id || '');
    setIsPlAccOpen(true);
  };

  const handleSavePaylaterAccount = async () => {
    if (!plProvider.trim() || !plAccName.trim()) {
      alert('Penyedia dan nama akun wajib diisi.');
      return;
    }
    const payload = {
      provider: plProvider.trim(),
      account_name: plAccName.trim(),
      credit_limit: plLimit ? parseNumberString(plLimit) : null,
      due_day: parseInt(plDueDay, 10) || 15,
      wallet_id: plAccWalletId || null,
    };
    try {
      if (plAccEditId) await paylaterApi.updateAccount(plAccEditId, payload);
      else await paylaterApi.createAccount(payload);
      setIsPlAccOpen(false);
      refetchAll();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleDeletePaylaterAccount = async (acc: any) => {
    if (!confirm(`Hapus akun PayLater "${acc.provider} - ${acc.account_name}"? Semua pembelian dan jadwal cicilannya akan dibatalkan dan pencatatan terkait dibalik.`)) return;
    try {
      await paylaterApi.deleteAccount(acc.id);
      refetchAll();
    } catch (err: any) {
      alert(err.message);
    }
  };

  // ── PayLater purchases ────────────────────────────────────
  const [isPlPurchaseOpen, setIsPlPurchaseOpen] = useState(false);
  const [plPurchaseEditId, setPlPurchaseEditId] = useState<string | null>(null);
  const [plPurchaseAccId, setPlPurchaseAccId] = useState('');
  const [plPurchaseTitle, setPlPurchaseTitle] = useState('');
  const [plPrincipal, setPlPrincipal] = useState('');
  const [plInterest, setPlInterest] = useState('');
  const [plTenor, setPlTenor] = useState('3');
  const [plDate, setPlDate] = useState(new Date().toISOString().split('T')[0]);
  const [plWalletId, setPlWalletId] = useState('');
  const [plNote, setPlNote] = useState('');

  const openPurchaseModal = (purchase?: any) => {
    setPlPurchaseEditId(purchase?.id || null);
    setPlPurchaseAccId(purchase?.account_id || paylaterAccounts[0]?.id || '');
    setPlPurchaseTitle(purchase?.title || '');
    setPlPrincipal(purchase ? String(purchase.principal_amount) : '');
    setPlInterest(purchase ? String(purchase.interest_amount) : '');
    setPlTenor(String(purchase?.tenor || 3));
    setPlDate(purchase?.date || new Date().toISOString().split('T')[0]);
    setPlWalletId(purchase?.wallet_id || '');
    setPlNote(purchase?.note || '');
    setIsPlPurchaseOpen(true);
  };

  const handleSavePurchase = async () => {
    if (!plPurchaseAccId || !plPurchaseTitle.trim() || !plPrincipal) {
      alert('Lengkapi akun PayLater, nama transaksi, dan nominal.');
      return;
    }
    const payload = {
      account_id: plPurchaseAccId,
      title: plPurchaseTitle.trim(),
      principal_amount: parseNumberString(plPrincipal),
      interest_amount: plInterest ? parseNumberString(plInterest) : 0,
      tenor: parseInt(plTenor, 10) || 1,
      date: plDate,
      wallet_id: plWalletId || null,
      note: plNote.trim() || null,
    };
    try {
      if (plPurchaseEditId) await paylaterApi.updatePurchase(plPurchaseEditId, payload);
      else await paylaterApi.createPurchase(payload);
      setIsPlPurchaseOpen(false);
      refetchAll();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleDeletePurchase = async (p: any) => {
    if (!confirm(`Hapus pembelian PayLater "${p.title}"? Jadwal cicilan dan transaksi terkait akan dibalik.`)) return;
    try {
      await paylaterApi.deletePurchase(p.id);
      refetchAll();
    } catch (err: any) {
      alert(err.message);
    }
  };

  // ── Split bills ───────────────────────────────────────────
  const [isSplitOpen, setIsSplitOpen] = useState(false);
  const [sbEditId, setSbEditId] = useState<string | null>(null);
  const [sbTitle, setSbTitle] = useState('');
  const [sbCategory, setSbCategory] = useState('');
  const [sbTotal, setSbTotal] = useState('');
  const [sbDate, setSbDate] = useState(new Date().toISOString().split('T')[0]);
  const [sbMethod, setSbMethod] = useState<'equal' | 'custom' | 'percentage'>('equal');
  const [sbWalletId, setSbWalletId] = useState('');
  const [sbPayer, setSbPayer] = useState('self');
  const [sbNote, setSbNote] = useState('');
  const [sbParticipants, setSbParticipants] = useState<{ name: string; share_amount: string }[]>([
    { name: '', share_amount: '' },
  ]);
  const [sbCharges, setSbCharges] = useState<{ name: string; amount: string }[]>([]);

  const openSplitModal = (bill?: any) => {
    setSbEditId(bill?.id || null);
    setSbTitle(bill?.title || '');
    setSbCategory(bill?.category || '');
    setSbTotal(bill ? String(bill.base_amount ?? bill.total_amount) : '');
    setSbCharges(
      Array.isArray(bill?.charges)
        ? bill.charges.map((c: any) => ({ name: c.name || '', amount: String(c.amount ?? '') }))
        : []
    );
    setSbDate(bill?.date || new Date().toISOString().split('T')[0]);
    setSbMethod(bill?.split_method || 'equal');
    setSbWalletId(bill ? (bill.wallet_id || '') : (wallets[0]?.id || ''));
    setSbPayer(bill ? (bill.payer_is_self ? 'self' : (bill.payer_name || 'other')) : 'self');
    setSbNote(bill?.note || '');
    if (bill?.participants) {
      const others = bill.participants.filter((p: any) => !p.is_self);
      setSbParticipants(others.map((p: any) => ({
        name: p.name,
        share_amount: bill.split_method === 'equal' ? '' : String(p.share_amount),
      })));
    } else {
      setSbParticipants([{ name: '', share_amount: '' }]);
    }
    setIsSplitOpen(true);
  };

  const handleSaveSplitBill = async () => {
    const subtotal = parseNumberString(sbTotal);
    const cleanCharges = sbCharges
      .map(c => ({ name: c.name.trim() || 'Biaya Lain', amount: parseNumberString(c.amount) }))
      .filter(c => c.amount > 0);
    const total = subtotal + cleanCharges.reduce((s, c) => s + c.amount, 0);
    if (!sbTitle.trim() || !subtotal || sbParticipants.length < 1) {
      alert('Lengkapi judul, total biaya, dan minimal satu peserta lain.');
      return;
    }
    const payerName = sbPayer === 'self' ? 'Saya' : sbPayer;
    const participants = [
      { name: 'Saya', is_self: true, share_amount: sbMethod === 'percentage' ? undefined : sbMethod === 'custom' ? undefined : 0, paid_amount: 0, is_payer: sbPayer === 'self' },
      ...sbParticipants.map(p => ({
        name: p.name.trim() || 'Peserta',
        is_self: false,
        share_amount: sbMethod === 'equal' ? 0 : (sbMethod === 'percentage' ? parseFloat(p.share_amount) || 0 : parseNumberString(p.share_amount)),
        paid_amount: 0,
        is_payer: p.name.trim() === payerName,
      })),
    ];

    // Untuk metode custom, porsi "Saya" = total - jumlah porsi peserta lain
    if (sbMethod === 'custom') {
      const othersSum = participants.slice(1).reduce((s, p) => s + (Number(p.share_amount) || 0), 0);
      participants[0].share_amount = Math.max(0, total - othersSum) as any;
    }

    const payload = {
      title: sbTitle.trim(),
      category: sbCategory.trim() || null,
      total_amount: subtotal,
      charges: cleanCharges,
      date: sbDate,
      split_method: sbMethod,
      note: sbNote.trim() || null,
      wallet_id: sbWalletId || null,
      participants,
    };

    try {
      if (sbEditId) await splitBillsApi.update(sbEditId, payload);
      else await splitBillsApi.create(payload);
      setIsSplitOpen(false);
      refetchAll();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleDeleteSplitBill = async (bill: any) => {
    if (!confirm(`Hapus patungan "${bill.title}"? Semua data terkait (transaksi porsi pribadi, utang/piutang, riwayat pembayaran) akan ikut dihapus dan saldo dompet dipulihkan.`)) return;
    try {
      await splitBillsApi.delete(bill.id);
      refetchAll();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const sbSubtotalValue = parseNumberString(sbTotal);
  const sbChargesTotal = sbCharges.reduce((s, c) => s + parseNumberString(c.amount), 0);
  const sbGrandTotal = sbSubtotalValue + sbChargesTotal;

  if (availableTabs.length === 0 || (availableTabs.length === 1 && availableTabs[0].id === 'riwayat')) {
    return (
      <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-8 text-center text-sm text-on-surface-variant">
        Semua fitur kewajiban sedang dinonaktifkan. Aktifkan melalui halaman Pengaturan.
      </div>
    );
  }

  const statusFilterControl = (
    <select
      value={statusFilter}
      onChange={e => setStatusFilter(e.target.value)}
      className="bg-surface-container-lowest border border-outline-variant rounded-lg py-2 px-3 text-sm"
    >
      <option value="">Semua Status</option>
      <option value="unpaid">Belum Dibayar</option>
      <option value="partial">Dibayar Sebagian</option>
      <option value="paid">Lunas</option>
      <option value="overdue">Terlambat</option>
    </select>
  );

  const renderObligationList = (list: any[], direction: 'debt' | 'receivable') => {
    const filtered = filterByStatus(list);
    const isDebt = direction === 'debt';
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {statusFilterControl}
            {isDebt && (
              <button
                onClick={() => openObligationModal('debt')}
                className={primaryBtn}
              >
                + Catat Utang
              </button>
            )}
            {!isDebt && (
              <button
                onClick={() => openObligationModal('receivable')}
                className={primaryBtn}
              >
                + Catat Piutang
              </button>
            )}
          </div>
          {isDebt && selectedDebts.length > 0 && (
            <div className="flex items-center gap-3 bg-secondary-fixed/60 border border-secondary/30 rounded-xl px-4 py-2">
              <span className="text-xs text-on-secondary-fixed">
                {selectedDebts.length} dipilih • <strong>{formatRp(selectedDebtsTotal)}</strong>
              </span>
              <button
                onClick={() => {
                  setBatchWalletId(wallets[0]?.id || '');
                  setIsBatchModalOpen(true);
                }}
                className="px-3 py-1.5 rounded-lg bg-secondary text-on-secondary font-label-caps text-[11px]"
              >
                Bayar Terpilih
              </button>
            </div>
          )}
        </div>

        <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl overflow-hidden shadow-sm">
          {filtered.length === 0 ? (
            <p className="p-8 text-center text-sm text-on-surface-variant">
              {isDebt ? 'Tidak ada catatan utang.' : 'Tidak ada catatan piutang.'}
            </p>
          ) : (
            <div className="divide-y divide-outline-variant/40">
              {filtered.map((d: any) => {
                const remaining = d.total_amount - d.paid_amount;
                const checked = selectedDebtIds.includes(d.id);
                return (
                  <div key={d.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-surface-container-low/40">
                    <div className="flex items-start gap-3">
                      {isDebt && d.status !== 'paid' && (
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedDebtIds(prev =>
                              checked ? prev.filter(id => id !== d.id) : [...prev, d.id]
                            )
                          }
                          className="mt-0.5 text-secondary"
                        >
                          <span className="material-symbols-outlined">
                            {checked ? 'check_box' : 'check_box_outline_blank'}
                          </span>
                        </button>
                      )}
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <button onClick={() => openDetail(d.id)} className="font-medium text-on-surface hover:text-secondary">{d.title}</button>
                          <span className="px-2 py-0.5 rounded bg-surface-container text-[11px] text-on-surface-variant">
                            {sourceLabelMap[d.source_type] || d.source_type}
                          </span>
                          {isDebt && obligationCategoryLabel(d) && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface-container-low text-[11px] text-on-surface-variant">
                              <span className="material-symbols-outlined text-[13px]">{d.category_icon || 'sell'}</span>
                              {obligationCategoryLabel(d)}
                            </span>
                          )}
                          {statusBadge(d.status, d.due_date)}
                        </div>
                        <p className="text-xs text-on-surface-variant mt-0.5">
                          {isDebt ? 'Kreditur' : 'Debitur'}: <strong>{d.counterparty}</strong> • Tanggal: {d.date} {d.due_date ? `• Tempo: ${d.due_date}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between lg:justify-end gap-3 flex-wrap">
                      <div className="text-right">
                        <p className={`font-semibold ${isDebt ? 'text-error' : 'text-secondary'}`}>{formatRp(remaining)}</p>
                        {d.paid_amount > 0 && (
                          <p className="text-[11px] text-on-surface-variant">
                            {isDebt ? 'Terbayar' : 'Diterima'} {formatRp(d.paid_amount)} / {formatRp(d.total_amount)}
                          </p>
                        )}
                      </div>
                      {d.status !== 'paid' && (
                        <button onClick={() => openPay(d)} className="px-3 py-1.5 rounded-lg bg-secondary text-on-secondary font-label-caps text-[11px]">
                          {isDebt ? 'Bayar' : 'Terima'}
                        </button>
                      )}
                      {d.source_type === 'personal' ? (
                        <>
                          <button
                            onClick={() => openObligationModal(direction, d)}
                            className="p-1.5 text-on-surface-variant hover:text-secondary hover:bg-secondary/10 rounded"
                            title="Edit"
                          >
                            <span className="material-symbols-outlined text-[18px]">edit</span>
                          </button>
                          <button
                            onClick={() => handleDeleteObligation(d)}
                            className="p-1.5 text-on-surface-variant hover:text-error hover:bg-error/10 rounded"
                            title="Hapus"
                          >
                            <span className="material-symbols-outlined text-[18px]">delete</span>
                          </button>
                        </>
                      ) : (
                        <span
                          className="p-1.5 text-on-surface-variant/60 cursor-help"
                          title={`Dibuat otomatis dari ${sourceLabelMap[d.source_type] || 'fitur lain'}. Kelola melalui menu sumbernya.`}
                        >
                          <span className="material-symbols-outlined text-[18px]">lock</span>
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <datalist id="people-list-ob">
        {people.map((p: any) => <option key={p.id} value={p.name} />)}
      </datalist>
      {/* Sub-navigation */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {availableTabs.map(t => (
          <button
            key={t.id}
            onClick={() => setActiveSubTab(t.id)}
            className={`px-4 py-2.5 rounded-xl font-label-caps text-label-caps flex items-center gap-2 whitespace-nowrap transition-colors ${
              activeSubTab === t.id
                ? 'bg-secondary-fixed text-on-secondary-fixed border border-secondary/30'
                : 'bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:bg-surface-container-low'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">{t.icon}</span>
            {t.label}
          </button>
        ))}
      </div>

      {activeSubTab === 'utang' && features.debts && renderObligationList(debts, 'debt')}
      {activeSubTab === 'piutang' && features.debts && renderObligationList(receivables, 'receivable')}

      {activeSubTab === 'patungan' && features.split_bills && (() => {
        const settledBills = splitBills.filter((sb: any) => isSplitBillSettled(sb));
        const activeBills = splitBills.filter((sb: any) => !isSplitBillSettled(sb));
        const visibleBills = showSettledSplitBills ? splitBills : activeBills;
        return (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {settledBills.length > 0 ? (
              <button
                type="button"
                onClick={() => setShowSettledSplitBills(v => !v)}
                className="flex items-center gap-2 text-xs text-on-surface-variant hover:text-on-surface"
              >
                <span className="material-symbols-outlined text-[18px]">
                  {showSettledSplitBills ? 'check_box' : 'check_box_outline_blank'}
                </span>
                Tampilkan yang sudah lunas ({settledBills.length})
              </button>
            ) : <span />}
            <button onClick={() => openSplitModal()} className={primaryBtn}>+ Buat Patungan</button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visibleBills.length === 0 ? (
              <p className="text-sm text-on-surface-variant">
                {splitBills.length === 0 ? 'Belum ada catatan patungan.' : 'Semua patungan sudah lunas.'}
              </p>
            ) : (
              visibleBills.map((sb: any) => (
                <div key={sb.id} className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5 shadow-sm">
                  <div className="flex justify-between items-start mb-3">
                    <div>
                      <h4 className="font-title-md text-base font-bold text-on-surface">
                        {sb.title}
                        {isSplitBillSettled(sb) && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-primary-fixed text-on-primary-fixed align-middle">Lunas</span>
                        )}
                      </h4>
                      <p className="text-xs text-on-surface-variant">
                        {sb.category || 'Patungan'} • {sb.date} • Dibayar: {sb.payer_is_self ? 'Saya' : (sb.payer_name || 'Pihak lain')}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="font-display-md text-base font-bold text-on-surface mr-1">{formatRp(sb.total_amount)}</span>
                      <button onClick={() => openSplitModal(sb)} className="p-1.5 text-on-surface-variant hover:text-secondary hover:bg-secondary/10 rounded" title="Edit">
                        <span className="material-symbols-outlined text-[18px]">edit</span>
                      </button>
                      <button onClick={() => handleDeleteSplitBill(sb)} className="p-1.5 text-on-surface-variant hover:text-error hover:bg-error/10 rounded" title="Hapus">
                        <span className="material-symbols-outlined text-[18px]">delete</span>
                      </button>
                    </div>
                  </div>
                  {Array.isArray(sb.charges) && sb.charges.length > 0 && (
                    <div className="mb-3 bg-surface-container-low rounded-lg px-3 py-2 text-[11px] text-on-surface-variant flex flex-col gap-1">
                      <div className="flex justify-between">
                        <span>Subtotal</span>
                        <span>{formatRp(sb.base_amount ?? sb.total_amount)}</span>
                      </div>
                      {sb.charges.map((c: any, i: number) => (
                        <div key={i} className="flex justify-between">
                          <span>{c.name}</span>
                          <span>+ {formatRp(c.amount)}</span>
                        </div>
                      ))}
                      <div className="flex justify-between text-on-surface font-semibold pt-1 border-t border-outline-variant/40">
                        <span>Total Tagihan</span>
                        <span>{formatRp(sb.total_amount)}</span>
                      </div>
                    </div>
                  )}
                  <div className="flex flex-col gap-1.5 border-t border-outline-variant/40 pt-3">
                    {(sb.participants || []).map((p: any) => {
                      const isPayer = sb.payer_is_self ? !!p.is_self : p.name === sb.payer_name;
                      return (
                        <div key={p.id} className="flex justify-between items-center text-xs gap-2">
                          <span className="text-on-surface font-medium flex items-center gap-1.5 flex-wrap">
                            <span>{p.name} {p.is_self ? '(Saya)' : ''}</span>
                            {p.obligation_id ? (
                              <>
                                <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${directionPill(p.ob_direction)}`}>
                                  {p.ob_direction === 'debt' ? 'Utang' : 'Piutang'}
                                </span>
                                <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${obligationStatusPill(p.ob_status)}`}>
                                  {obligationStatusLabel(p.ob_status)}
                                </span>
                              </>
                            ) : isPayer ? (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-surface-container text-on-surface-variant">Pembayar</span>
                            ) : p.share_amount > 0 && p.paid_amount >= p.share_amount ? (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-primary-fixed text-on-primary-fixed">Lunas</span>
                            ) : null}
                          </span>
                          <span className="text-on-surface-variant shrink-0">
                            Porsi: {formatRp(p.share_amount)} • Dibayar: {formatRp(p.paid_amount)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-2">
                    <p className="text-[11px] text-on-surface-variant">
                      {sb.payment_count > 0 ? 'Sudah ada pembayaran — nominal & pembagian dikunci.' : 'Belum ada pembayaran.'}
                    </p>
                    <button
                      onClick={() => setSplitDetail(sb)}
                      className="text-[11px] text-secondary font-medium hover:underline flex items-center gap-0.5 shrink-0"
                    >
                      <span className="material-symbols-outlined text-[14px]">receipt_long</span>
                      Detail & riwayat
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
        );
      })()}

      {activeSubTab === 'paylater' && features.paylater && (
        <div className="flex flex-col gap-6">
          <div className="flex flex-wrap gap-3">
            <button onClick={() => openPlAccountModal()} className={secondaryBtn}>+ Tambah Akun PayLater</button>
            <button
              onClick={() => openPurchaseModal()}
              className={primaryBtn}
              disabled={paylaterAccounts.length === 0}
            >
              + Catat Transaksi PayLater
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {paylaterAccounts.map((acc: any) => (
              <div key={acc.id} className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5 shadow-sm">
                <div className="flex justify-between items-start">
                  <div>
                    <span className="font-label-caps text-[11px] text-secondary uppercase">{acc.provider}</span>
                    <h4 className="font-title-md text-base font-bold text-on-surface">{acc.account_name}</h4>
                  </div>
                  <div className="flex items-center gap-1">
                    <button onClick={() => openPlAccountModal(acc)} className="p-1 text-on-surface-variant hover:text-secondary hover:bg-secondary/10 rounded" title="Edit">
                      <span className="material-symbols-outlined text-[16px]">edit</span>
                    </button>
                    <button onClick={() => handleDeletePaylaterAccount(acc)} className="p-1 text-on-surface-variant hover:text-error hover:bg-error/10 rounded" title="Hapus">
                      <span className="material-symbols-outlined text-[16px]">delete</span>
                    </button>
                  </div>
                </div>
                <p className="font-display-md text-xl font-bold text-error mt-3">{formatRp(acc.unpaid_total || 0)}</p>
                <p className="text-xs text-on-surface-variant mt-1">
                  Tempo tgl {acc.due_day} • Bulan ini: {formatRp(acc.due_this_month || 0)}
                  {acc.credit_limit ? ` • Sisa limit: ${formatRp(Math.max(0, acc.credit_limit - (acc.unpaid_total || 0)))}` : ''}
                </p>
              </div>
            ))}
          </div>

          {paylaterPurchases.length > 0 && (
            <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-6 shadow-sm">
              <h3 className="font-title-md text-base font-semibold text-on-surface mb-4">Daftar Pembelian PayLater</h3>
              <div className="divide-y divide-outline-variant/40">
                {paylaterPurchases.map((p: any) => (
                  <div key={p.id} className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-on-surface">{p.title}</p>
                      <p className="text-xs text-on-surface-variant">
                        {p.provider} • {p.date} • {p.tenor}x • Total {formatRp(p.total_amount)} • Terbayar {formatRp(p.paid_total || 0)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button onClick={() => openPurchaseModal(p)} className="p-1.5 text-on-surface-variant hover:text-secondary hover:bg-secondary/10 rounded" title="Edit">
                        <span className="material-symbols-outlined text-[18px]">edit</span>
                      </button>
                      <button onClick={() => handleDeletePurchase(p)} className="p-1.5 text-on-surface-variant hover:text-error hover:bg-error/10 rounded" title="Hapus">
                        <span className="material-symbols-outlined text-[18px]">delete</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-6 shadow-sm">
            <h3 className="font-title-md text-base font-semibold text-on-surface mb-4">Jadwal Cicilan PayLater</h3>
            {paylaterInstallments.length === 0 ? (
              <p className="text-sm text-on-surface-variant">Belum ada jadwal cicilan.</p>
            ) : (
              <div className="divide-y divide-outline-variant/40">
                {paylaterInstallments.map((inst: any) => (
                  <div key={inst.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-on-surface">
                        {inst.purchase_title} (Cicilan {inst.installment_no}/{inst.tenor})
                      </p>
                      <p className="text-xs text-on-surface-variant">
                        {inst.provider} • Jatuh tempo: {inst.due_date} • Pokok {formatRp(inst.principal_part)} + Bunga {formatRp(inst.interest_part)}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <p className="text-sm font-semibold text-on-surface">{formatRp(inst.total_due - inst.paid_amount)}</p>
                        {statusBadge(inst.status, inst.due_date)}
                      </div>
                      {inst.status !== 'paid' && inst.obligation_id && (
                        <button
                          onClick={() => openPay({
                            id: inst.obligation_id,
                            direction: 'debt',
                            source_type: 'paylater',
                            title: `${inst.purchase_title} (Cicilan ${inst.installment_no}/${inst.tenor})`,
                            counterparty: inst.provider,
                            total_amount: inst.total_due,
                            paid_amount: inst.paid_amount,
                          })}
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
        </div>
      )}

      {activeSubTab === 'riwayat' && (
        <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl overflow-hidden shadow-sm">
          {payments.length === 0 ? (
            <p className="p-8 text-center text-sm text-on-surface-variant">Belum ada riwayat pembayaran.</p>
          ) : (
            <div className="divide-y divide-outline-variant/40">
              {payments.map((p: any) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => openDetail(p.obligation_id)}
                  className="w-full text-left p-4 flex items-center justify-between gap-4 hover:bg-surface-container-low/50 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-on-surface truncate">{p.obligation_title}</p>
                    <div className="flex items-center gap-1.5 flex-wrap mt-1">
                      <span className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${directionPill(p.direction)}`}>
                        {p.direction === 'debt' ? 'Utang' : 'Piutang'}
                      </span>
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-surface-container text-on-surface-variant">
                        {sourceLabelMap[p.source_type] || p.source_type || 'Lainnya'}
                      </span>
                                                {p.ob_status && (
                            <span className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${obligationStatusPill(p.ob_status)}`}>
                              {obligationStatusLabel(p.ob_status)}
                            </span>
                          )}
                          {p.category_name && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-surface-container-low text-on-surface-variant">
                              <span className="material-symbols-outlined text-[13px]">{p.category_icon || 'sell'}</span>
                              {p.category_name}
                            </span>
                          )}
                        </div>
                    <p className="text-xs text-on-surface-variant mt-1">
                      {p.counterparty} • {p.date} {p.wallet_name ? `• ${p.wallet_name}` : ''} {p.note ? `• ${p.note}` : ''}{p.fee ? ` • Biaya ${formatRp(p.fee)}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <div className="text-right">
                      <p className={`font-semibold ${p.direction === 'debt' ? 'text-error' : 'text-secondary'}`}>
                        {p.direction === 'debt' ? '-' : '+'}{formatRp(p.amount)}
                      </p>
                      {p.fee > 0 && (
                        <p className="text-[11px] text-on-surface-variant">Termasuk biaya {formatRp(p.fee)}</p>
                      )}
                    </div>
                    <span className="material-symbols-outlined text-[18px] text-on-surface-variant">chevron_right</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Modal: Create/Edit Utang / Piutang */}
      <ModalOverlay
        isOpen={obModalDir !== null}
        onClose={() => setObModalDir(null)}
        title={obEditId ? 'Edit Kewajiban' : (obModalDir === 'debt' ? 'Catat Utang Baru' : 'Catat Piutang Baru')}
        width="max-w-md"
      >
        <div className="flex flex-col gap-4">
          <input
            type="text"
            list="people-list-ob"
            placeholder={obModalDir === 'debt' ? 'Nama Kreditur (ketik atau pilih)' : 'Nama Debitur (ketik atau pilih)'}
            value={obCounterparty}
            onChange={e => setObCounterparty(e.target.value)}
            className={inputClass}
          />
          <input
            type="text"
            placeholder="Judul / Alasan (misal: Pinjam uang makan)"
            value={obTitle}
            onChange={e => setObTitle(e.target.value)}
            className={inputClass}
          />
          <input
            type="text"
            inputMode="numeric"
            placeholder="Nominal (Rp)"
            value={obAmount ? formatNumberString(obAmount) : ''}
            onChange={e => setObAmount(e.target.value.replace(/\D/g, ''))}
            className={`${inputClass} font-semibold`}
          />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-on-surface-variant mb-1">Tanggal</label>
              <input type="date" value={obDate} onChange={e => setObDate(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className="block text-xs text-on-surface-variant mb-1">Jatuh Tempo (Opsional)</label>
              <input type="date" value={obDueDate} onChange={e => setObDueDate(e.target.value)} className={inputClass} />
            </div>
          </div>
          {obCanEditCategory && (
            <div>
              <label className="block text-xs text-on-surface-variant mb-1">Kategori Pengeluaran</label>
              <select value={obCategoryId} onChange={e => setObCategoryId(e.target.value)} className={inputClass}>
                <option value="">Default — Pembayaran Utang</option>
                {expenseCategories.map((c: any) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <p className="text-[11px] text-on-surface-variant mt-1">Kategori ini dipakai saat utang dibayar dan tercatat di transaksi.</p>
            </div>
          )}
          {!obCanEditCategory && obModalDir === 'debt' && obEditId && (
            <div>
              <label className="block text-xs text-on-surface-variant mb-1">Kategori Pengeluaran</label>
              <p className="text-xs bg-surface-container-low rounded-lg px-3 py-2 text-on-surface-variant">
                {obligationCategoryLabel({ source_type: obEditSourceType, direction: 'debt' }) || 'Otomatis'} — otomatis mengikuti {sourceLabelMap[obEditSourceType || ''] || 'sumber terkait'}.
              </p>
            </div>
          )}
          <input
            type="text"
            placeholder="Deskripsi (opsional)"
            value={obDescription}
            onChange={e => setObDescription(e.target.value)}
            className={inputClass}
          />
          <div>
            <label className="block text-xs text-on-surface-variant mb-1">
              {obModalDir === 'receivable' ? 'Dompet Sumber Dana (Opsional)' : 'Dompet Terkait (Opsional)'}
            </label>
            <select value={obWalletId} onChange={e => setObWalletId(e.target.value)} className={inputClass}>
              <option value="">{obModalDir === 'receivable' ? 'Tidak memotong dompet' : 'Tanpa dompet'}</option>
              {wallets.map(w => (
                <option key={w.id} value={w.id}>{w.name} ({formatRp(w.balance)})</option>
              ))}
            </select>
            {obModalDir === 'receivable' && !obEditId && (
              <p className="text-[11px] text-on-surface-variant mt-1">Uang yang dikeluarkan akan dicatat sebagai pengeluaran dari dompet ini.</p>
            )}
          </div>
          <input
            type="text"
            placeholder="Catatan tambahan (opsional)"
            value={obNote}
            onChange={e => setObNote(e.target.value)}
            className={inputClass}
          />
          {obEditId && (
            <p className="text-[11px] text-on-surface-variant">
              Nominal tidak boleh lebih kecil dari jumlah yang sudah dibayar.
            </p>
          )}
          <button onClick={handleSaveObligation} className={`w-full py-2.5 ${primaryBtn}`}>
            Simpan
          </button>
        </div>
      </ModalOverlay>

      {/* Modal: Detail Patungan */}
      <ModalOverlay
        isOpen={!!splitDetail}
        onClose={() => setSplitDetail(null)}
        title="Detail Patungan"
        width="max-w-lg"
      >
        {splitDetail && (
          <div className="flex flex-col gap-4">
            <div className="bg-surface-container-low rounded-xl p-4">
              <div className="flex justify-between items-start gap-2">
                <div>
                  <p className="font-semibold text-on-surface">{splitDetail.title}</p>
                  <p className="text-xs text-on-surface-variant">
                    {splitDetail.category || 'Patungan'} • {splitDetail.date} • Dibayar: {splitDetail.payer_is_self ? 'Saya' : (splitDetail.payer_name || 'Pihak lain')}
                  </p>
                </div>
                <p className="font-semibold text-on-surface shrink-0">{formatRp(splitDetail.total_amount)}</p>
              </div>
              {Array.isArray(splitDetail.charges) && splitDetail.charges.length > 0 && (
                <div className="mt-3 bg-surface-container-lowest rounded-lg px-3 py-2 text-[11px] text-on-surface-variant flex flex-col gap-1">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span>{formatRp(splitDetail.base_amount ?? splitDetail.total_amount)}</span>
                  </div>
                  {splitDetail.charges.map((c: any, i: number) => (
                    <div key={i} className="flex justify-between">
                      <span>{c.name}</span>
                      <span>+ {formatRp(c.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="mt-3 flex flex-col gap-1.5 border-t border-outline-variant/40 pt-3">
                {(splitDetail.participants || []).map((p: any) => {
                  const isPayer = splitDetail.payer_is_self ? !!p.is_self : p.name === splitDetail.payer_name;
                  return (
                    <div key={p.id} className="flex justify-between items-center text-xs gap-2">
                      <span className="text-on-surface font-medium flex items-center gap-1.5 flex-wrap">
                        <span>{p.name} {p.is_self ? '(Saya)' : ''}</span>
                        {p.obligation_id ? (
                          <>
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${directionPill(p.ob_direction)}`}>
                              {p.ob_direction === 'debt' ? 'Utang' : 'Piutang'}
                            </span>
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${obligationStatusPill(p.ob_status)}`}>
                              {obligationStatusLabel(p.ob_status)}
                            </span>
                          </>
                        ) : isPayer ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-surface-container text-on-surface-variant">Pembayar</span>
                        ) : p.share_amount > 0 && p.paid_amount >= p.share_amount ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-primary-fixed text-on-primary-fixed">Lunas</span>
                        ) : null}
                      </span>
                      <span className="text-on-surface-variant shrink-0">
                        Porsi: {formatRp(p.share_amount)} • Dibayar: {formatRp(p.paid_amount)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <h4 className="text-sm font-semibold text-on-surface mb-2">Riwayat Pembayaran</h4>
              {(!splitDetail.payments || splitDetail.payments.length === 0) ? (
                <p className="text-xs text-on-surface-variant">Belum ada pembayaran.</p>
              ) : (
                <div className="divide-y divide-outline-variant/40">
                  {splitDetail.payments.map((p: any) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => { setSplitDetail(null); openDetail(p.obligation_id); }}
                      className="w-full text-left py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-surface-container-low/50 rounded px-1"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-medium ${directionPill(p.direction)}`}>
                            {p.direction === 'debt' ? 'Utang' : 'Piutang'}
                          </span>
                          <span className="text-on-surface font-medium truncate">{p.counterparty || p.obligation_title}</span>
                        </div>
                        <p className="text-on-surface-variant mt-0.5">
                          {p.date} {p.wallet_name ? `• ${p.wallet_name}` : ''} {p.note ? `• ${p.note}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <strong className={p.direction === 'debt' ? 'text-error' : 'text-secondary'}>
                          {p.direction === 'debt' ? '-' : '+'}{formatRp(p.amount + (p.fee || 0))}
                        </strong>
                        <span className="material-symbols-outlined text-[16px] text-on-surface-variant">chevron_right</span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <button onClick={() => setSplitDetail(null)} className={secondaryBtn}>Tutup</button>
            </div>
          </div>
        )}
      </ModalOverlay>

      {/* Modal: Detail */}
      <ModalOverlay
        isOpen={!!detailData}
        onClose={() => setDetailData(null)}
        title="Detail Kewajiban"
        width="max-w-lg"
      >
        {detailData && (
          <div className="flex flex-col gap-4">
            <div className="bg-surface-container-low rounded-xl p-4">
              <div className="flex justify-between items-start gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-semibold text-on-surface">{detailData.title}</p>
                    <span className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${directionPill(detailData.direction)}`}>
                      {detailData.direction === 'debt' ? 'Utang' : 'Piutang'}
                    </span>
                    <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-surface-container text-on-surface-variant">
                      {sourceLabelMap[detailData.source_type] || detailData.source_type}
                    </span>
                    {detailData.direction === 'debt' && obligationCategoryLabel(detailData) && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-surface-container-low text-on-surface-variant">
                        <span className="material-symbols-outlined text-[13px]">{detailData.category_icon || 'sell'}</span>
                        {obligationCategoryLabel(detailData)}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-on-surface-variant mt-0.5">
                    {detailData.direction === 'debt' ? 'Kreditur' : 'Debitur'}: {detailData.counterparty}
                  </p>
                </div>
                {statusBadge(detailData.status, detailData.due_date)}
              </div>
              {detailData.description && <p className="text-xs text-on-surface-variant mt-2">{detailData.description}</p>}
              {detailData.note && <p className="text-xs text-on-surface-variant mt-1">Catatan: {detailData.note}</p>}
              <div className="grid grid-cols-3 gap-2 mt-3 text-xs">
                <div>
                  <span className="block text-on-surface-variant">Total</span>
                  <strong>{formatRp(detailData.total_amount)}</strong>
                </div>
                <div>
                  <span className="block text-on-surface-variant">Terbayar</span>
                  <strong>{formatRp(detailData.paid_amount)}</strong>
                </div>
                <div>
                  <span className="block text-on-surface-variant">Sisa</span>
                  <strong>{formatRp(detailData.total_amount - detailData.paid_amount)}</strong>
                </div>
              </div>
              <p className="text-[11px] text-on-surface-variant mt-2">
                Tanggal: {detailData.date}{detailData.due_date ? ` • Jatuh tempo: ${detailData.due_date}` : ''}
              </p>
            </div>

            <div>
              <h4 className="text-sm font-semibold text-on-surface mb-2">Riwayat Pembayaran</h4>
              {(!detailData.payments || detailData.payments.length === 0) ? (
                <p className="text-xs text-on-surface-variant">Belum ada pembayaran.</p>
              ) : (
                <div className="divide-y divide-outline-variant/40">
                  {detailData.payments.map((p: any) => (
                    <div key={p.id} className="py-2 flex justify-between text-xs">
                      <span>
                        {p.date} {p.wallet_name ? `• ${p.wallet_name}` : ''} {p.note ? `• ${p.note}` : ''}
                      </span>
                      <strong>{formatRp(p.amount + (p.fee || 0))}</strong>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {detailData.source_type !== 'personal' && (
              <p className="text-[11px] text-on-surface-variant bg-surface-container-low rounded-lg px-3 py-2">
                Data ini dibuat otomatis dari {sourceLabelMap[detailData.source_type] || 'fitur lain'}. Edit atau hapus melalui menu sumbernya.
              </p>
            )}
            <div className="flex flex-wrap gap-2 justify-end">
              {detailData.source_type === 'personal' && (
                <button
                  onClick={() => { const d = detailData; setDetailData(null); openObligationModal(d.direction, d); }}
                  className={secondaryBtn}
                >
                  Edit
                </button>
              )}
              {detailData.status !== 'paid' && (
                <button onClick={() => { const d = detailData; setDetailData(null); openPay(d); }} className={primaryBtn}>
                  Bayar / Terima
                </button>
              )}
              {detailData.source_type === 'personal' && (
                <button
                  onClick={() => handleDeleteObligation(detailData)}
                  className="px-4 py-2.5 rounded-lg border border-error/40 text-error hover:bg-error/10 font-label-caps text-label-caps"
                >
                  Hapus
                </button>
              )}
            </div>
          </div>
        )}
      </ModalOverlay>

      {/* Modal: Bayar / Terima */}
      <ModalOverlay
        isOpen={!!payTarget}
        onClose={() => setPayTarget(null)}
        title={payTarget?.direction === 'debt' ? 'Bayar Kewajiban' : 'Terima Pembayaran Piutang'}
        width="max-w-md"
      >
        {payTarget && (
          <div className="flex flex-col gap-4">
            <div className="bg-surface-container-low rounded-xl p-3 text-xs">
              <p className="font-semibold text-on-surface">{payTarget.title}</p>
              <p className="text-on-surface-variant">Sisa: {formatRp(payTarget.total_amount - payTarget.paid_amount)}</p>
              {payTarget.direction === 'debt' && (
                <p className="text-on-surface-variant mt-0.5">
                  Kategori: {obligationCategoryLabel(payTarget) || 'Pembayaran Utang'}
                </p>
              )}
            </div>
            <input
              type="text"
              inputMode="numeric"
              placeholder="Nominal"
              value={payAmount ? formatNumberString(payAmount) : ''}
              onChange={e => setPayAmount(e.target.value.replace(/\D/g, ''))}
              className={`${inputClass} font-semibold`}
            />
            {payTarget.direction === 'debt' && (
              <input
                type="text"
                inputMode="numeric"
                placeholder="Biaya Admin / Bunga (Opsional)"
                value={payFee ? formatNumberString(payFee) : ''}
                onChange={e => setPayFee(e.target.value.replace(/\D/g, ''))}
                className={inputClass}
              />
            )}
            <div>
              <label className="block text-xs text-on-surface-variant mb-1">Tanggal Pembayaran</label>
              <input type="date" value={payDate} onChange={e => setPayDate(e.target.value)} className={inputClass} />
            </div>
            <select value={payWalletId} onChange={e => setPayWalletId(e.target.value)} className={inputClass}>
              <option value="">Tanpa dompet</option>
              {wallets.map(w => (
                <option key={w.id} value={w.id}>{w.name} ({formatRp(w.balance)})</option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Catatan (opsional)"
              value={payNote}
              onChange={e => setPayNote(e.target.value)}
              className={inputClass}
            />
            {payTarget.direction === 'receivable' && (
              <p className="text-[11px] text-on-surface-variant">
                Penerimaan piutang menambah saldo dompet dan melunasi piutang. Transaksi ini tidak dicatat sebagai pemasukan di Riwayat Transaksi.
              </p>
            )}
            <button onClick={handleSinglePay} className={`w-full py-2.5 ${primaryBtn}`}>
              {payTarget.direction === 'debt' ? 'Konfirmasi Pembayaran' : 'Konfirmasi Penerimaan'}
            </button>
          </div>
        )}
      </ModalOverlay>

      {/* Modal: Batch Payment */}
      <ModalOverlay
        isOpen={isBatchModalOpen}
        onClose={() => setIsBatchModalOpen(false)}
        title="Konfirmasi Pembayaran Terpilih"
        width="max-w-md"
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-on-surface-variant">
            Membayar <strong>{selectedDebts.length}</strong> kewajiban dengan total <strong>{formatRp(selectedDebtsTotal)}</strong>.
          </p>
          <div className="flex flex-col gap-2">
            {batchGroups.map(g => (
              <div key={g.counterparty} className="bg-surface-container-low rounded-lg p-3 text-xs">
                <div className="flex justify-between font-semibold text-on-surface">
                  <span>{g.counterparty}</span>
                  <span>{formatRp(g.total)}</span>
                </div>
                {g.items.map((it: any) => (
                  <div key={it.id} className="flex justify-between text-on-surface-variant mt-1">
                    <span>{it.title}</span>
                    <span>{formatRp(it.total_amount - it.paid_amount)}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
          <p className="text-[11px] text-on-surface-variant">Pembayaran dikelompokkan per penerima dan kategori.</p>
          <select
            value={batchWalletId}
            onChange={e => setBatchWalletId(e.target.value)}
            className={inputClass}
          >
            <option value="">Tanpa dompet</option>
            {wallets.map(w => (
              <option key={w.id} value={w.id}>{w.name} ({formatRp(w.balance)})</option>
            ))}
          </select>
          <button onClick={handleBatchPay} className={`w-full py-2.5 ${primaryBtn}`}>
            Bayar Sekarang
          </button>
        </div>
      </ModalOverlay>

      {/* Modal: PayLater Account */}
      <ModalOverlay
        isOpen={isPlAccOpen}
        onClose={() => setIsPlAccOpen(false)}
        title={plAccEditId ? 'Edit Akun PayLater' : 'Tambah Akun PayLater'}
        width="max-w-md"
      >
        <div className="flex flex-col gap-4">
          <input type="text" placeholder="Penyedia (misal: SPayLater, GoPayLater)" value={plProvider} onChange={e => setPlProvider(e.target.value)} className={inputClass} />
          <input type="text" placeholder="Nama Akun" value={plAccName} onChange={e => setPlAccName(e.target.value)} className={inputClass} />
          <input type="text" inputMode="numeric" placeholder="Limit Kredit (Opsional)" value={plLimit ? formatNumberString(plLimit) : ''} onChange={e => setPlLimit(e.target.value.replace(/\D/g, ''))} className={inputClass} />
          <input type="number" min={1} max={31} placeholder="Tanggal Jatuh Tempo (1-31)" value={plDueDay} onChange={e => setPlDueDay(e.target.value)} className={inputClass} />
          <select value={plAccWalletId} onChange={e => setPlAccWalletId(e.target.value)} className={inputClass}>
            <option value="">Dompet Default Pembayaran (Opsional)</option>
            {wallets.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <button onClick={handleSavePaylaterAccount} className={`w-full py-2.5 ${primaryBtn}`}>Simpan</button>
        </div>
      </ModalOverlay>

      {/* Modal: PayLater Purchase */}
      <ModalOverlay
        isOpen={isPlPurchaseOpen}
        onClose={() => setIsPlPurchaseOpen(false)}
        title={plPurchaseEditId ? 'Edit Pembelian PayLater' : 'Catat Transaksi PayLater'}
        width="max-w-md"
      >
        <div className="flex flex-col gap-4">
          <select value={plPurchaseAccId} onChange={e => setPlPurchaseAccId(e.target.value)} className={inputClass}>
            {paylaterAccounts.map((a: any) => (
              <option key={a.id} value={a.id}>{a.provider} - {a.account_name}</option>
            ))}
          </select>
          <input type="text" placeholder="Nama Transaksi" value={plPurchaseTitle} onChange={e => setPlPurchaseTitle(e.target.value)} className={inputClass} />
          <input type="text" inputMode="numeric" placeholder="Nominal Pokok (Rp)" value={plPrincipal ? formatNumberString(plPrincipal) : ''} onChange={e => setPlPrincipal(e.target.value.replace(/\D/g, ''))} className={inputClass} />
          <input type="text" inputMode="numeric" placeholder="Total Bunga / Biaya Admin (Opsional)" value={plInterest ? formatNumberString(plInterest) : ''} onChange={e => setPlInterest(e.target.value.replace(/\D/g, ''))} className={inputClass} />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-on-surface-variant mb-1">Tenor (bulan)</label>
              <input type="number" min={1} max={36} value={plTenor} onChange={e => setPlTenor(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className="block text-xs text-on-surface-variant mb-1">Tanggal</label>
              <input type="date" value={plDate} onChange={e => setPlDate(e.target.value)} className={inputClass} />
            </div>
          </div>
          <select value={plWalletId} onChange={e => setPlWalletId(e.target.value)} className={inputClass}>
            <option value="">Dompet Utama (default)</option>
            {wallets.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <input type="text" placeholder="Catatan (opsional)" value={plNote} onChange={e => setPlNote(e.target.value)} className={inputClass} />
          <p className="text-[11px] text-on-surface-variant">
            Pembelian dicatat sebagai tagihan PayLater dan belum mengurangi saldo dompet. Saat cicilan dibayar, transaksi pengeluaran dicatat sekali dan saldo dompet berkurang.
          </p>
          <button onClick={handleSavePurchase} className={`w-full py-2.5 ${primaryBtn}`}>
            {plPurchaseEditId ? 'Simpan Perubahan' : 'Buat Jadwal Cicilan'}
          </button>
        </div>
      </ModalOverlay>

      {/* Modal: Split Bill */}
      <ModalOverlay
        isOpen={isSplitOpen}
        onClose={() => setIsSplitOpen(false)}
        title={sbEditId ? 'Edit Patungan' : 'Buat Patungan Baru'}
        width="max-w-lg"
      >
        <div className="flex flex-col gap-3 max-h-[75vh] overflow-y-auto pr-1">
          <input type="text" placeholder="Nama Patungan (misal: Makan Malam)" value={sbTitle} onChange={e => setSbTitle(e.target.value)} className={inputClass} />
          <div className="grid grid-cols-2 gap-2">
            <select value={sbCategory} onChange={e => setSbCategory(e.target.value)} className={inputClass}>
              <option value="">Tanpa kategori</option>
              {sbCategory && !expenseCategories.some((c: any) => c.name === sbCategory) && (
                <option value={sbCategory}>{sbCategory}</option>
              )}
              {expenseCategories.map((c: any) => (
                <option key={c.id} value={c.name}>{c.name}</option>
              ))}
            </select>
            <input type="text" inputMode="numeric" placeholder="Subtotal / Total Biaya (Rp)" value={sbTotal ? formatNumberString(sbTotal) : ''} onChange={e => setSbTotal(e.target.value.replace(/\D/g, ''))} className={inputClass} />
          </div>
          <div className="flex flex-col gap-2">
            <div className="flex justify-between items-center">
              <span className="text-xs font-medium text-on-surface-variant">Pajak & Biaya Lain (opsional)</span>
              <button
                type="button"
                onClick={() => setSbCharges(prev => [...prev, { name: '', amount: '' }])}
                className="text-xs text-secondary hover:underline"
              >
                + Tambah Pajak / Biaya
              </button>
            </div>
            {sbCharges.map((c, idx) => (
              <div key={idx} className="grid grid-cols-[1fr_1fr_auto] gap-2">
                <input
                  type="text"
                  placeholder="Nama (mis. Pajak 10%, Service, Tip)"
                  value={c.name}
                  onChange={e => {
                    const next = [...sbCharges];
                    next[idx].name = e.target.value;
                    setSbCharges(next);
                  }}
                  className={`${inputClass} py-1.5 px-2 text-xs`}
                />
                <input
                  type="text"
                  inputMode="numeric"
                  placeholder="Nominal (Rp)"
                  value={c.amount ? formatNumberString(c.amount) : ''}
                  onChange={e => {
                    const next = [...sbCharges];
                    next[idx].amount = e.target.value.replace(/\D/g, '');
                    setSbCharges(next);
                  }}
                  className={`${inputClass} py-1.5 px-2 text-xs`}
                />
                <button
                  type="button"
                  onClick={() => setSbCharges(prev => prev.filter((_, i) => i !== idx))}
                  className="p-1 text-on-surface-variant hover:text-error"
                  title="Hapus biaya"
                >
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              </div>
            ))}
            {sbCharges.length === 0 && (
              <p className="text-[11px] text-on-surface-variant">Tambahkan pajak restoran, service charge, tip, atau biaya lain.</p>
            )}
            {sbGrandTotal > 0 && (
              <div className="bg-surface-container-low rounded-lg px-3 py-2 text-xs flex justify-between items-center">
                <span className="text-on-surface-variant">
                  Subtotal {formatRp(sbSubtotalValue)} + Biaya {formatRp(sbChargesTotal)}
                </span>
                <strong className="text-on-surface">Total {formatRp(sbGrandTotal)}</strong>
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <select value={sbMethod} onChange={e => setSbMethod(e.target.value as any)} className={inputClass}>
              <option value="equal">Bagi Rata</option>
              <option value="custom">Nominal Khusus</option>
              <option value="percentage">Persentase (%)</option>
            </select>
            <input type="date" value={sbDate} onChange={e => setSbDate(e.target.value)} className={inputClass} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <select value={sbWalletId} onChange={e => setSbWalletId(e.target.value)} className={inputClass}>
              <option value="">Dompet Saya (Opsional)</option>
              {wallets.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
            <select value={sbPayer} onChange={e => setSbPayer(e.target.value)} className={inputClass}>
              <option value="self">Saya yang Membayar</option>
              {sbParticipants.filter(p => p.name.trim()).map((p, i) => (
                <option key={i} value={p.name}>{p.name} yang Membayar</option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-2">
            <div className="flex justify-between items-center">
              <span className="text-xs font-medium text-on-surface-variant">Peserta Lain</span>
              <button
                type="button"
                onClick={() => setSbParticipants(prev => [...prev, { name: '', share_amount: '' }])}
                className="text-xs text-secondary hover:underline"
              >
                + Tambah Peserta
              </button>
            </div>
            <div className="grid grid-cols-[1fr_auto_1fr_auto] gap-2 items-center text-[11px] text-on-surface-variant px-1">
              <span>Peserta</span><span></span><span>{sbMethod === 'equal' ? 'Porsi (otomatis)' : sbMethod === 'percentage' ? 'Persentase (%)' : 'Nominal (Rp)'}</span><span></span>
            </div>
            {sbParticipants.map((p, idx) => (
              <div key={idx} className="grid grid-cols-[1fr_1fr_auto] gap-2">
                <input
                  type="text"
                  list="people-list-ob"
                  placeholder="Ketik atau pilih nama"
                  value={p.name}
                  onChange={e => {
                    const next = [...sbParticipants];
                    next[idx].name = e.target.value;
                    setSbParticipants(next);
                  }}
                  className={`${inputClass} py-1.5 px-2 text-xs`}
                />
                <input
                  type="text"
                  disabled={sbMethod === 'equal'}
                  placeholder={sbMethod === 'percentage' ? '%' : 'Porsi'}
                  value={p.share_amount}
                  onChange={e => {
                    const next = [...sbParticipants];
                    next[idx].share_amount = sbMethod === 'percentage' ? e.target.value : e.target.value.replace(/\D/g, '');
                    setSbParticipants(next);
                  }}
                  className={`${inputClass} py-1.5 px-2 text-xs disabled:opacity-50`}
                />
                <button
                  type="button"
                  onClick={() => setSbParticipants(prev => prev.filter((_, i) => i !== idx))}
                  className="p-1 text-on-surface-variant hover:text-error"
                  title="Hapus peserta"
                >
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              </div>
            ))}
          </div>
          <input type="text" placeholder="Catatan (opsional)" value={sbNote} onChange={e => setSbNote(e.target.value)} className={inputClass} />
          <p className="text-[11px] text-on-surface-variant">
            Porsi pribadi dicatat sebagai pengeluaran. Jika Anda membayar, seluruh tagihan dipotong dari dompet Anda dan porsi peserta lain dicatat sebagai piutang (bukan pengeluaran). Saat mereka membayar, saldo dompet bertambah dan piutang lunas, tanpa dicatat sebagai pemasukan. Jika orang lain membayar, porsi Anda menjadi utang.
          </p>
          <button onClick={handleSaveSplitBill} className={`w-full py-2.5 ${primaryBtn}`}>Simpan Patungan</button>
        </div>
      </ModalOverlay>
    </div>
  );
};

export default ObligationManager;
