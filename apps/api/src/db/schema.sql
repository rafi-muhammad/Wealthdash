-- WealthDash Database Schema
-- SQLite with WAL mode for better concurrent reads

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- ============================================================
-- BANKS: Institusi / penyedia layanan keuangan
-- ============================================================
CREATE TABLE IF NOT EXISTS banks (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL UNIQUE,
    icon        TEXT NOT NULL DEFAULT 'account_balance',
    logo_path   TEXT,
    deposit_enabled INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- ============================================================
-- WALLETS: Dompet / kantong dana di dalam bank
-- ============================================================
CREATE TABLE IF NOT EXISTS wallets (
    id          TEXT PRIMARY KEY,
    bank_id     TEXT,
    name        TEXT NOT NULL,
    description TEXT,
    icon        TEXT NOT NULL DEFAULT 'account_balance_wallet',
    logo_path   TEXT,
    cluster     TEXT NOT NULL CHECK (cluster IN ('liquid', 'savings', 'investment')),
    balance     INTEGER NOT NULL DEFAULT 0,  -- dalam Rupiah (tanpa desimal)
    created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (bank_id) REFERENCES banks(id) ON DELETE SET NULL
);

-- ============================================================
-- CATEGORIES: Kategori pemasukan & pengeluaran
-- ============================================================
CREATE TABLE IF NOT EXISTS categories (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    type        TEXT NOT NULL CHECK (type IN ('income', 'expense')),
    icon        TEXT NOT NULL DEFAULT 'category',
    sort_order  INTEGER NOT NULL DEFAULT 0,
    logo_path   TEXT,
    budget      INTEGER,
    created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- ============================================================
-- TRANSACTIONS: Income, Expense, Transfer
-- ============================================================
CREATE TABLE IF NOT EXISTS transactions (
    id              TEXT PRIMARY KEY,
    date            TEXT NOT NULL,  -- YYYY-MM-DD
    type            TEXT NOT NULL CHECK (type IN ('income', 'expense', 'transfer')),
    amount          INTEGER NOT NULL CHECK (amount > 0),
    category_id     TEXT,
    wallet_id       TEXT NOT NULL,
    to_wallet_id        TEXT,  -- hanya untuk transfer
    transfer_group_id   TEXT,  -- menghubungkan transfer & biaya admin
    flow_kind           TEXT,  -- receivable_payment | liability_settlement | debt_payment | paylater_purchase
    cash_effect         INTEGER NOT NULL DEFAULT 1,  -- 0 = dicatat tanpa mengubah saldo dompet
    source_type         TEXT,  -- obligasi/patungan/paylater/subscription
    source_id           TEXT,
    note                TEXT,
    created_at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
    FOREIGN KEY (wallet_id) REFERENCES wallets(id) ON DELETE RESTRICT,
    FOREIGN KEY (to_wallet_id) REFERENCES wallets(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_type ON transactions(type);
CREATE INDEX IF NOT EXISTS idx_transactions_wallet ON transactions(wallet_id);
CREATE INDEX IF NOT EXISTS idx_transactions_category ON transactions(category_id);

-- ============================================================
-- PEOPLE: Daftar nama orang yang pernah dipakai (peserta / anggota)
-- ============================================================
CREATE TABLE IF NOT EXISTS people (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_people_name_unique ON people(LOWER(name));

-- ============================================================
-- BUDGETS: Tagihan wajib bulanan & wishlist belanja
-- ============================================================
CREATE TABLE IF NOT EXISTS budgets (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    category    TEXT,  -- free-text category label (e.g. "Utilitas", "Hiburan")
    type        TEXT NOT NULL CHECK (type IN ('wajib', 'langganan', 'wishlist')),
    estimate    INTEGER NOT NULL DEFAULT 0,
    is_done     INTEGER NOT NULL DEFAULT 0,  -- 0=false, 1=true (isPaid/isBought)
    details     TEXT,  -- JSON array for sub-items, nullable
    period      TEXT NOT NULL,  -- YYYY-MM
        due_date    TEXT,
    wallet_id   TEXT,
    note        TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_budgets_period ON budgets(period);

-- ============================================================
-- SAVINGS_TARGETS: Target tabungan rutin (e.g. Dana Darurat)
-- ============================================================
CREATE TABLE IF NOT EXISTS savings_targets (
    id              TEXT PRIMARY KEY,
    name            TEXT NOT NULL,
    icon            TEXT NOT NULL DEFAULT 'savings',
    monthly_amount  INTEGER NOT NULL CHECK (monthly_amount > 0),
    is_active       INTEGER NOT NULL DEFAULT 1,
    created_at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- ============================================================
-- SAVINGS_DEPOSITS: Record setoran ke target tabungan
-- ============================================================
CREATE TABLE IF NOT EXISTS savings_deposits (
    id          TEXT PRIMARY KEY,
    target_id   TEXT NOT NULL,
    wallet_id   TEXT NOT NULL,
    period      TEXT NOT NULL,  -- YYYY-MM
    amount      INTEGER NOT NULL CHECK (amount > 0),
    type        TEXT NOT NULL CHECK (type IN ('routine', 'topup')),
    created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (target_id) REFERENCES savings_targets(id) ON DELETE CASCADE,
    FOREIGN KEY (wallet_id) REFERENCES wallets(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_savings_deposits_period ON savings_deposits(period);

-- ============================================================
-- STOCK_HOLDINGS: Portofolio saham
-- ============================================================
CREATE TABLE IF NOT EXISTS stock_holdings (
    id              TEXT PRIMARY KEY,
    code            TEXT NOT NULL,  -- BBCA, BBRI, etc.
    name            TEXT NOT NULL,
    buy_price       INTEGER NOT NULL,  -- harga per lembar saat beli
    lots            INTEGER NOT NULL CHECK (lots >= 0),
    current_price   INTEGER NOT NULL,
    bought_at       TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- ============================================================
-- STOCK_TRADES: Log beli/jual saham
-- ============================================================
CREATE TABLE IF NOT EXISTS stock_trades (
    id              TEXT PRIMARY KEY,
    holding_id      TEXT,
    trade_type      TEXT NOT NULL CHECK (trade_type IN ('buy', 'sell')),
    code            TEXT NOT NULL,
    price           INTEGER NOT NULL,
    lots            INTEGER NOT NULL,
    total_amount    INTEGER NOT NULL,
    realized_pnl    INTEGER,  -- hanya untuk sell
    wallet_id       TEXT NOT NULL,  -- RDN wallet
    traded_at       TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (holding_id) REFERENCES stock_holdings(id) ON DELETE SET NULL,
    FOREIGN KEY (wallet_id) REFERENCES wallets(id) ON DELETE RESTRICT
);

-- ============================================================
-- SETTINGS: Key-value store untuk konfigurasi app
-- ============================================================
CREATE TABLE IF NOT EXISTS settings (
    key     TEXT PRIMARY KEY,
    value   TEXT NOT NULL
);

-- Default settings
INSERT OR IGNORE INTO settings (key, value) VALUES ('expense_limit', '3000000');
INSERT OR IGNORE INTO settings (key, value) VALUES ('savings_target', '250000');
INSERT OR IGNORE INTO settings (key, value) VALUES ('enable_debts', 'true');
INSERT OR IGNORE INTO settings (key, value) VALUES ('enable_split_bills', 'true');
INSERT OR IGNORE INTO settings (key, value) VALUES ('enable_paylater', 'true');
INSERT OR IGNORE INTO settings (key, value) VALUES ('enable_subscriptions', 'true');
INSERT OR IGNORE INTO settings (key, value) VALUES ('enable_recurring_templates', 'true');
INSERT OR IGNORE INTO settings (key, value) VALUES ('enable_reminders', 'true');
INSERT OR IGNORE INTO settings (key, value) VALUES ('enable_deposits', 'false');


-- ============================================================
-- OBLIGATIONS: Akun virtual Utang & Piutang
-- ============================================================
CREATE TABLE IF NOT EXISTS obligations (
    id              TEXT PRIMARY KEY,
    direction       TEXT NOT NULL CHECK (direction IN ('debt', 'receivable')),
    source_type     TEXT NOT NULL CHECK (source_type IN ('personal', 'split_bill', 'paylater', 'subscription')),
    source_id       TEXT,
    counterparty    TEXT NOT NULL,
    title           TEXT NOT NULL,
    description     TEXT,
    note            TEXT,
    total_amount    INTEGER NOT NULL CHECK (total_amount > 0),
    paid_amount     INTEGER NOT NULL DEFAULT 0,
    date            TEXT NOT NULL,
    due_date        TEXT,
    status          TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'partial', 'paid')),
    wallet_id       TEXT,
    origin_tx_id    TEXT,
    category_id     TEXT,  -- kategori pengeluaran saat utang dibayar
    created_at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_obligations_direction ON obligations(direction);
CREATE INDEX IF NOT EXISTS idx_obligations_status ON obligations(status);
CREATE INDEX IF NOT EXISTS idx_obligations_due_date ON obligations(due_date);

-- ============================================================
-- OBLIGATION_PAYMENTS: Riwayat pembayaran utang & piutang
-- ============================================================
CREATE TABLE IF NOT EXISTS obligation_payments (
    id              TEXT PRIMARY KEY,
    obligation_id   TEXT NOT NULL,
    amount          INTEGER NOT NULL CHECK (amount > 0),
    fee             INTEGER NOT NULL DEFAULT 0,
    wallet_id       TEXT,
    transaction_id  TEXT,
    date            TEXT NOT NULL,
    note            TEXT,
    created_at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (obligation_id) REFERENCES obligations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_obligation_payments_ob ON obligation_payments(obligation_id);

-- ============================================================
-- PAYLATER_ACCOUNTS: Penyedia PayLater
-- ============================================================
CREATE TABLE IF NOT EXISTS paylater_accounts (
    id              TEXT PRIMARY KEY,
    provider        TEXT NOT NULL,
    account_name    TEXT NOT NULL,
    credit_limit    INTEGER,
    billing_day     INTEGER DEFAULT 1,
    due_day         INTEGER DEFAULT 15,
    wallet_id       TEXT,
    note            TEXT,
    created_at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- ============================================================
-- PAYLATER_PURCHASES: Transaksi pembelian PayLater
-- ============================================================
CREATE TABLE IF NOT EXISTS paylater_purchases (
    id              TEXT PRIMARY KEY,
    account_id      TEXT NOT NULL,
    title           TEXT NOT NULL,
    principal_amount INTEGER NOT NULL CHECK (principal_amount > 0),
    interest_amount INTEGER NOT NULL DEFAULT 0,
    total_amount    INTEGER NOT NULL CHECK (total_amount > 0),
    tenor           INTEGER NOT NULL CHECK (tenor >= 1),
    date            TEXT NOT NULL,
    expense_tx_id   TEXT,
    note            TEXT,
    created_at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (account_id) REFERENCES paylater_accounts(id) ON DELETE CASCADE
);

-- ============================================================
-- PAYLATER_INSTALLMENTS: Jadwal cicilan PayLater
-- ============================================================
CREATE TABLE IF NOT EXISTS paylater_installments (
    id              TEXT PRIMARY KEY,
    purchase_id     TEXT NOT NULL,
    account_id      TEXT NOT NULL,
    installment_no  INTEGER NOT NULL,
    principal_part  INTEGER NOT NULL,
    interest_part   INTEGER NOT NULL DEFAULT 0,
    total_due       INTEGER NOT NULL,
    paid_amount     INTEGER NOT NULL DEFAULT 0,
    due_date        TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'partial', 'paid')),
    obligation_id   TEXT,
    FOREIGN KEY (purchase_id) REFERENCES paylater_purchases(id) ON DELETE CASCADE,
    FOREIGN KEY (account_id) REFERENCES paylater_accounts(id) ON DELETE CASCADE
);

-- ============================================================
-- SPLIT_BILLS & PARTICIPANTS: Patungan
-- ============================================================
CREATE TABLE IF NOT EXISTS split_bills (
    id              TEXT PRIMARY KEY,
    title           TEXT NOT NULL,
    category        TEXT,
    total_amount    INTEGER NOT NULL CHECK (total_amount > 0),
    base_amount     INTEGER,
    charges         TEXT,
    date            TEXT NOT NULL,
    split_method    TEXT NOT NULL CHECK (split_method IN ('equal', 'custom', 'percentage')),
    wallet_id       TEXT,
    payer_is_self   INTEGER NOT NULL DEFAULT 1,
    payer_name      TEXT,
    expense_tx_id   TEXT,
    note            TEXT,
    created_at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS split_bill_participants (
    id              TEXT PRIMARY KEY,
    split_bill_id   TEXT NOT NULL,
    name            TEXT NOT NULL,
    is_self         INTEGER NOT NULL DEFAULT 0,
    share_amount    INTEGER NOT NULL DEFAULT 0,
    paid_amount     INTEGER NOT NULL DEFAULT 0,
    obligation_id   TEXT,
    FOREIGN KEY (split_bill_id) REFERENCES split_bills(id) ON DELETE CASCADE
);

-- ============================================================
-- SUBSCRIPTIONS & RECURRING TEMPLATES
-- ============================================================
CREATE TABLE IF NOT EXISTS subscriptions (
    id              TEXT PRIMARY KEY,
    kind            TEXT NOT NULL DEFAULT 'subscription' CHECK (kind IN ('subscription', 'recurring_template')),
    name            TEXT NOT NULL,
    plan_name       TEXT,
    logo_path       TEXT,
    price           INTEGER NOT NULL CHECK (price > 0),
    billing_cycle   TEXT NOT NULL DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly', 'yearly', 'weekly')),
    billing_day     INTEGER NOT NULL DEFAULT 1,  -- tanggal tarik dana (bulanan/tahunan, 1-31)
    billing_month   INTEGER,  -- bulan tarik dana (tahunan, 1-12)
    charge_weekday  INTEGER,  -- hari tarik dana (mingguan, 1=Senin .. 7=Minggu)
    start_date      TEXT NOT NULL,
    end_date        TEXT,
    wallet_id       TEXT,
    split_method    TEXT NOT NULL DEFAULT 'equal' CHECK (split_method IN ('equal', 'custom')),
    is_active       INTEGER NOT NULL DEFAULT 1,
    note            TEXT,
    created_at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS subscription_members (
    id              TEXT PRIMARY KEY,
    subscription_id TEXT NOT NULL,
    name            TEXT NOT NULL,
    is_self         INTEGER NOT NULL DEFAULT 0,
    custom_amount   INTEGER,
    joined_at       TEXT NOT NULL,
    left_at         TEXT,
    is_active       INTEGER NOT NULL DEFAULT 1,
    FOREIGN KEY (subscription_id) REFERENCES subscriptions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS subscription_periods (
    id              TEXT PRIMARY KEY,
    subscription_id TEXT NOT NULL,
    period          TEXT NOT NULL,
    total_amount    INTEGER NOT NULL CHECK (total_amount > 0),
    due_date        TEXT NOT NULL,
    payer_is_self   INTEGER NOT NULL DEFAULT 1,
    payer_name      TEXT,
    expense_tx_id   TEXT,
    created_at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (subscription_id) REFERENCES subscriptions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS subscription_period_members (
    id              TEXT PRIMARY KEY,
    period_id       TEXT NOT NULL,
    member_id       TEXT NOT NULL,
    member_name     TEXT NOT NULL,
    is_self         INTEGER NOT NULL DEFAULT 0,
    amount_due      INTEGER NOT NULL DEFAULT 0,
    paid_amount     INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'partial', 'paid')),
    obligation_id   TEXT,
    FOREIGN KEY (period_id) REFERENCES subscription_periods(id) ON DELETE CASCADE
);

-- ============================================================
-- DEPOSIT_TAX_RULES: Konfigurasi aturan pajak bunga deposito
-- ============================================================
CREATE TABLE IF NOT EXISTS deposit_tax_rules (
    id                  TEXT PRIMARY KEY,
    code                TEXT NOT NULL UNIQUE,
    name                TEXT NOT NULL,
    product_type        TEXT NOT NULL,
    rate_percent        REAL NOT NULL DEFAULT 0,
    tiers               TEXT,  -- JSON [{min_days, max_days, rate_percent}] (opsional, berdasarkan tenor hari)
    exemption_threshold INTEGER NOT NULL DEFAULT 0,  -- 0 = tidak ada pengecualian ambang
    exemption_scope     TEXT NOT NULL DEFAULT 'aggregate',  -- aggregate = gabungan deposito + tabungan
    law_reference       TEXT,
    notes               TEXT,
    effective_from      TEXT,
    effective_to        TEXT,
    is_active           INTEGER NOT NULL DEFAULT 1,
    created_at          TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- ============================================================
-- DEPOSITS: Kantong deposito terintegrasi dengan dompet
-- ============================================================
CREATE TABLE IF NOT EXISTS deposits (
    id                      TEXT PRIMARY KEY,
    name                    TEXT NOT NULL,
    bank_name               TEXT NOT NULL,
    bank_id                 TEXT,
    product_type            TEXT NOT NULL DEFAULT 'conventional_rp',
    principal               INTEGER NOT NULL CHECK (principal > 0),
    annual_rate             REAL NOT NULL,
    start_date              TEXT NOT NULL,
    tenor_months            INTEGER,
    maturity_date           TEXT NOT NULL,
    day_basis               INTEGER NOT NULL DEFAULT 365,
    renewal_method          TEXT NOT NULL DEFAULT 'auto_redeem',
    next_rate_percent       REAL,
    source_wallet_id        TEXT NOT NULL,
    destination_wallet_id   TEXT NOT NULL,
    tax_mode                TEXT NOT NULL DEFAULT 'auto',
    manual_tax_rate         REAL,
    gross_interest          INTEGER NOT NULL DEFAULT 0,
    tax_amount              INTEGER NOT NULL DEFAULT 0,
    net_interest            INTEGER NOT NULL DEFAULT 0,
    total_payout            INTEGER NOT NULL DEFAULT 0,
    tax_rule_code           TEXT,
    tax_rule_name           TEXT,
    tax_rule_law            TEXT,
    tax_rate_applied        REAL NOT NULL DEFAULT 0,
    tax_exempt              INTEGER NOT NULL DEFAULT 0,
    tax_basis_note          TEXT,
    tax_aggregate_amount    INTEGER,
    actual_gross_interest   INTEGER,
    actual_tax_amount       INTEGER,
    actual_net_interest     INTEGER,
    actual_received_date    TEXT,
    actual_note             TEXT,
    status                  TEXT NOT NULL DEFAULT 'active',
    redeemed_at             TEXT,
    redeemed_gross_interest INTEGER,
    redeemed_tax_amount     INTEGER,
    redeemed_net_interest   INTEGER,
    total_payout_realized   INTEGER,
    rolled_over_to          TEXT,
    parent_deposit_id       TEXT,
    placement_tx_id         TEXT,
    note                    TEXT,
    created_at              TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at              TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (source_wallet_id) REFERENCES wallets(id) ON DELETE RESTRICT,
    FOREIGN KEY (destination_wallet_id) REFERENCES wallets(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_deposits_status ON deposits(status);
CREATE INDEX IF NOT EXISTS idx_deposits_maturity ON deposits(maturity_date);

-- ============================================================
-- DEPOSIT_EVENTS: Riwayat aktivitas setiap deposito
-- ============================================================
CREATE TABLE IF NOT EXISTS deposit_events (
    id          TEXT PRIMARY KEY,
    deposit_id  TEXT NOT NULL,
    event_type  TEXT NOT NULL,
    description TEXT NOT NULL,
    details     TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (deposit_id) REFERENCES deposits(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_deposit_events_deposit ON deposit_events(deposit_id);
