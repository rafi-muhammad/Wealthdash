// Perhitungan pratinjau deposito di sisi klien (mengikuti logika backend).

export function parseDateOnly(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return null;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt;
}

export function localDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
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

export function calcGross(principal: number, annualRatePercent: number, startDate: string, maturityDate: string, dayBasis: number): number {
  const days = Math.max(0, daysBetween(startDate, maturityDate));
  const basis = dayBasis > 0 ? dayBasis : 365;
  return Math.floor((principal * (annualRatePercent / 100) * days) / basis);
}

export interface PreviewRule {
  code: string;
  name: string;
  product_type: string;
  rate_percent: number;
  tiers: { min_days: number; max_days: number | null; rate_percent: number }[];
  exemption_threshold: number;
  law_reference: string | null;
  notes: string | null;
  is_active: number;
}

export interface PreviewResult {
  gross: number;
  rate: number;
  tax: number;
  net: number;
  total: number;
  exempt: boolean;
  note: string;
  ruleName: string;
  law: string | null;
}

export function calcTaxPreview(params: {
  principal: number;
  annualRate: number;
  startDate: string;
  maturityDate: string;
  dayBasis: number;
  productType: string;
  taxMode: 'auto' | 'manual';
  manualTaxRate: number;
  rules: PreviewRule[];
  aggregate: number;
}): PreviewResult {
  const gross = calcGross(params.principal, params.annualRate, params.startDate, params.maturityDate, params.dayBasis);
  if (params.taxMode === 'manual') {
    const rate = Math.max(0, Math.min(100, params.manualTaxRate || 0));
    const tax = Math.round((gross * rate) / 100);
    const net = gross - tax;
    return {
      gross, rate, tax, net, total: params.principal + net, exempt: rate === 0,
      note: `Tarif pajak manual ${rate}% diisi pengguna. Persentase ini belum tentu sesuai ketentuan perpajakan yang berlaku.`,
      ruleName: 'Mode Manual', law: null,
    };
  }
  const rule = params.rules.find(r => r.product_type === params.productType && r.is_active !== 0);
  if (!rule) {
    return {
      gross, rate: 0, tax: 0, net: gross, total: params.principal + gross, exempt: true,
      note: 'Aturan pajak untuk jenis produk ini belum tersedia.', ruleName: '-', law: null,
    };
  }
  const days = Math.max(0, daysBetween(params.startDate, params.maturityDate));
  if (rule.exemption_threshold > 0 && params.aggregate <= rule.exemption_threshold) {
    return {
      gross, rate: 0, tax: 0, net: gross, total: params.principal + gross, exempt: true,
      note: `Dikecualikan dari pemotongan PPh: total deposito dan tabungan Rp${params.aggregate.toLocaleString('id-ID')} tidak melebihi ambang Rp${rule.exemption_threshold.toLocaleString('id-ID')}.`,
      ruleName: rule.name, law: rule.law_reference,
    };
  }
  let rate = rule.rate_percent;
  let tierNote = '';
  if (rule.tiers && rule.tiers.length > 0) {
    const tier = rule.tiers.find(t => days >= t.min_days && (t.max_days === null || days <= t.max_days));
    if (tier) {
      rate = tier.rate_percent;
      tierNote = ` Tarif tenor ${days} hari: ${rate}%.`;
    }
  }
  const tax = Math.round((gross * rate) / 100);
  const net = gross - tax;
  return {
    gross, rate, tax, net, total: params.principal + net, exempt: rate === 0,
    note: `${rate === 0 ? 'Tarif pajak 0% (dikecualikan).' : `Tarif pajak ${rate}% dari bunga bruto.`}${tierNote} Dasar: ${rule.law_reference || rule.name}. ${rule.notes || ''}`.trim(),
    ruleName: rule.name, law: rule.law_reference,
  };
}
