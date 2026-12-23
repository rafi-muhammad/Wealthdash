import { useState, useEffect, useCallback } from 'react';
import ModalOverlay from './ModalOverlay';
import { formatRp, formatNumberString, parseNumberString } from '../../hooks/useApi';
import { depositsApi } from '../../services/api';
import { localDateStr } from '../../services/depositCalc';

interface DepositDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  depositId: string | null;
  bankLogo?: string | null;
  canManage: boolean;
  onChanged: () => void;
  onEdit?: (deposit: any) => void;
  onDelete?: (deposit: any) => void;
}

const STATUS_STYLE: Record<string, string> = {
  active: 'bg-secondary-fixed text-on-secondary-fixed',
  due_soon: 'bg-tertiary-fixed text-on-tertiary-fixed',
  matured: 'bg-error-container/50 text-on-error-container',
  redeemed: 'bg-surface-variant text-on-surface-variant',
  rolled_over: 'bg-primary-fixed text-on-primary-fixed',
};

const RENEWAL_LABELS: Record<string, string> = {
  auto_redeem: 'Cairkan otomatis ke dompet tujuan',
  auto_rollover_principal: 'Perpanjang pokok otomatis',
  auto_rollover_compound: 'Perpanjang pokok + bunga otomatis',
  manual: 'Tentukan manual saat jatuh tempo',
};

const PRODUCT_LABELS: Record<string, string> = {
  conventional_rp: 'Deposito Rupiah Konvensional',
  conventional_fx: 'Deposito Valuta Asing',
  sharia: 'Deposito Syariah',
  dhe_sda_fx: 'DHE SDA Valuta Asing',
  dhe_sda_rp: 'DHE SDA Rupiah',
};

