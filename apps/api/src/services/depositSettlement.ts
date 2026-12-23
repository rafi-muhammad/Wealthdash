import db from '../db/connection.js';
import { generateId, recalculateWalletBalance } from '../utils/helpers.js';
import { getSystemCategoryId } from '../utils/defaultCategories.js';
import {
  addMonthsToDate,
  calculateDepositTax,
  daysBetween,
  localDateStr,
  type TaxCalculationResult,
} from './depositCalc.js';

export interface DepositRow {
  id: string;
  name: string;
  bank_name: string;
  bank_id: string | null;
  product_type: string;
  principal: number;
  annual_rate: number;
  start_date: string;
  tenor_months: number | null;
  maturity_date: string;
  day_basis: number;
  renewal_method: string;
  next_rate_percent: number | null;
  source_wallet_id: string;
  destination_wallet_id: string;
  tax_mode: 'auto' | 'manual';
  manual_tax_rate: number | null;
  gross_interest: number;
  tax_amount: number;
  net_interest: number;
  total_payout: number;
  tax_rule_code: string | null;
  tax_rule_name: string | null;
  tax_rule_law: string | null;
  tax_rate_applied: number;
  tax_exempt: number;
  tax_basis_note: string | null;
  tax_aggregate_amount: number | null;
  actual_gross_interest: number | null;
  actual_tax_amount: number | null;
  actual_net_interest: number | null;
  actual_received_date: string | null;
  actual_note: string | null;
  status: string;
  redeemed_at: string | null;
  redeemed_gross_interest: number | null;
  redeemed_tax_amount: number | null;
  redeemed_net_interest: number | null;
  total_payout_realized: number | null;
  rolled_over_to: string | null;
  parent_deposit_id: string | null;
  placement_tx_id: string | null;
  note: string | null;
}

export function todayLocal(): string {
  return localDateStr(new Date());
}

export function logDepositEvent(depositId: string, eventType: string, description: string, details?: any): void {
  db.prepare(`
    INSERT INTO deposit_events (id, deposit_id, event_type, description, details)
    VALUES (?, ?, ?, ?, ?)
  `).run(generateId(), depositId, eventType, description, details ? JSON.stringify(details) : null);
}

export function taxSnapshot(result: TaxCalculationResult) {
  return {
    gross_interest: result.grossInterest,
    tax_amount: result.taxAmount,
    net_interest: result.netInterest,
    total_payout: result.totalPayout,
    tax_rule_code: result.ruleCode,
    tax_rule_name: result.ruleName,
    tax_rule_law: result.lawReference,
    tax_rate_applied: result.taxRatePercent,
    tax_exempt: result.taxExempt ? 1 : 0,
    tax_basis_note: result.basisNote,
    tax_aggregate_amount: result.aggregateAmount,
  };
}

export function computeDepositTaxForRow(dep: {
  product_type: string;
  principal: number;
  annual_rate: number;
  start_date: string;
  maturity_date: string;
  day_basis: number;
  tax_mode: 'auto' | 'manual';
  manual_tax_rate: number | null;
}, opts: { excludeDepositId?: string | null; referenceDate?: string; grossOverride?: number } = {}): TaxCalculationResult {
  return calculateDepositTax({
    productType: dep.product_type,
    principal: dep.principal,
    annualRatePercent: dep.annual_rate,
    startDate: dep.start_date,
    maturityDate: dep.maturity_date,
    dayBasis: dep.day_basis,
    referenceDate: opts.referenceDate || dep.start_date,
    taxMode: dep.tax_mode,
    manualTaxRate: dep.manual_tax_rate,
    excludeDepositId: opts.excludeDepositId,
    grossOverride: opts.grossOverride,
  });
}

