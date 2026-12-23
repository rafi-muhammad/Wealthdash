import { Router } from 'express';
import db from '../db/connection.js';
import { generateId, successResponse, errorResponse, safeInt } from '../utils/helpers.js';
import { createLedgerTransaction, deleteObligationWithReversal, reverseTransaction } from '../utils/ledger.js';
import { getSystemCategoryId } from '../utils/defaultCategories.js';
import { rememberPerson } from '../utils/people.js';
import { findExpenseCategoryId } from '../utils/splitBillCategory.js';

const router = Router();

type BillCharge = { name: string; amount: number };

function cleanCharges(raw: any): BillCharge[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((c: any) => ({
      name: String(c?.name ?? '').trim() || 'Biaya Lain',
      amount: Math.max(0, safeInt(c?.amount, 0)),
    }))
    .filter(c => c.amount > 0);
}

function parseCharges(raw: any): BillCharge[] {
  if (!raw) return [];
  try {
    return cleanCharges(JSON.parse(String(raw)));
  } catch {
    return [];
  }
}

function sumCharges(charges: BillCharge[]): number {
  return charges.reduce((s, c) => s + c.amount, 0);
}

/**
 * Kategori transaksi patungan mengikuti kategori yang dipilih pengguna.
 * Jika kosong atau tidak ditemukan, fallback ke kategori sistem "Patungan".
 */
function resolveExpenseCategoryId(categoryName?: string | null): string {
  return findExpenseCategoryId(categoryName) || getSystemCategoryId(db, 'split_bill');
}

function normalizeParticipants(rawParticipants: any[], total: number, method: string) {
  const list = rawParticipants
    .filter((p: any) => p && (p.name || p.is_self))
    .map((p: any, idx: number) => ({
      name: String(p.name || (p.is_self ? 'Saya' : `Peserta ${idx + 1}`)).trim(),
      is_self: !!p.is_self,
      raw_share: p.share_amount,
      paid_amount: Math.max(0, safeInt(p.paid_amount, 0)),
      is_payer: !!p.is_payer,
    }));

  const equalShare = list.length > 0 ? Math.floor(total / list.length) : 0;
  const remainder = list.length > 0 ? total - equalShare * list.length : 0;
  let remainderAssigned = false;

  return list.map((p: any) => {
    let share = 0;
    if (method === 'equal') {
      share = equalShare;
      if (p.is_self && remainder > 0 && !remainderAssigned) {
        share += remainder;
        remainderAssigned = true;
      }
    } else if (method === 'percentage') {
      const pct = parseFloat(String(p.raw_share ?? '0').replace(',', '.')) || 0;
      share = Math.round((total * pct) / 100);
    } else {
      share = safeInt(p.raw_share, 0);
    }
    return {
      name: p.name,
      is_self: p.is_self,
      share_amount: share,
      paid_amount: p.paid_amount,
      is_payer: p.is_payer,
    };
  });
}

/**
 * Terapkan patungan: catat bagian pribadi pengguna sebagai pengeluaran,
 * bagian peserta lain sebagai piutang, atau bagian pengguna sebagai utang bila orang lain yang membayar.
 */
