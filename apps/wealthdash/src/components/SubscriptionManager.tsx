import { useState } from 'react';
import { useApi, formatRp, formatNumberString, parseNumberString } from '../hooks/useApi';
import { subscriptionsApi, walletsApi, obligationsApi, peopleApi } from '../services/api';
import type { FeatureFlags } from '../types';
import ModalOverlay from './modals/ModalOverlay';

interface SubscriptionManagerProps {
  features: FeatureFlags;
  onDataChanged?: () => void;
  focusKind?: 'subscription' | 'recurring_template';
}

const inputClass = 'w-full bg-surface-container-lowest border border-outline-variant/50 rounded-lg py-2.5 px-3 text-sm';
const primaryBtn = 'px-4 py-2.5 rounded-lg bg-secondary text-on-secondary hover:opacity-90 font-label-caps text-label-caps';

const WEEKDAY_LABELS = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
const MONTH_LABELS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

function scheduleLabel(sub: any): string {
  if (sub.billing_cycle === 'weekly') {
    return `Setiap hari ${WEEKDAY_LABELS[(sub.charge_weekday || 1) - 1] || 'Senin'}`;
  }
  if (sub.billing_cycle === 'yearly') {
    return `Setiap tanggal ${sub.billing_day} ${MONTH_LABELS[(sub.billing_month || 1) - 1] || 'Januari'}`;
  }
  return `Setiap tanggal ${sub.billing_day}`;
}

function formatDateLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// Sama dengan perhitungan backend: tanggal tarik dana untuk periode YYYY-MM
function computeChargeDate(cycle: string, billingDay: number, chargeWeekday: number | null, period: string): string {
  const [year, month] = period.split('-').map(Number);
  if (!year || !month) return `${period}-01`;
  const maxDay = new Date(year, month, 0).getDate();
  if (cycle === 'weekly' && chargeWeekday) {
    const first = new Date(year, month - 1, 1);
    const firstIso = first.getDay() === 0 ? 7 : first.getDay();
    const offset = ((chargeWeekday - firstIso) + 7) % 7;
    return formatDateLocal(new Date(year, month - 1, 1 + offset));
  }
  const day = Math.min(Math.max(1, billingDay || 1), maxDay);
  return `${period}-${String(day).padStart(2, '0')}`;
}

const statusBadge = (status: string) => {
  if (status === 'paid') return <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-primary-fixed text-on-primary-fixed">Lunas</span>;
  if (status === 'partial') return <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-secondary-fixed text-on-secondary-fixed">Sebagian</span>;
  return <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-surface-variant text-on-surface-variant">Belum Bayar</span>;
};

