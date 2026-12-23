import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { app, cleanDatabase, db } from './setup.js';

async function setupWallets() {
  const wA = await request(app).post('/api/wallets').send({ name: 'Bank A', cluster: 'liquid' });
  const wB = await request(app).post('/api/wallets').send({ name: 'Bank B', cluster: 'liquid' });
  const a = wA.body.data.id as string;
  const b = wB.body.data.id as string;
  await request(app).post('/api/transactions').send({ date: '2026-12-01', type: 'income', amount: 1000000, wallet_id: a, note: 'Saldo awal' });
  return { a, b };
}

const balance = async (id: string) => (await request(app).get(`/api/wallets/${id}`)).body.data.balance;

describe('Integrated finance smoke', () => {
  beforeEach(() => {
    db.exec('DELETE FROM obligation_payments; DELETE FROM obligations; DELETE FROM split_bill_participants; DELETE FROM split_bills; DELETE FROM subscription_period_members; DELETE FROM subscription_periods; DELETE FROM subscription_members; DELETE FROM subscriptions; DELETE FROM paylater_installments; DELETE FROM paylater_purchases; DELETE FROM paylater_accounts;');
    cleanDatabase();
  });

  it('obligations CRUD + reversal + receivable payment excluded from income analytics', async () => {
    const { a, b } = await setupWallets();

    const rec = await request(app).post('/api/obligations').send({
      direction: 'receivable', counterparty: 'Budi', title: 'Pinjam', total_amount: 200000, wallet_id: a, date: '2026-12-01',
    });
    expect(rec.status).toBe(201);
    expect(await balance(a)).toBe(800000);
    const obId = rec.body.data.id;

    const upd = await request(app).put(`/api/obligations/${obId}`).send({ total_amount: 150000, counterparty: 'Budi S' });
    expect(upd.status).toBe(200);

    const pay = await request(app).post(`/api/obligations/${obId}/pay`).send({ amount: 150000, wallet_id: b, date: '2026-12-02' });
    expect(pay.status).toBe(200);
    expect(await balance(b)).toBe(150000);

    const overview = await request(app).get('/api/analytics/overview?period=2026-12');
    // Hanya saldo awal 1.000.000; penerimaan piutang 150.000 tidak dihitung sebagai pemasukan baru
    expect(overview.body.data.monthlyIncome).toBe(1000000);

    const del = await request(app).delete(`/api/obligations/${obId}`);
    expect(del.status).toBe(200);
    expect(await balance(a)).toBe(1000000);
    expect(await balance(b)).toBe(0);
  });

  it('batch pay groups by counterparty and deleting one keeps shared tx consistent', async () => {
    const { a } = await setupWallets();
    const mk = async (cp: string, title: string, amt: number) =>
      (await request(app).post('/api/obligations').send({ direction: 'debt', counterparty: cp, title, total_amount: amt, date: '2026-12-01' })).body.data.id;
    const d1 = await mk('Andi', 'Makan', 50000);
    const d2 = await mk('Andi', 'Belanja', 25000);
    const d3 = await mk('Budi', 'Tiket', 75000);

    const batch = await request(app).post('/api/obligations/batch-pay').send({
      items: [{ obligation_id: d1, amount: 50000 }, { obligation_id: d2, amount: 25000 }, { obligation_id: d3, amount: 75000 }],
      wallet_id: a,
    });
    expect(batch.status).toBe(200);
    expect(await balance(a)).toBe(850000);

    const sharedTx = db.prepare("SELECT COUNT(*) as c FROM transactions WHERE flow_kind = 'debt_payment'").get() as any;
    expect(sharedTx.c).toBe(2);

    await request(app).delete(`/api/obligations/${d1}`);
    expect(await balance(a)).toBe(900000); // 25k Andi + 75k Budi remain deducted
    await request(app).delete(`/api/obligations/${d2}`);
    expect(await balance(a)).toBe(925000);
    await request(app).delete(`/api/obligations/${d3}`);
    expect(await balance(a)).toBe(1000000);
  });

  it('split bill: only self portion is expense, others receivable', async () => {
    const { a } = await setupWallets();
    const res = await request(app).post('/api/split-bills').send({
      title: 'Makan', total_amount: 300000, date: '2026-12-01', split_method: 'equal', wallet_id: a,
      participants: [
        { name: 'Saya', is_self: true, share_amount: 0, is_payer: true },
        { name: 'Andi', is_self: false, share_amount: 0 },
      ],
    });
    expect(res.status).toBe(201);
    // Seluruh tagihan dibayar dari dompet; porsi Andi dicatat sebagai piutang internal.
    expect(await balance(a)).toBe(700000);
    const txList = await request(app).get('/api/transactions');
    expect(txList.body.data.transactions.length).toBe(2); // saldo awal + porsi pribadi saja
    const overviewSplit = await request(app).get('/api/analytics/overview?period=2026-12');
    expect(overviewSplit.body.data.monthlyExpenses).toBe(150000);
    const obs = await request(app).get('/api/obligations?direction=receivable');
    expect(obs.body.data.length).toBe(1);
    expect(obs.body.data[0].total_amount).toBe(150000);

    const billId = res.body.data.id;
    const peopleAfterSplit = await request(app).get('/api/people');
    expect(peopleAfterSplit.body.data.some((p: any) => p.name === 'Andi')).toBe(true);

    const del = await request(app).delete(`/api/split-bills/${billId}`);
    expect(del.status).toBe(200);
    expect(await balance(a)).toBe(1000000);
    const left = await request(app).get('/api/obligations');
    expect(left.body.data.length).toBe(0);
  });

  it('split bill: pajak dan biaya lain ikut dibagi ke total tagihan', async () => {
    const { a } = await setupWallets();
    const res = await request(app).post('/api/split-bills').send({
      title: 'Makan Resto', total_amount: 300000,
      charges: [{ name: 'Pajak 10%', amount: 30000 }, { name: 'Service 5%', amount: 15000 }],
      date: '2026-12-01', split_method: 'equal', wallet_id: a,
      participants: [
        { name: 'Saya', is_self: true, share_amount: 0, is_payer: true },
        { name: 'Rina', is_self: false, share_amount: 0 },
      ],
    });
    expect(res.status).toBe(201);
    expect(await balance(a)).toBe(1000000 - 345000); // seluruh tagihan dibayar dari dompet

    const billId = res.body.data.id;
    const list = await request(app).get('/api/split-bills');
    const bill = list.body.data.find((b: any) => b.id === billId);
    expect(bill.base_amount).toBe(300000);
    expect(bill.total_amount).toBe(345000);
    expect(bill.charges).toEqual([
      { name: 'Pajak 10%', amount: 30000 },
      { name: 'Service 5%', amount: 15000 },
    ]);
    const obs = await request(app).get('/api/obligations?direction=receivable');
    expect(obs.body.data.find((o: any) => o.source_id === billId).total_amount).toBe(172500);

    const upd = await request(app).put(`/api/split-bills/${billId}`).send({
      total_amount: 400000, charges: [{ name: 'Pajak 10%', amount: 40000 }],
    });
    expect(upd.status).toBe(200);
    expect(await balance(a)).toBe(1000000 - 440000); // total 440.000 dibayar dari dompet

    const del = await request(app).delete(`/api/split-bills/${billId}`);
    expect(del.status).toBe(200);
    expect(await balance(a)).toBe(1000000);
  });

  it('subscription period uses self share, member payment not counted as income, delete reverses', async () => {
    const { a, b } = await setupWallets();
    const sub = await request(app).post('/api/subscriptions').send({
      kind: 'subscription', name: 'Spotify Family', price: 86900, billing_day: 5, wallet_id: a,
      members: [
        { name: 'Saya', is_self: true }, { name: 'Andi' }, { name: 'Budi' }, { name: 'Citra' }, { name: 'Dewi' },
      ],
    });
    expect(sub.status).toBe(201);
    const subId = sub.body.data.id;

    const gen = await request(app).post(`/api/subscriptions/${subId}/generate-period`).send({ period: '2026-12', wallet_id: a });
    expect(gen.status).toBe(201);
    expect(await balance(a)).toBe(1000000 - 17380);

    const periods = await request(app).get(`/api/subscriptions/${subId}/periods`);
    const p = periods.body.data[0];
    expect(p.members.length).toBe(5);
    expect(p.total_amount).toBe(86900);
    const andi = p.members.find((m: any) => m.member_name === 'Andi');
    expect(andi.obligation_id).toBeTruthy();
    const peopleAfterSub = await request(app).get('/api/people');
    expect(peopleAfterSub.body.data.some((p: any) => p.name === 'Andi')).toBe(true);
    expect(peopleAfterSub.body.data.some((p: any) => p.name === 'Budi')).toBe(true);
    expect(peopleAfterSub.body.data.some((p: any) => p.name === 'Saya')).toBe(false);

    await request(app).post(`/api/obligations/${andi.obligation_id}/pay`).send({ amount: 17380, wallet_id: b, date: '2026-12-05' });
    expect(await balance(b)).toBe(17380);
    const overview = await request(app).get('/api/analytics/overview?period=2026-12');
    expect(overview.body.data.monthlyIncome).toBe(1000000);

    const delPeriod = await request(app).delete(`/api/subscriptions/${subId}/periods/${p.id}`);
    expect(delPeriod.status).toBe(200);
    expect(await balance(a)).toBe(1000000);
    expect(await balance(b)).toBe(0);

    const delSub = await request(app).delete(`/api/subscriptions/${subId}`);
    expect(delSub.status).toBe(200);
  });

  it('paylater purchase is not a transaction; paying an installment deducts wallet once', async () => {
    const { a } = await setupWallets();
    const acc = await request(app).post('/api/paylater/accounts').send({ provider: 'SPayLater', account_name: 'Utama', due_day: 15, wallet_id: a });
    expect(acc.status).toBe(201);
    const purchase = await request(app).post('/api/paylater/purchases').send({
      account_id: acc.body.data.id, title: 'Elektronik', principal_amount: 300000, interest_amount: 30000, tenor: 3, date: '2026-12-01', wallet_id: a,
    });
    expect(purchase.status).toBe(201);
    expect(await balance(a)).toBe(1000000); // purchase does not move wallet cash

    // Pembelian belum dibayar tidak boleh muncul di daftar transaksi
    const txAfterPurchase = await request(app).get('/api/transactions');
    expect(txAfterPurchase.body.data.transactions.length).toBe(1); // hanya saldo awal
    expect(txAfterPurchase.body.data.transactions[0].note).toBe('Saldo awal');

    let overview = await request(app).get('/api/analytics/overview?period=2026-12');
    expect(overview.body.data.monthlyExpenses).toBe(0);

    const insts = await request(app).get('/api/paylater/installments');
    expect(insts.body.data.length).toBe(3);
    const first = insts.body.data[0];
    expect(first.total_due).toBe(110000);
    expect(first.obligation_id).toBeTruthy();

    await request(app).post(`/api/obligations/${first.obligation_id}/pay`).send({ amount: 110000, wallet_id: a, date: '2026-12-15' });
    expect(await balance(a)).toBe(890000);
    overview = await request(app).get('/api/analytics/overview?period=2026-12');
    expect(overview.body.data.monthlyExpenses).toBe(110000);

    // Pembayaran cicilan tercatat satu transaksi dengan kategori yang bisa diedit
    const txAfterPay = (await request(app).get('/api/transactions')).body.data.transactions;
    expect(txAfterPay.length).toBe(2);
    const paymentTx = txAfterPay.find((t: any) => t.flow_kind === 'liability_settlement');
    expect(paymentTx).toBeTruthy();
    expect(paymentTx.category_name).toBe('Cicilan & PayLater');
    expect(paymentTx.amount).toBe(110000);

    // Transaksi otomatis tidak boleh diubah/dihapus langsung dari daftar transaksi
    const delTx = await request(app).delete(`/api/transactions/${paymentTx.id}`);
    expect(delTx.status).toBe(400);
    const updTx = await request(app).put(`/api/transactions/${paymentTx.id}`).send({ amount: 1 });
    expect(updTx.status).toBe(400);

    const del = await request(app).delete(`/api/paylater/purchases/${purchase.body.data.id}`);
    expect(del.status).toBe(200);
    expect(await balance(a)).toBe(1000000);
    overview = await request(app).get('/api/analytics/overview?period=2026-12');
    expect(overview.body.data.monthlyExpenses).toBe(0);
  });

  it('subscription schedule: tanggal/hari tarik dana dipakai untuk jatuh tempo periode', async () => {
    const { a } = await setupWallets();

    // Bulanan, tarik dana tgl 25
    const monthly = await request(app).post('/api/subscriptions').send({
      name: 'Netflix', price: 100000, billing_cycle: 'monthly', billing_day: 25, wallet_id: a,
      members: [{ name: 'Saya', is_self: true }],
    });
    expect(monthly.status).toBe(201);
    await request(app).post(`/api/subscriptions/${monthly.body.data.id}/generate-period`).send({ period: '2026-12' });
    let periods = await request(app).get(`/api/subscriptions/${monthly.body.data.id}/periods`);
    expect(periods.body.data[0].due_date).toBe('2026-12-25');

    // Mingguan, tarik dana hari Rabu (3) → Rabu pertama Desember 2026 = 2026-12-02
    const weekly = await request(app).post('/api/subscriptions').send({
      name: 'Gym', price: 50000, billing_cycle: 'weekly', charge_weekday: 3, wallet_id: a,
      members: [{ name: 'Saya', is_self: true }],
    });
    expect(weekly.status).toBe(201);
    const subList = await request(app).get('/api/subscriptions');
    expect(subList.body.data.find((s: any) => s.id === weekly.body.data.id).charge_weekday).toBe(3);
    await request(app).post(`/api/subscriptions/${weekly.body.data.id}/generate-period`).send({ period: '2026-12' });
    periods = await request(app).get(`/api/subscriptions/${weekly.body.data.id}/periods`);
    expect(periods.body.data[0].due_date).toBe('2026-12-02');

    // Edit jadwal + override tanggal periode
    const upd = await request(app).put(`/api/subscriptions/${weekly.body.data.id}`).send({ charge_weekday: 5 });
    expect(upd.status).toBe(200);
    expect(upd.body.data.charge_weekday).toBe(5);
    await request(app).post(`/api/subscriptions/${weekly.body.data.id}/generate-period`).send({ period: '2027-01', due_date: '2027-01-08' });
    periods = await request(app).get(`/api/subscriptions/${weekly.body.data.id}/periods`);
    const jan = periods.body.data.find((p: any) => p.period === '2027-01');
    expect(jan.due_date).toBe('2027-01-08');

    // Tahunan, bulan 8 tgl 17
    const yearly = await request(app).post('/api/subscriptions').send({
      name: 'Domain', price: 200000, billing_cycle: 'yearly', billing_day: 17, billing_month: 8, wallet_id: a,
      members: [{ name: 'Saya', is_self: true }],
    });
    expect(yearly.status).toBe(201);
    const subList2 = await request(app).get('/api/subscriptions');
    const yearlyRow = subList2.body.data.find((s: any) => s.id === yearly.body.data.id);
    expect(yearlyRow.billing_month).toBe(8);
    expect(yearlyRow.billing_day).toBe(17);
  });

  it('budget extra fields + settings feature flags', async () => {
    const created = await request(app).post('/api/budgets').send({
      name: 'Listrik', type: 'wajib', estimate: 200000, period: '2026-12', due_date: '2026-12-10', category: 'Utilitas', note: 'PLN',
    });
    expect(created.status).toBe(201);
    expect(created.body.data.due_date).toBe('2026-12-10');
    const upd = await request(app).put(`/api/budgets/${created.body.data.id}`).send({ name: 'Listrik Rumah', due_date: '2026-12-12', note: 'baru' });
    expect(upd.status).toBe(200);
    expect(upd.body.data.name).toBe('Listrik Rumah');
    expect(upd.body.data.due_date).toBe('2026-12-12');

    await request(app).put('/api/settings/enable_debts').send({ value: 'false' });
    const settings = await request(app).get('/api/settings');
    expect(settings.body.data.enable_debts).toBe('false');
    expect(settings.body.data.enable_paylater).toBe('true');
    await request(app).put('/api/settings/enable_debts').send({ value: 'true' });
  });
});
