import { useState, useEffect, useMemo } from 'react';
import ModalOverlay from './ModalOverlay';
import { formatNumberString, parseNumberString, formatRp } from '../../hooks/useApi';
import { addMonthsToDate, calcTaxPreview, localDateStr, type PreviewRule } from '../../services/depositCalc';
import type { Wallet } from '../../types';

interface DepositFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editData?: any | null;
  wallets: Wallet[];
  taxRules: PreviewRule[];
  deposits: any[];
  bankId?: string;
  defaultBankName?: string;
  onSave: (data: any) => Promise<void> | void;
  onDelete?: () => void;
}

const PRODUCT_OPTIONS = [
  { value: 'conventional_rp', label: 'Deposito Rupiah Konvensional' },
  { value: 'conventional_fx', label: 'Deposito Valuta Asing' },
  { value: 'sharia', label: 'Deposito Syariah' },
  { value: 'dhe_sda_fx', label: 'DHE SDA Valuta Asing (PP 22/2024)' },
  { value: 'dhe_sda_rp', label: 'DHE SDA Rupiah (PP 22/2024)' },
];

const RENEWAL_OPTIONS = [
  { value: 'auto_redeem', label: 'Cairkan otomatis ke dompet tujuan' },
  { value: 'auto_rollover_principal', label: 'Perpanjang pokok otomatis (bunga ke dompet)' },
  { value: 'auto_rollover_compound', label: 'Perpanjang pokok + bunga otomatis' },
  { value: 'manual', label: 'Tentukan manual saat jatuh tempo' },
];

const walletLabel = (w: Wallet) =>
  w.bank_name && w.bank_name.toLowerCase() !== w.name.toLowerCase()
    ? `${w.bank_name} - ${w.name}`
    : w.name;

