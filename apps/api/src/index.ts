import express from 'express';
import cors from 'cors';
import { initializeDatabase } from './db/connection.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';

// Route imports
import banksRouter from './routes/banks.js';
import walletsRouter from './routes/wallets.js';
import categoriesRouter from './routes/categories.js';
import transactionsRouter from './routes/transactions.js';
import analyticsRouter from './routes/analytics.js';
import budgetsRouter from './routes/budgets.js';
import savingsRouter from './routes/savings.js';
import investmentsRouter from './routes/investments.js';
import settingsRouter from './routes/settings.js';
import exportRouter from './routes/export.js';
import obligationsRouter from './routes/obligations.js';
import paylaterRouter from './routes/paylater.js';
import splitBillsRouter from './routes/splitBills.js';
import subscriptionsRouter from './routes/subscriptions.js';
import peopleRouter from './routes/people.js';
import depositsRouter from './routes/deposits.js';
import { settleDueDeposits } from './services/depositSettlement.js';

const app = express();
const parsedPort = process.env.PORT !== undefined ? Number(process.env.PORT) : 3001;
const PORT = Number.isFinite(parsedPort) ? parsedPort : 3001;

// ──────────────────────────────────────────
// Middleware
// ──────────────────────────────────────────
app.use(cors({ origin: ['http://localhost:5173', 'http://localhost:5174', 'http://localhost:4173'] }));
app.use(express.json({ limit: '10mb' }));

// ──────────────────────────────────────────
// Initialize Database
// ──────────────────────────────────────────
initializeDatabase();
// Pencairan otomatis deposito jatuh tempo: saat startup, berkala tiap jam, dan saat data deposito dibuka.
settleDueDeposits();
if (!process.env.VITEST) {
  const depositTimer = setInterval(() => {
    try { settleDueDeposits(); } catch (err) { console.error('Deposit scheduler error:', err); }
  }, 60 * 60 * 1000);
  depositTimer.unref?.();
}

// ──────────────────────────────────────────
// API Routes
// ──────────────────────────────────────────
app.use('/api/banks', banksRouter);
app.use('/api/wallets', walletsRouter);
app.use('/api/categories', categoriesRouter);
app.use('/api/transactions', transactionsRouter);
app.use('/api/analytics', analyticsRouter);
app.use('/api/budgets', budgetsRouter);
app.use('/api/savings', savingsRouter);
app.use('/api/investments', investmentsRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/export', exportRouter);
app.use('/api/obligations', obligationsRouter);
app.use('/api/paylater', paylaterRouter);
app.use('/api/split-bills', splitBillsRouter);
app.use('/api/subscriptions', subscriptionsRouter);
app.use('/api/people', peopleRouter);
app.use('/api/deposits', depositsRouter);

// ──────────────────────────────────────────
// Health Check
// ──────────────────────────────────────────
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

// ──────────────────────────────────────────
// Error Handling
// ──────────────────────────────────────────
app.use(notFoundHandler);
app.use(errorHandler);

// ──────────────────────────────────────────
// Start Server
// ──────────────────────────────────────────
// Saat dijalankan lewat test runner, server diikat oleh setup test (port ephemeral).
if (!process.env.VITEST) {
  app.listen(PORT, () => {
    console.log('');
    console.log('  ╔════════════════════════════════════════╗');
    console.log('  ║   🏦 WealthDash API Server Running     ║');
    console.log(`  ║   📡 http://localhost:${PORT}             ║`);
    console.log('  ║   📊 Database: SQLite (WAL mode)       ║');
    console.log('  ╚════════════════════════════════════════╝');
    console.log('');
  });
}

export default app;