/** Nilai bunga yang dipakai saat pencairan: realisasi bank bila ada, jika tidak estimasi. */
export function effectiveMaturityValues(dep: DepositRow): { gross: number; tax: number; net: number } {
  if (dep.actual_net_interest !== null && dep.actual_net_interest !== undefined) {
    const net = Math.max(0, dep.actual_net_interest);
    const gross = dep.actual_gross_interest ?? (net + (dep.actual_tax_amount ?? 0));
    const tax = dep.actual_tax_amount ?? Math.max(0, gross - net);
    return { gross, tax, net };
  }
  if (dep.actual_gross_interest !== null && dep.actual_gross_interest !== undefined) {
    const gross = Math.max(0, dep.actual_gross_interest);
    const tax = dep.actual_tax_amount ?? Math.round((gross * (dep.manual_tax_rate ?? dep.tax_rate_applied ?? 0)) / 100);
    return { gross, tax, net: Math.max(0, gross - tax) };
  }
  return { gross: dep.gross_interest, tax: dep.tax_amount, net: dep.net_interest };
}

/** Buat transaksi transfer penempatan dana dari dompet sumber ke kantong deposito. */
export function createPlacementTransaction(dep: {
  id: string;
  name: string;
  bank_name: string;
  principal: number;
  start_date: string;
  source_wallet_id: string;
}): string {
  const txId = generateId();
  db.prepare(`
    INSERT INTO transactions (id, date, type, amount, category_id, wallet_id, to_wallet_id, flow_kind, cash_effect, source_type, source_id, note)
    VALUES (?, ?, 'transfer', ?, NULL, ?, NULL, 'deposit_placement', 1, 'deposit', ?, ?)
  `).run(
    txId,
    dep.start_date,
    dep.principal,
    dep.source_wallet_id,
    dep.id,
    `Penempatan deposito: ${dep.name} (${dep.bank_name})`
  );
  recalculateWalletBalance(dep.source_wallet_id);
  return txId;
}

export function removePlacementTransaction(txId: string | null | undefined): void {
  if (!txId) return;
  const tx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(txId) as any;
  if (!tx) return;
  db.prepare('DELETE FROM transactions WHERE id = ?').run(txId);
  recalculateWalletBalance(tx.wallet_id);
  if (tx.to_wallet_id) recalculateWalletBalance(tx.to_wallet_id);
}

function insertIncomeTx(params: {
  date: string;
  amount: number;
  walletId: string;
  categoryKey: 'deposit_principal' | 'deposit_interest';
  flowKind: string;
  sourceId: string;
  note: string;
  cashEffect?: number;
}): string | null {
  if (!params.walletId || params.amount <= 0) return null;
  const id = generateId();
  const categoryId = getSystemCategoryId(db, params.categoryKey);
  db.prepare(`
    INSERT INTO transactions (id, date, type, amount, category_id, wallet_id, to_wallet_id, flow_kind, cash_effect, source_type, source_id, note)
    VALUES (?, ?, 'income', ?, ?, ?, NULL, ?, ?, 'deposit', ?, ?)
  `).run(
    id,
    params.date,
    params.amount,
    categoryId,
    params.walletId,
    params.flowKind,
    params.cashEffect ?? 1,
    params.sourceId,
    params.note
  );
  if ((params.cashEffect ?? 1) === 1) recalculateWalletBalance(params.walletId);
  return id;
}

