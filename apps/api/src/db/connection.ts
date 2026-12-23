import Database, { Database as BetterSqliteDatabase } from 'better-sqlite3';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { mkdirSync, existsSync } from 'fs';
import { randomUUID } from 'crypto';
import { seedDefaultCategories, getSystemCategoryId } from '../utils/defaultCategories.js';
import { rememberPerson } from '../utils/people.js';
import { seedDepositTaxRules } from '../utils/depositTaxRules.js';
import { findExpenseCategoryId } from '../utils/splitBillCategory.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Database file lives in apps/api/data/
const DATA_DIR = join(__dirname, '..', '..', 'data');
const DB_NAME = process.env.DB_NAME || 'wealthdash.db';
const DB_PATH = join(DATA_DIR, DB_NAME);

// Ensure data directory exists
if (!existsSync(DATA_DIR)) {
  mkdirSync(DATA_DIR, { recursive: true });
}

// Create singleton connection
const db: BetterSqliteDatabase = new Database(DB_PATH);

// Enable WAL mode and foreign keys for performance and integrity
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

/**
 * Initialize the database by running the schema SQL file.
 * Safe to run multiple times — uses CREATE TABLE IF NOT EXISTS.
 */
export function initializeDatabase(): void {
  const schemaPath = join(__dirname, 'schema.sql');
  const schema = readFileSync(schemaPath, 'utf-8');
  db.exec(schema);
  console.log('✅ Database initialized at:', DB_PATH);

  // Auto-migrate: check if stock_holdings lots constraint is CHECK (lots > 0) and change it to lots >= 0
  try {
    let needsMigration = false;
    try {
      db.prepare(`
        INSERT INTO stock_holdings (id, code, name, buy_price, lots, current_price)
        VALUES ('temp_mig_check', 'TEMP', 'TEMP', 1, 0, 1)
      `).run();
      db.prepare(`DELETE FROM stock_holdings WHERE id = 'temp_mig_check'`).run();
    } catch (e: any) {
      if (e.message && e.message.includes('CHECK constraint failed')) {
        needsMigration = true;
      }
    }

    if (needsMigration) {
      console.log('Migrating stock_holdings table to allow lots = 0...');
      db.pragma('foreign_keys = OFF');
      
      db.prepare(`
        CREATE TABLE IF NOT EXISTS stock_holdings_new (
          id              TEXT PRIMARY KEY,
          code            TEXT NOT NULL,
          name            TEXT NOT NULL,
          buy_price       INTEGER NOT NULL,
          lots            INTEGER NOT NULL CHECK (lots >= 0),
          current_price   INTEGER NOT NULL,
          bought_at       TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        )
      `).run();
      
      db.prepare(`
        INSERT INTO stock_holdings_new (id, code, name, buy_price, lots, current_price, bought_at)
        SELECT id, code, name, buy_price, lots, current_price, bought_at FROM stock_holdings
      `).run();
      
      db.prepare(`DROP TABLE stock_holdings`).run();
      db.prepare(`ALTER TABLE stock_holdings_new RENAME TO stock_holdings`).run();
      
      db.pragma('foreign_keys = ON');
      console.log('✅ stock_holdings table migrated successfully to allow lots >= 0');
    }
  } catch (migrationErr) {
    console.error('Migration error for stock_holdings:', migrationErr);
  }

  // Auto-migrate: banks, wallets.bank_id, wallets.description, transactions.transfer_group_id
  try {
    const walletCols = db.prepare(`PRAGMA table_info(wallets)`).all() as { name: string }[];
    const walletColNames = new Set(walletCols.map(c => c.name));

    if (!walletColNames.has('bank_id')) {
      db.exec(`ALTER TABLE wallets ADD COLUMN bank_id TEXT REFERENCES banks(id) ON DELETE SET NULL`);
    }
    if (!walletColNames.has('description')) {
      db.exec(`ALTER TABLE wallets ADD COLUMN description TEXT`);
    }

    const txCols = db.prepare(`PRAGMA table_info(transactions)`).all() as { name: string }[];
    const txColNames = new Set(txCols.map(c => c.name));
    if (!txColNames.has('transfer_group_id')) {
      db.exec(`ALTER TABLE transactions ADD COLUMN transfer_group_id TEXT`);
    }

    // Link any existing wallets without bank_id to a corresponding bank
    const orphanWallets = db.prepare(`SELECT id, name, icon, logo_path FROM wallets WHERE bank_id IS NULL`).all() as {
      id: string;
      name: string;
      icon: string;
      logo_path: string | null;
    }[];

    if (orphanWallets.length > 0) {
      const migrateWalletsToBanks = db.transaction(() => {
        for (const w of orphanWallets) {
          let bank = db.prepare(`SELECT id FROM banks WHERE LOWER(name) = LOWER(?)`).get(w.name) as { id: string } | undefined;
          if (!bank) {
            const bankId = `bank-${w.id}`;
            db.prepare(`
              INSERT INTO banks (id, name, icon, logo_path)
              VALUES (?, ?, ?, ?)
            `).run(bankId, w.name, w.icon || 'account_balance', w.logo_path || null);
            bank = { id: bankId };
          }
          db.prepare(`UPDATE wallets SET bank_id = ? WHERE id = ?`).run(bank.id, w.id);
        }
      });
      migrateWalletsToBanks();
      console.log(`✅ Migrated ${orphanWallets.length} existing wallets to banks`);
    }
  } catch (bankMigrationErr) {
    console.error('Migration error for banks/wallets:', bankMigrationErr);
  }

  // Auto-migrate: keuangan terintegrasi (ledger flags, origin tx, split bill payer, budget fields)
  try {
    const addColumn = (table: string, column: string, definition: string) => {
      const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
      if (!cols.some(c => c.name === column)) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
      }
    };

    addColumn('banks', 'deposit_enabled', 'INTEGER NOT NULL DEFAULT 0');
    addColumn('deposits', 'bank_id', 'TEXT');
    addColumn('transactions', 'flow_kind', 'TEXT');
    addColumn('transactions', 'cash_effect', 'INTEGER NOT NULL DEFAULT 1');
    addColumn('transactions', 'source_type', 'TEXT');
    addColumn('transactions', 'source_id', 'TEXT');
    addColumn('obligations', 'origin_tx_id', 'TEXT');
    addColumn('obligations', 'category_id', 'TEXT');
    addColumn('split_bills', 'wallet_id', 'TEXT');
    addColumn('split_bills', 'payer_is_self', 'INTEGER NOT NULL DEFAULT 1');
    addColumn('split_bills', 'payer_name', 'TEXT');
    addColumn('split_bills', 'expense_tx_id', 'TEXT');
    addColumn('split_bills', 'base_amount', 'INTEGER');
    addColumn('split_bills', 'charges', 'TEXT');
    addColumn('paylater_accounts', 'wallet_id', 'TEXT');
    addColumn('paylater_purchases', 'wallet_id', 'TEXT');
    addColumn('budgets', 'due_date', 'TEXT');
    addColumn('budgets', 'wallet_id', 'TEXT');
    addColumn('budgets', 'note', 'TEXT');
    addColumn('subscriptions', 'billing_month', 'INTEGER');
    addColumn('subscriptions', 'charge_weekday', 'INTEGER');

    const featureDefaults: Record<string, string> = {
      enable_debts: 'true',
      enable_split_bills: 'true',
      enable_paylater: 'true',
      enable_subscriptions: 'true',
      enable_recurring_templates: 'true',
      enable_reminders: 'true',
      enable_deposits: 'false',
    };
    const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
    for (const [key, value] of Object.entries(featureDefaults)) {
      insertSetting.run(key, value);
    }
  } catch (featureMigrationErr) {
    console.error('Migration error for integrated finance:', featureMigrationErr);
  }

  // Auto-migrate: keuangan konsisten (PayLater bukan transaksi, kategori default, perbaikan transaksi otomatis)
  try {
    // 1) Pembelian PayLater tidak lagi dicatat sebagai transaksi pengeluaran.
    //    Hapus transaksi lama (cash_effect = 0) agar tidak tampil dobel di daftar transaksi.
    db.prepare("DELETE FROM transactions WHERE flow_kind = 'paylater_purchase'").run();
    db.prepare('UPDATE paylater_purchases SET expense_tx_id = NULL WHERE expense_tx_id IS NOT NULL').run();

    // 2) Kategori bawaan (dapat diedit & diganti logo oleh pengguna).
    seedDefaultCategories(db);

    // 2a) Aturan pajak deposito (konfigurasi di database, tidak menimpa aturan yang sudah diubah).
    seedDepositTaxRules(db);

    // 2a2) Kategori utang patungan mengikuti kategori patungannya (jika belum diisi).
    const splitBillDebtObs = db.prepare(`
      SELECT o.id, b.category
      FROM obligations o
      JOIN split_bills b ON b.id = o.source_id
      WHERE o.source_type = 'split_bill' AND o.direction = 'debt' AND o.category_id IS NULL
    `).all() as { id: string; category: string | null }[];
    if (splitBillDebtObs.length > 0) {
      const defaultSplitCategory = getSystemCategoryId(db, 'split_bill');
      for (const row of splitBillDebtObs) {
        const catId = findExpenseCategoryId(row.category) || defaultSplitCategory;
        db.prepare('UPDATE obligations SET category_id = ? WHERE id = ?').run(catId, row.id);
      }
    }

    // 2b) Simpan nama orang dari data lama (peserta patungan, anggota subscription, pihak utang/piutang).
    const existingNames = new Set<string>();
    const collectNames = (rows: any[]) => rows.forEach(r => { if (r?.name) existingNames.add(String(r.name).trim()); });
    collectNames(db.prepare('SELECT DISTINCT name FROM split_bill_participants WHERE is_self = 0').all() as any[]);
    collectNames(db.prepare('SELECT DISTINCT payer_name AS name FROM split_bills WHERE payer_is_self = 0 AND payer_name IS NOT NULL').all() as any[]);
    collectNames(db.prepare('SELECT DISTINCT name FROM subscription_members WHERE is_self = 0').all() as any[]);
    collectNames(db.prepare('SELECT DISTINCT member_name AS name FROM subscription_period_members WHERE is_self = 0').all() as any[]);
    collectNames(db.prepare('SELECT DISTINCT payer_name AS name FROM subscription_periods WHERE payer_is_self = 0 AND payer_name IS NOT NULL').all() as any[]);
    collectNames(db.prepare("SELECT DISTINCT counterparty AS name FROM obligations WHERE source_type = 'personal'").all() as any[]);
    for (const name of existingNames) rememberPerson(db, name);

    const paylaterCat = getSystemCategoryId(db, 'paylater');
    const debtPayCat = getSystemCategoryId(db, 'debt_payment');
    const receivablePayCat = getSystemCategoryId(db, 'receivable_payment');
    const receivableOriginCat = getSystemCategoryId(db, 'receivable_origin');
    const splitBillCat = getSystemCategoryId(db, 'split_bill');
    const subscriptionCat = getSystemCategoryId(db, 'subscription');

    // 3) Isi kategori pada transaksi otomatis lama yang belum punya kategori.
    db.prepare(`
      UPDATE transactions SET category_id = ?
      WHERE category_id IS NULL AND type = 'expense'
        AND (flow_kind = 'liability_settlement' OR (source_type = 'paylater' AND cash_effect = 1))
    `).run(paylaterCat);
    db.prepare(`UPDATE transactions SET category_id = ? WHERE category_id IS NULL AND source_type = 'obligation_payment'`)
      .run(debtPayCat);
    db.prepare(`UPDATE transactions SET category_id = ? WHERE category_id IS NULL AND (source_type = 'receivable_payment' OR flow_kind = 'receivable_payment')`)
      .run(receivablePayCat);
    db.prepare(`UPDATE transactions SET category_id = ? WHERE category_id IS NULL AND source_type = 'receivable'`)
      .run(receivableOriginCat);
    db.prepare(`UPDATE transactions SET category_id = ? WHERE category_id IS NULL AND source_type = 'split_bill'`)
      .run(splitBillCat);
    db.prepare(`UPDATE transactions SET category_id = ? WHERE category_id IS NULL AND source_type = 'subscription'`)
      .run(subscriptionCat);

    // 3a) Transaksi piutang bukan pemasukan/pengeluaran murni.
    //     Tandai pemberian piutang lama agar dikecualikan dari analitik & riwayat transaksi.
    db.prepare(`
      UPDATE transactions SET flow_kind = 'receivable_origin'
      WHERE flow_kind IS NULL AND type = 'expense' AND source_type = 'receivable'
    `).run();

    //     Patungan yang dibayar sendiri: catat pengeluaran piutang untuk porsi peserta lain
    //     jika belum tercatat, agar saldo dompet mencerminkan uang yang benar-benar dibayar.
    const splitReceivables = db.prepare(`
      SELECT o.id, o.counterparty, o.title, o.total_amount, o.date,
        b.wallet_id, b.date as bill_date, b.title as bill_title
      FROM obligations o
      JOIN split_bills b ON b.id = o.source_id
      WHERE o.source_type = 'split_bill' AND o.direction = 'receivable'
        AND o.origin_tx_id IS NULL AND b.payer_is_self = 1
        AND b.wallet_id IS NOT NULL AND o.total_amount > 0
    `).all() as any[];
    for (const r of splitReceivables) {
      const txId = randomUUID();
      const billTitle = String(r.bill_title || r.title || '').replace(/^Patungan:\s*/i, '');
      db.prepare(`
        INSERT INTO transactions (id, date, type, amount, category_id, wallet_id, note, flow_kind, cash_effect, source_type, source_id)
        VALUES (?, ?, 'expense', ?, ?, ?, ?, 'receivable_origin', 1, 'receivable', ?)
      `).run(txId, r.date || r.bill_date, r.total_amount, receivableOriginCat, r.wallet_id, `Piutang patungan: ${billTitle} (${r.counterparty})`, r.id);
      db.prepare('UPDATE obligations SET origin_tx_id = ? WHERE id = ?').run(txId, r.id);
    }

    // 4) Perbaiki pembayaran kewajiban yang transaksinya hilang (mis. dulu terhapus dari daftar transaksi).
    const orphanPayments = db.prepare(`
      SELECT p.*, o.direction, o.source_type AS ob_source_type, o.source_id AS ob_source_id, o.title, o.counterparty
      FROM obligation_payments p
      JOIN obligations o ON o.id = p.obligation_id
      WHERE p.wallet_id IS NOT NULL AND p.amount > 0
        AND (p.transaction_id IS NULL OR NOT EXISTS (SELECT 1 FROM transactions t WHERE t.id = p.transaction_id))
    `).all() as any[];

    for (const p of orphanPayments) {
      const txId = randomUUID();
      const isDebt = p.direction === 'debt';
      const isPaylater = isDebt && p.ob_source_type === 'paylater';
      const amount = isDebt ? p.amount + (p.fee || 0) : p.amount;
      const flowKind = isDebt ? (isPaylater ? 'liability_settlement' : 'debt_payment') : 'receivable_payment';
      const sourceType = isDebt ? (isPaylater ? 'paylater' : 'obligation_payment') : 'receivable_payment';
      const sourceId = isDebt && isPaylater ? (p.ob_source_id || p.obligation_id) : p.obligation_id;
      const categoryId = isDebt ? (isPaylater ? paylaterCat : debtPayCat) : receivablePayCat;
      const note = isDebt
        ? (isPaylater ? `Bayar PayLater: ${p.title} (${p.counterparty})` : `Pembayaran utang: ${p.title} (${p.counterparty})`)
        : `Penerimaan piutang: ${p.title} (${p.counterparty})`;

      db.prepare(`
        INSERT INTO transactions (id, date, type, amount, category_id, wallet_id, note, flow_kind, cash_effect, source_type, source_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
      `).run(txId, p.date, isDebt ? 'expense' : 'income', amount, categoryId, p.wallet_id, note, flowKind, sourceType, sourceId);
      db.prepare('UPDATE obligation_payments SET transaction_id = ? WHERE id = ?').run(txId, p.id);
    }

    // 5) Hitung ulang seluruh saldo dompet dari transaksi ber-cash_effect = 1.
    const wallets = db.prepare('SELECT id FROM wallets').all() as { id: string }[];
    for (const w of wallets) {
      db.prepare(`
        UPDATE wallets SET balance = (
          SELECT COALESCE(SUM(CASE
            WHEN type = 'income' AND wallet_id = ? THEN amount
            WHEN type = 'expense' AND wallet_id = ? THEN -amount
            WHEN type = 'transfer' AND wallet_id = ? THEN -amount
            WHEN type = 'transfer' AND to_wallet_id = ? THEN amount
            ELSE 0 END), 0)
          FROM transactions
          WHERE cash_effect = 1 AND (wallet_id = ? OR to_wallet_id = ?)
        ), updated_at = datetime('now', 'localtime') WHERE id = ?
      `).run(w.id, w.id, w.id, w.id, w.id, w.id, w.id);
    }
  } catch (consistencyMigrationErr) {
    console.error('Migration error for finance consistency:', consistencyMigrationErr);
  }
}

export default db;
