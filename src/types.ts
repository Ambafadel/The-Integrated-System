export type RoleId = 'admin' | 'manager' | 'storekeeper' | 'accountant' | 'procurement' | 'viewer';

export interface User {
  id: string;
  name: string;
  email: string;
  phone: string;
  password: string;
  pin: string;
  role: RoleId;
  active: boolean;
  warehouseId?: string; // مخزن مخصص للمستخدم (فارغ = كل المخازن)
  lastLogin?: string;
}

export interface Party {
  id: string;
  kind: 'supplier' | 'customer' | 'both';
  name: string;
  phone: string;
  address: string;
  notes: string;
  accountId: string;
  active: boolean;
}

export interface Lists {
  items: string[];
  sizes: string[];
  packagings: string[];
  sources: string[];
  uoms: string[];
}

export interface Settings {
  establishmentName: string;
  description: string;
  logoDataUrl: string;
  phone: string;
  email: string;
  address: string;
  autoLockMinutes: number;
  autoPostOnPricing: boolean;
  baseCurrency: string;
  mainWarehouseId: string;
  defaultShelfLifeDays: number;
  itemShelfLife: Record<string, number>;
}

export interface Branch {
  id: string;
  name: string;
  code: string;
  address: string;
  phone: string;
  active: boolean;
  isMain: boolean;
}

export interface Warehouse {
  id: string;
  name: string;
  code: string;
  branchId: string;
  location: string;
  active: boolean;
}

export interface Transfer {
  id: string;
  voucherNo: string;
  date: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  stockType: string; // المغلف | الطازج
  item: string;
  size: string;
  packaging: string;
  qty: number;
  status: 'completed' | 'pending';
  notes: string;
  vehicle: string;
  createdBy: string;
  executedBy?: string;
  overrideQty?: boolean;
}

export interface StockCountLine {
  item: string;
  size: string;
  packaging: string;
  systemPacked: number;
  systemRaw: number;
  countedPacked: number;
  countedFresh: number;
  notes: string;
}

export interface StockCount {
  id: string;
  code: string;
  date: string;
  warehouseId: string;
  status: 'draft' | 'approved';
  lines: StockCountLine[];
  notes: string;
  createdBy: string;
  countedBy?: string;
  approvedBy?: string;
  journalId?: string;
}

export interface StockAdjustment {
  id: string;
  date: string;
  warehouseId: string;
  countId: string;
  item: string;
  size: string;
  packaging: string;
  qtyPackedDelta: number;
  qtyFreshDelta: number;
  createdBy: string;
}

export interface MinStock {
  id: string;
  warehouseId: string;
  item: string;
  size: string;
  packaging: string;
  minPacked: number;
  minRaw: number;
}

export interface PeriodLock {
  id: string;
  yearMonth: string; // yyyy-mm
  lockedAt: string;
  lockedBy: string;
  note: string;
}

export interface BankStatementLine {
  date: string;
  description: string;
  amount: number; // + إيداع / - خصم
}

export interface BankRecLine {
  journalId: string;
  matched: boolean;
  snapshot?: { date: string; ref: string; description: string; amount: number };
}

export interface BankRec {
  id: string;
  code: string;
  bankAccountId: string;
  asOfDate: string;
  statementEndingBalance: number;
  openingClearedBalance: number;
  lines: BankRecLine[];
  statementLines: BankStatementLine[];
  adjustmentJournalId?: string;
  status: 'draft' | 'reconciled';
  notes: string;
  createdBy: string;
}

export interface CurrencyRate {
  code: string;
  name: string;
  symbol: string;
  rateToBase: number; // 1 وحدة من العملة = كم ريال يمني
  date: string; // yyyy-mm-dd
}

export interface Receipt {
  id: string;
  voucherNo: string;
  warehouseId: string;
  date: string;
  supplierId: string;
  item: string;
  size: string;
  packaging: string;
  qty: number;
  unitPrice: number;
  currency: string;
  notes: string;
  createdBy: string;
  overrideQty: boolean;
  postedJournalId?: string;
}

export interface PackagingVoucher {
  id: string;
  voucherNo: string;
  warehouseId: string;
  date: string;
  receiptIds: string[]; // حتى 5 سندات استلام
  item: string;
  size: string;
  packaging: string;
  qty: number;
  notes: string;
  createdBy: string;
  overrideQty: boolean;
}

export interface Issuance {
  id: string;
  voucherNo: string;
  warehouseId: string;
  date: string;
  partyId: string;
  destination: string;
  source: string; // الطازج | المغلف
  item: string;
  size: string;
  packaging: string;
  qty: number;
  unitPrice: number;
  currency: string;
  containerNo: string;
  notes: string;
  createdBy: string;
  overrideQty: boolean;
  postedJournalId?: string;
}

export type AccountType = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';

export interface Account {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  parentId?: string;
  partyId?: string;
  notes?: string;
}

export interface JournalLine {
  accountId: string;
  debit: number;
  credit: number;
  notes?: string;
}

export interface Attachment { name: string; dataUrl: string }

export interface Journal {
  id: string;
  date: string;
  ref: string;
  description: string;
  type: 'purchase' | 'sales' | 'receipt' | 'payment' | 'expense' | 'manual' | 'opening';
  currency: string;
  lines: JournalLine[];
  attachments: Attachment[];
  linkedType?: 'receipt' | 'issuance' | 'expense';
  linkedId?: string;
  createdBy: string;
}

export interface Expense {
  id: string;
  date: string;
  category: string;
  description: string;
  amount: number;
  currency: string;
  payFrom: string; // accountId
  allocateItem: string;
  notes: string;
  journalId?: string;
  createdBy: string;
}

export interface AuditEntry {
  id: string;
  ts: string;
  userId: string;
  userName: string;
  action: string;
  entity: string;
  entityId: string;
  details: string;
  device: string;
}

export interface DB {
  version: number;
  users: User[];
  settings: Settings;
  lists: Lists;
  parties: Party[];
  receipts: Receipt[];
  packagings: PackagingVoucher[];
  issuances: Issuance[];
  accounts: Account[];
  journals: Journal[];
  expenses: Expense[];
  rates: CurrencyRate[];
  audit: AuditEntry[];
  branches: Branch[];
  warehouses: Warehouse[];
  transfers: Transfer[];
  stockCounts: StockCount[];
  stockAdjustments: StockAdjustment[];
  minStocks: MinStock[];
  periodLocks: PeriodLock[];
  bankRecs: BankRec[];
  counters: { receipt: number; packaging: number; issuance: number; journal: number; transfer: number; count: number; bankrec: number };
}

export type ScreenId =
  | 'dashboard' | 'receipts' | 'packaging' | 'issuance' | 'summary' | 'transfers' | 'inventory'
  | 'journals' | 'chart' | 'expenses' | 'reports' | 'currencies' | 'periods' | 'bankrec' | 'import' | 'settings';

export interface RouteParam {
  highlightId?: string;
  search?: string;
  settingsTab?: string;
  reportTab?: string;
}
