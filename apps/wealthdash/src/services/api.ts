import type {
  ApiResponse,
  Bank,
  WalletsResponse,
  Wallet,
  CategoriesResponse,
  Category,
  Transaction,
  TransactionsResponse,
  TransactionFilters,
  OverviewData,
  CashflowPoint,
  TopExpenseItem,
  AssetAllocationResponse,
  SavingsRatePoint,
  BudgetsResponse,
  Budget,
  SavingsTarget,
  SavingsProgress,
  SavingsHistoryRow,
  HoldingsResponse,
  StockHolding,
  AppSettings,
  FinancialOverview,
} from '../types/index';

// ============================================================
// API Base Configuration
// ============================================================
const API_BASE = '/api';

async function request<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const url = `${API_BASE}${endpoint}`;
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });

  const json: ApiResponse<T> = await res.json();

  if (!res.ok || !json.success) {
    throw new Error(json.message || `API error: ${res.status}`);
  }

  return json.data;
}

// ============================================================
// Banks
// ============================================================
export const banksApi = {
  list: () => request<Bank[]>('/banks'),
  create: (data: Partial<Bank>) =>
    request<Bank>('/banks', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: Partial<Bank>) =>
    request<Bank>(`/banks/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<null>(`/banks/${id}`, { method: 'DELETE' }),
};

// ============================================================
// Wallets
// ============================================================
export const walletsApi = {
  list: () => request<WalletsResponse>('/wallets'),
  get: (id: string) => request<Wallet>(`/wallets/${id}`),
  create: (data: Partial<Wallet> & { bank_name?: string }) =>
    request<Wallet>('/wallets', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: Partial<Wallet>) =>
    request<Wallet>(`/wallets/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<null>(`/wallets/${id}`, { method: 'DELETE' }),
};

// ============================================================
// Categories
// ============================================================
export const categoriesApi = {
  list: () => request<CategoriesResponse>('/categories'),
  get: (id: string) => request<Category>(`/categories/${id}`),
  create: (data: Partial<Category>) =>
    request<Category>('/categories', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: Partial<Category>) =>
    request<Category>(`/categories/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<null>(`/categories/${id}`, { method: 'DELETE' }),
};

// ============================================================
// Transactions
// ============================================================
export const transactionsApi = {
  list: (filters?: TransactionFilters) => {
    const params = new URLSearchParams();
    if (filters) {
      Object.entries(filters).forEach(([k, v]) => {
        if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
      });
    }
    const qs = params.toString();
    return request<TransactionsResponse>(`/transactions${qs ? '?' + qs : ''}`);
  },
  recent: () => request<Transaction[]>('/transactions/recent'),
  create: (data: {
    date: string;
    type: string;
    amount: number;
    category_id?: string | null;
    wallet_id: string;
    to_wallet_id?: string | null;
    note?: string;
  }) => request<Transaction>('/transactions', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: Partial<Transaction>) =>
    request<Transaction>(`/transactions/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<null>(`/transactions/${id}`, { method: 'DELETE' }),
};

// ============================================================
// Analytics
// ============================================================
export const analyticsApi = {
  overview: (filters?: Partial<TransactionFilters>) => {
    const cleanFilters = filters ? Object.fromEntries(Object.entries(filters).filter(([_, v]) => v !== undefined)) : {};
    const qs = filters ? '?' + new URLSearchParams(cleanFilters as any) : '';
    return request<OverviewData>(`/analytics/overview${qs}`);
  },
  cashflow: (range?: string, months = 6, dateFrom?: string, dateTo?: string, filters?: Partial<TransactionFilters>) => {
    const params = new URLSearchParams();
    if (range) params.set('range', range);
    else params.set('months', String(months));
    if (dateFrom) params.set('date_from', dateFrom);
    if (dateTo) params.set('date_to', dateTo);
    if (filters) {
      if (filters.type) params.set('type', filters.type);
      if (filters.wallet_id) params.set('wallet_id', filters.wallet_id);
      if (filters.category_id) params.set('category_id', filters.category_id);
      if (filters.period) params.set('period', filters.period);
      if (range !== 'custom') {
        if (filters.date_from) params.set('date_from', filters.date_from);
        if (filters.date_to) params.set('date_to', filters.date_to);
      }
    }
    return request<CashflowPoint[]>(`/analytics/cashflow?${params.toString()}`);
  },
  categoryTrend: (months = 6, filters?: Partial<TransactionFilters>) => {
    const params = new URLSearchParams();
    params.set('months', String(months));
    if (filters) {
      if (filters.type) params.set('type', filters.type);
      if (filters.wallet_id) params.set('wallet_id', filters.wallet_id);
      if (filters.category_id) params.set('category_id', filters.category_id);
      if (filters.period) params.set('period', filters.period);
      if (filters.date_from) params.set('date_from', filters.date_from);
      if (filters.date_to) params.set('date_to', filters.date_to);
    }
    return request<{ months: string[]; categories: { name: string; total: number; icon: string | null; logo_path: string | null }[]; rows: any[] }>(`/analytics/category-trend?${params.toString()}`);
  },
  topExpenses: (filters?: Partial<TransactionFilters>) => {
    const cleanFilters = filters ? Object.fromEntries(Object.entries(filters).filter(([_, v]) => v !== undefined)) : {};
    const qs = filters ? '?' + new URLSearchParams(cleanFilters as any) : '';
    return request<TopExpenseItem[]>(`/analytics/top-expenses${qs}`);
  },
  assetAllocation: () => request<AssetAllocationResponse>('/analytics/asset-allocation'),
  savingsRate: (months = 6) => request<SavingsRatePoint[]>(`/analytics/savings-rate?months=${months}`),
  financialOverview: (months = 6) => request<FinancialOverview>(`/analytics/financial-overview?months=${months}`),
};

// ============================================================
// Budgets
// ============================================================
export const budgetsApi = {
  list: (period?: string) => {
    const qs = period ? `?period=${period}` : '';
    return request<BudgetsResponse>(`/budgets${qs}`);
  },
  create: (data: Partial<Budget>) =>
    request<Budget>('/budgets', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: Partial<Budget>) =>
    request<Budget>(`/budgets/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  toggle: (id: string, wallet_id?: string) =>
    request<Budget>(`/budgets/${id}/toggle`, {
      method: 'PATCH',
      body: wallet_id ? JSON.stringify({ wallet_id }) : undefined,
    }),
  delete: (id: string) =>
    request<null>(`/budgets/${id}`, { method: 'DELETE' }),
};

// ============================================================
// Savings
// ============================================================
export const savingsApi = {
  listTargets: () => request<SavingsTarget[]>('/savings/targets'),
  createTarget: (data: { name: string; icon?: string; monthly_amount: number }) =>
    request<SavingsTarget>('/savings/targets', { method: 'POST', body: JSON.stringify(data) }),
  updateTarget: (id: string, data: Partial<SavingsTarget>) =>
    request<SavingsTarget>(`/savings/targets/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  progress: (period?: string) => {
    const qs = period ? `?period=${period}` : '';
    return request<SavingsProgress>(`/savings/progress${qs}`);
  },
  deposit: (data: { target_id?: string; wallet_id: string; amount: number; type: 'routine' | 'topup'; period?: string }) =>
    request<any>('/savings/deposit', { method: 'POST', body: JSON.stringify(data) }),
  history: () => request<SavingsHistoryRow[]>('/savings/history'),
  listDeposits: () => request<any[]>('/savings/deposits'),
  updateDeposit: (id: string, data: { amount?: number; wallet_id?: string }) =>
    request<any>(`/savings/deposits/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteDeposit: (id: string) =>
    request<null>(`/savings/deposits/${id}`, { method: 'DELETE' }),
};

// ============================================================
// Investments
// ============================================================
export const investmentsApi = {
  holdings: () => request<HoldingsResponse>('/investments/holdings'),
  rdnBalance: () => request<{ balance: number; wallet: Wallet | null }>('/investments/rdn-balance'),
  buy: (data: { code: string; name?: string; price: number; lots: number }) =>
    request<StockHolding>('/investments/buy', { method: 'POST', body: JSON.stringify(data) }),
  sell: (data: { holding_id: string; sell_price: number }) =>
    request<any>('/investments/sell', { method: 'POST', body: JSON.stringify(data) }),
  updatePrice: (id: string, current_price: number) =>
    request<StockHolding>(`/investments/holdings/${id}/price`, {
      method: 'PATCH',
      body: JSON.stringify({ current_price }),
    }),
  rdnTopup: (data: { from_wallet_id: string; amount: number }) =>
    request<null>('/investments/rdn/topup', { method: 'POST', body: JSON.stringify(data) }),
  rdnWithdraw: (data: { to_wallet_id: string; amount: number }) =>
    request<null>('/investments/rdn/withdraw', { method: 'POST', body: JSON.stringify(data) }),
  updateAllPrices: () =>
    request<{ updated: number; failed: number; results: any[] }>('/investments/update-prices', { method: 'POST' }),
};

// ============================================================
// Settings
// ============================================================
export const settingsApi = {
  get: () => request<AppSettings>('/settings'),
  update: (key: string, value: string) =>
    request<{ key: string; value: string }>(`/settings/${key}`, {
      method: 'PUT',
      body: JSON.stringify({ value }),
    }),
  reset: () => request<null>('/settings/reset', { method: 'DELETE' }),
};

// ============================================================
// Export
// ============================================================
export const exportApi = {
  downloadCSV: async (type: 'transactions' | 'wallets' | 'budgets' | 'holdings' | 'all') => {
    const res = await fetch(`${API_BASE}/export/${type}`);
    if (!res.ok) throw new Error('Export failed');
    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = res.headers.get('content-disposition')?.split('filename=')[1]?.replace(/"/g, '') || `wealthdash_${type}.csv`;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);
  },
};


// ============================================================
// Obligations, PayLater, Split Bills & Subscriptions
// ============================================================
export const peopleApi = {
  list: () => request<{ id: string; name: string }[]>('/people'),
};

export const obligationsApi = {
  summary: () => request<any>('/obligations/summary'),
  list: (filters?: { direction?: string; source_type?: string; status?: string }) => {
    const params = new URLSearchParams();
    if (filters?.direction) params.set('direction', filters.direction);
    if (filters?.source_type) params.set('source_type', filters.source_type);
    if (filters?.status) params.set('status', filters.status);
    const qs = params.toString();
    return request<any[]>(`/obligations${qs ? '?' + qs : ''}`);
  },
  get: (id: string) => request<any>(`/obligations/${id}`),
  create: (data: any) => request<any>('/obligations', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: any) => request<any>(`/obligations/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  pay: (id: string, data: { amount: number; fee?: number; wallet_id?: string | null; date?: string; note?: string }) =>
    request<any>(`/obligations/${id}/pay`, { method: 'POST', body: JSON.stringify(data) }),
  batchPay: (data: { items: { obligation_id: string; amount: number }[]; wallet_id?: string | null; date?: string; note?: string }) =>
    request<any>('/obligations/batch-pay', { method: 'POST', body: JSON.stringify(data) }),
  payments: () => request<any[]>('/obligations/payments'),
  delete: (id: string) => request<null>(`/obligations/${id}`, { method: 'DELETE' }),
};

export const paylaterApi = {
  accounts: () => request<any[]>('/paylater/accounts'),
  createAccount: (data: any) => request<any>('/paylater/accounts', { method: 'POST', body: JSON.stringify(data) }),
  updateAccount: (id: string, data: any) => request<any>(`/paylater/accounts/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteAccount: (id: string) => request<null>(`/paylater/accounts/${id}`, { method: 'DELETE' }),
  installments: (filters?: { account_id?: string; status?: string }) => {
    const params = new URLSearchParams();
    if (filters?.account_id) params.set('account_id', filters.account_id);
    if (filters?.status) params.set('status', filters.status);
    const qs = params.toString();
    return request<any[]>(`/paylater/installments${qs ? '?' + qs : ''}`);
  },
  purchases: () => request<any[]>('/paylater/purchases'),
  createPurchase: (data: any) => request<any>('/paylater/purchases', { method: 'POST', body: JSON.stringify(data) }),
  updatePurchase: (id: string, data: any) => request<any>(`/paylater/purchases/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deletePurchase: (id: string) => request<null>(`/paylater/purchases/${id}`, { method: 'DELETE' }),
};

export const splitBillsApi = {
  list: () => request<any[]>('/split-bills'),
  create: (data: any) => request<any>('/split-bills', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: any) => request<any>(`/split-bills/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) => request<null>(`/split-bills/${id}`, { method: 'DELETE' }),
};

export const depositsApi = {
  list: () => request<any>('/deposits'),
  get: (id: string) => request<any>(`/deposits/${id}`),
  create: (data: any) => request<any>('/deposits', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: any) => request<any>(`/deposits/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) => request<null>(`/deposits/${id}`, { method: 'DELETE' }),
  realization: (id: string, data: any) => request<any>(`/deposits/${id}/realization`, { method: 'POST', body: JSON.stringify(data) }),
  redeem: (id: string, data: any) => request<any>(`/deposits/${id}/redeem`, { method: 'POST', body: JSON.stringify(data) }),
  taxRules: () => request<any[]>('/deposits/tax-rules'),
  updateTaxRule: (code: string, data: any) => request<any>(`/deposits/tax-rules/${code}`, { method: 'PUT', body: JSON.stringify(data) }),
};

export const subscriptionsApi = {
  list: () => request<any[]>('/subscriptions'),
  create: (data: any) => request<any>('/subscriptions', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: any) => request<any>(`/subscriptions/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) => request<null>(`/subscriptions/${id}`, { method: 'DELETE' }),
  addMember: (id: string, data: any) => request<any>(`/subscriptions/${id}/members`, { method: 'POST', body: JSON.stringify(data) }),
  updateMember: (id: string, memberId: string, data: any) => request<any>(`/subscriptions/${id}/members/${memberId}`, { method: 'PUT', body: JSON.stringify(data) }),
  removeMember: (id: string, memberId: string) => request<null>(`/subscriptions/${id}/members/${memberId}`, { method: 'DELETE' }),
  periods: (id: string) => request<any[]>(`/subscriptions/${id}/periods`),
  generatePeriod: (id: string, data: any) => request<any>(`/subscriptions/${id}/generate-period`, { method: 'POST', body: JSON.stringify(data) }),
  updatePeriod: (id: string, periodId: string, data: any) => request<any>(`/subscriptions/${id}/periods/${periodId}`, { method: 'PUT', body: JSON.stringify(data) }),
  deletePeriod: (id: string, periodId: string) => request<null>(`/subscriptions/${id}/periods/${periodId}`, { method: 'DELETE' }),
};