function buildRolloverDeposit(old: DepositRow, newPrincipal: number, params: {
  date: string;
  newRatePercent?: number | null;
  newTenorMonths?: number | null;
  newStartDate?: string | null;
  newMaturityDate?: string | null;
}): string {
  const newStart = params.newStartDate || (params.date <= old.maturity_date ? old.maturity_date : params.date);
  const tenorMonths = params.newTenorMonths !== undefined && params.newTenorMonths !== null
    ? params.newTenorMonths
    : old.tenor_months;
  const rate = params.newRatePercent !== undefined && params.newRatePercent !== null
    ? params.newRatePercent
    : (old.next_rate_percent ?? old.annual_rate);
  let newMaturity = params.newMaturityDate || '';
  if (!newMaturity) {
    if (tenorMonths && tenorMonths > 0) {
      newMaturity = addMonthsToDate(newStart, tenorMonths);
    } else {
      // Tanpa tenor baru: pakai ulang panjang hari periode lama.
      const oldDays = Math.max(1, daysBetween(old.start_date, old.maturity_date));
      const dt = new Date(`${newStart}T00:00:00Z`);
      dt.setUTCDate(dt.getUTCDate() + oldDays);
      newMaturity = localDateStr(new Date(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate()));
    }
  }

  const newId = generateId();
  const tax = computeDepositTaxForRow({
    product_type: old.product_type,
    principal: newPrincipal,
    annual_rate: rate,
    start_date: newStart,
    maturity_date: newMaturity,
    day_basis: old.day_basis,
    tax_mode: old.tax_mode,
    manual_tax_rate: old.manual_tax_rate,
  }, { referenceDate: newStart, excludeDepositId: old.id });
  const snap = taxSnapshot(tax);

  db.prepare(`
    INSERT INTO deposits (
      id, name, bank_name, product_type, principal, annual_rate, start_date, tenor_months, maturity_date,
      day_basis, renewal_method, next_rate_percent, source_wallet_id, destination_wallet_id,
      tax_mode, manual_tax_rate, gross_interest, tax_amount, net_interest, total_payout,
      tax_rule_code, tax_rule_name, tax_rule_law, tax_rate_applied, tax_exempt, tax_basis_note, tax_aggregate_amount,
      parent_deposit_id, note
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    newId,
    old.name,
    old.bank_name,
    old.product_type,
    newPrincipal,
    rate,
    newStart,
    tenorMonths || null,
    newMaturity,
    old.day_basis,
    old.renewal_method === 'manual' ? 'manual' : old.renewal_method,
    old.source_wallet_id,
    old.destination_wallet_id,
    old.tax_mode,
    old.manual_tax_rate,
    snap.gross_interest,
    snap.tax_amount,
    snap.net_interest,
    snap.total_payout,
    snap.tax_rule_code,
    snap.tax_rule_name,
    snap.tax_rule_law,
    snap.tax_rate_applied,
    snap.tax_exempt,
    snap.tax_basis_note,
    snap.tax_aggregate_amount,
    old.id,
    old.note
  );
  logDepositEvent(newId, 'created', `Deposito baru dari perpanjangan "${old.name}" (${old.bank_name}) periode ${newStart} s/d ${newMaturity}.`, {
    parent_deposit_id: old.id,
    principal: newPrincipal,
    annual_rate: rate,
    maturity_date: newMaturity,
  });
  return newId;
}

/**
 * Selesaikan satu deposito (cairkan atau perpanjang). Wajib dipanggil dalam db.transaction.
 * Idempotent: hanya berjalan bila status masih active/matured.
 */
export function settleDeposit(depositId: string, method: 'redeem' | 'rollover_principal' | 'rollover_compound', opts: {
  date?: string;
  newRatePercent?: number | null;
  newTenorMonths?: number | null;
  newStartDate?: string | null;
  newMaturityDate?: string | null;
} = {}): { deposit: DepositRow; newDepositId?: string } {
  const dep = db.prepare('SELECT * FROM deposits WHERE id = ?').get(depositId) as DepositRow | undefined;
  if (!dep) throw new Error('Deposito tidak ditemukan');
  if (dep.status !== 'active' && dep.status !== 'matured') {
    throw new Error('Deposito ini sudah dicairkan atau diperpanjang.');
  }

  const date = opts.date || todayLocal();
  const eff = effectiveMaturityValues(dep);

  if (method === 'redeem') {
    const principalTx = insertIncomeTx({
      date,
      amount: dep.principal,
      walletId: dep.destination_wallet_id,
      categoryKey: 'deposit_principal',
      flowKind: 'deposit_principal_return',
      sourceId: dep.id,
      note: `Pencairan pokok deposito: ${dep.name} (${dep.bank_name})`,
    });
    const interestTx = insertIncomeTx({
      date,
      amount: eff.net,
      walletId: dep.destination_wallet_id,
      categoryKey: 'deposit_interest',
      flowKind: 'deposit_interest',
      sourceId: dep.id,
      note: `Bunga bersih deposito: ${dep.name} (${dep.bank_name})`,
    });
    db.prepare(`
      UPDATE deposits
      SET status = 'redeemed', redeemed_at = ?, redeemed_gross_interest = ?, redeemed_tax_amount = ?,
          redeemed_net_interest = ?, total_payout_realized = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ? AND status IN ('active', 'matured')
    `).run(date, eff.gross, eff.tax, eff.net, dep.principal + eff.net, dep.id);
    logDepositEvent(dep.id, 'redeemed',
      `Dicairkan ke dompet tujuan. Pokok Rp${dep.principal.toLocaleString('id-ID')} + bunga bersih Rp${eff.net.toLocaleString('id-ID')} (bunga kotor Rp${eff.gross.toLocaleString('id-ID')}, pajak Rp${eff.tax.toLocaleString('id-ID')}).`,
      { date, principal: dep.principal, gross_interest: eff.gross, tax_amount: eff.tax, net_interest: eff.net, principal_tx_id: principalTx, interest_tx_id: interestTx }
    );
  } else if (method === 'rollover_principal') {
    const interestTx = insertIncomeTx({
      date,
      amount: eff.net,
      walletId: dep.destination_wallet_id,
      categoryKey: 'deposit_interest',
      flowKind: 'deposit_interest',
      sourceId: dep.id,
      note: `Bunga bersih deposito (perpanjangan pokok): ${dep.name} (${dep.bank_name})`,
    });
    const newId = buildRolloverDeposit(dep, dep.principal, {
      date,
      newRatePercent: opts.newRatePercent,
      newTenorMonths: opts.newTenorMonths,
      newStartDate: opts.newStartDate,
      newMaturityDate: opts.newMaturityDate,
    });
    db.prepare(`
      UPDATE deposits
      SET status = 'rolled_over', redeemed_at = ?, redeemed_gross_interest = ?, redeemed_tax_amount = ?,
          redeemed_net_interest = ?, total_payout_realized = ?, rolled_over_to = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ? AND status IN ('active', 'matured')
    `).run(date, eff.gross, eff.tax, eff.net, eff.net, newId, dep.id);
    logDepositEvent(dep.id, 'rolled_over',
      `Diperpanjang (pokok tetap). Bunga bersih Rp${eff.net.toLocaleString('id-ID')} dicairkan ke dompet tujuan.`,
      { date, new_deposit_id: newId, principal: dep.principal, gross_interest: eff.gross, tax_amount: eff.tax, net_interest: eff.net, interest_tx_id: interestTx }
    );
    return { deposit: db.prepare('SELECT * FROM deposits WHERE id = ?').get(dep.id) as DepositRow, newDepositId: newId };
  } else {
    // rollover_compound: pokok + bunga bersih menjadi pokok baru.
    const newPrincipal = dep.principal + eff.net;
    const interestTx = insertIncomeTx({
      date,
      amount: eff.net,
      walletId: dep.destination_wallet_id,
      categoryKey: 'deposit_interest',
      flowKind: 'deposit_interest',
      sourceId: dep.id,
      note: `Bunga bersih deposito (ditambahkan ke pokok): ${dep.name} (${dep.bank_name})`,
      cashEffect: 0,
    });
    const newId = buildRolloverDeposit(dep, newPrincipal, {
      date,
      newRatePercent: opts.newRatePercent,
      newTenorMonths: opts.newTenorMonths,
      newStartDate: opts.newStartDate,
      newMaturityDate: opts.newMaturityDate,
    });
    db.prepare(`
      UPDATE deposits
      SET status = 'rolled_over', redeemed_at = ?, redeemed_gross_interest = ?, redeemed_tax_amount = ?,
          redeemed_net_interest = ?, total_payout_realized = ?, rolled_over_to = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ? AND status IN ('active', 'matured')
    `).run(date, eff.gross, eff.tax, eff.net, newPrincipal, newId, dep.id);
    logDepositEvent(dep.id, 'rolled_over',
      `Diperpanjang (pokok + bunga). Pokok baru Rp${newPrincipal.toLocaleString('id-ID')} terdiri dari pokok Rp${dep.principal.toLocaleString('id-ID')} + bunga bersih Rp${eff.net.toLocaleString('id-ID')}.`,
      { date, new_deposit_id: newId, principal: newPrincipal, gross_interest: eff.gross, tax_amount: eff.tax, net_interest: eff.net, interest_tx_id: interestTx }
    );
    logDepositEvent(newId, 'rollover_compound', `Bunga bersih Rp${eff.net.toLocaleString('id-ID')} ditambahkan ke pokok periode baru.`, { source_deposit_id: dep.id });
    return { deposit: db.prepare('SELECT * FROM deposits WHERE id = ?').get(dep.id) as DepositRow, newDepositId: newId };
  }

  return { deposit: db.prepare('SELECT * FROM deposits WHERE id = ?').get(dep.id) as DepositRow };
}

/**
 * Proses deposito yang sudah jatuh tempo. Dipanggil saat startup, berkala,
 * dan saat pengguna membuka data deposito. Aman dipanggil berulang (idempotent).
 */
export function settleDueDeposits(): { processed: number } {
  const today = todayLocal();
  const due = db.prepare(
    `SELECT id, renewal_method FROM deposits WHERE status = 'active' AND maturity_date <= ? ORDER BY maturity_date ASC`
  ).all(today) as { id: string; renewal_method: string }[];

  let processed = 0;
  for (const row of due) {
    try {
      if (row.renewal_method === 'auto_redeem') {
        db.transaction(() => {
          const fresh = db.prepare('SELECT status FROM deposits WHERE id = ?').get(row.id) as any;
          if (!fresh || fresh.status !== 'active') return;
          settleDeposit(row.id, 'redeem', { date: today });
        })();
        processed++;
      } else if (row.renewal_method === 'auto_rollover_principal') {
        db.transaction(() => {
          const fresh = db.prepare('SELECT status FROM deposits WHERE id = ?').get(row.id) as any;
          if (!fresh || fresh.status !== 'active') return;
          settleDeposit(row.id, 'rollover_principal', { date: today });
        })();
        processed++;
      } else if (row.renewal_method === 'auto_rollover_compound') {
        db.transaction(() => {
          const fresh = db.prepare('SELECT status FROM deposits WHERE id = ?').get(row.id) as any;
          if (!fresh || fresh.status !== 'active') return;
          settleDeposit(row.id, 'rollover_compound', { date: today });
        })();
        processed++;
      } else {
        // manual: tandai jatuh tempo, tunggu keputusan pengguna.
        db.transaction(() => {
          const res = db.prepare(
            `UPDATE deposits SET status = 'matured', updated_at = datetime('now', 'localtime') WHERE id = ? AND status = 'active' AND maturity_date <= ?`
          ).run(row.id, today);
          if (res.changes > 0) {
            logDepositEvent(row.id, 'matured', 'Deposito jatuh tempo. Menunggu keputusan pencairan atau perpanjangan.');
          }
        })();
        processed++;
      }
    } catch (err) {
      console.error('Gagal memproses deposito jatuh tempo', row.id, err);
    }
  }
  return { processed };
}

/**
 * Hitung ulang estimasi bunga untuk pencairan dini (sebelum jatuh tempo).
 * Hanya dipakai bila pengguna belum mengisi realisasi bank.
 */
export function applyEarlyRedemptionEstimate(dep: DepositRow, date: string): void {
  const tax = computeDepositTaxForRow({
    product_type: dep.product_type,
    principal: dep.principal,
    annual_rate: dep.annual_rate,
    start_date: dep.start_date,
    maturity_date: date,
    day_basis: dep.day_basis,
    tax_mode: dep.tax_mode,
    manual_tax_rate: dep.manual_tax_rate,
  }, { excludeDepositId: dep.id, referenceDate: dep.start_date });
  const snap = taxSnapshot(tax);
  db.prepare(`
    UPDATE deposits
    SET gross_interest = ?, tax_amount = ?, net_interest = ?, total_payout = ?,
        tax_rule_code = ?, tax_rule_name = ?, tax_rule_law = ?, tax_rate_applied = ?,
        tax_exempt = ?, tax_basis_note = ?, tax_aggregate_amount = ?, updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `).run(
    snap.gross_interest, snap.tax_amount, snap.net_interest, snap.total_payout,
    snap.tax_rule_code, snap.tax_rule_name, snap.tax_rule_law, snap.tax_rate_applied,
    snap.tax_exempt, snap.tax_basis_note, snap.tax_aggregate_amount, dep.id
  );
  logDepositEvent(dep.id, 'early_redemption', `Estimasi bunga dihitung ulang untuk pencairan dini tanggal ${date} (${daysBetween(dep.start_date, date)} hari).`);
}