const SubscriptionManager = ({ features, onDataChanged, focusKind }: SubscriptionManagerProps) => {
  const { data: subsData, refetch: refetchSubs } = useApi(() => subscriptionsApi.list(), []);
  const { data: walletsData } = useApi(() => walletsApi.list(), []);
  const { data: peopleData, refetch: refetchPeople } = useApi(() => peopleApi.list(), []);
  const wallets = walletsData?.wallets || [];
  const people = peopleData || [];

  const canSubscriptions = features.subscriptions;
  const canTemplates = features.recurring_templates;

  const subscriptions = (subsData || []).filter((s: any) =>
    (s.kind === 'subscription' && canSubscriptions) || (s.kind === 'recurring_template' && canTemplates)
  );
  const listed = focusKind
    ? subscriptions.filter((s: any) => s.kind === focusKind)
    : subscriptions;

  const refetchAll = () => {
    refetchSubs();
    refetchPeople();
    onDataChanged?.();
  };

  const addMemberQuick = (personName: string) => {
    const current = membersText.split(',').map(s => s.trim()).filter(Boolean);
    if (current.some(n => n.toLowerCase() === personName.toLowerCase())) return;
    setMembersText([...current, personName].join(', '));
  };

  // Create / Edit subscription modal
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [kind, setKind] = useState<'subscription' | 'recurring_template'>(focusKind || 'subscription');
  const [name, setName] = useState('');
  const [planName, setPlanName] = useState('');
  const [price, setPrice] = useState('');
  const [cycle, setCycle] = useState('monthly');
  const [billingDay, setBillingDay] = useState('1');
  const [billingMonth, setBillingMonth] = useState(String(new Date().getMonth() + 1));
  const [chargeWeekday, setChargeWeekday] = useState('1');
  const [startDate, setStartDate] = useState(new Date().toISOString().split('T')[0]);
  const [walletId, setWalletId] = useState('');
  const [splitMethod, setSplitMethod] = useState<'equal' | 'custom'>('equal');
  const [isActive, setIsActive] = useState(true);
  const [note, setNote] = useState('');
  const [membersText, setMembersText] = useState('Saya');
  const [error, setError] = useState('');

  const openForm = (sub?: any) => {
    setEditId(sub?.id || null);
    setKind(sub?.kind || focusKind || (canSubscriptions ? 'subscription' : 'recurring_template'));
    setName(sub?.name || '');
    setPlanName(sub?.plan_name || '');
    setPrice(sub ? formatNumberString(sub.price) : '');
    setCycle(sub?.billing_cycle || 'monthly');
    setBillingDay(String(sub?.billing_day || 1));
    setBillingMonth(String(sub?.billing_month || new Date().getMonth() + 1));
    setChargeWeekday(String(sub?.charge_weekday || 1));
    setStartDate(sub?.start_date || new Date().toISOString().split('T')[0]);
    setWalletId(sub?.wallet_id || wallets[0]?.id || '');
    setSplitMethod(sub?.split_method === 'custom' ? 'custom' : 'equal');
    setIsActive(sub ? !!sub.is_active : true);
    setNote(sub?.note || '');
    setMembersText(sub ? (sub.members || []).map((m: any) => m.name).join(', ') : 'Saya');
    setError('');
    setIsFormOpen(true);
  };

  const handleSave = async () => {
    setError('');
    if (!name.trim() || !price) {
      setError('Nama dan harga wajib diisi.');
      return;
    }
    const payload: any = {
      kind,
      name: name.trim(),
      plan_name: planName.trim() || null,
      price: parseNumberString(price),
      billing_cycle: cycle,
      billing_day: parseInt(billingDay, 10) || 1,
      billing_month: cycle === 'yearly' ? (parseInt(billingMonth, 10) || 1) : null,
      charge_weekday: cycle === 'weekly' ? (parseInt(chargeWeekday, 10) || 1) : null,
      start_date: startDate,
      wallet_id: walletId || null,
      split_method: splitMethod,
      is_active: isActive,
      note: note.trim() || null,
    };
    try {
      if (editId) {
        await subscriptionsApi.update(editId, payload);
      } else {
        const members = membersText.split(',').map(s => s.trim()).filter(Boolean).map(m => ({
          name: m,
          is_self: m.toLowerCase() === 'saya',
        }));
        await subscriptionsApi.create({ ...payload, members });
      }
      setIsFormOpen(false);
      refetchAll();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async (sub: any) => {
    if (!confirm(`Hapus "${sub.name}"? Semua periode, kewajiban, dan transaksi terkait akan dibalik.`)) return;
    try {
      await subscriptionsApi.delete(sub.id);
      refetchAll();
    } catch (err: any) {
      alert(err.message);
    }
  };

  // Members modal
  const [memberSub, setMemberSub] = useState<any>(null);
  const [memberName, setMemberName] = useState('');
  const [memberSelf, setMemberSelf] = useState(false);
  const [memberCustom, setMemberCustom] = useState('');
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [editMemberName, setEditMemberName] = useState('');
  const [editMemberSelf, setEditMemberSelf] = useState(false);
  const [editMemberCustom, setEditMemberCustom] = useState('');

  const refreshMemberSub = async (subId: string) => {
    try {
      const list = await subscriptionsApi.list();
      const updated = (list || []).find((s: any) => s.id === subId);
      if (updated) setMemberSub(updated);
    } catch {
      // abaikan; daftar utama tetap diperbarui lewat refetchSubs
    }
  };

  const startEditMember = (m: any) => {
    setEditingMemberId(m.id);
    setEditMemberName(m.name || '');
    setEditMemberSelf(!!m.is_self);
    setEditMemberCustom(m.custom_amount ? String(m.custom_amount) : '');
  };

  const cancelEditMember = () => {
    setEditingMemberId(null);
    setEditMemberName('');
    setEditMemberSelf(false);
    setEditMemberCustom('');
  };

  const handleSaveMember = async (m: any) => {
    if (!memberSub) return;
    if (!editMemberName.trim()) {
      alert('Nama anggota wajib diisi.');
      return;
    }
    try {
      await subscriptionsApi.updateMember(memberSub.id, m.id, {
        name: editMemberName.trim(),
        is_self: editMemberSelf,
        custom_amount: editMemberCustom ? parseNumberString(editMemberCustom) : null,
      });
      cancelEditMember();
      await Promise.all([refetchSubs(), refetchPeople(), refreshMemberSub(memberSub.id)]);
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleAddMember = async () => {
    if (!memberSub || !memberName.trim()) return;
    try {
      await subscriptionsApi.addMember(memberSub.id, {
        name: memberName.trim(),
        is_self: memberSelf,
        custom_amount: memberCustom ? parseNumberString(memberCustom) : null,
      });
      setMemberName('');
      setMemberSelf(false);
      setMemberCustom('');
      await Promise.all([refetchSubs(), refetchPeople(), refreshMemberSub(memberSub.id)]);
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleRemoveMember = async (member: any) => {
    if (!memberSub) return;
    if (!confirm(`Hapus ${member.name} dari periode berikutnya? Periode yang sudah dibuat tidak berubah.`)) return;
    try {
      await subscriptionsApi.removeMember(memberSub.id, member.id);
      if (editingMemberId === member.id) cancelEditMember();
      await Promise.all([refetchSubs(), refreshMemberSub(memberSub.id)]);
    } catch (err: any) {
      alert(err.message);
    }
  };

  // Generate period modal
  const [genSub, setGenSub] = useState<any>(null);
  const [genPeriod, setGenPeriod] = useState(new Date().toISOString().slice(0, 7));
  const [genPayerSelf, setGenPayerSelf] = useState(true);
  const [genPayerName, setGenPayerName] = useState('');
  const [genWalletId, setGenWalletId] = useState('');
  const [genTotal, setGenTotal] = useState('');
  const [genDueDate, setGenDueDate] = useState('');
  const [genError, setGenError] = useState('');

  const openGenerate = (sub: any) => {
    const currentPeriod = new Date().toISOString().slice(0, 7);
    setGenSub(sub);
    setGenPeriod(currentPeriod);
    setGenPayerSelf(true);
    setGenPayerName('');
    setGenWalletId(sub.wallet_id || wallets[0]?.id || '');
    setGenTotal('');
    setGenDueDate(computeChargeDate(sub.billing_cycle, sub.billing_day, sub.charge_weekday, currentPeriod));
    setGenError('');
  };

  const handleGenerate = async () => {
    if (!genSub) return;
    setGenError('');
    if (!/^\d{4}-\d{2}$/.test(genPeriod)) {
      setGenError('Format periode harus YYYY-MM.');
      return;
    }
    if (!genPayerSelf && !genPayerName.trim()) {
      setGenError('Nama pihak yang membayar wajib diisi.');
      return;
    }
    try {
      await subscriptionsApi.generatePeriod(genSub.id, {
        period: genPeriod,
        payer_is_self: genPayerSelf,
        payer_name: genPayerSelf ? null : genPayerName.trim(),
        wallet_id: genWalletId || null,
        custom_total: genTotal ? parseNumberString(genTotal) : undefined,
        due_date: genDueDate || undefined,
      });
      setGenSub(null);
      refetchAll();
    } catch (err: any) {
      setGenError(err.message);
    }
  };

  // Periods / history modal
  const [historySub, setHistorySub] = useState<any>(null);
  const [periods, setPeriods] = useState<any[]>([]);
  const [periodPayTarget, setPeriodPayTarget] = useState<any>(null);
  const [periodPayAmount, setPeriodPayAmount] = useState('');
  const [periodPayWallet, setPeriodPayWallet] = useState('');
  const [periodEditTarget, setPeriodEditTarget] = useState<any>(null);
  const [periodEditDue, setPeriodEditDue] = useState('');
  const [periodEditTotal, setPeriodEditTotal] = useState('');

  const loadPeriods = async (sub: any) => {
    try {
      const data = await subscriptionsApi.periods(sub.id);
      setPeriods(data);
      setHistorySub(sub);
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handlePayPeriodMember = async () => {
    if (!periodPayTarget) return;
    const amt = parseNumberString(periodPayAmount);
    if (!amt || amt <= 0) {
      alert('Nominal tidak valid');
      return;
    }
    try {
      await obligationsApi.pay(periodPayTarget.id, {
        amount: amt,
        wallet_id: periodPayWallet || null,
      });
      setPeriodPayTarget(null);
      if (historySub) {
        const data = await subscriptionsApi.periods(historySub.id);
        setPeriods(data);
      }
      refetchAll();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleDeletePeriod = async (period: any) => {
    if (!historySub) return;
    if (!confirm(`Hapus tagihan periode ${period.period}? Transaksi dan kewajiban terkait akan dibalik.`)) return;
    try {
      await subscriptionsApi.deletePeriod(historySub.id, period.id);
      await loadPeriods(historySub);
      refetchAll();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleSavePeriodEdit = async () => {
    if (!historySub || !periodEditTarget) return;
    try {
      await subscriptionsApi.updatePeriod(historySub.id, periodEditTarget.id, {
        due_date: periodEditDue,
        total_amount: parseNumberString(periodEditTotal),
      });
      setPeriodEditTarget(null);
      await loadPeriods(historySub);
      refetchAll();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const cycleLabel: Record<string, string> = { monthly: 'Bulanan', yearly: 'Tahunan', weekly: 'Mingguan' };

  if (!canSubscriptions && !canTemplates) {
    return (
      <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-8 text-center text-sm text-on-surface-variant">
        Fitur Subscription dan Template Transaksi Berulang sedang dinonaktifkan. Aktifkan melalui halaman Pengaturan.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <datalist id="people-list-sub">
        {people.map((p: any) => <option key={p.id} value={p.name} />)}
      </datalist>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-on-surface-variant">
          {focusKind === 'recurring_template'
            ? 'Template transaksi berulang untuk pengeluaran rutin.'
            : 'Subscription pribadi dan patungan, lengkap dengan anggota tetap dan tagihan per periode.'}
        </p>
        <button onClick={() => openForm()} className={primaryBtn}>+ Tambah</button>
      </div>

      {listed.length === 0 ? (
        <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-8 text-center text-sm text-on-surface-variant">
          Belum ada data. Tambahkan subscription atau template berulang untuk mulai mencatat tagihan rutin.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {listed.map((sub: any) => {
            const members = sub.members || [];
            const latest = sub.latest_period;
            return (
              <div key={sub.id} className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5 shadow-sm flex flex-col gap-3">
                <div className="flex justify-between items-start gap-3">
                  <div>
                    <span className="font-label-caps text-[10px] text-secondary uppercase">
                      {sub.kind === 'recurring_template' ? 'Template Berulang' : 'Subscription'}
                    </span>
                    <h4 className="font-title-md text-base font-bold text-on-surface">{sub.name}</h4>
                    {sub.plan_name && <p className="text-xs text-on-surface-variant">{sub.plan_name}</p>}
                  </div>
                  <div className="flex items-start gap-1">
                    <div className="text-right mr-1">
                      <p className="font-display-md text-base font-bold text-on-surface">{formatRp(sub.price)}</p>
                      <p className="text-[11px] text-on-surface-variant">{cycleLabel[sub.billing_cycle] || sub.billing_cycle} • {scheduleLabel(sub)}</p>
                      {sub.start_date && <p className="text-[10px] text-on-surface-variant">Mulai {sub.start_date}</p>}
                    </div>
                    <button onClick={() => openForm(sub)} className="p-1.5 text-on-surface-variant hover:text-secondary hover:bg-secondary/10 rounded" title="Edit">
                      <span className="material-symbols-outlined text-[18px]">edit</span>
                    </button>
                    <button onClick={() => handleDelete(sub)} className="p-1.5 text-on-surface-variant hover:text-error hover:bg-error/10 rounded" title="Hapus">
                      <span className="material-symbols-outlined text-[18px]">delete</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {members.map((m: any) => (
                    <span key={m.id} className="px-2 py-0.5 rounded-md bg-surface-container text-xs text-on-surface-variant">
                      {m.name}{m.is_self ? ' (Saya)' : ''}
                    </span>
                  ))}
                  {members.length === 0 && <span className="text-xs text-on-surface-variant">Belum ada anggota</span>}
                </div>

                {latest && (
                  <div className="bg-surface-container-low rounded-lg px-3 py-2 text-[11px] text-on-surface-variant flex justify-between">
                    <span>Periode terakhir: {latest.period}</span>
                    <span>Total {formatRp(latest.total_amount)}</span>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-2 border-t border-outline-variant/40">
                  <button onClick={() => openGenerate(sub)} className="flex-1 py-2 px-3 rounded-lg bg-secondary text-on-secondary font-label-caps text-[11px]">
                    Buat Tagihan Periode
                  </button>
                  <button onClick={() => loadPeriods(sub)} className="py-2 px-3 rounded-lg border border-outline-variant font-label-caps text-[11px] text-on-surface">
                    Riwayat & Pembayaran
                  </button>
                  <button onClick={() => setMemberSub(sub)} className="py-2 px-3 rounded-lg border border-outline-variant font-label-caps text-[11px] text-on-surface">
                    Anggota
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Form Modal */}
      <ModalOverlay isOpen={isFormOpen} onClose={() => setIsFormOpen(false)} title={editId ? 'Edit Subscription / Template' : 'Tambah Subscription / Template'} width="max-w-md">
        <div className="flex flex-col gap-3">
          <select value={kind} onChange={e => setKind(e.target.value as any)} className={inputClass}>
            {canSubscriptions && <option value="subscription">Subscription (pribadi / patungan)</option>}
            {canTemplates && <option value="recurring_template">Template Transaksi Berulang (Kos, Wi-Fi, Listrik)</option>}
          </select>
          <input type="text" placeholder="Nama Layanan (misal: Spotify Family)" value={name} onChange={e => setName(e.target.value)} className={inputClass} />
          <input type="text" placeholder="Nama Paket (Opsional)" value={planName} onChange={e => setPlanName(e.target.value)} className={inputClass} />
          <input type="text" inputMode="numeric" placeholder="Harga Total (Rp)" value={price ? formatNumberString(price) : ''} onChange={e => setPrice(e.target.value.replace(/\D/g, ''))} className={inputClass} />
          <div>
            <label className="block text-xs text-on-surface-variant mb-1">Periode Tagihan</label>
            <select value={cycle} onChange={e => setCycle(e.target.value)} className={inputClass}>
              <option value="monthly">Bulanan</option>
              <option value="yearly">Tahunan</option>
              <option value="weekly">Mingguan</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {cycle === 'weekly' ? (
              <div>
                <label className="block text-xs text-on-surface-variant mb-1">Hari Tarik Dana</label>
                <select value={chargeWeekday} onChange={e => setChargeWeekday(e.target.value)} className={inputClass}>
                  {WEEKDAY_LABELS.map((label, idx) => (
                    <option key={label} value={String(idx + 1)}>{label}</option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs text-on-surface-variant mb-1">Tanggal Tarik Dana (1-31)</label>
                <input type="number" min={1} max={31} value={billingDay} onChange={e => setBillingDay(e.target.value)} className={inputClass} />
              </div>
            )}
            {cycle === 'yearly' ? (
              <div>
                <label className="block text-xs text-on-surface-variant mb-1">Bulan Tarik Dana</label>
                <select value={billingMonth} onChange={e => setBillingMonth(e.target.value)} className={inputClass}>
                  {MONTH_LABELS.map((label, idx) => (
                    <option key={label} value={String(idx + 1)}>{label}</option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs text-on-surface-variant mb-1">Mulai Ditagih</label>
                <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className={inputClass} />
              </div>
            )}
          </div>
          {cycle === 'yearly' && (
            <div>
              <label className="block text-xs text-on-surface-variant mb-1">Mulai Ditagih</label>
              <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className={inputClass} />
            </div>
          )}
          <p className="text-[11px] text-on-surface-variant">
            Jadwal ini dipakai untuk menghitung tanggal tarik dana / jatuh tempo setiap tagihan periode. Untuk mingguan, tanggal dihitung dari hari pertama pada bulan periode yang sesuai.
          </p>
          <select value={walletId} onChange={e => setWalletId(e.target.value)} className={inputClass}>
            <option value="">Dompet Pembayaran (Opsional)</option>
            {wallets.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <select value={splitMethod} onChange={e => setSplitMethod(e.target.value as any)} className={inputClass}>
            <option value="equal">Bagi Rata (per anggota per periode)</option>
            <option value="custom">Nominal Khusus per Anggota</option>
          </select>
          {editId && (
            <label className="flex items-center gap-2 text-sm text-on-surface">
              <input type="checkbox" checked={isActive} onChange={e => setIsActive(e.target.checked)} />
              Subscription aktif
            </label>
          )}
          {!editId && (
            <div>
              <label className="block text-xs text-on-surface-variant mb-1">Daftar Anggota Tetap (pisahkan dengan koma, tulis "Saya" untuk diri sendiri)</label>
              <input type="text" value={membersText} onChange={e => setMembersText(e.target.value)} className={inputClass} />
              {people.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                  <span className="text-[11px] text-on-surface-variant">Pilih cepat:</span>
                  {people.map((p: any) => (
                    <button
                      type="button"
                      key={p.id}
                      onClick={() => addMemberQuick(p.name)}
                      className="px-2 py-0.5 rounded-full bg-surface-container text-[11px] text-on-surface hover:bg-secondary hover:text-on-secondary transition-colors"
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <input type="text" placeholder="Catatan (opsional)" value={note} onChange={e => setNote(e.target.value)} className={inputClass} />
          {editId && (
            <p className="text-[11px] text-on-surface-variant">Perubahan harga/anggota berlaku untuk periode berikutnya. Periode yang sudah dibuat tidak berubah.</p>
          )}
          {error && <p className="text-xs text-error">{error}</p>}
          <button onClick={handleSave} className={`w-full py-2.5 ${primaryBtn}`}>Simpan</button>
        </div>
      </ModalOverlay>

      {/* Members Modal */}
      <ModalOverlay isOpen={!!memberSub} onClose={() => setMemberSub(null)} title={`Anggota ${memberSub?.name || ''}`} width="max-w-md">
        {memberSub && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              {(memberSub.members || []).map((m: any) => (
                editingMemberId === m.id ? (
                  <div key={m.id} className="flex flex-col gap-2 bg-surface-container-low rounded-lg px-3 py-2.5">
                    <input
                      type="text"
                      list="people-list-sub"
                      placeholder="Nama anggota"
                      value={editMemberName}
                      onChange={e => setEditMemberName(e.target.value)}
                      className={inputClass}
                    />
                    <div className="flex items-center gap-3">
                      <label className="flex items-center gap-2 text-xs text-on-surface shrink-0">
                        <input type="checkbox" checked={editMemberSelf} onChange={e => setEditMemberSelf(e.target.checked)} />
                        Ini saya
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="Nominal khusus (opsional)"
                        value={editMemberCustom ? formatNumberString(editMemberCustom) : ''}
                        onChange={e => setEditMemberCustom(e.target.value.replace(/\D/g, ''))}
                        className={inputClass}
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button onClick={cancelEditMember} className="px-3 py-1.5 rounded-lg border border-outline-variant text-[12px] text-on-surface hover:bg-surface-container">
                        Batal
                      </button>
                      <button onClick={() => handleSaveMember(m)} className="px-3 py-1.5 rounded-lg bg-secondary text-on-secondary text-[12px] font-medium hover:opacity-90">
                        Simpan
                      </button>
                    </div>
                  </div>
                ) : (
                  <div key={m.id} className="flex items-center justify-between gap-2 bg-surface-container-low rounded-lg px-3 py-2 text-sm">
                    <span className="text-on-surface min-w-0 break-words">
                      {m.name}{m.is_self ? ' (Saya)' : ''}
                      {m.custom_amount ? <span className="text-xs text-on-surface-variant"> • {formatRp(m.custom_amount)}</span> : null}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button onClick={() => startEditMember(m)} className="p-1 text-on-surface-variant hover:text-secondary" title="Edit anggota">
                        <span className="material-symbols-outlined text-[18px]">edit</span>
                      </button>
                      <button onClick={() => handleRemoveMember(m)} className="p-1 text-on-surface-variant hover:text-error" title="Hapus anggota">
                        <span className="material-symbols-outlined text-[18px]">delete</span>
                      </button>
                    </div>
                  </div>
                )
              ))}
              {(memberSub.members || []).length === 0 && <p className="text-xs text-on-surface-variant">Belum ada anggota aktif.</p>}
            </div>
            <div className="border-t border-outline-variant/40 pt-3 flex flex-col gap-2">
              <h4 className="text-xs font-semibold text-on-surface-variant uppercase">Tambah Anggota</h4>
              <input type="text" list="people-list-sub" placeholder="Ketik atau pilih nama anggota" value={memberName} onChange={e => setMemberName(e.target.value)} className={inputClass} />
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 text-sm text-on-surface">
                  <input type="checkbox" checked={memberSelf} onChange={e => setMemberSelf(e.target.checked)} />
                  Ini saya
                </label>
                <input type="text" inputMode="numeric" placeholder="Nominal khusus (opsional)" value={memberCustom ? formatNumberString(memberCustom) : ''} onChange={e => setMemberCustom(e.target.value.replace(/\D/g, ''))} className={inputClass} />
              </div>
              <button onClick={handleAddMember} className={`w-full py-2 ${primaryBtn}`}>Tambah Anggota</button>
              <p className="text-[11px] text-on-surface-variant">Anggota baru dan anggota yang dihapus berlaku untuk periode berikutnya sesuai tanggal efektif. Riwayat periode sebelumnya tidak berubah.</p>
            </div>
          </div>
        )}
      </ModalOverlay>

      {/* Generate Period Modal */}
      <ModalOverlay isOpen={!!genSub} onClose={() => setGenSub(null)} title={`Buat Tagihan ${genSub?.name || ''}`} width="max-w-md">
        {genSub && (
          <div className="flex flex-col gap-3">
            <div>
              <label className="block text-xs text-on-surface-variant mb-1">Periode Tagihan</label>
              <input
                type="month"
                value={genPeriod}
                onChange={e => {
                  const next = e.target.value;
                  setGenPeriod(next);
                  if (genSub && /^\d{4}-\d{2}$/.test(next)) {
                    setGenDueDate(computeChargeDate(genSub.billing_cycle, genSub.billing_day, genSub.charge_weekday, next));
                  }
                }}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs text-on-surface-variant mb-1">Tanggal Tarik Dana / Jatuh Tempo</label>
              <input type="date" value={genDueDate} onChange={e => setGenDueDate(e.target.value)} className={inputClass} />
              <p className="text-[11px] text-on-surface-variant mt-1">Terisi otomatis dari jadwal ({genSub ? scheduleLabel(genSub) : ''}). Bisa diubah untuk periode ini saja.</p>
            </div>
            <div>
              <label className="block text-xs text-on-surface-variant mb-1">Total Biaya Periode Ini (kosongkan = harga subscription)</label>
              <input type="text" inputMode="numeric" placeholder={formatRp(genSub.price)} value={genTotal ? formatNumberString(genTotal) : ''} onChange={e => setGenTotal(e.target.value.replace(/\D/g, ''))} className={inputClass} />
            </div>
            <div>
              <label className="block text-xs text-on-surface-variant mb-1">Pihak yang Membayar</label>
              <select value={genPayerSelf ? 'self' : 'other'} onChange={e => setGenPayerSelf(e.target.value === 'self')} className={inputClass}>
                <option value="self">Saya (dari dompet)</option>
                <option value="other">Orang lain (porsi saya menjadi utang)</option>
              </select>
            </div>
            {!genPayerSelf && (
              <input type="text" list="people-list-sub" placeholder="Ketik atau pilih nama pihak yang membayar" value={genPayerName} onChange={e => setGenPayerName(e.target.value)} className={inputClass} />
            )}
            <div>
              <label className="block text-xs text-on-surface-variant mb-1">Dompet Pembayaran</label>
              <select value={genWalletId} onChange={e => setGenWalletId(e.target.value)} className={inputClass}>
                <option value="">Tanpa dompet</option>
                {wallets.map(w => <option key={w.id} value={w.id}>{w.name} ({formatRp(w.balance)})</option>)}
              </select>
            </div>
            <p className="text-[11px] text-on-surface-variant">
              Daftar anggota yang aktif saat ini dipakai sebagai snapshot periode ini. Jika Anda membayar, hanya porsi pribadi yang dicatat sebagai pengeluaran dan bagian anggota lain menjadi piutang.
            </p>
            {genError && <p className="text-xs text-error">{genError}</p>}
            <button onClick={handleGenerate} className={`w-full py-2.5 ${primaryBtn}`}>Buat Tagihan</button>
          </div>
        )}
      </ModalOverlay>

      {/* Periods History Modal */}
      <ModalOverlay isOpen={!!historySub} onClose={() => setHistorySub(null)} title={`Tagihan ${historySub?.name || ''}`} width="max-w-lg">
        <div className="flex flex-col gap-4 max-h-[70vh] overflow-y-auto">
          {periods.length === 0 ? (
            <p className="text-sm text-on-surface-variant">Belum ada periode tagihan.</p>
          ) : (
            periods.map((p: any) => {
              const paidTotal = (p.members || []).reduce((s: number, m: any) => s + (m.paid_amount || 0), 0);
              return (
                <div key={p.id} className="border border-outline-variant rounded-xl p-4">
                  <div className="flex justify-between items-start gap-2 mb-2">
                    <div>
                      <span className="font-semibold text-sm text-on-surface">Periode {p.period}</span>
                      <p className="text-[11px] text-on-surface-variant">
                        Jatuh tempo {p.due_date} • Dibayar: {p.payer_is_self ? 'Saya' : (p.payer_name || 'Pihak lain')}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="font-semibold text-sm text-on-surface mr-1">{formatRp(p.total_amount)}</span>
                      <button
                        onClick={() => {
                          setPeriodEditTarget(p);
                          setPeriodEditDue(p.due_date);
                          setPeriodEditTotal(String(p.total_amount));
                        }}
                        className="p-1 text-on-surface-variant hover:text-secondary"
                        title="Edit periode"
                      >
                        <span className="material-symbols-outlined text-[16px]">edit</span>
                      </button>
                      <button onClick={() => handleDeletePeriod(p)} className="p-1 text-on-surface-variant hover:text-error" title="Hapus periode">
                        <span className="material-symbols-outlined text-[16px]">delete</span>
                      </button>
                    </div>
                  </div>
                  <p className="text-[11px] text-on-surface-variant mb-2">
                    Total sudah dibayar {formatRp(paidTotal)} • Sisa {formatRp(Math.max(0, p.total_amount - paidTotal))}
                  </p>
                  <div className="flex flex-col gap-1.5">
                    {(p.members || []).map((m: any) => (
                      <div key={m.id} className="flex justify-between items-center text-xs gap-2">
                        <span className="text-on-surface">{m.member_name}{m.is_self ? ' (Saya)' : ''}</span>
                        <div className="flex items-center gap-2">
                          <span className="text-on-surface-variant">{formatRp(m.amount_due)}</span>
                          {statusBadge(m.status)}
                          {m.obligation_id && m.status !== 'paid' && (
                            <button
                              onClick={() => {
                                setPeriodPayTarget({ id: m.obligation_id, title: `${historySub?.name} ${p.period} - ${m.member_name}`, remaining: m.amount_due - (m.paid_amount || 0) });
                                setPeriodPayAmount(String(m.amount_due - (m.paid_amount || 0)));
                                setPeriodPayWallet(wallets[0]?.id || '');
                              }}
                              className="px-2 py-1 rounded bg-secondary text-on-secondary font-label-caps text-[10px]"
                            >
                              {m.ob_direction === 'debt' ? 'Bayar' : 'Terima'}
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </ModalOverlay>

      {/* Pay period member modal */}
      <ModalOverlay isOpen={!!periodPayTarget} onClose={() => setPeriodPayTarget(null)} title="Catat Pembayaran" width="max-w-md">
        {periodPayTarget && (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-on-surface">{periodPayTarget.title}</p>
            <p className="text-xs text-on-surface-variant">Sisa: {formatRp(periodPayTarget.remaining)}</p>
            <input type="text" inputMode="numeric" placeholder="Nominal" value={periodPayAmount ? formatNumberString(periodPayAmount) : ''} onChange={e => setPeriodPayAmount(e.target.value.replace(/\D/g, ''))} className={inputClass} />
            <select value={periodPayWallet} onChange={e => setPeriodPayWallet(e.target.value)} className={inputClass}>
              <option value="">Tanpa dompet</option>
              {wallets.map(w => <option key={w.id} value={w.id}>{w.name} ({formatRp(w.balance)})</option>)}
            </select>
            <button onClick={handlePayPeriodMember} className={`w-full py-2.5 ${primaryBtn}`}>Konfirmasi</button>
          </div>
        )}
      </ModalOverlay>

      {/* Edit period modal */}
      <ModalOverlay isOpen={!!periodEditTarget} onClose={() => setPeriodEditTarget(null)} title="Edit Periode Tagihan" width="max-w-md">
        {periodEditTarget && (
          <div className="flex flex-col gap-3">
            <div>
              <label className="block text-xs text-on-surface-variant mb-1">Tanggal Jatuh Tempo</label>
              <input type="date" value={periodEditDue} onChange={e => setPeriodEditDue(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className="block text-xs text-on-surface-variant mb-1">Total Biaya</label>
              <input type="text" inputMode="numeric" value={periodEditTotal ? formatNumberString(periodEditTotal) : ''} onChange={e => setPeriodEditTotal(e.target.value.replace(/\D/g, ''))} className={inputClass} />
            </div>
            <p className="text-[11px] text-on-surface-variant">Total hanya dapat diubah jika belum ada pembayaran.</p>
            <button onClick={handleSavePeriodEdit} className={`w-full py-2.5 ${primaryBtn}`}>Simpan</button>
          </div>
        )}
      </ModalOverlay>
    </div>
  );
};

export default SubscriptionManager;
