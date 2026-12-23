import { Router } from 'express';
import db from '../db/connection.js';
import { generateId, successResponse, errorResponse, safeInt } from '../utils/helpers.js';
import { getSystemCategoryId } from '../utils/defaultCategories.js';
import {
  addMonthsToDate,
  calculateDepositTax,
  daysBetween,
  parseDateOnly,
  parseTiers,
} from '../services/depositCalc.js';
import {
  applyEarlyRedemptionEstimate,
  computeDepositTaxForRow,
  createPlacementTransaction,
  effectiveMaturityValues,
  logDepositEvent,
  removePlacementTransaction,
  settleDeposit,
  settleDueDeposits,
  taxSnapshot,
  todayLocal,
  type DepositRow,
} from '../services/depositSettlement.js';

const router = Router();

const PRODUCT_TYPES = ['conventional_rp', 'conventional_fx', 'sharia', 'dhe_sda_fx', 'dhe_sda_rp'];
const RENEWAL_METHODS = ['auto_redeem', 'auto_rollover_principal', 'auto_rollover_compound', 'manual'];
const STATUS_LABELS: Record<string, string> = {
  active: 'Aktif',
  due_soon: 'Segera Jatuh Tempo',
  matured: 'Jatuh Tempo',
  redeemed: 'Dicairkan',
  rolled_over: 'Diperpanjang',
};