function applySplitBill(billId: string, payload: {
  title: string;
  category: string | null;
  total_amount: number;
  date: string;
  split_method: string;
  note: string | null;
  wallet_id: string | null;
  participants: any[];
}) {
  const { title, category, total_amount: total, date: txDate, split_method: method, note, wallet_id, participants: rawParticipants } = payload;
  const participants = normalizeParticipants(rawParticipants, total, method);
  for (const p of participants) {
    if (!p.is_self) rememberPerson(db, p.name);
  }

  const payer = participants.find(p => p.is_payer)
    || participants.find(p => p.is_self && p.paid_amount >= total)
    || [...participants].sort((a, b) => b.paid_amount - a.paid_amount)[0]
    || participants.find(p => p.is_self);
  const payerIsSelf = !!payer?.is_self;
  const payerName = payerIsSelf ? null : (payer?.name || 'Pihak lain');

  let expenseTxId: string | null = null;
  const expenseCategoryId = resolveExpenseCategoryId(category);

  for (const p of participants) {
    if (p.is_self) {
      if (payerIsSelf) {
        // Pengguna membayar: hanya porsi pribadi yang menjadi pengeluaran.
        // Porsi peserta lain dicatat terpisah sebagai piutang (di bawah).
        p.paid_amount = p.share_amount;
        if (wallet_id && p.share_amount > 0) {
          expenseTxId = createLedgerTransaction({
            date: txDate,
            type: 'expense',
            amount: p.share_amount,
            walletId: wallet_id,
            note: `Patungan (porsi pribadi): ${title}`,
            categoryId: expenseCategoryId,
            sourceType: 'split_bill',
            sourceId: billId,
            requireBalance: true,
          });
        }
      } else {
        // Orang lain membayar: bagian pengguna menjadi utang (dikurangi jika sudah membayar sebagian)
        const paid = Math.min(p.paid_amount, p.share_amount);
        if (wallet_id && paid > 0) {
          expenseTxId = createLedgerTransaction({
            date: txDate,
            type: 'expense',
            amount: paid,
            walletId: wallet_id,
            note: `Patungan (porsi pribadi): ${title}`,
            categoryId: expenseCategoryId,
            sourceType: 'split_bill',
            sourceId: billId,
            requireBalance: true,
          });
        }
      }
    }
  }

  db.prepare(`
    UPDATE split_bills
    SET wallet_id = ?, payer_is_self = ?, payer_name = ?, expense_tx_id = ?
    WHERE id = ?
  `).run(wallet_id, payerIsSelf ? 1 : 0, payerName, expenseTxId, billId);

  const insertParticipant = db.prepare(`
    INSERT INTO split_bill_participants (id, split_bill_id, name, is_self, share_amount, paid_amount, obligation_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  for (const p of participants) {
    let obId: string | null = null;

    if (!p.is_self && payerIsSelf) {
      // Peserta lain berutang porsi mereka kepada pengguna.
      // Dompet pengguna berkurang sebesar porsi mereka (dana yang ditalangi),
      // tetapi transaksi ini bersifat internal piutang: bukan pengeluaran.
      const paid = Math.min(p.paid_amount, p.share_amount);
      obId = generateId();
      let originTxId: string | null = null;
      if (wallet_id && p.share_amount > 0) {
        originTxId = createLedgerTransaction({
          date: txDate,
          type: 'expense',
          amount: p.share_amount,
          walletId: wallet_id,
          note: `Piutang patungan: ${title} (${p.name})`,
          categoryId: getSystemCategoryId(db, 'receivable_origin'),
          flowKind: 'receivable_origin',
          sourceType: 'receivable',
          sourceId: obId,
          requireBalance: true,
        });
      }
      db.prepare(`
        INSERT INTO obligations (id, direction, source_type, source_id, counterparty, title, description, note, total_amount, paid_amount, date, status, wallet_id, origin_tx_id)
        VALUES (?, 'receivable', 'split_bill', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        obId,
        billId,
        p.name,
        `Patungan: ${title}`,
        category,
        note,
        p.share_amount,
        paid,
        txDate,
        paid >= p.share_amount ? 'paid' : paid > 0 ? 'partial' : 'unpaid',
        wallet_id,
        originTxId
      );

      if (paid > 0) {
        const txId = wallet_id ? createLedgerTransaction({
          date: txDate,
          type: 'income',
          amount: paid,
          walletId: wallet_id,
          note: `Penerimaan patungan: ${title} (${p.name})`,
          categoryId: getSystemCategoryId(db, 'receivable_payment'),
          flowKind: 'receivable_payment',
          sourceType: 'receivable_payment',
          sourceId: obId,
        }) : null;
        db.prepare(`
          INSERT INTO obligation_payments (id, obligation_id, amount, fee, wallet_id, transaction_id, date, note)
          VALUES (?, ?, ?, 0, ?, ?, ?, ?)
        `).run(generateId(), obId, paid, wallet_id, txId, txDate, 'Pembayaran awal patungan');
      }
    } else if (p.is_self && !payerIsSelf) {
      const paid = Math.min(p.paid_amount, p.share_amount);
      if (paid < p.share_amount) {
        obId = generateId();
        db.prepare(`
          INSERT INTO obligations (id, direction, source_type, source_id, counterparty, title, description, note, total_amount, paid_amount, date, status, wallet_id, category_id)
          VALUES (?, 'debt', 'split_bill', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          obId,
          billId,
          payerName || 'Pembayar Patungan',
          `Patungan: ${title}`,
          category,
          note,
          p.share_amount,
          paid,
          txDate,
          paid > 0 ? 'partial' : 'unpaid',
          wallet_id,
          expenseCategoryId
        );

        if (paid > 0) {
          db.prepare(`
            INSERT INTO obligation_payments (id, obligation_id, amount, fee, wallet_id, transaction_id, date, note)
            VALUES (?, ?, ?, 0, ?, ?, ?, ?)
          `).run(generateId(), obId, paid, wallet_id, expenseTxId, txDate, 'Pembayaran awal patungan');
        }
      }
      p.paid_amount = paid;
    }

    insertParticipant.run(generateId(), billId, p.name, p.is_self ? 1 : 0, p.share_amount, p.paid_amount, obId);
  }
}

function hasLinkedPayments(billId: string): boolean {
  const row = db.prepare(`
    SELECT COUNT(*) as cnt FROM obligation_payments p
    JOIN split_bill_participants sp ON sp.obligation_id = p.obligation_id
    WHERE sp.split_bill_id = ?
  `).get(billId) as { cnt: number };
  return row.cnt > 0;
}

function clearSplitBillFinancials(billId: string): void {
  const bill = db.prepare('SELECT * FROM split_bills WHERE id = ?').get(billId) as any;
  if (!bill) return;

  const participants = db.prepare('SELECT * FROM split_bill_participants WHERE split_bill_id = ?').all(billId) as any[];
  for (const p of participants) {
    if (p.obligation_id) {
      deleteObligationWithReversal(p.obligation_id);
    }
  }
  // Sapu juga kewajiban yang masih menunjuk ke patungan ini walau tautan pesertanya lepas.
  const remainingObs = db.prepare(
    "SELECT id FROM obligations WHERE source_type = 'split_bill' AND source_id = ?"
  ).all(billId) as { id: string }[];
  for (const ob of remainingObs) {
    deleteObligationWithReversal(ob.id);
  }
  db.prepare('DELETE FROM split_bill_participants WHERE split_bill_id = ?').run(billId);
  reverseTransaction(bill.expense_tx_id);
  db.prepare('UPDATE split_bills SET expense_tx_id = NULL WHERE id = ?').run(billId);
}

// GET /api/split-bills — List split bills with participants
router.get('/', (_req, res) => {
  const bills = db.prepare(`SELECT * FROM split_bills ORDER BY date DESC, created_at DESC`).all() as any[];
  const participants = db.prepare(`
    SELECT p.*, o.paid_amount as ob_paid_amount, o.status as ob_status, o.direction as ob_direction,
      o.total_amount as ob_total_amount, o.title as ob_title
    FROM split_bill_participants p
    LEFT JOIN obligations o ON p.obligation_id = o.id
  `).all() as any[];

  const byBill = new Map<string, any[]>();
  for (const p of participants) {
    const list = byBill.get(p.split_bill_id) || [];
    list.push(p);
    byBill.set(p.split_bill_id, list);
  }

  const paymentCounts = db.prepare(`
    SELECT sp.split_bill_id, COUNT(p.id) as cnt
    FROM split_bill_participants sp
    JOIN obligation_payments p ON p.obligation_id = sp.obligation_id
    GROUP BY sp.split_bill_id
  `).all() as any[];
  const countByBill = new Map(paymentCounts.map((r: any) => [r.split_bill_id, r.cnt]));

  const billPayments = db.prepare(`
    SELECT p.id, p.obligation_id, p.amount, p.fee, p.wallet_id, p.date, p.note, p.created_at,
      o.title as obligation_title, o.counterparty, o.direction, o.source_type,
      o.total_amount as ob_total_amount, o.paid_amount as ob_paid_amount, o.status as ob_status,
      sp.split_bill_id as split_bill_id, w.name as wallet_name
    FROM obligation_payments p
    JOIN obligations o ON o.id = p.obligation_id
    JOIN split_bill_participants sp ON sp.obligation_id = p.obligation_id
    LEFT JOIN wallets w ON w.id = p.wallet_id
    ORDER BY p.date DESC, p.created_at DESC
  `).all() as any[];
  const paymentsByBill = new Map<string, any[]>();
  for (const p of billPayments) {
    const list = paymentsByBill.get(p.split_bill_id) || [];
    list.push(p);
    paymentsByBill.set(p.split_bill_id, list);
  }

  res.json(successResponse(bills.map(b => ({
    ...b,
    base_amount: b.base_amount ?? b.total_amount,
    charges: parseCharges(b.charges),
    participants: byBill.get(b.id) || [],
    payment_count: countByBill.get(b.id) || 0,
    payments: paymentsByBill.get(b.id) || [],
  }))));
});

// POST /api/split-bills — Create split bill
router.post('/', (req, res) => {
  const { title, category, total_amount, charges, date, split_method, note, wallet_id, participants } = req.body;

  if (!title || !total_amount || !Array.isArray(participants) || participants.length < 2) {
    res.status(400).json(errorResponse('title, total_amount, dan minimal 2 peserta diperlukan'));
    return;
  }

  const subtotal = safeInt(total_amount);
  if (subtotal <= 0) {
    res.status(400).json(errorResponse('Total biaya harus lebih besar dari nol'));
    return;
  }
  const clean = cleanCharges(charges);
  const total = subtotal + sumCharges(clean);
  const txDate = date || new Date().toISOString().split('T')[0];
  const method = ['equal', 'custom', 'percentage'].includes(split_method) ? split_method : 'equal';
  const billId = generateId();

  const createTx = db.transaction(() => {
    db.prepare(`
      INSERT INTO split_bills (id, title, category, total_amount, base_amount, charges, date, split_method, note)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(billId, title, category || null, total, subtotal, clean.length > 0 ? JSON.stringify(clean) : null, txDate, method, note || null);

    applySplitBill(billId, {
      title,
      category: category || null,
      total_amount: total,
      date: txDate,
      split_method: method,
      note: note || null,
      wallet_id: wallet_id || null,
      participants,
    });
  });

  try {
    createTx();
  } catch (err: any) {
    res.status(400).json(errorResponse(err.message));
    return;
  }

  res.status(201).json(successResponse({ id: billId }, 'Patungan berhasil dicatat'));
});

