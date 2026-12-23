import db from '../db/connection.js';
import type { DepositTaxRule, TaxTier } from '../utils/depositTaxRules.js';

export const DEPOSIT_PRODUCT_LABELS: Record<string, string> = {
  conventional_rp: 'Deposito Rupiah Konvensional',
  conventional_fx: 'Deposito Valuta Asing',
  sharia: 'Deposito Syariah',
  dhe_sda_fx: 'DHE SDA Valuta Asing',
  dhe_sda_rp: 'DHE SDA Rupiah',
};

export function localDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function parseDateOnly(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return null;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt;
}

export function daysBetween(start: string, end: string): number {
  const a = parseDateOnly(start);
  const b = parseDateOnly(end);
  if (!a || !b) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

export function addMonthsToDate(start: string, months: number): string {
  const dt = parseDateOnly(start);
  if (!dt) return start;
  const y = dt.getUTCFullYear();
  const m = dt.getUTCMonth();
  const day = dt.getUTCDate();
  const target = new Date(Date.UTC(y, m + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, '0')}-${String(target.getUTCDate()).padStart(2, '0')}`;
}

/** Bunga kotor dibulatkan ke bawah ke Rupiah penuh. */
export function calcGrossInterest(principal: number, annualRatePercent: number, startDate: string, endDate: string, dayBasis: number): number {
  const days = Math.max(0, daysBetween(startDate, endDate));
  const basis = dayBasis > 0 ? dayBasis : 365;
  return Math.floor((principal * (annualRatePercent / 100) * days) / basis);
}

/** Ambil aturan pajak aktif untuk jenis produk pada tanggal tertentu. */
export function getTaxRule(productType: string, date: string): DepositTaxRule | null {
  const rows = db.prepare(`
    SELECT * FROM deposit_tax_rules
    WHERE product_type = ? AND is_active = 1
    ORDER BY effective_from DESC, created_at DESC
  `).all(productType) as DepositTaxRule[];

  const inEffect = rows.find(r =>
    (!r.effective_from || r.effective_from <= date) &&
    (!r.effective_to || r.effective_to >= date)
  );
  return inEffect || rows[0] || null;
}

export function parseTiers(rule: DepositTaxRule): TaxTier[] {
  if (!rule.tiers) return [];
  try {
    const parsed = JSON.parse(rule.tiers);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Total simpanan untuk uji ambang pengecualian: gabungan pokok deposito
 * aktif/jatuh tempo (selain deposito yang sedang dihitung) + saldo dompet tabungan.
 */
export function getAggregateSavingsAmount(excludeDepositId?: string | null): number {
  const depositParams: any[] = [];
  let depositSql = `SELECT COALESCE(SUM(principal), 0) as total FROM deposits WHERE status IN ('active', 'matured')`;
  if (excludeDepositId) {
    depositSql += ' AND id != ?';
    depositParams.push(excludeDepositId);
  }
  const deposits = db.prepare(depositSql).get(...depositParams) as { total: number };
  const savingsWallets = db.prepare(
    `SELECT COALESCE(SUM(balance), 0) as total FROM wallets WHERE cluster = 'savings'`
  ).get() as { total: number };
  return (deposits?.total || 0) + (savingsWallets?.total || 0);
}

export interface TaxCalculationInput {
  productType: string;
  principal: number;
  annualRatePercent: number;
  startDate: string;
  maturityDate: string;
  dayBasis: number;
  referenceDate: string;
  taxMode?: 'auto' | 'manual';
  manualTaxRate?: number | null;
  excludeDepositId?: string | null;
  /** Override nilai bunga kotor (mis. hasil realisasi bank). */
  grossOverride?: number;
}

export interface TaxCalculationResult {
  grossInterest: number;
  taxRatePercent: number;
  taxAmount: number;
  netInterest: number;
  totalPayout: number;
  ruleCode: string | null;
  ruleName: string | null;
  lawReference: string | null;
  taxExempt: boolean;
  basisNote: string;
  aggregateAmount: number | null;
  rule: DepositTaxRule | null;
}

export function calculateDepositTax(input: TaxCalculationInput): TaxCalculationResult {
  const grossInterest = input.grossOverride !== undefined
    ? Math.max(0, Math.floor(input.grossOverride))
    : calcGrossInterest(input.principal, input.annualRatePercent, input.startDate, input.maturityDate, input.dayBasis);

  if (input.taxMode === 'manual') {
    const rate = Math.max(0, Math.min(100, Number(input.manualTaxRate ?? 0)));
    const taxAmount = Math.round((grossInterest * rate) / 100);
    const netInterest = grossInterest - taxAmount;
    return {
      grossInterest,
      taxRatePercent: rate,
      taxAmount,
      netInterest,
      totalPayout: input.principal + netInterest,
      ruleCode: 'manual',
      ruleName: 'Mode Manual',
      lawReference: null,
      taxExempt: rate === 0,
      basisNote: `Tarif pajak manual ${rate}% diisi pengguna. Persentase ini belum tentu sesuai ketentuan perpajakan yang berlaku.`,
      aggregateAmount: null,
      rule: null,
    };
  }

  const rule = getTaxRule(input.productType, input.referenceDate);
  const days = Math.max(0, daysBetween(input.startDate, input.maturityDate));
  // Gabungan simpanan = deposito/tabungan lain + pokok deposito yang sedang dihitung.
  const aggregateAmount = getAggregateSavingsAmount(input.excludeDepositId) + Math.max(0, input.principal);

  if (!rule) {
    return {
      grossInterest,
      taxRatePercent: 0,
      taxAmount: 0,
      netInterest: grossInterest,
      totalPayout: input.principal + grossInterest,
      ruleCode: null,
      ruleName: null,
      lawReference: null,
      taxExempt: true,
      basisNote: 'Aturan pajak untuk jenis produk ini belum tersedia. Pilih mode manual atau tambahkan aturan pajak.',
      aggregateAmount,
      rule: null,
    };
  }

  // 1) Pengecualian ambang batas gabungan (mis. Rp7.500.000 untuk deposito/tabungan/SBI).
  if (rule.exemption_threshold > 0 && aggregateAmount <= rule.exemption_threshold) {
    return {
      grossInterest,
      taxRatePercent: 0,
      taxAmount: 0,
      netInterest: grossInterest,
      totalPayout: input.principal + grossInterest,
      ruleCode: rule.code,
      ruleName: rule.name,
      lawReference: rule.law_reference,
      taxExempt: true,
      basisNote: `Dikecualikan dari pemotongan PPh: total deposito dan tabungan Rp${aggregateAmount.toLocaleString('id-ID')} tidak melebihi ambang Rp${rule.exemption_threshold.toLocaleString('id-ID')} dan dianggap bukan jumlah yang dipecah-pecah.`,
      aggregateAmount,
      rule,
    };
  }

  // 2) Tarif bertingkat berdasarkan tenor (mis. DHE SDA).
  const tiers = parseTiers(rule);
  let rate = rule.rate_percent;
  let tierNote = '';
  if (tiers.length > 0) {
    const tier = tiers.find(t => days >= t.min_days && (t.max_days === null || days <= t.max_days));
    if (tier) {
      rate = tier.rate_percent;
      tierNote = ` Tarif tenor ${days} hari: ${rate}%.`;
    }
  }

  const taxAmount = Math.round((grossInterest * rate) / 100);
  const netInterest = grossInterest - taxAmount;
  const exemptLabel = rate === 0 ? 'Tarif pajak 0% (dikecualikan).' : `Tarif pajak ${rate}% dari bunga bruto.`;

  return {
    grossInterest,
    taxRatePercent: rate,
    taxAmount,
    netInterest,
    totalPayout: input.principal + netInterest,
    ruleCode: rule.code,
    ruleName: rule.name,
    lawReference: rule.law_reference,
    taxExempt: rate === 0,
    basisNote: `${exemptLabel}${tierNote} Dasar: ${rule.law_reference || rule.name}. ${rule.notes || ''}`.trim(),
    aggregateAmount,
    rule,
  };
}