function cleanNumber(value: any): number | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const cleaned = String(value).replace(/[^\d.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function cleanDate(value: any): string | null {
  if (!value) return null;
  const s = String(value).slice(0, 10);
  return parseDateOnly(s) ? s : null;
}

function decorateDeposit(dep: any): any {
  const today = todayLocal();
  const rawDaysLeft = daysBetween(today, dep.maturity_date);
  const daysLeft = Math.max(0, rawDaysLeft);
  let displayStatus = dep.status;
  if (dep.status === 'active') {
    if (rawDaysLeft < 0) displayStatus = 'matured';
    else if (rawDaysLeft <= 7) displayStatus = 'due_soon';
  }
  return {
    ...dep,
    days_left: daysLeft,
    is_overdue: dep.status === 'active' && rawDaysLeft < 0,
    display_status: displayStatus,
    status_label: STATUS_LABELS[displayStatus] || displayStatus,
    tenor_days: daysBetween(dep.start_date, dep.maturity_date),
    effective_gross_interest: dep.actual_gross_interest ?? dep.gross_interest,
    effective_tax_amount: dep.actual_tax_amount ?? dep.tax_amount,
    effective_net_interest: dep.actual_net_interest ?? dep.net_interest,
    has_realization: dep.actual_net_interest !== null || dep.actual_gross_interest !== null,
  };
}

function listDepositsWithJoins(): any[] {
  const rows = db.prepare(`
    SELECT d.*,
      sw.name as source_wallet_name, sb.name as source_wallet_bank,
      dw.name as destination_wallet_name, db.name as destination_wallet_bank
    FROM deposits d
    LEFT JOIN wallets sw ON d.source_wallet_id = sw.id
    LEFT JOIN banks sb ON sw.bank_id = sb.id
    LEFT JOIN wallets dw ON d.destination_wallet_id = dw.id
    LEFT JOIN banks db ON dw.bank_id = db.id
    ORDER BY CASE WHEN d.status IN ('active', 'matured') THEN 0 ELSE 1 END,
      d.maturity_date ASC, d.created_at DESC
  `).all() as any[];
  return rows.map(decorateDeposit);
}

function summarize(deposits: any[]) {
  const open = deposits.filter(d => d.status === 'active' || d.status === 'matured');
  const closed = deposits.filter(d => d.status === 'redeemed' || d.status === 'rolled_over');

  const activePrincipal = open.reduce((s, d) => s + Number(d.principal || 0), 0);
  const estimatedNetTotal = open.reduce((s, d) => s + Number(d.effective_net_interest ?? d.net_interest ?? 0), 0);
  const estimatedTaxTotal = open.reduce((s, d) => s + Number(d.effective_tax_amount ?? d.tax_amount ?? 0), 0);
  const estimatedGrossTotal = open.reduce((s, d) => s + Number(d.effective_gross_interest ?? d.gross_interest ?? 0), 0);

  const nearest = open.slice().sort((a, b) => String(a.maturity_date).localeCompare(String(b.maturity_date)))[0] || null;
  const dueSoon = open.filter(d => d.display_status === 'due_soon' || d.display_status === 'matured');

  const receivedNetTotal = closed.reduce((s, d) => s + Number(d.redeemed_net_interest ?? 0), 0);
  const receivedTaxTotal = closed.reduce((s, d) => s + Number(d.redeemed_tax_amount ?? 0), 0);

  const interestHistory = closed
    .filter(d => Number(d.redeemed_net_interest ?? 0) > 0)
    .map(d => ({
      deposit_id: d.id,
      name: d.name,
      bank_name: d.bank_name,
      date: d.redeemed_at,
      gross_interest: d.redeemed_gross_interest ?? 0,
      tax_amount: d.redeemed_tax_amount ?? 0,
      net_interest: d.redeemed_net_interest ?? 0,
      status: d.status,
      status_label: STATUS_LABELS[d.status] || d.status,
    }))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  return {
    activePrincipal,
    estimatedNetTotal,
    estimatedTaxTotal,
    estimatedGrossTotal,
    activeCount: open.length,
    dueSoonCount: dueSoon.length,
    nearestMaturity: nearest ? {
      id: nearest.id,
      name: nearest.name,
      bank_name: nearest.bank_name,
      maturity_date: nearest.maturity_date,
      days_left: nearest.days_left,
      principal: nearest.principal,
    } : null,
    receivedNetTotal,
    receivedTaxTotal,
    totalDeposits: deposits.length,
  };
}

function getTaxRules() {
  const rows = db.prepare('SELECT * FROM deposit_tax_rules ORDER BY product_type, effective_from').all() as any[];
  return rows.map(r => ({ ...r, tiers: parseTiers(r) }));
}

// ============================================================
// GET /api/deposits/tax-rules — konfigurasi aturan pajak
// ============================================================
router.get('/tax-rules', (_req, res) => {
  res.json(successResponse(getTaxRules()));
});

// PUT /api/deposits/tax-rules/:code — perbarui aturan untuk perhitungan berikutnya
router.put('/tax-rules/:code', (req, res) => {
  const existing = db.prepare('SELECT * FROM deposit_tax_rules WHERE code = ?').get(req.params.code) as any;
  if (!existing) {
    res.status(404).json(errorResponse('Aturan pajak tidak ditemukan'));
    return;
  }
  const { name, rate_percent, tiers, exemption_threshold, law_reference, notes, effective_from, effective_to, is_active } = req.body;
  let tiersValue: string | null | undefined;
  if (tiers === undefined) tiersValue = undefined;
  else if (tiers === null) tiersValue = null;
  else if (Array.isArray(tiers)) tiersValue = JSON.stringify(tiers);
  else tiersValue = String(tiers);

  const tiersFlag = tiers === undefined ? 'keep' : (tiers === null ? 'clear' : 'set');
  const hasEffectiveTo = effective_to !== undefined;
  const newEffectiveTo = hasEffectiveTo ? cleanDate(effective_to) : null;

  db.prepare(`
    UPDATE deposit_tax_rules
    SET name = COALESCE(?, name),
        rate_percent = COALESCE(?, rate_percent),
        tiers = CASE WHEN ? = 'keep' THEN tiers WHEN ? = 'clear' THEN NULL ELSE ? END,
        exemption_threshold = COALESCE(?, exemption_threshold),
        law_reference = COALESCE(?, law_reference),
        notes = COALESCE(?, notes),
        effective_from = COALESCE(?, effective_from),
        effective_to = CASE WHEN ? = 0 THEN effective_to ELSE ? END,
        is_active = COALESCE(?, is_active)
    WHERE code = ?
  `).run(
    name ?? null,
    cleanNumber(rate_percent),
    tiersFlag,
    tiersFlag,
    tiersValue ?? null,
    cleanNumber(exemption_threshold),
    law_reference ?? null,
    notes ?? null,
    cleanDate(effective_from),
    hasEffectiveTo ? 1 : 0,
    newEffectiveTo,
    is_active === undefined ? null : (is_active ? 1 : 0),
    req.params.code
  );
  const updated = db.prepare('SELECT * FROM deposit_tax_rules WHERE code = ?').get(req.params.code) as any;
  res.json(successResponse({ ...updated, tiers: parseTiers(updated) }, 'Aturan pajak diperbarui'));
});

// ============================================================
// GET /api/deposits — daftar deposito + ringkasan
// ============================================================
router.get('/', (_req, res) => {
  settleDueDeposits();
  const deposits = listDepositsWithJoins();
  res.json(successResponse({
    deposits,
    summary: summarize(deposits),
    taxRules: getTaxRules(),
    today: todayLocal(),
  }));
});

// ============================================================
// GET /api/deposits/:id — detail + riwayat aktivitas + transaksi terkait
// ============================================================
router.get('/:id', (req, res) => {
  settleDueDeposits();
  const dep = listDepositsWithJoins().find(d => d.id === req.params.id);
  if (!dep) {
    res.status(404).json(errorResponse('Deposito tidak ditemukan'));
    return;
  }
  const events = db.prepare(
    'SELECT * FROM deposit_events WHERE deposit_id = ? ORDER BY created_at DESC, rowid DESC'
  ).all(req.params.id) as any[];
  const transactions = db.prepare(`
    SELECT t.*, c.name as category_name, c.icon as category_icon
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id
    WHERE t.source_type = 'deposit' AND t.source_id = ?
    ORDER BY t.date DESC, t.created_at DESC
  `).all(req.params.id);

  res.json(successResponse({
    ...dep,
    events: events.map(e => ({ ...e, details: e.details ? JSON.parse(e.details) : null })),
    transactions,
  }));
});

function validateAndBuildInput(body: any, existing?: DepositRow): { error?: string; data?: any } {
  const pick = (key: string, fallback: any) => body[key] !== undefined ? body[key] : fallback;

  const name = String(pick('name', existing?.name || '')).trim();
  const bank_name = String(pick('bank_name', existing?.bank_name || '')).trim();
  const product_type = String(pick('product_type', existing?.product_type || 'conventional_rp'));
  const principalRaw = pick('principal', existing?.principal);
  const principal = safeInt(principalRaw);
  const annual_rate = cleanNumber(pick('annual_rate', existing?.annual_rate));
  const start_date = cleanDate(pick('start_date', existing?.start_date));
  const tenorRaw = pick('tenor_months', existing?.tenor_months);
  const tenor_months = tenorRaw === null || tenorRaw === '' || tenorRaw === undefined ? null : safeInt(tenorRaw);
  const day_basis = safeInt(pick('day_basis', existing?.day_basis ?? 365), 365);
  const renewal_method = String(pick('renewal_method', existing?.renewal_method || 'auto_redeem'));
  const nextRateRaw = pick('next_rate_percent', existing?.next_rate_percent);
  const next_rate_percent = nextRateRaw === null || nextRateRaw === '' || nextRateRaw === undefined ? null : cleanNumber(nextRateRaw);
  const source_wallet_id = String(pick('source_wallet_id', existing?.source_wallet_id || ''));
  const destination_wallet_id = String(pick('destination_wallet_id', existing?.destination_wallet_id || ''));
  const bankIdRaw = pick('bank_id', existing?.bank_id ?? null);
  let bank_id: string | null = null;
  if (bankIdRaw) {
    const bank = db.prepare('SELECT id FROM banks WHERE id = ?').get(bankIdRaw) as { id: string } | undefined;
    if (!bank) return { error: 'Bank tidak ditemukan' };
    bank_id = bank.id;
  } else {
    const bank = db.prepare('SELECT id FROM banks WHERE LOWER(name) = LOWER(?)').get(bank_name) as { id: string } | undefined;
    bank_id = bank?.id || null;
  }
  const tax_mode = String(pick('tax_mode', existing?.tax_mode || 'auto')) === 'manual' ? 'manual' : 'auto';
  const manualRateRaw = pick('manual_tax_rate', existing?.manual_tax_rate);
  const manual_tax_rate = manualRateRaw === null || manualRateRaw === '' || manualRateRaw === undefined ? null : cleanNumber(manualRateRaw);
  const note = pick('note', existing?.note ?? null);

  if (!name) return { error: 'Nama deposito wajib diisi' };
  if (!bank_name) return { error: 'Nama bank atau penyedia wajib diisi' };
  if (!PRODUCT_TYPES.includes(product_type)) return { error: 'Jenis produk deposito tidak dikenal' };
  if (!principal || principal <= 0) return { error: 'Nominal pokok harus lebih besar dari nol' };
  if (annual_rate === null || annual_rate < 0) return { error: 'Suku bunga tahunan tidak valid' };
  if (!start_date) return { error: 'Tanggal mulai tidak valid' };
  if (![360, 365].includes(day_basis) && (day_basis < 1 || day_basis > 366)) {
    return { error: 'Basis hari harus 360, 365, atau angka 1-366' };
  }
  if (!RENEWAL_METHODS.includes(renewal_method)) return { error: 'Metode perpanjangan tidak dikenal' };
  if (tenor_months !== null && tenor_months <= 0) return { error: 'Tenor harus lebih besar dari nol' };
  if (next_rate_percent !== null && next_rate_percent < 0) return { error: 'Suku bunga periode berikutnya tidak valid' };
  if (!source_wallet_id) return { error: 'Dompet sumber dana wajib dipilih' };
  if (!destination_wallet_id) return { error: 'Dompet tujuan pencairan wajib dipilih' };
  if (tax_mode === 'manual' && (manual_tax_rate === null || manual_tax_rate < 0 || manual_tax_rate > 100)) {
    return { error: 'Mode manual membutuhkan persentase pajak 0-100' };
  }
  if (tenor_months === null && !cleanDate(body.maturity_date)) {
    return { error: 'Tentukan tenor atau tanggal jatuh tempo' };
  }

  let maturity_date = cleanDate(pick('maturity_date', existing?.maturity_date));
  if (body.maturity_date === undefined && tenor_months && tenor_months > 0) {
    maturity_date = addMonthsToDate(start_date, tenor_months);
  }
  if (!maturity_date) {
    maturity_date = tenor_months ? addMonthsToDate(start_date, tenor_months) : null;
  }
  if (!maturity_date) return { error: 'Tanggal jatuh tempo tidak valid' };
  if (maturity_date <= start_date) return { error: 'Tanggal jatuh tempo harus setelah tanggal mulai' };

  const sourceWallet = db.prepare('SELECT id FROM wallets WHERE id = ?').get(source_wallet_id);
  if (!sourceWallet) return { error: 'Dompet sumber dana tidak ditemukan' };
  const destWallet = db.prepare('SELECT id FROM wallets WHERE id = ?').get(destination_wallet_id);
  if (!destWallet) return { error: 'Dompet tujuan pencairan tidak ditemukan' };

  return {
    data: {
      name, bank_name, bank_id, product_type, principal, annual_rate, start_date, tenor_months, maturity_date,
      day_basis, renewal_method, next_rate_percent, source_wallet_id, destination_wallet_id,
      tax_mode, manual_tax_rate: tax_mode === 'manual' ? manual_tax_rate : null, note: note ? String(note) : null,
    },
  };
}

// ============================================================
// POST /api/deposits — buat deposito baru (transfer dari dompet sumber)
// ============================================================
router.post('/', (req, res) => {
  const { error, data } = validateAndBuildInput(req.body);
  if (error) {
    res.status(400).json(errorResponse(error));
    return;
  }

  const sourceWallet = db.prepare('SELECT id, balance FROM wallets WHERE id = ?').get(data.source_wallet_id) as any;
  if (sourceWallet.balance < data.principal) {
    res.status(400).json(errorResponse('Saldo dompet sumber dana tidak mencukupi'));
    return;
  }

  const tax = calculateDepositTax({
    productType: data.product_type,
    principal: data.principal,
    annualRatePercent: data.annual_rate,
    startDate: data.start_date,
    maturityDate: data.maturity_date,
    dayBasis: data.day_basis,
    referenceDate: data.start_date,
    taxMode: data.tax_mode,
    manualTaxRate: data.manual_tax_rate,
  });
  const snap = taxSnapshot(tax);
  const id = generateId();

  try {
    db.transaction(() => {
      db.prepare(`
        INSERT INTO deposits (
          id, name, bank_name, bank_id, product_type, principal, annual_rate, start_date, tenor_months, maturity_date,
          day_basis, renewal_method, next_rate_percent, source_wallet_id, destination_wallet_id,
          tax_mode, manual_tax_rate, gross_interest, tax_amount, net_interest, total_payout,
          tax_rule_code, tax_rule_name, tax_rule_law, tax_rate_applied, tax_exempt, tax_basis_note, tax_aggregate_amount,
          note
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id, data.name, data.bank_name, data.bank_id, data.product_type, data.principal, data.annual_rate, data.start_date,
        data.tenor_months, data.maturity_date, data.day_basis, data.renewal_method, data.next_rate_percent,
        data.source_wallet_id, data.destination_wallet_id, data.tax_mode, data.manual_tax_rate,
        snap.gross_interest, snap.tax_amount, snap.net_interest, snap.total_payout,
        snap.tax_rule_code, snap.tax_rule_name, snap.tax_rule_law, snap.tax_rate_applied, snap.tax_exempt,
        snap.tax_basis_note, snap.tax_aggregate_amount, data.note
      );
      const txId = createPlacementTransaction({
        id, name: data.name, bank_name: data.bank_name, principal: data.principal,
        start_date: data.start_date, source_wallet_id: data.source_wallet_id,
      });
      db.prepare('UPDATE deposits SET placement_tx_id = ? WHERE id = ?').run(txId, id);
      logDepositEvent(id, 'created',
        `Deposito dibuat. Penempatan pokok Rp${data.principal.toLocaleString('id-ID')} dari dompet sumber. Estimasi bunga kotor Rp${snap.gross_interest.toLocaleString('id-ID')}, pajak Rp${snap.tax_amount.toLocaleString('id-ID')}, bunga bersih Rp${snap.net_interest.toLocaleString('id-ID')}.`,
        { principal: data.principal, gross_interest: snap.gross_interest, tax_amount: snap.tax_amount, net_interest: snap.net_interest, placement_tx_id: txId }
      );
    })();
  } catch (err: any) {
    res.status(400).json(errorResponse(err.message || 'Gagal membuat deposito'));
    return;
  }

  const dep = listDepositsWithJoins().find(d => d.id === id);
  res.status(201).json(successResponse(dep, 'Deposito berhasil dibuat'));
});

// ============================================================
// PUT /api/deposits/:id — edit deposito aktif
// ============================================================
router.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM deposits WHERE id = ?').get(req.params.id) as DepositRow | undefined;
  if (!existing) {
    res.status(404).json(errorResponse('Deposito tidak ditemukan'));
    return;
  }
  if (existing.status !== 'active') {
    res.status(400).json(errorResponse('Deposito yang sudah jatuh tempo, dicairkan, atau diperpanjang tidak dapat diubah.'));
    return;
  }

  const { error, data } = validateAndBuildInput(req.body, existing);
  if (error) {
    res.status(400).json(errorResponse(error));
    return;
  }

  try {
    db.transaction(() => {
      // Batalkan pencatatan penempatan lama, lalu catat ulang sesuai data baru.
      removePlacementTransaction(existing.placement_tx_id);
      const sourceWallet = db.prepare('SELECT id, balance FROM wallets WHERE id = ?').get(data.source_wallet_id) as any;
      if (sourceWallet.balance < data.principal) {
        throw new Error('Saldo dompet sumber dana tidak mencukupi');
      }
      const newTxId = createPlacementTransaction({
        id: existing.id, name: data.name, bank_name: data.bank_name, principal: data.principal,
        start_date: data.start_date, source_wallet_id: data.source_wallet_id,
      });

      const tax = calculateDepositTax({
        productType: data.product_type,
        principal: data.principal,
        annualRatePercent: data.annual_rate,
        startDate: data.start_date,
        maturityDate: data.maturity_date,
        dayBasis: data.day_basis,
        referenceDate: data.start_date,
        taxMode: data.tax_mode,
        manualTaxRate: data.manual_tax_rate,
        excludeDepositId: existing.id,
      });
      const snap = taxSnapshot(tax);

      db.prepare(`
        UPDATE deposits SET
          name = ?, bank_name = ?, bank_id = ?, product_type = ?, principal = ?, annual_rate = ?, start_date = ?,
          tenor_months = ?, maturity_date = ?, day_basis = ?, renewal_method = ?, next_rate_percent = ?,
          source_wallet_id = ?, destination_wallet_id = ?, tax_mode = ?, manual_tax_rate = ?,
          gross_interest = ?, tax_amount = ?, net_interest = ?, total_payout = ?,
          tax_rule_code = ?, tax_rule_name = ?, tax_rule_law = ?, tax_rate_applied = ?, tax_exempt = ?,
          tax_basis_note = ?, tax_aggregate_amount = ?, placement_tx_id = ?, note = ?,
          updated_at = datetime('now', 'localtime')
        WHERE id = ?
      `).run(
        data.name, data.bank_name, data.bank_id, data.product_type, data.principal, data.annual_rate, data.start_date,
        data.tenor_months, data.maturity_date, data.day_basis, data.renewal_method, data.next_rate_percent,
        data.source_wallet_id, data.destination_wallet_id, data.tax_mode, data.manual_tax_rate,
        snap.gross_interest, snap.tax_amount, snap.net_interest, snap.total_payout,
        snap.tax_rule_code, snap.tax_rule_name, snap.tax_rule_law, snap.tax_rate_applied, snap.tax_exempt,
        snap.tax_basis_note, snap.tax_aggregate_amount, newTxId, data.note, existing.id
      );
      logDepositEvent(existing.id, 'updated',
        `Deposito diperbarui. Pokok Rp${data.principal.toLocaleString('id-ID')}, bunga ${data.annual_rate}%, jatuh tempo ${data.maturity_date}. Estimasi bunga bersih Rp${snap.net_interest.toLocaleString('id-ID')}.`,
        { principal: data.principal, annual_rate: data.annual_rate, start_date: data.start_date, maturity_date: data.maturity_date, net_interest: snap.net_interest }
      );
    })();
  } catch (err: any) {
    res.status(400).json(errorResponse(err.message || 'Gagal memperbarui deposito'));
    return;
  }

  const dep = listDepositsWithJoins().find(d => d.id === req.params.id);
  res.json(successResponse(dep, 'Deposito berhasil diperbarui'));
});

// ============================================================
// DELETE /api/deposits/:id — batalkan/hapus deposito yang belum dicairkan
// ============================================================
router.delete('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM deposits WHERE id = ?').get(req.params.id) as DepositRow | undefined;
  if (!existing) {
    res.status(404).json(errorResponse('Deposito tidak ditemukan'));
    return;
  }
  if (existing.status !== 'active' && existing.status !== 'matured') {
    res.status(400).json(errorResponse('Deposito yang sudah dicairkan atau diperpanjang tidak dapat dihapus'));
    return;
  }
  db.transaction(() => {
    removePlacementTransaction(existing.placement_tx_id);
    db.prepare('DELETE FROM deposits WHERE id = ?').run(existing.id);
  })();
  res.json(successResponse(null, 'Deposito dihapus dan saldo dompet sumber dipulihkan'));
});

// ============================================================
// POST /api/deposits/:id/realization — simpan realisasi bunga/pajak bank
// ============================================================
router.post('/:id/realization', (req, res) => {
  const existing = db.prepare('SELECT * FROM deposits WHERE id = ?').get(req.params.id) as DepositRow | undefined;
  if (!existing) {
    res.status(404).json(errorResponse('Deposito tidak ditemukan'));
    return;
  }
  if (existing.status !== 'active' && existing.status !== 'matured') {
    res.status(400).json(errorResponse('Realisasi tidak dapat diubah karena deposito sudah selesai.'));
    return;
  }
  const body = req.body || {};
  const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);
  const parseOpt = (k: string) => {
    if (!has(k)) return { provided: false, value: existing[`${k}` as keyof DepositRow] as number | null };
    const v = body[k];
    if (v === null || v === '') return { provided: true, value: null };
    return { provided: true, value: cleanNumber(v) };
  };

  const grossField = parseOpt('actual_gross_interest');
  const taxField = parseOpt('actual_tax_amount');
  const netField = parseOpt('actual_net_interest');
  let gross = grossField.value;
  let tax = taxField.value;
  let net = netField.value;

  if (gross !== null && gross !== undefined && gross < 0) {
    res.status(400).json(errorResponse('Nominal bunga aktual tidak boleh negatif'));
    return;
  }
  if (tax !== null && tax !== undefined && tax < 0) {
    res.status(400).json(errorResponse('Nominal pajak aktual tidak boleh negatif'));
    return;
  }
  if (net !== null && net !== undefined && net < 0) {
    res.status(400).json(errorResponse('Nominal bunga bersih aktual tidak boleh negatif'));
    return;
  }

  // Hindari pemotongan pajak dua kali: bila pengguna memasukkan bunga bersih,
  // nilai tersebut menjadi acuan akhir; pajak hanya turunan bila bunga kotor diisi.
  if (netField.provided && net !== null) {
    if (!taxField.provided || tax === null) {
      tax = (gross !== null && gross !== undefined) ? Math.max(0, gross - net) : 0;
    }
    if ((!grossField.provided || gross === null) && tax !== null) {
      gross = net + tax;
    }
  } else if (grossField.provided && gross !== null) {
    if (!taxField.provided) tax = existing.actual_tax_amount ?? 0;
    if (!netField.provided || net === null) net = Math.max(0, gross - (tax ?? 0));
  } else if (taxField.provided && tax !== null && gross !== null && gross !== undefined) {
    if (!netField.provided || net === null) net = Math.max(0, gross - tax);
  }

  db.prepare(`
    UPDATE deposits
    SET actual_gross_interest = ?, actual_tax_amount = ?, actual_net_interest = ?,
        actual_received_date = ?, actual_note = ?, updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `).run(
    gross ?? null,
    tax ?? null,
    net ?? null,
    has('actual_received_date') ? cleanDate(body.actual_received_date) : existing.actual_received_date,
    has('actual_note') ? (body.actual_note ? String(body.actual_note) : null) : existing.actual_note,
    existing.id
  );
  logDepositEvent(existing.id, 'realization_updated',
    net !== null && net !== undefined
      ? `Realisasi bank dicatat: bunga bersih Rp${net.toLocaleString('id-ID')}${gross !== null && gross !== undefined ? `, bunga kotor Rp${gross.toLocaleString('id-ID')}` : ''}${tax !== null && tax !== undefined ? `, pajak Rp${tax.toLocaleString('id-ID')}` : ''}.`
      : 'Data realisasi bank diperbarui.',
    { actual_gross_interest: gross, actual_tax_amount: tax, actual_net_interest: net }
  );

  const dep = listDepositsWithJoins().find(d => d.id === existing.id);
  res.json(successResponse(dep, 'Realisasi bank disimpan'));
});

// ============================================================
// POST /api/deposits/:id/redeem — cairkan / perpanjang
// ============================================================
router.post('/:id/redeem', (req, res) => {
  const existing = db.prepare('SELECT * FROM deposits WHERE id = ?').get(req.params.id) as DepositRow | undefined;
  if (!existing) {
    res.status(404).json(errorResponse('Deposito tidak ditemukan'));
    return;
  }
  if (existing.status !== 'active' && existing.status !== 'matured') {
    res.status(400).json(errorResponse('Deposito ini sudah dicairkan atau diperpanjang.'));
    return;
  }
  const method = String(req.body?.method || 'redeem');
  if (!['redeem', 'rollover_principal', 'rollover_compound'].includes(method)) {
    res.status(400).json(errorResponse('Metode tidak dikenal'));
    return;
  }
  const date = cleanDate(req.body?.date) || todayLocal();
  if (date < existing.start_date) {
    res.status(400).json(errorResponse('Tanggal pencairan tidak boleh sebelum tanggal mulai deposito'));
    return;
  }
  if (method !== 'redeem' && date < existing.maturity_date) {
    res.status(400).json(errorResponse('Deposito belum jatuh tempo. Perpanjangan hanya dapat dilakukan saat atau setelah jatuh tempo.'));
    return;
  }

  const newRateRaw = req.body?.new_rate_percent;
  const newRatePercent = newRateRaw === undefined || newRateRaw === null || newRateRaw === '' ? null : cleanNumber(newRateRaw);
  if (newRatePercent !== null && newRatePercent < 0) {
    res.status(400).json(errorResponse('Suku bunga periode berikutnya tidak valid'));
    return;
  }
  const newTenorRaw = req.body?.new_tenor_months;
  const newTenorMonths = newTenorRaw === undefined || newTenorRaw === null || newTenorRaw === '' ? null : safeInt(newTenorRaw);
  if (newTenorMonths !== null && newTenorMonths <= 0) {
    res.status(400).json(errorResponse('Tenor periode berikutnya tidak valid'));
    return;
  }
  const newStartDate = cleanDate(req.body?.new_start_date);
  const newMaturityDate = cleanDate(req.body?.new_maturity_date);
  if (newStartDate && newMaturityDate && newMaturityDate <= newStartDate) {
    res.status(400).json(errorResponse('Tanggal jatuh tempo baru harus setelah tanggal mulai baru'));
    return;
  }

  let result: { deposit: DepositRow; newDepositId?: string };
  try {
    result = db.transaction(() => {
      const fresh = db.prepare('SELECT * FROM deposits WHERE id = ?').get(existing.id) as DepositRow;
      if (fresh.status !== 'active' && fresh.status !== 'matured') {
        throw new Error('Deposito ini sudah dicairkan atau diperpanjang.');
      }
      if (method === 'redeem' && date < fresh.maturity_date) {
        // Pencairan sebelum jatuh tempo: hitung bunga berjalan bila belum ada realisasi bank.
        if (fresh.actual_net_interest === null && fresh.actual_gross_interest === null) {
          applyEarlyRedemptionEstimate(fresh, date);
        }
      }
      return settleDeposit(fresh.id, method as 'redeem' | 'rollover_principal' | 'rollover_compound', {
        date,
        newRatePercent,
        newTenorMonths,
        newStartDate,
        newMaturityDate,
      });
    })();
  } catch (err: any) {
    res.status(400).json(errorResponse(err.message || 'Gagal memproses deposito'));
    return;
  }

  const all = listDepositsWithJoins();
  const deposit = all.find(d => d.id === existing.id);
  const newDeposit = result.newDepositId ? all.find(d => d.id === result.newDepositId) : null;
  res.json(successResponse({ deposit, newDeposit }, method === 'redeem' ? 'Deposito dicairkan' : 'Deposito diperpanjang'));
});

// Kategori sistem untuk bunga deposito selalu tersedia.
router.get('/meta/categories', (_req, res) => {
  res.json(successResponse({
    interest: getSystemCategoryId(db, 'deposit_interest'),
    principal: getSystemCategoryId(db, 'deposit_principal'),
  }));
});

export default router;
