import db, { initializeDatabase } from './connection.js';
import { generateId, currentPeriod } from '../utils/helpers.js';

// Initialize schema first
initializeDatabase();

console.log('🌱 Clearing existing data and seeding comprehensive data (March to November 2026 + Stocks)...\n');

const seed = db.transaction(() => {
  // Clear all data
  db.exec(`
    DELETE FROM transactions;
    DELETE FROM budgets;
    DELETE FROM savings_deposits;
    DELETE FROM savings_targets;
    DELETE FROM stock_trades;
    DELETE FROM stock_holdings;
    DELETE FROM wallets;
    DELETE FROM categories;
    DELETE FROM settings;
  `);

  // ──────────────────────────────────────────
  // 1. WALLETS
  // ──────────────────────────────────────────
  const walletGopay = generateId();
  const walletOvo = generateId();
  const walletBca = generateId();
  const walletRdn = generateId();

  const wallets = [
    [walletGopay, 'GoPay', 'account_balance_wallet', null, 'liquid', 0],
    [walletOvo, 'OVO', 'account_balance_wallet', null, 'liquid', 0],
    [walletBca, 'BCA', 'account_balance', null, 'savings', 0],
    [walletRdn, 'RDN BCA Sekuritas', 'show_chart', null, 'investment', 0],
  ];

  const insertWallet = db.prepare(`
    INSERT INTO wallets (id, name, icon, logo_path, cluster, balance) VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const w of wallets) insertWallet.run(...w);
  console.log(`  ✅ ${wallets.length} wallets created`);

  // ──────────────────────────────────────────
  // 2. CATEGORIES
  // ──────────────────────────────────────────
  const catMakanan = generateId();
  const catBelanja = generateId();
  const catUtilitas = generateId();
  const catTransport = generateId();
  const catHiburan = generateId();
  const catGaji = generateId();
  const catBonus = generateId();
  const catFreelance = generateId();
  const catInvestasi = generateId();

  const categories = [
    [catMakanan, 'Makanan & Minuman', 'expense', 'restaurant', 1, 2500000],
    [catBelanja, 'Belanja Bulanan', 'expense', 'shopping_cart', 2, 1500000],
    [catUtilitas, 'Utilitas & Tagihan', 'expense', 'home', 3, 1000000],
    [catTransport, 'Transportasi', 'expense', 'directions_car', 4, 600000],
    [catHiburan, 'Hiburan & Gaya Hidup', 'expense', 'movie', 5, 800000],
    [catGaji, 'Gaji Pokok', 'income', 'work', 1, null],
    [catBonus, 'Bonus & THR', 'income', 'payments', 2, null],
    [catFreelance, 'Freelance & Side Gig', 'income', 'computer', 3, null],
    [catInvestasi, 'Dividen & Investasi', 'income', 'trending_up', 4, null],
  ];

  const insertCat = db.prepare(`
    INSERT INTO categories (id, name, type, icon, sort_order, budget) VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const c of categories) insertCat.run(...c);
  console.log(`  ✅ ${categories.length} categories created`);

  // ──────────────────────────────────────────
  // 3. TRANSACTIONS BUILDER (Maret - November 2026)
  // ──────────────────────────────────────────
  const transactions: any[] = [];

  const addIncome = (date: string, amount: number, cat: string, wallet: string, note: string) => {
    transactions.push([generateId(), date, 'income', amount, cat, wallet, null, note]);
  };
  const addExpense = (date: string, amount: number, cat: string, wallet: string, note: string) => {
    transactions.push([generateId(), date, 'expense', amount, cat, wallet, null, note]);
  };
  const addTransfer = (date: string, amount: number, fromWallet: string, toWallet: string, note: string) => {
    transactions.push([generateId(), date, 'transfer', amount, null, fromWallet, toWallet, note]);
  };

  // ── March 2026 ──
  addIncome('2026-03-01', 8500000, catGaji, walletBca, 'Gaji Maret');
  addTransfer('2026-03-02', 1200000, walletBca, walletGopay, 'Topup GoPay bulanan');
  addTransfer('2026-03-02', 600000, walletBca, walletOvo, 'Topup OVO bulanan');
  addTransfer('2026-03-03', 5000000, walletBca, walletRdn, 'Modal Awal Investasi Saham');
  addExpense('2026-03-05', 850000, catBelanja, walletBca, 'Belanja bulanan Supermarket');
  addExpense('2026-03-08', 120000, catMakanan, walletGopay, 'Makan siang resto');
  addExpense('2026-03-12', 450000, catUtilitas, walletBca, 'Listrik PLN & PDAM');
  addExpense('2026-03-15', 85000, catTransport, walletOvo, 'GrabCar meeting');
  addExpense('2026-03-20', 350000, catHiburan, walletBca, 'Tiket bioskop & dinner');
  addIncome('2026-03-25', 1500000, catFreelance, walletBca, 'Project Web Design landing page');
  addExpense('2026-03-28', 210000, catMakanan, walletGopay, 'Makan malam keluarga');

  // ── April 2026 ──
  addIncome('2026-04-01', 8500000, catGaji, walletBca, 'Gaji April');
  addIncome('2026-04-05', 4000000, catBonus, walletBca, 'Bonus Hari Raya / THR');
  addTransfer('2026-04-02', 1500000, walletBca, walletGopay, 'Topup GoPay');
  addTransfer('2026-04-02', 800000, walletBca, walletOvo, 'Topup OVO');
  addTransfer('2026-04-06', 5000000, walletBca, walletRdn, 'Topup Portfolio Saham');
  addExpense('2026-04-06', 1200000, catBelanja, walletBca, 'Belanja parcel & kebutuhan Lebaran');
  addExpense('2026-04-09', 240000, catMakanan, walletGopay, 'Buka bersama teman kuliah');
  addExpense('2026-04-12', 420000, catUtilitas, walletBca, 'Listrik & Wifi Indihome');
  addExpense('2026-04-17', 150000, catTransport, walletOvo, 'Bensin & tol mudik');
  addExpense('2026-04-22', 480000, catHiburan, walletBca, 'Liburan Idul Fitri');
  addExpense('2026-04-27', 180000, catMakanan, walletGopay, 'Kulineran akhir pekan');

  // ── May 2026 ──
  addIncome('2026-05-01', 8500000, catGaji, walletBca, 'Gaji Mei');
  addTransfer('2026-05-02', 1200000, walletBca, walletGopay, 'Topup GoPay');
  addTransfer('2026-05-02', 600000, walletBca, walletOvo, 'Topup OVO');
  addTransfer('2026-05-03', 10000000, walletBca, walletRdn, 'Topup RDN BCA');
  addExpense('2026-05-04', 900000, catBelanja, walletBca, 'Belanja bulanan');
  addExpense('2026-05-07', 135000, catMakanan, walletGopay, 'Makan siang kantor');
  addExpense('2026-05-11', 450000, catUtilitas, walletBca, 'Listrik & Air');
  addExpense('2026-05-14', 95000, catTransport, walletOvo, 'Ojol seminggu');
  addExpense('2026-05-19', 280000, catHiburan, walletBca, 'Nonton XXI IMAX');
  addIncome('2026-05-23', 2000000, catFreelance, walletBca, 'Maintenance sistem klien');
  addExpense('2026-05-28', 190000, catMakanan, walletGopay, 'Dinner weekend');

  // ── June 2026 ──
  addIncome('2026-06-01', 9000000, catGaji, walletBca, 'Gaji Juni (Kenaikan gaji)');
  addTransfer('2026-06-02', 1300000, walletBca, walletGopay, 'Topup GoPay');
  addTransfer('2026-06-02', 700000, walletBca, walletOvo, 'Topup OVO');
  addTransfer('2026-06-03', 10000000, walletBca, walletRdn, 'Alokasi RDN Saham Bluechip');
  addExpense('2026-06-05', 980000, catBelanja, walletBca, 'Belanja bulanan Hypermart');
  addExpense('2026-06-08', 160000, catMakanan, walletGopay, 'Makan siang & kopi');
  addExpense('2026-06-12', 460000, catUtilitas, walletBca, 'Tagihan Listrik & Internet');
  addExpense('2026-06-16', 110000, catTransport, walletOvo, 'Transportasi harian');
  addExpense('2026-06-21', 400000, catHiburan, walletBca, 'Konser musik lokal');
  addIncome('2026-06-25', 1800000, catFreelance, walletBca, 'Desain UI Mobile App');
  addExpense('2026-06-28', 250000, catMakanan, walletGopay, 'Makan bareng rekan kerja');

  // ── July 2026 ──
  addIncome('2026-07-01', 9000000, catGaji, walletBca, 'Gaji Juli');
  addIncome('2026-07-10', 450000, catInvestasi, walletBca, 'Dividen Saham BBCA');
  addTransfer('2026-07-02', 1400000, walletBca, walletGopay, 'Topup GoPay');
  addTransfer('2026-07-02', 700000, walletBca, walletOvo, 'Topup OVO');
  addTransfer('2026-07-05', 10000000, walletBca, walletRdn, 'Topup RDN BCA');
  addExpense('2026-07-04', 1100000, catBelanja, walletBca, 'Belanja bulanan & perlengkapan rumah');
  addExpense('2026-07-08', 175000, catMakanan, walletGopay, 'Makan siang & minuman');
  addExpense('2026-07-13', 470000, catUtilitas, walletBca, 'Listrik, PDAM & Paket Data');
  addExpense('2026-07-17', 125000, catTransport, walletOvo, 'Topup e-money tol');
  addExpense('2026-07-23', 550000, catHiburan, walletBca, 'Staycation akhir pekan');
  addIncome('2026-07-26', 2200000, catFreelance, walletBca, 'Bug fixing & API integration');
  addExpense('2026-07-29', 280000, catMakanan, walletGopay, 'Dinner Sushi');

  // ── August 2026 ──
  addIncome('2026-08-01', 9000000, catGaji, walletBca, 'Gaji Agustus');
  addTransfer('2026-08-02', 1200000, walletBca, walletGopay, 'Topup GoPay');
  addTransfer('2026-08-02', 650000, walletBca, walletOvo, 'Topup OVO');
  addTransfer('2026-08-03', 10000000, walletBca, walletRdn, 'Investasi Rutin Bulanan RDN');
  addExpense('2026-08-05', 890000, catBelanja, walletBca, 'Belanja bahan dapur bulanan');
  addExpense('2026-08-09', 145000, catMakanan, walletGopay, 'Makan siang');
  addExpense('2026-08-14', 450000, catUtilitas, walletBca, 'Listrik PLN pascabayar');
  addExpense('2026-08-17', 200000, catHiburan, walletBca, 'Acara 17 Agustusan lingkungan');
  addExpense('2026-08-20', 95000, catTransport, walletOvo, 'GrabBike');
  addIncome('2026-08-25', 1500000, catFreelance, walletBca, 'Konsultasi arsitektur database');
  addExpense('2026-08-28', 210000, catMakanan, walletGopay, 'Kopi & camilan cafe');

  // ── September 2026 ──
  addIncome('2026-09-01', 9000000, catGaji, walletBca, 'Gaji September');
  addIncome('2026-09-15', 3000000, catBonus, walletBca, 'Performance Bonus Q3');
  addTransfer('2026-09-02', 1300000, walletBca, walletGopay, 'Topup GoPay');
  addTransfer('2026-09-02', 700000, walletBca, walletOvo, 'Topup OVO');
  addTransfer('2026-09-04', 10000000, walletBca, walletRdn, 'Topup Dana Portofolio RDN');
  addExpense('2026-09-06', 1050000, catBelanja, walletBca, 'Belanja bulanan Superindo');
  addExpense('2026-09-10', 160000, catMakanan, walletGopay, 'Makan siang bareng tim');
  addExpense('2026-09-13', 480000, catUtilitas, walletBca, 'Listrik & Wifi Indihome');
  addExpense('2026-09-18', 120000, catTransport, walletOvo, 'Ojol & parkir');
  addExpense('2026-09-22', 320000, catHiburan, walletBca, 'Boardgame cafe & hangout');
  addExpense('2026-09-27', 240000, catMakanan, walletGopay, 'Makan malam pizza');

  // ── October 2026 ──
  addIncome('2026-10-01', 9000000, catGaji, walletBca, 'Gaji Oktober');
  addIncome('2026-10-18', 2500000, catFreelance, walletBca, 'Pembuatan Full-stack Web MVP');
  addTransfer('2026-10-02', 1400000, walletBca, walletGopay, 'Topup GoPay');
  addTransfer('2026-10-02', 750000, walletBca, walletOvo, 'Topup OVO');
  addExpense('2026-10-05', 920000, catBelanja, walletBca, 'Belanja bulanan');
  addExpense('2026-10-09', 180000, catMakanan, walletGopay, 'Makan siang & kopi harian');
  addExpense('2026-10-14', 490000, catUtilitas, walletBca, 'Tagihan Listrik & PDAM');
  addExpense('2026-10-19', 115000, catTransport, walletOvo, 'Transport perjalanan dinas');
  addExpense('2026-10-24', 450000, catHiburan, walletBca, 'Nonton bioskop & kulineran');
  addExpense('2026-10-29', 260000, catMakanan, walletGopay, 'Makan malam keluarga');

  // ── November 2026 (Bulan Ini: tanggal 1 - 3 November 2026) ──
  addIncome('2026-11-01', 9500000, catGaji, walletBca, 'Gaji November 2026');
  addIncome('2026-11-02', 1200000, catFreelance, walletBca, 'DP Project Otomasi Script');
  addTransfer('2026-11-01', 1500000, walletBca, walletGopay, 'Topup GoPay Awal Bulan');
  addTransfer('2026-11-01', 800000, walletBca, walletOvo, 'Topup OVO Awal Bulan');
  addTransfer('2026-11-02', 3000000, walletBca, walletRdn, 'Topup Kas RDN BCA');

  // Pengeluaran bulan ini agar bar chart "Riwayat Transaksi" & "Pengeluaran Terbesar" langsung terisi penuh & menarik
  addExpense('2026-11-01', 950000, catBelanja, walletBca, 'Belanja Bulanan Supermarket Awal Bulan');
  addExpense('2026-11-01', 480000, catUtilitas, walletBca, 'Tagihan Listrik PLN & Internet Wifi');
  addExpense('2026-11-02', 185000, catMakanan, walletGopay, 'Makan Siang Resto & Kopi');
  addExpense('2026-11-02', 85000, catTransport, walletOvo, 'GrabCar perjalanan kantor');
  addExpense('2026-11-03', 140000, catMakanan, walletGopay, 'Makan Siang Bento & Es Teh');
  addExpense('2026-11-03', 45000, catTransport, walletOvo, 'GrabBike');
  addExpense('2026-11-03', 250000, catHiburan, walletBca, 'Tiket Bioskop Premiere & Popcorn');

  // ──────────────────────────────────────────
  // 4. DATA INVESTASI SAHAM (HOLDINGS & TRADES)
  // ──────────────────────────────────────────
  console.log('  📈 Seeding stock holdings and trades...');

  // Saham 1: BBCA (Bank Central Asia) - Untung
  const holdingBbca = generateId();
  db.prepare(`
    INSERT INTO stock_holdings (id, code, name, buy_price, lots, current_price, bought_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(holdingBbca, 'BBCA', 'Bank Central Asia Tbk.', 9800, 15, 10450, '2026-03-05 09:30:00');

  // Trade Buy BBCA: 15 lot * 100 * 9800 = Rp 14.700.000
  const tradeBbca = generateId();
  db.prepare(`
    INSERT INTO stock_trades (id, holding_id, trade_type, code, price, lots, total_amount, wallet_id, traded_at)
    VALUES (?, ?, 'buy', ?, ?, ?, ?, ?, ?)
  `).run(tradeBbca, holdingBbca, 'BBCA', 9800, 15, 14700000, walletRdn, '2026-03-05 09:30:00');
  transactions.push([generateId(), '2026-03-05', 'expense', 14700000, null, walletRdn, null, 'Beli saham BBCA 15 lot']);

  // Saham 2: BBRI (Bank Rakyat Indonesia) - Untung
  const holdingBbri = generateId();
  db.prepare(`
    INSERT INTO stock_holdings (id, code, name, buy_price, lots, current_price, bought_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(holdingBbri, 'BBRI', 'Bank Rakyat Indonesia Tbk.', 4750, 25, 5200, '2026-04-08 10:15:00');

  // Trade Buy BBRI: 25 lot * 100 * 4750 = Rp 11.875.000
  const tradeBbri = generateId();
  db.prepare(`
    INSERT INTO stock_trades (id, holding_id, trade_type, code, price, lots, total_amount, wallet_id, traded_at)
    VALUES (?, ?, 'buy', ?, ?, ?, ?, ?, ?)
  `).run(tradeBbri, holdingBbri, 'BBRI', 4750, 25, 11875000, walletRdn, '2026-04-08 10:15:00');
  transactions.push([generateId(), '2026-04-08', 'expense', 11875000, null, walletRdn, null, 'Beli saham BBRI 25 lot']);

  // Saham 3: TLKM (Telkom Indonesia) - Fluktuasi sedikit minus
  const holdingTlkm = generateId();
  db.prepare(`
    INSERT INTO stock_holdings (id, code, name, buy_price, lots, current_price, bought_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(holdingTlkm, 'TLKM', 'Telkom Indonesia Tbk.', 3200, 30, 3050, '2026-06-05 11:00:00');

  // Trade Buy TLKM: 30 lot * 100 * 3200 = Rp 9.600.000
  const tradeTlkm = generateId();
  db.prepare(`
    INSERT INTO stock_trades (id, holding_id, trade_type, code, price, lots, total_amount, wallet_id, traded_at)
    VALUES (?, ?, 'buy', ?, ?, ?, ?, ?, ?)
  `).run(tradeTlkm, holdingTlkm, 'TLKM', 3200, 30, 9600000, walletRdn, '2026-06-05 11:00:00');
  transactions.push([generateId(), '2026-06-05', 'expense', 9600000, null, walletRdn, null, 'Beli saham TLKM 30 lot']);

  // Saham 4: ICBP (Indofood CBP Sukses Makmur) - Untung
  const holdingIcbp = generateId();
  db.prepare(`
    INSERT INTO stock_holdings (id, code, name, buy_price, lots, current_price, bought_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(holdingIcbp, 'ICBP', 'Indofood CBP Sukses Makmur Tbk.', 11200, 8, 11950, '2026-07-08 13:45:00');

  // Trade Buy ICBP: 8 lot * 100 * 11200 = Rp 8.960.000
  const tradeIcbp = generateId();
  db.prepare(`
    INSERT INTO stock_trades (id, holding_id, trade_type, code, price, lots, total_amount, wallet_id, traded_at)
    VALUES (?, ?, 'buy', ?, ?, ?, ?, ?, ?)
  `).run(tradeIcbp, holdingIcbp, 'ICBP', 11200, 8, 8960000, walletRdn, '2026-07-08 13:45:00');
  transactions.push([generateId(), '2026-07-08', 'expense', 8960000, null, walletRdn, null, 'Beli saham ICBP 8 lot']);

  // Saham 5: Saham yang sudah pernah dijual (Closed Trade with Realized Profit): ASII
  // Beli ASII di Mei (20 lot @ 4800 = 9.600.000), Jual di September (20 lot @ 5350 = 10.700.000) -> Realized P&L +Rp 1.100.000
  const tradeBuyAsii = generateId();
  db.prepare(`
    INSERT INTO stock_trades (id, holding_id, trade_type, code, price, lots, total_amount, wallet_id, traded_at)
    VALUES (?, NULL, 'buy', 'ASII', 4800, 20, 9600000, ?, '2026-05-08 10:00:00')
  `).run(tradeBuyAsii, walletRdn);
  transactions.push([generateId(), '2026-05-08', 'expense', 9600000, null, walletRdn, null, 'Beli saham ASII 20 lot']);

  const tradeSellAsii = generateId();
  db.prepare(`
    INSERT INTO stock_trades (id, holding_id, trade_type, code, price, lots, total_amount, realized_pnl, wallet_id, traded_at)
    VALUES (?, NULL, 'sell', 'ASII', 5350, 20, 10700000, 1100000, ?, '2026-09-18 14:20:00')
  `).run(tradeSellAsii, walletRdn);
  transactions.push([generateId(), '2026-09-18', 'income', 10700000, null, walletRdn, null, 'Jual saham ASII 20 lot (Profit +Rp 1.100.000)']);

  // Insert all transactions
  const insertTx = db.prepare(`
    INSERT INTO transactions (id, date, type, amount, category_id, wallet_id, to_wallet_id, note)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const t of transactions) insertTx.run(...t);
  console.log(`  ✅ ${transactions.length} total transactions created (March – November 2026)`);

  // Recalculate wallet balances based on transactions
  for (const w of wallets) {
    const wId = w[0] as string;
    const inc = db.prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE wallet_id = ? AND type = 'income'`).get(wId) as any;
    const exp = db.prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE wallet_id = ? AND type = 'expense'`).get(wId) as any;
    const tOut = db.prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE wallet_id = ? AND type = 'transfer'`).get(wId) as any;
    const tIn = db.prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE to_wallet_id = ? AND type = 'transfer'`).get(wId) as any;

    const balance = inc.total - exp.total - tOut.total + tIn.total;
    db.prepare(`UPDATE wallets SET balance = ? WHERE id = ?`).run(balance, wId);
  }
  console.log(`  ✅ Wallet balances recalculated`);

  // ──────────────────────────────────────────
  // 5. BUDGETS (Anggaran untuk Periode Aktif)
  // ──────────────────────────────────────────
  const period = currentPeriod();

  const budgets = [
    [generateId(), 'Tagihan Listrik & Internet Wifi', 'Utilitas & Tagihan', 'wajib', 500000, 1, JSON.stringify(['Listrik PLN', 'Indihome 50Mbps']), period],
    [generateId(), 'Belanja Mingguan Dapur & Sembako', 'Belanja Bulanan', 'wajib', 1500000, 1, JSON.stringify(['Beras', 'Minyak Goreng', 'Daging & Sayur']), period],
    [generateId(), 'Makan Harian & Kopi Siang', 'Makanan & Minuman', 'wajib', 2000000, 0, null, period],
    [generateId(), 'Bensin & Transportasi Ojol', 'Transportasi', 'wajib', 500000, 0, null, period],
    [generateId(), 'Netflix Premium & Spotify Family', 'Hiburan & Gaya Hidup', 'langganan', 240000, 1, null, period],
    [generateId(), 'Sepatu Running Nike & Smartband', 'Belanja Bulanan', 'wishlist', 1800000, 0, null, period],
  ];

  const insertBudget = db.prepare(`
    INSERT INTO budgets (id, name, category, type, estimate, is_done, details, period)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const b of budgets) insertBudget.run(...b);
  console.log(`  ✅ ${budgets.length} budgets created for active period (${period})`);

  // ──────────────────────────────────────────
  // 6. SAVINGS (Tabungan & Riwayat Setoran)
  // ──────────────────────────────────────────
  const savingsTargetId = generateId();
  db.prepare(`
    INSERT INTO savings_targets (id, name, icon, monthly_amount, is_active)
    VALUES (?, ?, ?, ?, ?)
  `).run(savingsTargetId, 'Dana Darurat & Cadangan', 'shield', 1000000, 1);

  const savingsTargetHoliday = generateId();
  db.prepare(`
    INSERT INTO savings_targets (id, name, icon, monthly_amount, is_active)
    VALUES (?, ?, ?, ?, ?)
  `).run(savingsTargetHoliday, 'Liburan Akhir Tahun Jepang', 'flight_takeoff', 1500000, 1);

  // Setoran tabungan rutin tiap bulan
  const depositPeriods = [
    '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'
  ];

  const insertDeposit = db.prepare(`
    INSERT INTO savings_deposits (id, target_id, wallet_id, period, amount, type)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  for (const p of depositPeriods) {
    insertDeposit.run(generateId(), savingsTargetId, walletBca, p, 1000000, 'routine');
  }
  // Tambah topup ekstra di bulan THR (April) dan Bonus (September)
  insertDeposit.run(generateId(), savingsTargetId, walletBca, '2026-04', 1500000, 'topup');
  insertDeposit.run(generateId(), savingsTargetId, walletBca, '2026-09', 1000000, 'topup');

  // Liburan Akhir tahun (Mulai Agustus - November)
  insertDeposit.run(generateId(), savingsTargetHoliday, walletBca, '2026-08', 1500000, 'routine');
  insertDeposit.run(generateId(), savingsTargetHoliday, walletBca, '2026-09', 1500000, 'routine');
  insertDeposit.run(generateId(), savingsTargetHoliday, walletBca, '2026-10', 1500000, 'routine');
  insertDeposit.run(generateId(), savingsTargetHoliday, walletBca, '2026-11', 1500000, 'routine');

  console.log(`  ✅ 2 savings targets and deposits created from March to November 2026`);

  // ──────────────────────────────────────────
  // 7. SETTINGS
  // ──────────────────────────────────────────
  const insertSetting = db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?)`);
  insertSetting.run('expense_limit', '6000000');
  insertSetting.run('savings_target', '2500000');
  console.log('  ✅ Settings configured');
});

try {
  seed();
  console.log('\n🎉 Comprehensive database seed completed successfully!');
} catch (err) {
  console.error('❌ Failed to seed database:', err);
}