const DepositDetailModal = ({ isOpen, onClose, depositId, bankLogo, canManage, onChanged, onEdit, onDelete }: DepositDetailModalProps) => {
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  // Form realisasi
  const [actualGross, setActualGross] = useState('');
  const [actualTax, setActualTax] = useState('');
  const [actualNet, setActualNet] = useState('');
  const [actualDate, setActualDate] = useState('');
  const [actualNote, setActualNote] = useState('');

  // Form aksi
  const [redeemDate, setRedeemDate] = useState(localDateStr(new Date()));
  const [newRate, setNewRate] = useState('');
  const [newTenor, setNewTenor] = useState('');

  const load = useCallback(async () => {
    if (!depositId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const d = await depositsApi.get(depositId);
      setDetail(d);
      setActualGross(d.actual_gross_interest !== null && d.actual_gross_interest !== undefined ? String(d.actual_gross_interest) : '');
      setActualTax(d.actual_tax_amount !== null && d.actual_tax_amount !== undefined ? String(d.actual_tax_amount) : '');
      setActualNet(d.actual_net_interest !== null && d.actual_net_interest !== undefined ? String(d.actual_net_interest) : '');
      setActualDate(d.actual_received_date || localDateStr(new Date()));
      setActualNote(d.actual_note || '');
      const today = localDateStr(new Date());
      setRedeemDate(today);
      setNewRate(d.next_rate_percent !== null && d.next_rate_percent !== undefined ? String(d.next_rate_percent) : '');
      setNewTenor(d.tenor_months ? String(d.tenor_months) : '');
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal memuat detail deposito');
    } finally {
      setLoading(false);
    }
  }, [depositId]);

  useEffect(() => {
    if (isOpen && depositId) {
      setSuccessMsg(null);
      load();
    }
  }, [isOpen, depositId, load]);

  const isOpenStatus = detail && (detail.status === 'active' || detail.status === 'matured');
  const today = localDateStr(new Date());
  const canRollover = isOpenStatus && (detail.display_status === 'matured' || detail.maturity_date <= today);

  const handleSaveRealization = async () => {
    if (!detail) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    if (actualGross === '' && actualTax === '' && actualNet === '') {
      setErrorMsg('Isi minimal salah satu: bunga aktual, pajak aktual, atau bunga bersih aktual.');
      return;
    }
    setIsBusy(true);
    try {
      await depositsApi.realization(detail.id, {
        actual_gross_interest: actualGross === '' ? null : parseNumberString(actualGross),
        actual_tax_amount: actualTax === '' ? null : parseNumberString(actualTax),
        actual_net_interest: actualNet === '' ? null : parseNumberString(actualNet),
        actual_received_date: actualDate || null,
        actual_note: actualNote || null,
      });
      setSuccessMsg('Realisasi bank disimpan.');
      await load();
      onChanged();
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal menyimpan realisasi');
    } finally {
      setIsBusy(false);
    }
  };

  const handleRedeem = async (method: 'redeem' | 'rollover_principal' | 'rollover_compound') => {
    if (!detail) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    const label = method === 'redeem'
      ? (redeemDate < detail.maturity_date ? 'Cairkan deposito SEBELUM jatuh tempo? Bunga dihitung untuk hari berjalan.' : 'Cairkan deposito ke dompet tujuan?')
      : method === 'rollover_principal'
        ? 'Perpanjang deposito dengan pokok sama? Bunga bersih akan dicairkan ke dompet tujuan.'
        : 'Perpanjang deposito dengan pokok + bunga bersih digabung?';
    if (!confirm(label)) return;
    setIsBusy(true);
    try {
      const payload: any = { method, date: redeemDate || today };
      if (method !== 'redeem') {
        if (newRate !== '') payload.new_rate_percent = Number(newRate.replace(',', '.'));
        if (newTenor !== '') payload.new_tenor_months = parseInt(newTenor, 10) || null;
      }
      const res = await depositsApi.redeem(detail.id, payload);
      setSuccessMsg(method === 'redeem' ? 'Deposito dicairkan.' : 'Deposito diperpanjang. Deposito baru telah dibuat.');
      await load();
      onChanged();
      if (res?.newDeposit?.id) {
        // Tetap tampilkan deposito lama; pengguna dapat melihat deposito baru di daftar.
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal memproses deposito');
    } finally {
      setIsBusy(false);
    }
  };

  const handleDelete = () => {
    if (!detail || !onDelete) return;
    onClose();
    onDelete(detail);
  };

  const inputClass = 'w-full bg-surface-container-lowest border border-outline-variant/50 rounded-lg py-2 px-3 focus:outline-none focus:ring-2 focus:ring-secondary/50 text-on-surface text-sm';
  const labelClass = 'block font-body-sm text-[11px] text-on-surface-variant mb-1';

  return (
    <ModalOverlay isOpen={isOpen} onClose={onClose} title="Detail Deposito" width="max-w-3xl">
      {loading && !detail ? (
        <p className="text-sm text-on-surface-variant py-6 text-center">Memuat detail deposito...</p>
      ) : !detail ? (
        <p className="text-sm text-error py-6 text-center">{errorMsg || 'Deposito tidak ditemukan.'}</p>
      ) : (
        <div className="flex flex-col gap-5">
          {/* Header */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {bankLogo ? (
                <div className="w-11 h-11 rounded-xl border border-outline-variant/40 overflow-hidden bg-white flex items-center justify-center p-1 shrink-0">
                  <img src={bankLogo} alt={detail.bank_name} className="w-full h-full object-contain" />
                </div>
              ) : (
                <div className="w-11 h-11 rounded-xl bg-surface-container flex items-center justify-center text-on-surface-variant shrink-0">
                  <span className="material-symbols-outlined" style={{ fontSize: '22px' }}>savings</span>
                </div>
              )}
              <div className="min-w-0">
                <h3 className="font-headline-md text-[20px] font-bold text-on-surface truncate">{detail.name}</h3>
                <p className="text-sm text-on-surface-variant">{detail.bank_name} · {PRODUCT_LABELS[detail.product_type] || detail.product_type}</p>
              </div>
            </div>
            <span className={`px-3 py-1 rounded-lg font-label-caps text-[10px] uppercase ${STATUS_STYLE[detail.display_status] || 'bg-surface-variant text-on-surface-variant'}`}>
              {detail.status_label}
            </span>
          </div>

          {/* Ringkasan */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-surface-container-low rounded-xl p-3">
              <p className="text-[11px] text-on-surface-variant">Nominal Pokok</p>
              <p className="font-bold text-on-surface">{formatRp(Number(detail.principal || 0))}</p>
            </div>
            <div className="bg-surface-container-low rounded-xl p-3">
              <p className="text-[11px] text-on-surface-variant">Suku Bunga / Tahun</p>
              <p className="font-bold text-on-surface">{detail.annual_rate}%</p>
            </div>
            <div className="bg-surface-container-low rounded-xl p-3">
              <p className="text-[11px] text-on-surface-variant">Tanggal Mulai</p>
              <p className="font-semibold text-on-surface text-sm">{detail.start_date}</p>
            </div>
            <div className="bg-surface-container-low rounded-xl p-3">
              <p className="text-[11px] text-on-surface-variant">Tanggal Jatuh Tempo</p>
              <p className="font-semibold text-on-surface text-sm">{detail.maturity_date}</p>
            </div>
            <div className="bg-surface-container-low rounded-xl p-3">
              <p className="text-[11px] text-on-surface-variant">Lama Tenor</p>
              <p className="font-semibold text-on-surface text-sm">{detail.tenor_days} hari{detail.tenor_months ? ` (${detail.tenor_months} bln)` : ''}</p>
            </div>
            <div className="bg-surface-container-low rounded-xl p-3">
              <p className="text-[11px] text-on-surface-variant">Sisa Waktu</p>
              <p className="font-semibold text-on-surface text-sm">
                {detail.status === 'active' || detail.status === 'matured'
                  ? (detail.days_left > 0 ? `${detail.days_left} hari lagi` : detail.is_overdue ? `Terlambat ${Math.abs(detail.days_left)} hari` : 'Hari ini')
                  : (detail.redeemed_at ? `Selesai ${detail.redeemed_at}` : '-')}
              </p>
            </div>
            <div className="bg-surface-container-low rounded-xl p-3">
              <p className="text-[11px] text-on-surface-variant">Basis Hari</p>
              <p className="font-semibold text-on-surface text-sm">{detail.day_basis} hari</p>
            </div>
            <div className="bg-surface-container-low rounded-xl p-3">
              <p className="text-[11px] text-on-surface-variant">Perpanjangan</p>
              <p className="font-semibold text-on-surface text-[12px]">{RENEWAL_LABELS[detail.renewal_method] || detail.renewal_method}</p>
            </div>
          </div>

          {/* Dompet */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div className="border border-outline-variant/50 rounded-xl p-3">
              <p className="text-[11px] text-on-surface-variant uppercase font-label-caps mb-1">Dompet Sumber</p>
              <p className="font-medium text-on-surface">{detail.source_wallet_name || '-'}{detail.source_wallet_bank ? ` (${detail.source_wallet_bank})` : ''}</p>
            </div>
            <div className="border border-outline-variant/50 rounded-xl p-3">
              <p className="text-[11px] text-on-surface-variant uppercase font-label-caps mb-1">Dompet Tujuan Pencairan</p>
              <p className="font-medium text-on-surface">{detail.destination_wallet_name || '-'}{detail.destination_wallet_bank ? ` (${detail.destination_wallet_bank})` : ''}</p>
            </div>
          </div>

          {/* Bunga & Pajak */}
          <div className="border border-outline-variant/50 rounded-xl p-4 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h4 className="font-label-caps text-label-caps text-on-surface-variant uppercase">Rincian Bunga & Pajak</h4>
              <span className="text-[11px] text-on-surface-variant">{detail.has_realization ? 'Realisasi bank' : 'Estimasi'}</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              <div>
                <p className="text-[11px] text-on-surface-variant">Bunga Kotor</p>
                <p className="font-semibold text-on-surface">{formatRp(Number(detail.effective_gross_interest ?? 0))}</p>
              </div>
              <div>
                <p className="text-[11px] text-on-surface-variant">Pajak ({detail.actual_tax_amount !== null && detail.actual_tax_amount !== undefined ? 'realisasi' : `${detail.tax_rate_applied}%`})</p>
                <p className="font-semibold text-error">{formatRp(Number(detail.effective_tax_amount ?? 0))}</p>
              </div>
              <div>
                <p className="text-[11px] text-on-surface-variant">Bunga Bersih</p>
                <p className="font-semibold text-secondary">{formatRp(Number(detail.effective_net_interest ?? 0))}</p>
              </div>
              <div>
                <p className="text-[11px] text-on-surface-variant">{detail.status === 'active' || detail.status === 'matured' ? 'Estimasi Total Pencairan' : 'Total Pencairan'}</p>
                <p className="font-bold text-on-surface">{formatRp(detail.total_payout_realized ?? (Number(detail.principal || 0) + Number(detail.effective_net_interest ?? 0)))}</p>
              </div>
            </div>
            {(detail.tax_rule_name || detail.tax_basis_note) && (
              <div className="bg-surface-container-low rounded-lg p-3 text-[11px] text-on-surface-variant leading-relaxed mt-1">
                <p className="font-medium text-on-surface">{detail.tax_rule_name}{detail.tax_rule_law ? ` · ${detail.tax_rule_law}` : ''}</p>
                <p className="mt-1">{detail.tax_basis_note}</p>
                {detail.tax_aggregate_amount !== null && detail.tax_aggregate_amount !== undefined && (
                  <p className="mt-1">Total deposito + tabungan saat perhitungan: {formatRp(Number(detail.tax_aggregate_amount))}</p>
                )}
                <p className="mt-1">Perhitungan WealthDash adalah estimasi. Bank melakukan pemotongan pajak aktual.</p>
              </div>
            )}
            {detail.redeemed_net_interest !== null && detail.redeemed_net_interest !== undefined && (
              <p className="text-[11px] text-on-surface-variant">
                Tercatat saat selesai: bunga kotor {formatRp(Number(detail.redeemed_gross_interest || 0))}, pajak {formatRp(Number(detail.redeemed_tax_amount || 0))}, bunga bersih {formatRp(Number(detail.redeemed_net_interest || 0))}.
              </p>
            )}
          </div>

          {/* Realisasi Bank */}
          {isOpenStatus && canManage && (
            <div className="border border-outline-variant/50 rounded-xl p-4 flex flex-col gap-3">
              <div>
                <h4 className="font-label-caps text-label-caps text-on-surface-variant uppercase">Realisasi Bank (Opsional)</h4>
                <p className="text-[11px] text-on-surface-variant mt-1">
                  Simpan nilai aktual dari bank. Nilai estimasi tetap tersimpan terpisah dan tidak diubah. Bila Anda mengisi bunga bersih aktual, nilai itu dipakai apa adanya sehingga pajak tidak dipotong dua kali. Pajak tidak dicatat sebagai pengeluaran karena sudah mengurangi bunga bersih.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className={labelClass}>Bunga Aktual (Rp)</label>
                  <input type="text" inputMode="numeric" value={actualGross ? formatNumberString(actualGross) : ''} onChange={e => setActualGross(e.target.value.replace(/\D/g, ''))} placeholder="Opsional" className={inputClass} />
                </div>
                <div>
                  <label className={labelClass}>Pajak Aktual (Rp)</label>
                  <input type="text" inputMode="numeric" value={actualTax ? formatNumberString(actualTax) : ''} onChange={e => setActualTax(e.target.value.replace(/\D/g, ''))} placeholder="Opsional" className={inputClass} />
                </div>
                <div>
                  <label className={labelClass}>Bunga Bersih Aktual (Rp)</label>
                  <input type="text" inputMode="numeric" value={actualNet ? formatNumberString(actualNet) : ''} onChange={e => setActualNet(e.target.value.replace(/\D/g, ''))} placeholder="Opsional" className={inputClass} />
                </div>
                <div>
                  <label className={labelClass}>Tanggal Realisasi</label>
                  <input type="date" value={actualDate} onChange={e => setActualDate(e.target.value)} className={inputClass} />
                </div>
                <div className="sm:col-span-2">
                  <label className={labelClass}>Catatan</label>
                  <input type="text" value={actualNote} onChange={e => setActualNote(e.target.value)} placeholder="Contoh: sesuai bukti bank" className={inputClass} />
                </div>
              </div>
              <div className="flex justify-end">
                <button type="button" disabled={isBusy} onClick={handleSaveRealization} className="py-2 px-4 rounded-lg bg-secondary text-on-secondary hover:bg-on-secondary-fixed-variant font-label-caps text-label-caps disabled:opacity-60">
                  Simpan Realisasi
                </button>
              </div>
            </div>
          )}

          {/* Aksi Pencairan / Perpanjangan */}
          {isOpenStatus && canManage && (
            <div className="border border-outline-variant/50 rounded-xl p-4 flex flex-col gap-3">
              <h4 className="font-label-caps text-label-caps text-on-surface-variant uppercase">Pencairan & Perpanjangan</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelClass}>Tanggal Pencairan / Keputusan</label>
                  <input type="date" value={redeemDate} onChange={e => setRedeemDate(e.target.value)} className={inputClass} />
                  <p className="text-[11px] text-on-surface-variant mt-1">Tanggal sebelum jatuh tempo berarti pencairan dini (bunga dihitung untuk hari berjalan).</p>
                </div>
                {canRollover && (
                  <div>
                    <label className={labelClass}>Pengaturan Periode Berikutnya (untuk perpanjangan)</label>
                    <div className="flex gap-2">
                      <input type="text" inputMode="decimal" value={newRate} onChange={e => setNewRate(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="Bunga baru %" className={inputClass} />
                      <input type="text" inputMode="numeric" value={newTenor} onChange={e => setNewTenor(e.target.value.replace(/\D/g, ''))} placeholder="Tenor (bln)" className={inputClass} />
                    </div>
                    <p className="text-[11px] text-on-surface-variant mt-1">Kosongkan untuk memakai suku bunga dan tenor saat ini.</p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={isBusy} onClick={() => handleRedeem('redeem')} className="py-2.5 px-4 rounded-lg bg-secondary text-on-secondary hover:bg-on-secondary-fixed-variant font-label-caps text-label-caps disabled:opacity-60">
                  Cairkan ke Dompet
                </button>
                {canRollover && (
                  <>
                    <button type="button" disabled={isBusy} onClick={() => handleRedeem('rollover_principal')} className="py-2.5 px-4 rounded-lg border border-secondary text-secondary hover:bg-secondary/10 font-label-caps text-label-caps disabled:opacity-60">
                      Perpanjang Pokok
                    </button>
                    <button type="button" disabled={isBusy} onClick={() => handleRedeem('rollover_compound')} className="py-2.5 px-4 rounded-lg border border-secondary text-secondary hover:bg-secondary/10 font-label-caps text-label-caps disabled:opacity-60">
                      Perpanjang Pokok + Bunga
                    </button>
                  </>
                )}
                {!canRollover && (
                  <span className="text-[11px] text-on-surface-variant self-center">Perpanjangan tersedia saat atau setelah tanggal jatuh tempo.</span>
                )}
              </div>
            </div>
          )}

          {isOpenStatus && !canManage && (
            <p className="text-[12px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              Fitur Deposito sedang nonaktif. Deposito aktif tetap dapat dilihat dan dicairkan. Aktifkan kembali di Pengaturan untuk mengubah atau menambah deposito.
            </p>
          )}

          {errorMsg && <p className="text-xs text-error bg-error-container/20 border border-error/30 rounded-lg px-3 py-2">{errorMsg}</p>}
          {successMsg && <p className="text-xs text-secondary bg-secondary-container/30 border border-secondary/30 rounded-lg px-3 py-2">{successMsg}</p>}

          {/* Riwayat Transaksi Terkait */}
          <div>
            <h4 className="font-label-caps text-label-caps text-on-surface-variant uppercase mb-2">Riwayat Transaksi Terkait</h4>
            {detail.transactions && detail.transactions.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                {detail.transactions.map((tx: any) => (
                  <div key={tx.id} className="flex items-center justify-between gap-3 bg-surface-container-low rounded-lg px-3 py-2 text-[12px]">
                    <div className="min-w-0">
                      <p className="text-on-surface font-medium truncate">{tx.note}</p>
                      <p className="text-on-surface-variant text-[11px]">{tx.date} · {tx.category_name || tx.type}</p>
                    </div>
                    <span className={`font-semibold shrink-0 ${tx.type === 'income' ? 'text-[#3B82F6]' : 'text-on-surface'}`}>{formatRp(Number(tx.amount || 0))}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[12px] text-on-surface-variant">Belum ada transaksi terkait.</p>
            )}
          </div>

          {/* Riwayat Aktivitas */}
          <div>
            <h4 className="font-label-caps text-label-caps text-on-surface-variant uppercase mb-2">Riwayat Aktivitas Deposito</h4>
            {detail.events && detail.events.length > 0 ? (
              <div className="flex flex-col gap-2">
                {detail.events.map((ev: any) => (
                  <div key={ev.id} className="border-l-2 border-outline-variant pl-3 py-0.5">
                    <p className="text-[12px] text-on-surface">{ev.description}</p>
                    <p className="text-[10px] text-on-surface-variant">{ev.created_at} · {ev.event_type}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[12px] text-on-surface-variant">Belum ada riwayat aktivitas.</p>
            )}
          </div>

          <div className="flex flex-wrap gap-2 pt-1 border-t border-outline-variant/40">
            {canManage && detail.status === 'active' && onEdit && (
              <button type="button" onClick={() => onEdit(detail)} className="py-2.5 px-4 rounded-lg border border-outline-variant text-on-surface hover:bg-surface-container-low font-label-caps text-label-caps">
                Edit Deposito
              </button>
            )}
            {canManage && isOpenStatus && onDelete && (
              <button type="button" onClick={handleDelete} className="py-2.5 px-4 rounded-lg border border-error/40 text-error hover:bg-error-container/20 font-label-caps text-label-caps">
                Hapus / Batalkan
              </button>
            )}
            <div className="flex-1" />
            <button type="button" onClick={onClose} className="py-2.5 px-5 rounded-lg bg-surface-container-high text-on-surface hover:bg-surface-container font-label-caps text-label-caps">
              Tutup
            </button>
          </div>
        </div>
      )}
    </ModalOverlay>
  );
};

export default DepositDetailModal;