const DepositFormModal = ({ isOpen, onClose, editData, wallets, taxRules, deposits, bankId, defaultBankName, onSave, onDelete }: DepositFormModalProps) => {
  const today = localDateStr(new Date());
  const [name, setName] = useState('');
  const [bankName, setBankName] = useState('');
  const [productType, setProductType] = useState('conventional_rp');
  const [principal, setPrincipal] = useState('');
  const [annualRate, setAnnualRate] = useState('');
  const [startDate, setStartDate] = useState(today);
  const [tenorPreset, setTenorPreset] = useState('1');
  const [customTenorMonths, setCustomTenorMonths] = useState('');
  const [customMaturity, setCustomMaturity] = useState('');
  const [dayBasisPreset, setDayBasisPreset] = useState('365');
  const [customDayBasis, setCustomDayBasis] = useState('');
  const [renewalMethod, setRenewalMethod] = useState('manual');
  const [nextRate, setNextRate] = useState('');
  const [sourceWalletId, setSourceWalletId] = useState('');
  const [destinationWalletId, setDestinationWalletId] = useState('');
  const [taxMode, setTaxMode] = useState<'auto' | 'manual'>('auto');
  const [manualTaxRate, setManualTaxRate] = useState('');
  const [note, setNote] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Dompet sumber dan tujuan hanya dari bank yang sedang dibuka.
  const sourceWallets = useMemo(
    () => wallets.filter(w => (
      !bankId ||
      w.bank_id === bankId ||
      (editData && (w.id === editData.source_wallet_id || w.id === editData.destination_wallet_id))
    )),
    [wallets, bankId, editData]
  );

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    if (editData) {
      setName(editData.name || '');
      setBankName(editData.bank_name || '');
      setProductType(editData.product_type || 'conventional_rp');
      setPrincipal(String(editData.principal ?? ''));
      setAnnualRate(String(editData.annual_rate ?? ''));
      setStartDate(editData.start_date || today);
      const tm = editData.tenor_months;
      const presetMatch = tm && [1, 3, 6, 12].includes(Number(tm)) && addMonthsToDate(editData.start_date, Number(tm)) === editData.maturity_date;
      if (presetMatch) {
        setTenorPreset(String(tm));
        setCustomTenorMonths('');
        setCustomMaturity('');
      } else {
        setTenorPreset('custom');
        setCustomTenorMonths(tm ? String(tm) : '');
        setCustomMaturity(editData.maturity_date || '');
      }
      const basis = Number(editData.day_basis || 365);
      if (basis === 365 || basis === 360) {
        setDayBasisPreset(String(basis));
        setCustomDayBasis('');
      } else {
        setDayBasisPreset('custom');
        setCustomDayBasis(String(basis));
      }
      setRenewalMethod(editData.renewal_method || 'manual');
      setNextRate(editData.next_rate_percent !== null && editData.next_rate_percent !== undefined ? String(editData.next_rate_percent) : '');
      setSourceWalletId(editData.source_wallet_id || '');
      setDestinationWalletId(editData.destination_wallet_id || '');
      setTaxMode(editData.tax_mode === 'manual' ? 'manual' : 'auto');
      setManualTaxRate(editData.manual_tax_rate !== null && editData.manual_tax_rate !== undefined ? String(editData.manual_tax_rate) : '');
      setNote(editData.note || '');
    } else {
      setName('');
      setBankName(defaultBankName || '');
      setProductType('conventional_rp');
      setPrincipal('');
      setAnnualRate('');
      setStartDate(today);
      setTenorPreset('1');
      setCustomTenorMonths('');
      setCustomMaturity('');
      setDayBasisPreset('365');
      setCustomDayBasis('');
      setRenewalMethod('manual');
      setNextRate('');
      const defaultSource = sourceWallets[0]?.id || '';
      setSourceWalletId(defaultSource);
      setDestinationWalletId(defaultSource);
      setTaxMode('auto');
      setManualTaxRate('');
      setNote('');
    }
  }, [isOpen, editData, defaultBankName]);

  const tenorMonths = useMemo(() => {
    if (tenorPreset !== 'custom') return Number(tenorPreset);
    const n = parseInt(customTenorMonths, 10);
    return Number.isFinite(n) && n > 0 ? n : null;
  }, [tenorPreset, customTenorMonths]);

  const maturityDate = useMemo(() => {
    if (tenorPreset === 'custom' && customMaturity) return customMaturity;
    if (tenorMonths && startDate) return addMonthsToDate(startDate, tenorMonths);
    return '';
  }, [tenorPreset, customMaturity, tenorMonths, startDate]);

  const dayBasis = useMemo(() => {
    if (dayBasisPreset !== 'custom') return Number(dayBasisPreset);
    const n = parseInt(customDayBasis, 10);
    return Number.isFinite(n) && n > 0 ? n : 365;
  }, [dayBasisPreset, customDayBasis]);

  const parsedPrincipal = parseNumberString(principal) || 0;
  const parsedRate = Number(String(annualRate).replace(',', '.')) || 0;
  const parsedManualTax = Number(String(manualTaxRate).replace(',', '.')) || 0;

  const aggregate = useMemo(() => {
    const activeDeposits = deposits
      .filter(d => (d.status === 'active' || d.status === 'matured') && d.id !== editData?.id)
      .reduce((s, d) => s + Number(d.principal || 0), 0);
    const savingsWallets = wallets
      .filter(w => w.cluster === 'savings')
      .reduce((s, w) => s + Number(w.balance || 0), 0);
    return activeDeposits + savingsWallets;
  }, [deposits, wallets, editData]);

  const preview = useMemo(() => {
    if (parsedPrincipal <= 0 || !startDate || !maturityDate || maturityDate <= startDate) return null;
    return calcTaxPreview({
      principal: parsedPrincipal,
      annualRate: parsedRate,
      startDate,
      maturityDate,
      dayBasis,
      productType,
      taxMode,
      manualTaxRate: parsedManualTax,
      rules: taxRules,
      aggregate,
    });
  }, [parsedPrincipal, parsedRate, startDate, maturityDate, dayBasis, productType, taxMode, parsedManualTax, taxRules, aggregate]);

  const bankNames = useMemo(() => Array.from(new Set(wallets.map(w => w.bank_name || w.name).filter(Boolean))), [wallets]);
  const tenorDays = preview ? Math.max(0, Math.round((new Date(`${maturityDate}T00:00:00Z`).getTime() - new Date(`${startDate}T00:00:00Z`).getTime()) / 86400000)) : 0;

  const handleSubmit = async () => {
    setErrorMsg(null);
    if (!name.trim()) return setErrorMsg('Nama deposito wajib diisi.');
    if (!bankName.trim()) return setErrorMsg('Nama bank atau penyedia wajib diisi.');
    if (parsedPrincipal <= 0) return setErrorMsg('Nominal pokok harus lebih besar dari Rp0.');
    if (parsedRate < 0 || annualRate === '') return setErrorMsg('Suku bunga tahunan wajib diisi.');
    if (!startDate) return setErrorMsg('Tanggal mulai wajib diisi.');
    if (!maturityDate) return setErrorMsg('Tentukan tenor atau tanggal jatuh tempo.');
    if (maturityDate <= startDate) return setErrorMsg('Tanggal jatuh tempo harus setelah tanggal mulai.');
    if (taxMode === 'manual' && (manualTaxRate === '' || parsedManualTax < 0 || parsedManualTax > 100)) {
      return setErrorMsg('Mode manual membutuhkan persentase pajak 0-100.');
    }
    const source = sourceWallets.find(w => w.id === sourceWalletId);
    if (!source) return setErrorMsg('Pilih dompet sumber dana dari bank ini.');
    if (!sourceWallets.some(w => w.id === destinationWalletId)) return setErrorMsg('Pilih dompet tujuan pencairan dari bank ini.');
    const available = source.balance + (editData && editData.source_wallet_id === sourceWalletId ? Number(editData.principal || 0) : 0);
    if (available < parsedPrincipal) {
      return setErrorMsg(`Saldo ${walletLabel(source)} tidak mencukupi (tersedia ${formatRp(available)}).`);
    }

    setIsSubmitting(true);
    try {
      await onSave({
        name: name.trim(),
        bank_name: bankName.trim(),
        bank_id: editData?.bank_id || bankId || null,
        product_type: productType,
        principal: parsedPrincipal,
        annual_rate: parsedRate,
        start_date: startDate,
        tenor_months: tenorMonths,
        maturity_date: maturityDate,
        day_basis: dayBasis,
        renewal_method: renewalMethod,
        next_rate_percent: nextRate === '' ? null : Number(String(nextRate).replace(',', '.')),
        source_wallet_id: sourceWalletId,
        destination_wallet_id: destinationWalletId,
        tax_mode: taxMode,
        manual_tax_rate: taxMode === 'manual' ? parsedManualTax : null,
        note: note.trim() || null,
      });
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal menyimpan deposito.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const inputClass = 'w-full bg-surface-container-lowest border border-outline-variant/50 rounded-lg py-2.5 px-3 focus:outline-none focus:ring-2 focus:ring-secondary/50 text-on-surface text-sm';
  const labelClass = 'block font-body-sm text-[12px] text-on-surface-variant mb-1.5';

  return (
    <ModalOverlay isOpen={isOpen} onClose={onClose} title={editData ? 'Edit Deposito' : 'Tambah Deposito'} width="max-w-3xl">
      <div className="flex flex-col gap-5">
        {/* Informasi Deposito */}
        <section className="flex flex-col gap-3">
          <h3 className="font-label-caps text-label-caps text-on-surface-variant uppercase">Informasi Deposito</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Nama Deposito</label>
              <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder="Contoh: Deposito Berjangka 3 Bulan" className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Bank / Penyedia</label>
              <input type="text" list="deposit-bank-list" value={bankName} onChange={e => setBankName(e.target.value)} placeholder="Contoh: Bank Jago" className={inputClass} />
              <datalist id="deposit-bank-list">
                {bankNames.map(b => <option key={b} value={b} />)}
              </datalist>
            </div>
            <div>
              <label className={labelClass}>Jenis Produk (dasar pajak otomatis)</label>
              <select value={productType} onChange={e => setProductType(e.target.value)} className={inputClass}>
                {PRODUCT_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass}>Nominal Pokok (Rp)</label>
              <input type="text" inputMode="numeric" value={principal ? formatNumberString(principal) : ''} onChange={e => setPrincipal(e.target.value.replace(/\D/g, ''))} placeholder="0" className={`${inputClass} font-semibold`} />
            </div>
            <div>
              <label className={labelClass}>Suku Bunga per Tahun (%)</label>
              <input type="text" inputMode="decimal" value={annualRate} onChange={e => setAnnualRate(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="Contoh: 5" className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Tanggal Mulai</label>
              <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Tenor</label>
              <select value={tenorPreset} onChange={e => setTenorPreset(e.target.value)} className={inputClass}>
                <option value="1">1 Bulan</option>
                <option value="3">3 Bulan</option>
                <option value="6">6 Bulan</option>
                <option value="12">12 Bulan</option>
                <option value="custom">Tenor Khusus</option>
              </select>
            </div>
            {tenorPreset === 'custom' && (
              <div>
                <label className={labelClass}>Tenor Khusus (bulan, opsional)</label>
                <input type="text" inputMode="numeric" value={customTenorMonths} onChange={e => setCustomTenorMonths(e.target.value.replace(/\D/g, ''))} placeholder="Contoh: 9" className={inputClass} />
              </div>
            )}
            <div>
              <label className={labelClass}>
                Tanggal Jatuh Tempo {tenorPreset === 'custom' ? '(manual, opsional)' : '(otomatis)'}
              </label>
              <input
                type="date"
                value={maturityDate}
                readOnly={tenorPreset !== 'custom'}
                onChange={e => setCustomMaturity(e.target.value)}
                className={`${inputClass} ${tenorPreset !== 'custom' ? 'opacity-70' : ''}`}
              />
              {tenorPreset === 'custom' && !customMaturity && (
                <p className="text-[11px] text-on-surface-variant mt-1">Isi tenor (bulan) atau pilih tanggal jatuh tempo manual.</p>
              )}
            </div>
            <div>
              <label className={labelClass}>Basis Hari Bunga</label>
              <div className="flex gap-2">
                <select value={dayBasisPreset} onChange={e => setDayBasisPreset(e.target.value)} className={inputClass}>
                  <option value="365">365 Hari</option>
                  <option value="360">360 Hari</option>
                  <option value="custom">Khusus</option>
                </select>
                {dayBasisPreset === 'custom' && (
                  <input type="text" inputMode="numeric" value={customDayBasis} onChange={e => setCustomDayBasis(e.target.value.replace(/\D/g, ''))} placeholder="Hari" className={`${inputClass} w-24`} />
                )}
              </div>
            </div>
            <div>
              <label className={labelClass}>Metode Perpanjangan (saat jatuh tempo)</label>
              <select value={renewalMethod} onChange={e => setRenewalMethod(e.target.value)} className={inputClass}>
                {RENEWAL_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            {renewalMethod !== 'auto_redeem' && renewalMethod !== 'manual' && (
              <div>
                <label className={labelClass}>Suku Bunga Periode Berikutnya (%, opsional)</label>
                <input type="text" inputMode="decimal" value={nextRate} onChange={e => setNextRate(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="Kosongkan = pakai suku bunga saat ini" className={inputClass} />
                <p className="text-[11px] text-on-surface-variant mt-1">Isi bila bank menerapkan suku bunga baru untuk periode perpanjangan.</p>
              </div>
            )}
          </div>
        </section>

        {/* Dompet */}
        <section className="flex flex-col gap-3">
          <h3 className="font-label-caps text-label-caps text-on-surface-variant uppercase">Dompet Sumber & Tujuan</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Dompet Sumber Dana ({defaultBankName || 'bank ini'})</label>
              <select value={sourceWalletId} onChange={e => setSourceWalletId(e.target.value)} className={inputClass}>
                <option value="">-- Pilih Dompet --</option>
                {sourceWallets.map(w => (
                  <option key={w.id} value={w.id}>{walletLabel(w)} ({formatRp(w.balance)})</option>
                ))}
              </select>
              <p className="text-[11px] text-on-surface-variant mt-1">Hanya dompet dari bank ini. Saldo dompet sumber berkurang saat deposito dibuat (transfer antar-aset, bukan pengeluaran).</p>
            </div>
            <div>
              <label className={labelClass}>Dompet Tujuan Pencairan ({defaultBankName || 'bank ini'})</label>
              <select value={destinationWalletId} onChange={e => setDestinationWalletId(e.target.value)} className={inputClass}>
                <option value="">-- Pilih Dompet --</option>
                {sourceWallets.map(w => (
                  <option key={w.id} value={w.id}>{walletLabel(w)} ({formatRp(w.balance)})</option>
                ))}
              </select>
              <p className="text-[11px] text-on-surface-variant mt-1">Hanya dompet dari bank ini. Pokok dan bunga bersih masuk ke dompet ini saat cair atau diperpanjang.</p>
            </div>
          </div>
        </section>

        {/* Pajak */}
        <section className="flex flex-col gap-3">
          <h3 className="font-label-caps text-label-caps text-on-surface-variant uppercase">Pengaturan Pajak</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Mode Pajak</label>
              <select value={taxMode} onChange={e => setTaxMode(e.target.value as 'auto' | 'manual')} className={inputClass}>
                <option value="auto">Otomatis (Direkomendasikan)</option>
                <option value="manual">Manual</option>
              </select>
            </div>
            {taxMode === 'manual' && (
              <div>
                <label className={labelClass}>Persentase Pajak Manual (%)</label>
                <input type="text" inputMode="decimal" value={manualTaxRate} onChange={e => setManualTaxRate(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="Contoh: 20" className={inputClass} />
                <p className="text-[11px] text-warning mt-1 text-amber-700">Persentase pajak manual merupakan input pengguna dan belum tentu sesuai ketentuan perpajakan yang berlaku.</p>
              </div>
            )}
          </div>
        </section>

        {/* Pratinjau */}
        <section className="bg-surface-container-low border border-outline-variant/60 rounded-xl p-4 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h3 className="font-label-caps text-label-caps text-on-surface-variant uppercase">Estimasi Perhitungan</h3>
            {tenorDays > 0 && <span className="text-[11px] text-on-surface-variant">{tenorDays} hari · basis {dayBasis} hari</span>}
          </div>
          {preview ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                <div>
                  <p className="text-[11px] text-on-surface-variant">Bunga Kotor</p>
                  <p className="font-semibold text-on-surface">{formatRp(preview.gross)}</p>
                </div>
                <div>
                  <p className="text-[11px] text-on-surface-variant">Pajak ({preview.rate}%)</p>
                  <p className="font-semibold text-error">{formatRp(preview.tax)}</p>
                </div>
                <div>
                  <p className="text-[11px] text-on-surface-variant">Bunga Bersih</p>
                  <p className="font-semibold text-secondary">{formatRp(preview.net)}</p>
                </div>
                <div>
                  <p className="text-[11px] text-on-surface-variant">Total Pencairan</p>
                  <p className="font-bold text-on-surface">{formatRp(preview.total)}</p>
                </div>
              </div>
              <p className="text-[11px] text-on-surface-variant leading-relaxed mt-1">
                <span className="font-medium">{preview.ruleName}</span>{preview.law ? ` · ${preview.law}` : ''}<br />
                {preview.note}
              </p>
            </>
          ) : (
            <p className="text-[12px] text-on-surface-variant">Isi nominal pokok, suku bunga, tanggal mulai, dan tenor untuk melihat estimasi bunga, pajak, dan total pencairan.</p>
          )}
        </section>

        <div>
          <label className={labelClass}>Catatan (Opsional)</label>
          <input type="text" value={note} onChange={e => setNote(e.target.value)} placeholder="Contoh: deposito dana pendidikan" className={inputClass} />
        </div>

        {errorMsg && (
          <p className="text-xs text-error bg-error-container/20 border border-error/30 rounded-lg px-3 py-2">{errorMsg}</p>
        )}

        <div className="flex flex-wrap gap-3 pt-1">
          {editData && onDelete && (
            <button
              type="button"
              onClick={onDelete}
              disabled={isSubmitting}
              className="py-2.5 px-4 rounded-lg border border-error/40 text-error hover:bg-error-container/20 font-label-caps text-label-caps transition-colors"
            >
              Hapus
            </button>
          )}
          <div className="flex-1" />
          <button
            type="button"
            onClick={onClose}
            className="py-2.5 px-5 rounded-lg border border-outline-variant font-label-caps text-label-caps text-on-surface hover:bg-surface-container-low transition-colors"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting}
            className="py-2.5 px-5 rounded-lg bg-secondary text-on-secondary hover:bg-on-secondary-fixed-variant font-label-caps text-label-caps transition-colors disabled:opacity-60"
          >
            {isSubmitting ? 'Menyimpan...' : editData ? 'Simpan Perubahan' : 'Simpan Deposito'}
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default DepositFormModal;
