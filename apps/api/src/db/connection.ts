import Database, { Database as BetterSqliteDatabase } from 'better-sqlite3';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { mkdirSync, existsSync } from 'fs';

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

    addColumn('transactions', 'flow_kind', 'TEXT');
    addColumn('transactions', 'cash_effect', 'INTEGER NOT NULL DEFAULT 1');
    addColumn('transactions', 'source_type', 'TEXT');
    addColumn('transactions', 'source_id', 'TEXT');
    addColumn('obligations', 'origin_tx_id', 'TEXT');
    addColumn('split_bills', 'wallet_id', 'TEXT');
    addColumn('split_bills', 'payer_is_self', 'INTEGER NOT NULL DEFAULT 1');
    addColumn('split_bills', 'payer_name', 'TEXT');
    addColumn('split_bills', 'expense_tx_id', 'TEXT');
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
    };
    const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
    for (const [key, value] of Object.entries(featureDefaults)) {
      insertSetting.run(key, value);
    }
  } catch (featureMigrationErr) {
    console.error('Migration error for integrated finance:', featureMigrationErr);
  }
}

export default db;
