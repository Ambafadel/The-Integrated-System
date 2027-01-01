import type { DB } from './types';
import { daysAgoISO, uid } from './lib';

export const WH_MAIN = 'wh_main_1';
export const WH_COLD = 'wh_main_2';
export const WH_ADEN = 'wh_aden_1';

export function seedDB(): DB {
  const d = daysAgoISO;

  const users: DB['users'] = [
    { id: 'u_admin', name: 'عمار بافضل', email: 'amar@integrated.system', phone: '967770000000', password: 'admin123', pin: '1234', role: 'admin', active: true },
    { id: 'u_store', name: 'خالد أمين المخزن', email: 'store@integrated.system', phone: '967771111111', password: 'store123', pin: '2222', role: 'storekeeper', active: true, warehouseId: WH_MAIN },
    { id: 'u_acct', name: 'سارة المحاسبة', email: 'acct@integrated.system', phone: '967772222222', password: 'acct123', pin: '3333', role: 'accountant', active: true },
    { id: 'u_proc', name: 'يوسف مسؤول المشتريات', email: 'proc@integrated.system', phone: '967773333333', password: 'proc123', pin: '4444', role: 'procurement', active: true },
    { id: 'u_manager', name: 'م. المدير التنفيذي', email: 'manager@integrated.system', phone: '967774444444', password: 'manager123', pin: '5555', role: 'manager', active: true },
  ];

  const accounts: DB['accounts'] = [
    { id: 'acc_assets', code: '1000', name: 'الأصول', type: 'asset' },
    { id: 'acc_cash', code: '1100', name: 'الصندوق الرئيسي', type: 'asset', parentId: 'acc_assets' },
    { id: 'acc_bank', code: '1110', name: 'البنك التجاري', type: 'asset', parentId: 'acc_assets' },
    { id: 'acc_customers', code: '1120', name: 'العملاء', type: 'asset', parentId: 'acc_assets' },
    { id: 'acc_inventory', code: '1130', name: 'مخزون المنتجات البحرية', type: 'asset', parentId: 'acc_assets' },
    { id: 'acc_liab', code: '2000', name: 'الخصوم', type: 'liability' },
    { id: 'acc_suppliers', code: '2100', name: 'الموردون', type: 'liability', parentId: 'acc_liab' },
    { id: 'acc_exp_payable', code: '2110', name: 'مصروفات مستحقة', type: 'liability', parentId: 'acc_liab' },
    { id: 'acc_equity', code: '3000', name: 'حقوق الملكية', type: 'equity' },
    { id: 'acc_capital', code: '3100', name: 'رأس المال', type: 'equity', parentId: 'acc_equity' },
    { id: 'acc_rev', code: '4000', name: 'الإيرادات', type: 'revenue' },
    { id: 'acc_sales_local', code: '4100', name: 'مبيعات السوق المحلي', type: 'revenue', parentId: 'acc_rev' },
    { id: 'acc_sales_export', code: '4200', name: 'مبيعات التصدير', type: 'revenue', parentId: 'acc_rev' },
    { id: 'acc_other_rev', code: '4300', name: 'إيرادات أخرى وفروقات جرد وبنوك', type: 'revenue', parentId: 'acc_rev' },
    { id: 'acc_exp', code: '5000', name: 'المصروفات التشغيلية', type: 'expense' },
    { id: 'acc_exp_ice', code: '5101', name: 'مصروفات الثلج', type: 'expense', parentId: 'acc_exp' },
    { id: 'acc_exp_pack', code: '5102', name: 'مصروفات التغليف والمواد', type: 'expense', parentId: 'acc_exp' },
    { id: 'acc_exp_carton', code: '5103', name: 'مصروفات الكراتين', type: 'expense', parentId: 'acc_exp' },
    { id: 'acc_exp_transport', code: '5104', name: 'النقل والشحن', type: 'expense', parentId: 'acc_exp' },
    { id: 'acc_exp_labor', code: '5105', name: 'العمالة والأجور', type: 'expense', parentId: 'acc_exp' },
    { id: 'acc_exp_power', code: '5106', name: 'الكهرباء والوقود', type: 'expense', parentId: 'acc_exp' },
    { id: 'acc_exp_other', code: '5107', name: 'مصروفات أخرى', type: 'expense', parentId: 'acc_exp' },
    { id: 'acc_inv_loss', code: '5300', name: 'خسائر وفروقات الجرد', type: 'expense', parentId: 'acc_exp' },
    { id: 'acc_cogs', code: '5200', name: 'تكلفة المبيعات', type: 'expense', parentId: 'acc_exp' },
  ];

  const mkParty = (id: string, kind: DB['parties'][0]['kind'], name: string, phone: string, address: string, accountId: string, code: string, atype: 'liability' | 'asset', parent: string, notes = ''): DB['parties'][0] => {
    accounts.push({ id: accountId, code, name: `حساب ${name}`, type: atype, parentId: parent, partyId: id, notes });
    return { id, kind, name, phone, address, notes, accountId, active: true };
  };

  const parties: DB['parties'] = [
    mkParty('s1', 'supplier', 'سالم بن عبود للمصايد', '967700101010', 'المكلا — حضرموت', 'acc_s1', '2101', 'liability', 'acc_suppliers'),
    mkParty('s2', 'supplier', 'مؤسسة الاصطياد الحديثة', '967700202020', 'الحديدة — ميناء الاصطياد', 'acc_s2', '2102', 'liability', 'acc_suppliers'),
    mkParty('s3', 'supplier', 'عمر باحميد للمنتجات البحرية', '967700303030', 'المكلا — حضرموت', 'acc_s3', '2103', 'liability', 'acc_suppliers'),
    mkParty('s4', 'supplier', 'شركة الشاطئ لتوريد الأسماك', '967700404040', 'عدن — المعلا', 'acc_s4', '2104', 'liability', 'acc_suppliers'),
    mkParty('c1', 'customer', 'شركة النور للتصدير والاستيراد', '967700505050', 'تصدير — حاويات', 'acc_c1', '1121', 'asset', 'acc_customers'),
    mkParty('c2', 'customer', 'سوق الجملة المركزي — عدن', '967700606060', 'عدن', 'acc_c2', '1122', 'asset', 'acc_customers'),
    mkParty('c3', 'customer', 'مطاعم الخليج الملكية', '967700707070', 'المحلات والمطاعم', 'acc_c3', '1123', 'asset', 'acc_customers'),
    mkParty('c4', 'customer', 'شركة المهرة للتجارة العامة', '967700808080', 'الغيضة — المهرة', 'acc_c4', '1124', 'asset', 'acc_customers'),
  ];

  const R = (days: number, supplierId: string, item: string, size: string, packaging: string, qty: number, unitPrice = 0, currency = 'YER'): DB['receipts'][0] => ({
    id: `r_${uid('').slice(0, 6)}${Math.floor(Math.random() * 1e4)}`,
    voucherNo: '', warehouseId: WH_MAIN, date: d(days), supplierId, item, size, packaging, qty, unitPrice, currency,
    notes: '', createdBy: 'u_store', overrideQty: false,
  });

  const receipts: DB['receipts'] = [
    R(48, 's2', 'تبانة FT', '4_6', 'كرتون 10kg', 2400, 1650),
    R(45, 's1', 'سيوف A+', '10_12', 'كرتون 12kg', 1800, 4200),
    R(44, 's2', 'ساردين WS', '200/300', 'كرتون 24Kg', 2600, 640),
    R(42, 's3', 'ساردين WS', '200/300', 'كرتون 24Kg', 5000, 650),
    R(38, 's4', 'باغة IM', '1_2', 'كرتون 10kg', 1600, 900),
    R(35, 's2', 'كمل CA', '500/700', 'كيس 10kg', 2000, 2100),
    R(30, 's1', 'أخطبوط OC', '1_up', 'كرتون 12kg', 1200, 12, 'SAR'),
    R(26, 's3', 'طبوب CM', '2_4', 'كرتون 10kg', 1500, 1800),
    R(22, 's2', 'ابوعيون A3', '6_8', 'كرتون 12kg', 900, 2600),
    R(20, 's4', 'باعكيم T.S', '300/500', 'جونية', 3000, 700),
    R(15, 's1', 'تبانة FT', '2_4', 'كرتون 10kg', 2000, 1750),
    R(12, 's3', 'سيوف A+', '4_6', 'كرتون 12kg', 1400, 0),
    R(9, 's2', 'ساردين WS', '500/700', 'كرتون 24Kg', 4200, 680),
    R(8, 's4', 'ابوعيون A3', '1_2', 'كرتون 10kg', 750, 2450),
    R(6, 's4', 'كمل CA', '1_2', 'كيس 12kg', 1100, 0),
    R(3, 's1', 'أخطبوط OC', '2_4', 'كرتون 12kg', 800, 3900),
    R(1, 's3', 'باغة IM', '1_2', 'كرتون 10kg', 1300, 950),
    R(0, 's2', 'طبوب CM', '4_6', 'كرتون 10kg', 1700, 0),
  ];
  receipts.forEach((r, i) => { r.voucherNo = `RST-${1001 + i}`; });
  // دفعات حديثة في فرع عدن (لم تُغلَّف بعد) لعرض تعدد الفروع
  receipts[14].warehouseId = WH_ADEN;
  receipts[16].warehouseId = WH_ADEN;
  receipts[17].warehouseId = WH_ADEN;
  const byItem = (item: string, size: string) => receipts.find((r) => r.item === item && r.size === size)!;

  const P = (days: number, links: DB['receipts'][0][], qty: number, notes = ''): DB['packagings'][0] => {
    const first = links[0];
    return {
      id: `pk_${uid('').slice(0, 6)}${Math.floor(Math.random() * 1e4)}`, voucherNo: '', warehouseId: WH_MAIN, date: d(days),
      receiptIds: links.map((r) => r.id), item: first.item, size: first.size, packaging: first.packaging,
      qty, notes, createdBy: 'u_store', overrideQty: false,
    };
  };

  const packagings: DB['packagings'] = [
    P(46, [byItem('تبانة FT', '4_6')], 2400, 'تغليف كامل لدفعة التبانة'),
    P(43, [byItem('سيوف A+', '10_12')], 1600),
    P(40, receipts.filter((r) => r.item === 'ساردين WS' && r.size === '200/300'), 6000, 'تسوية دفعتين مجمّعتين (يربط سندي استلام)'),
    P(36, [byItem('باغة IM', '1_2')], 1600),
    P(33, [byItem('كمل CA', '500/700')], 1500),
    P(28, [byItem('أخطبوط OC', '1_up')], 1200),
    P(24, [byItem('طبوب CM', '2_4')], 1600, 'لاحظ النظام زيادة 100 كغ عن المستلم'),
    P(20, [byItem('ابوعيون A3', '6_8')], 900),
    P(16, [byItem('باعكيم T.S', '300/500')], 2600),
    P(13, [byItem('تبانة FT', '2_4')], 1800),
    P(10, [byItem('سيوف A+', '4_6')], 1000),
    P(7, [byItem('ساردين WS', '500/700')], 3000),
    P(5, [byItem('كمل CA', '500/700')], 500, 'إكمال تغليف دفعة الكمل'),
    P(4, [byItem('سيوف A+', '10_12')], 200, 'إكمال تغليف السيوف'),
    P(2, [byItem('ابوعيون A3', '1_2')], 600),
    P(0, [byItem('أخطبوط OC', '2_4')], 300, 'تغليف جزئي لدفعة اليوم'),
  ];
  packagings.forEach((p, i) => { p.voucherNo = `PKG-${2001 + i}`; });

  const I = (days: number, partyId: string, destination: string, source: string, item: string, size: string, packaging: string, qty: number, unitPrice = 0, currency = 'YER', containerNo = ''): DB['issuances'][0] => ({
    id: `i_${uid('').slice(0, 6)}${Math.floor(Math.random() * 1e4)}`, voucherNo: '', warehouseId: WH_MAIN, date: '', partyId, destination, source,
    item, size, packaging, qty, unitPrice, currency, containerNo, notes: '', createdBy: 'u_store', overrideQty: false,
  });
  const issuances: DB['issuances'] = [
    I(44, 'c2', 'سوق محلي', 'المغلف', 'سيوف A+', '10_12', 'كرتون 12kg', 900, 4800),
    I(39, 'c1', 'تصدير — حاوية', 'المغلف', 'تبانة FT', '4_6', 'كرتون 10kg', 1800, 6.5, 'USD', 'MSKU-4821'),
    I(34, 'c2', 'سوق محلي', 'المغلف', 'ساردين WS', '200/300', 'كرتون 24Kg', 2400, 780),
    I(31, 'c3', 'مطاعم', 'الطازج', 'ساردين WS', '200/300', 'كرتون 24Kg', 300, 720),
    I(27, 'c1', 'تصدير — حاوية', 'المغلف', 'كمل CA', '500/700', 'كيس 10kg', 1200, 2600),
    I(21, 'c4', 'سوق محلي', 'المغلف', 'ابوعيون A3', '6_8', 'كرتون 12kg', 700, 3100),
    I(17, 'c1', 'تصدير — حاوية', 'المغلف', 'أخطبوط OC', '1_up', 'كرتون 12kg', 1000, 9, 'USD', 'TCLU-7740'),
    I(15, 'c2', 'سوق محلي', 'الطازج', 'ساردين WS', '200/300', 'كرتون 24Kg', 600, 720),
    I(9, 'c3', 'مطاعم', 'المغلف', 'باعكيم T.S', '300/500', 'جونية', 1800, 850),
    I(5, 'c1', 'تصدير — حاوية', 'المغلف', 'سيوف A+', '4_6', 'كرتون 12kg', 800, 4600, 'YER', 'BEAU-1190'),
    I(2, 'c2', 'سوق محلي', 'المغلف', 'تبانة FT', '2_4', 'كرتون 10kg', 1200, 2100),
    I(0, 'c4', 'سوق محلي', 'المغلف', 'ساردين WS', '500/700', 'كرتون 24Kg', 1500, 0),
  ];
  issuances.forEach((x, i) => { x.voucherNo = `ISS-${3001 + i}`; x.date = d([44, 39, 34, 31, 27, 21, 17, 15, 9, 5, 2, 0][i]); });

  /* القيود المحاسبية الافتتاحية والمرحّلة آلياً */
  const journals: DB['journals'] = [];
  const J = (days: number, ref: string, description: string, type: DB['journals'][0]['type'], lines: DB['journals'][0]['lines'], extra: Partial<DB['journals'][0]> = {}) => {
    const j: DB['journals'][0] = { id: `j_${uid('').slice(0, 6)}${Math.floor(Math.random() * 1e4)}`, date: d(days), ref, description, type, currency: 'YER', lines, attachments: [], createdBy: 'u_acct', ...extra };
    journals.push(j);
    return j;
  };

  J(60, 'JV-4001', 'إثبات رأس المال عند بدء النشاط', 'opening', [
    { accountId: 'acc_cash', debit: 5000000, credit: 0 },
    { accountId: 'acc_bank', debit: 12000000, credit: 0 },
    { accountId: 'acc_capital', debit: 0, credit: 17000000 },
  ]);

  const postPurchase = (r: DB['receipts'][0], days: number) => {
    const rate = r.currency === 'SAR' ? 425 : 1;
    const amount = Math.round(r.qty * r.unitPrice * rate);
    const sup = parties.find((p) => p.id === r.supplierId)!;
    const j = J(days, '', `فاتورة مشتريات آلية — سند استلام ${r.voucherNo} (${r.item} × ${r.qty} كغ)`, 'purchase', [
      { accountId: 'acc_inventory', debit: amount, credit: 0 },
      { accountId: sup.accountId, debit: 0, credit: amount },
    ], { currency: r.currency, linkedType: 'receipt', linkedId: r.id });
    r.postedJournalId = j.id;
    return j;
  };

  const postSale = (x: DB['issuances'][0], days: number, exportSale: boolean) => {
    const rate = x.currency === 'USD' ? 1600 : 1;
    const amount = Math.round(x.qty * x.unitPrice * rate);
    const cust = parties.find((p) => p.id === x.partyId)!;
    const j = J(days, '', `فاتورة ${exportSale ? 'تصدير' : 'مبيعات'} آلية — سند صرف ${x.voucherNo} (${x.item} × ${x.qty} كغ)${x.containerNo ? ' — حاوية ' + x.containerNo : ''}`, 'sales', [
      { accountId: cust.accountId, debit: amount, credit: 0 },
      { accountId: exportSale ? 'acc_sales_export' : 'acc_sales_local', debit: 0, credit: amount },
    ], { currency: x.currency, linkedType: 'issuance', linkedId: x.id });
    x.postedJournalId = j.id;
    return j;
  };

  postPurchase(receipts[0], 48);
  postPurchase(receipts[1], 45);
  postPurchase(receipts[3], 42);
  postPurchase(receipts[6], 30);
  postSale(issuances[0], 44, false);
  postSale(issuances[1], 39, true);
  postSale(issuances[2], 34, false);
  postSale(issuances[4], 27, true);
  postSale(issuances[6], 17, true);
  postSale(issuances[8], 9, false);
  postSale(issuances[10], 2, false);

  J(43, '', 'سداد جزء من مستحقات شركة النور للتصدير (قبض نقدي)', 'receipt', [
    { accountId: 'acc_cash', debit: 2500000, credit: 0 },
    { accountId: 'acc_c1', debit: 0, credit: 2500000 },
  ]);

  const expenses: DB['expenses'] = [];
  const expAccount: Record<string, string> = {
    'ثلج': 'acc_exp_ice', 'تغليف ومواد تعبئة': 'acc_exp_pack', 'كراتين': 'acc_exp_carton',
    'نقل وشحن': 'acc_exp_transport', 'عمالة وأجور': 'acc_exp_labor', 'كهرباء ووقود': 'acc_exp_power',
  };
  const addExpense = (days: number, category: string, description: string, amount: number, from: string, allocateItem = '') => {
    const j = J(days, '', `${description} — ${category}`, 'expense', [
      { accountId: expAccount[category] ?? 'acc_exp_other', debit: amount, credit: 0 },
      { accountId: from, debit: 0, credit: amount },
    ]);
    expenses.push({ id: `e_${uid('').slice(0, 6)}${Math.floor(Math.random() * 1e4)}`, date: d(days), category, description, amount, currency: 'YER', payFrom: from, allocateItem, notes: '', journalId: j.id, createdBy: 'u_acct' });
  };
  addExpense(40, 'ثلج', 'شراء ثلج لتبريد الدفعات', 180000, 'acc_cash', 'ساردين WS');
  addExpense(33, 'كراتين', 'شراء كراتين 10/12 كغ', 420000, 'acc_bank', 'تبانة FT');
  addExpense(28, 'عمالة وأجور', 'أجور عمال التغليف الأسبوعية', 650000, 'acc_cash');
  addExpense(22, 'نقل وشحن', 'نقل البضاعة إلى ميناء التصدير', 380000, 'acc_bank', 'أخطبوط OC');
  addExpense(15, 'كهرباء ووقود', 'وقود مولدات التبريد', 290000, 'acc_cash');
  addExpense(9, 'تغليف ومواد تعبئة', 'أكياس ومواد تغليف', 210000, 'acc_cash', 'كمل CA');
  addExpense(4, 'ثلج', 'ثلج لدفعات نهاية الأسبوع', 150000, 'acc_cash');
  addExpense(1, 'عمالة وأجور', 'أجور فرز وتغليف', 520000, 'acc_bank');

  journals.forEach((j, i) => { if (!j.ref) j.ref = `JV-${4002 + i}`; });

  const transfers: DB['transfers'] = [
    { id: `tr_${uid('').slice(0, 6)}a1`, voucherNo: 'TRF-5001', date: d(1), fromWarehouseId: WH_MAIN, toWarehouseId: WH_ADEN, stockType: 'المغلف', item: 'ساردين WS', size: '500/700', packaging: 'كرتون 24Kg', qty: 500, status: 'completed', notes: 'تحويل لتغطية طلب فرع عدن', vehicle: 'دينا — لوحة 12345', createdBy: 'u_store', executedBy: 'u_store' },
    { id: `tr_${uid('').slice(0, 6)}a2`, voucherNo: 'TRF-5002', date: d(0), fromWarehouseId: WH_MAIN, toWarehouseId: WH_COLD, stockType: 'المغلف', item: 'سيوف A+', size: '10_12', packaging: 'كرتون 12kg', qty: 300, status: 'pending', notes: 'نقل مؤقت لثلاجة الطازج بانتظار اكتمال النقل', vehicle: '', createdBy: 'u_store' },
  ];

  const stockCountsSeed: DB['stockCounts'] = [
    {
      id: `cnt_${uid('').slice(0, 6)}b1`, code: 'CNT-7001', date: d(0), warehouseId: WH_ADEN, status: 'draft',
      lines: [{ item: 'ساردين WS', size: '500/700', packaging: 'كرتون 24Kg', systemPacked: 500, systemRaw: 0, countedPacked: 480, countedFresh: 0, notes: 'يبدو أن 20 كغ تالفة/مفقودة — بانتظار الاعتماد' }],
      notes: 'جرد مفاجئ لفرع عدن', createdBy: 'u_store', countedBy: 'u_store',
    },
  ];

  const minStocksSeed: DB['minStocks'] = [
    { id: 'ms1', warehouseId: WH_MAIN, item: 'ساردين WS', size: '200/300', packaging: 'كرتون 24Kg', minPacked: 2000, minRaw: 0 },
    { id: 'ms2', warehouseId: WH_MAIN, item: 'سيوف A+', size: '10_12', packaging: 'كرتون 12kg', minPacked: 1000, minRaw: 0 },
    { id: 'ms3', warehouseId: WH_MAIN, item: 'أخطبوط OC', size: '1_up', packaging: 'كرتون 12kg', minPacked: 500, minRaw: 0 },
    { id: 'ms4', warehouseId: WH_MAIN, item: 'تبانة FT', size: '4_6', packaging: 'كرتون 10kg', minPacked: 500, minRaw: 0 },
  ];

  // مطابقة بنكية مسوّاة سابقة (قبل 10 أيام)
  const bankCutoff = d(10);
  let bankNet = 0;
  const bankLinesSeed: DB['bankRecs'][0]['lines'] = [];
  for (const j of journals) {
    if (j.date > bankCutoff) continue;
    for (const l of j.lines) {
      if (l.accountId === 'acc_bank') { bankNet += l.debit - l.credit; bankLinesSeed.push({ journalId: j.id, matched: true }); }
    }
  }
  const bankRecsSeed: DB['bankRecs'] = [
    { id: `bnk_${uid('').slice(0, 6)}c1`, code: 'BNK-9001', bankAccountId: 'acc_bank', asOfDate: bankCutoff, statementEndingBalance: bankNet, openingClearedBalance: 0, lines: bankLinesSeed, statementLines: [], status: 'reconciled', notes: 'مطابقة الشهر السابق — متساوية بالكامل', createdBy: 'u_acct' },
  ];

  const twoMonthsAgo = new Date();
  twoMonthsAgo.setMonth(twoMonthsAgo.getMonth() - 2);
  const seedLockYM = `${twoMonthsAgo.getFullYear()}-${String(twoMonthsAgo.getMonth() + 1).padStart(2, '0')}`;
  const periodLocksSeed: DB['periodLocks'] = [
    { id: 'lock_seed_1', yearMonth: seedLockYM, lockedAt: new Date().toISOString(), lockedBy: 'u_admin', note: 'إقفال تجريبي للفترات السابقة — لا تعديل على سنداتها' },
  ];

  const audit: DB['audit'] = [
    { id: uid('a'), ts: new Date(Date.now() - 2 * 86400000).toISOString(), userId: 'u_store', userName: 'خالد أمين المخزن', action: 'إنشاء', entity: 'سند استلام', entityId: receipts[15].id, details: `${receipts[15].voucherNo} — أخطبوط OC`, device: 'Android' },
    { id: uid('a'), ts: new Date(Date.now() - 5 * 86400000).toISOString(), userId: 'u_acct', userName: 'سارة المحاسبة', action: 'ترحيل محاسبي آلي', entity: 'فاتورة مشتريات', entityId: receipts[6].id, details: `${receipts[6].voucherNo} — بالريال السعودي`, device: 'Windows' },
    { id: uid('a'), ts: new Date(Date.now() - 9 * 86400000).toISOString(), userId: 'u_admin', userName: 'عمار بافضل', action: 'دخول', entity: 'النظام', entityId: '', details: 'تسجيل دخول ناجح بالبصمة', device: 'Android' },
  ];

  return {
    version: 1,
    users,
    settings: {
      establishmentName: 'شركة لؤلؤة المهرة للمنتجات البحرية',
      description: 'لتجهيز وتغليف وتجميد وتصدير المنتجات البحرية الطازجة — من البحر مباشرة إلى أسواق العالم',
      logoDataUrl: '',
      phone: '967700000000',
      email: 'info@pearlofalmahara.com',
      address: 'المكلا — حضرموت',
      autoLockMinutes: 5,
      autoPostOnPricing: true,
      baseCurrency: 'YER',
      mainWarehouseId: WH_MAIN,
      defaultShelfLifeDays: 180,
      itemShelfLife: { 'أخطبوط OC': 45, 'تبانة FT': 60, 'ساردين WS': 45 },
    },
    lists: {
      items: ['تبانة FT', 'سيوف A+', 'ساردين WS', 'باغة IM', 'كمل CA', 'أخطبوط OC', 'طبوب CM', 'ابوعيون A3', 'باعكيم T.S', 'حبار', 'جمبري', 'ثمد', 'ديل', 'كنعد'],
      sizes: ['1_2', '2_4', '4_6', '6_8', '8_10', '10_12', '12_16', '1_up', '200/300', '300/500', '500/700', '500/1000', '700/1000', '1000_up'],
      packagings: ['كرتون 10kg', 'كرتون 12kg', 'كرتون 24Kg', 'كيس 10kg', 'كيس 12kg', 'جونية'],
      sources: ['المغلف', 'الطازج'],
      uoms: ['كغ'],
    },
    parties, receipts, packagings, issuances, accounts, journals, expenses,
    branches: [
      { id: 'br_main', name: 'المقر الرئيسي — المكلا', code: 'MUK', address: 'المكلا — حضرموت', phone: '967700000000', active: true, isMain: true },
      { id: 'br_aden', name: 'فرع عدن', code: 'ADE', address: 'عدن — المعلا', phone: '967700111111', active: true, isMain: false },
    ],
    warehouses: [
      { id: WH_MAIN, name: 'مخزن التغليف والصرف الرئيسي', code: 'WH-MUK-01', branchId: 'br_main', location: 'المكلا — المنطقة الصناعية', active: true },
      { id: WH_COLD, name: 'ثلاجة الطازج والمخزن الخام', code: 'WH-MUK-02', branchId: 'br_main', location: 'المكلا — ميناء الاصطياد', active: true },
      { id: WH_ADEN, name: 'مخزن عدن', code: 'WH-ADE-01', branchId: 'br_aden', location: 'عدن — المعلا', active: true },
    ],
    transfers, stockCounts: stockCountsSeed, stockAdjustments: [], minStocks: minStocksSeed,
    periodLocks: periodLocksSeed, bankRecs: bankRecsSeed,
    rates: [
      { code: 'YER', name: 'ريال يمني', symbol: 'YER', rateToBase: 1, date: d(90) },
      { code: 'USD', name: 'دولار أمريكي', symbol: '$', rateToBase: 1580, date: d(30) },
      { code: 'USD', name: 'دولار أمريكي', symbol: '$', rateToBase: 1610, date: d(2) },
      { code: 'SAR', name: 'ريال سعودي', symbol: 'SAR', rateToBase: 420, date: d(30) },
      { code: 'SAR', name: 'ريال سعودي', symbol: 'SAR', rateToBase: 428, date: d(2) },
    ],
    audit,
    counters: { receipt: 1018, packaging: 2016, issuance: 3012, journal: 4100 + journals.length, transfer: 5002, count: 7001, bankrec: 9001 },
  };
}