// PUT /api/split-bills/:id — Edit split bill
router.put('/:id', (req, res) => {
  const bill = db.prepare('SELECT * FROM split_bills WHERE id = ?').get(req.params.id) as any;
  if (!bill) {
    res.status(404).json(errorResponse('Patungan tidak ditemukan'));
    return;
  }

  const { title, category, total_amount, charges, date, split_method, note, wallet_id, participants } = req.body;
  const hasPayments = hasLinkedPayments(bill.id);

  const existingBase = bill.base_amount ?? bill.total_amount;
  const existingCharges = parseCharges(bill.charges);
  const incomingBase = total_amount !== undefined ? safeInt(total_amount) : existingBase;
  const incomingCharges = charges !== undefined ? cleanCharges(charges) : existingCharges;
  const incomingMethod = split_method && ['equal', 'custom', 'percentage'].includes(split_method) ? split_method : bill.split_method;
  const incomingTotal = incomingBase + sumCharges(incomingCharges);

  let participantsChanged = false;
  let payerChanged = false;
  if (Array.isArray(participants)) {
    const existingParticipants = db.prepare(
      'SELECT name, is_self, share_amount FROM split_bill_participants WHERE split_bill_id = ?'
    ).all(bill.id) as any[];
    const incomingNorm = normalizeParticipants(participants, incomingTotal, incomingMethod);
    const signature = (list: any[]) => list
      .map((p: any) => `${p.is_self ? 'self' : 'other'}:${String(p.name).trim().toLowerCase()}:${p.share_amount}`)
      .sort()
      .join('|');
    participantsChanged = signature(existingParticipants) !== signature(incomingNorm);
    const incomingPayer = incomingNorm.find((p: any) => p.is_payer);
    const incomingPayerIsSelf = incomingPayer ? !!incomingPayer.is_self : false;
    const incomingPayerName = incomingPayer && !incomingPayer.is_self ? incomingPayer.name : null;
    payerChanged = incomingPayerIsSelf !== !!bill.payer_is_self || (incomingPayerName || null) !== (bill.payer_name || null);
  }

  const changingFinancials =
    incomingBase !== existingBase ||
    JSON.stringify(incomingCharges) !== JSON.stringify(existingCharges) ||
    incomingMethod !== bill.split_method ||
    (wallet_id !== undefined && (wallet_id || null) !== (bill.wallet_id || null)) ||
    participantsChanged ||
    payerChanged;

  if (hasPayments && changingFinancials) {
    res.status(400).json(errorResponse('Pembagian tidak dapat diubah karena sudah ada pembayaran. Hapus pembayaran terlebih dahulu.'));
    return;
  }

  const newTitle = title !== undefined && String(title).trim() ? String(title).trim() : bill.title;

  const updateTx = db.transaction(() => {
    if (changingFinancials && !hasPayments) {
      const existingParticipants = (db.prepare('SELECT * FROM split_bill_participants WHERE split_bill_id = ?').all(bill.id) as any[]).map(p => ({
        name: p.name, is_self: !!p.is_self, share_amount: p.share_amount, paid_amount: p.paid_amount, is_payer: false,
      }));
      clearSplitBillFinancials(bill.id);
      const newBase = total_amount !== undefined ? safeInt(total_amount) : (bill.base_amount ?? bill.total_amount);
      if (newBase <= 0) throw new Error('Total biaya harus lebih besar dari nol');
      const newCharges = charges !== undefined ? cleanCharges(charges) : parseCharges(bill.charges);
      const newTotal = newBase + sumCharges(newCharges);
      const newMethod = ['equal', 'custom', 'percentage'].includes(split_method) ? split_method : bill.split_method;
      const newDate = date || bill.date;
      const newCategory = category !== undefined ? (category || null) : bill.category;
      const newNote = note !== undefined ? (note || null) : bill.note;
      const newWallet = wallet_id !== undefined ? (wallet_id || null) : bill.wallet_id;
      const newParticipants = Array.isArray(participants) ? participants : existingParticipants;

      db.prepare(`
        UPDATE split_bills SET title = ?, category = ?, total_amount = ?, base_amount = ?, charges = ?, date = ?, split_method = ?, note = ? WHERE id = ?
      `).run(newTitle, newCategory, newTotal, newBase, newCharges.length > 0 ? JSON.stringify(newCharges) : null, newDate, newMethod, newNote, bill.id);

      applySplitBill(bill.id, {
        title: newTitle,
        category: newCategory,
        total_amount: newTotal,
        date: newDate,
        split_method: newMethod,
        note: newNote,
        wallet_id: newWallet,
        participants: newParticipants,
      });
    } else {
      const newCategory = category !== undefined ? (category || null) : bill.category;
      db.prepare(`
        UPDATE split_bills SET title = ?, category = ?, note = ?, date = ? WHERE id = ?
      `).run(
        newTitle,
        newCategory,
        note !== undefined ? (note || null) : bill.note,
        date || bill.date,
        bill.id
      );
      if (category !== undefined) {
        // Perbarui kategori transaksi dan kewajiban utang yang sudah tercatat untuk patungan ini.
        if (bill.expense_tx_id) {
          db.prepare('UPDATE transactions SET category_id = ? WHERE id = ?')
            .run(resolveExpenseCategoryId(newCategory), bill.expense_tx_id);
        }
        const debtCategoryId = findExpenseCategoryId(newCategory) || getSystemCategoryId(db, 'split_bill');
        db.prepare(`
          UPDATE obligations SET category_id = ?
          WHERE source_type = 'split_bill' AND source_id = ? AND direction = 'debt'
        `).run(debtCategoryId, bill.id);
        const paymentTxs = db.prepare(`
          SELECT DISTINCT p.transaction_id as tx_id
          FROM obligation_payments p
          JOIN obligations o ON o.id = p.obligation_id
          WHERE o.source_type = 'split_bill' AND o.source_id = ?
            AND o.direction = 'debt' AND p.transaction_id IS NOT NULL
        `).all(bill.id) as { tx_id: string }[];
        for (const row of paymentTxs) {
          db.prepare('UPDATE transactions SET category_id = ? WHERE id = ?').run(debtCategoryId, row.tx_id);
        }
      }
      if (newTitle !== bill.title) {
        db.prepare(`
          UPDATE obligations SET title = ?
          WHERE source_type = 'split_bill' AND source_id = ?
        `).run(`Patungan: ${newTitle}`, bill.id);
      }
    }
  });

  try {
    updateTx();
  } catch (err: any) {
    res.status(400).json(errorResponse(err.message));
    return;
  }

  res.json(successResponse({ id: bill.id }, 'Patungan diperbarui'));
});

// DELETE /api/split-bills/:id — Delete with reversal
router.delete('/:id', (req, res) => {
  const bill = db.prepare('SELECT * FROM split_bills WHERE id = ?').get(req.params.id) as any;
  if (!bill) {
    res.status(404).json(errorResponse('Patungan tidak ditemukan'));
    return;
  }

  const deleteTx = db.transaction(() => {
    clearSplitBillFinancials(bill.id);
    db.prepare('DELETE FROM split_bills WHERE id = ?').run(bill.id);
  });

  try {
    deleteTx();
    res.json(successResponse(null, 'Patungan dihapus dan pencatatan terkait dibalik'));
  } catch (err: any) {
    res.status(400).json(errorResponse(err.message));
  }
});

export default router;
