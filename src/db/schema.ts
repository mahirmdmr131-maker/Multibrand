import { relations } from 'drizzle-orm';
import { doublePrecision, pgTable, serial, text, timestamp, integer, boolean, jsonb, real } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull().default('Viewer'),
  phone: text('phone'),
  email: text('email'),
  employeeId: text('employee_id'),
  department: text('department'),
  customRoleId: text('custom_role_id'),
  allowedSensitiveInfo: boolean('allowed_sensitive_info').default(false),
  isActive: boolean('is_active').default(true),
  isLocked: boolean('is_locked').default(false),
  profilePhoto: text('profile_photo'),
  lastLogin: text('last_login'),
  lastLoginIp: text('last_login_ip'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const roles = pgTable('roles', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  permissions: jsonb('permissions').notNull().default([]),
  isSystem: boolean('is_system').default(false),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const businessSettings = pgTable('business_settings', {
  id: text('id').primaryKey(),
  data: jsonb('data').notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});


// Central multi-device printing. Printers are registered by a print agent and jobs are claimed atomically by that agent.
export const printTemplates = pgTable('print_templates', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  printerId: text('printer_id'),
  data: jsonb('data').notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const printers = pgTable('printers', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  location: text('location'),
  deviceId: text('device_id'),
  agentId: text('agent_id'),
  driver: text('driver'),
  isActive: boolean('is_active').notNull().default(true),
  isDefault: boolean('is_default').notNull().default(false),
  capabilities: jsonb('capabilities').notNull().default({}),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const printJobs = pgTable('print_jobs', {
  id: text('id').primaryKey(),
  printerId: text('printer_id').notNull(),
  sourceDeviceId: text('source_device_id'),
  sourceUserId: text('source_user_id'),
  documentType: text('document_type').notNull().default('invoice'),
  title: text('title'),
  payload: jsonb('payload').notNull(),
  options: jsonb('options').notNull().default({}),
  status: text('status').notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  claimedBy: text('claimed_by'),
  claimedAt: timestamp('claimed_at'),
  completedAt: timestamp('completed_at'),
  error: text('error'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const printJobLogs = pgTable('print_job_logs', {
  id: serial('id').primaryKey(),
  jobId: text('job_id').notNull(),
  event: text('event').notNull(),
  message: text('message'),
  meta: jsonb('meta').notNull().default({}),
  createdAt: timestamp('created_at').defaultNow(),
});

export const legalEntities = pgTable('legal_entities', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  gstin: text('gstin'),
  fssai: text('fssai'),
  pan: text('pan'),
  address: text('address'),
  phone: text('phone'),
  email: text('email'),
  bankDetails: jsonb('bank_details').notNull().default({}),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const brands = pgTable('brands', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  status: text('status').notNull().default('active'),
  legalEntityId: text('legal_entity_id'),
  config: jsonb('config').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const brandUserAccess = pgTable('brand_user_access', {
  userId: integer('user_id').notNull(),
  brandId: text('brand_id').notNull().references(() => brands.id),
});

export const brandInvoiceSequences = pgTable('brand_invoice_sequences', {
  brandId: text('brand_id').notNull().references(() => brands.id),
  fy: text('fy').notNull(),
  n: integer('n').notNull().default(0),
});

export const products = pgTable('products', {
  brandId: text('brand_id').notNull().default('amfp').references(() => brands.id),
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  code: text('code'),
  sku: text('sku'),
  category: text('category'),
  description: text('description'),
  productType: text('product_type'),
  purchasePrice: doublePrecision('purchase_price'),
  defaultRate: real('default_rate').notNull(),
  retailPrice: doublePrecision('retail_price'),
  wholesaleRate: real('wholesale_rate'),
  unit: text('unit').notNull(),
  currentStock: real('current_stock').default(0),
  minThreshold: real('min_threshold').default(0),
  photoUrl: text('photo_url'),
  isActive: boolean('is_active').notNull().default(true),
  isArchived: boolean('is_archived').notNull().default(false),
  hsnCode: text('hsn_code'),
  gstPercent: real('gst_percent'),
  qrCodeData: text('qr_code_data'),
  barcodeData: text('barcode_data'),
  barcodeType: text('barcode_type'),
  barcodeNumber: text('barcode_number'),
  priceHistory: jsonb('price_history'),
  batches: jsonb('batches'),
  createdAt: text('created_at'),
  updatedAt: text('updated_at'),
});

export const customers = pgTable('customers', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  phone: text('phone').notNull(),
  email: text('email'),
  address: text('address'),
  gst: text('gst'),
  category: text('category'),
  creditLimit: real('credit_limit').default(0),
  pendingBalance: doublePrecision('pending_balance').default(0),
  notes: text('notes'),
  createdAt: text('created_at'),
  updatedAt: text('updated_at'),
});

export const sales = pgTable('sales', {
  brandId: text('brand_id').notNull().default('amfp').references(() => brands.id),
  checkoutId: text('checkout_id'),
  businessSnapshot: jsonb('business_snapshot'),
  id: text('id').primaryKey(),
  invoiceNumber: text('invoice_number').notNull(),
  date: text('date').notNull(),
  dueDate: text('due_date'),
  paidDate: text('paid_date'),
  customerId: text('customer_id'),
  customerName: text('customer_name').notNull(),
  customerContact: text('customer_contact'),
  items: jsonb('items').notNull(),
  subTotal: doublePrecision('sub_total'),
  taxAmount: doublePrecision('tax_amount').default(0),
  discountAmount: doublePrecision('discount_amount').default(0),
  totalAmount: doublePrecision('total_amount').notNull(),
  amountPaid: doublePrecision('amount_paid').default(0),
  paymentMethod: text('payment_method').notNull(),
  originalPaymentMethod: text('original_payment_method'),
  splitPayments: jsonb('split_payments'),
  category: text('category'),
  createdBy: text('created_by'),
  isMistake: boolean('is_mistake').default(false),
  isPaid: boolean('is_paid'),
  selectedUpiQrId: text('selected_upi_qr_id'),
  includePreviousBalance: boolean('include_previous_balance'),
  status: text('status').notNull().default('Issued'),
  cancelledAt: timestamp('cancelled_at'),
  cancelledReason: text('cancelled_reason'),
  paymentAllocations: jsonb('payment_allocations'),
  createdAt: text('created_at'),
  updatedAt: text('updated_at'),
});

export const expenses = pgTable('expenses', {
  brandId: text('brand_id').notNull().default('amfp').references(() => brands.id),
  id: text('id').primaryKey(),
  date: text('date').notNull(),
  dueDate: text('due_date'),
  category: text('category').notNull(),
  description: text('description').notNull(),
  amount: doublePrecision('amount').notNull(),
  paidAmount: doublePrecision('paid_amount'),
  paymentMethod: text('payment_method'),
  balance: doublePrecision('balance'),
  receipt: text('receipt'),
  createdBy: text('created_by'),
  createdAt: text('created_at'),
  updatedAt: text('updated_at'),
});

export const suppliers = pgTable('suppliers', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  phone: text('phone').notNull(),
  email: text('email'),
  address: text('address'),
  gst: text('gst'),
  pendingBalance: doublePrecision('pending_balance').default(0),
  createdAt: text('created_at'),
  updatedAt: text('updated_at'),
});

export const purchases = pgTable('purchases', {
  brandId: text('brand_id').notNull().default('amfp').references(() => brands.id),
  id: text('id').primaryKey(),
  date: text('date').notNull(),
  supplierId: text('supplier_id'),
  supplierName: text('supplier_name').notNull(),
  supplierContact: text('supplier_contact'),
  invoiceNumber: text('invoice_number'),
  items: jsonb('items').notNull(),
  totalAmount: doublePrecision('total_amount').notNull(),
  paymentMethod: text('payment_method').notNull(),
  createdBy: text('created_by'),
  createdAt: text('created_at'),
  updatedAt: text('updated_at'),
});

export const settlements = pgTable('settlements', {
  id: text('id').primaryKey(),
  date: text('date').notNull(),
  customerId: text('customer_id').notNull(),
  customerName: text('customer_name').notNull(),
  amount: doublePrecision('amount').notNull(),
  paymentMethod: text('payment_method').notNull(),
  notes: text('notes'),
  createdBy: text('created_by'),
  createdAt: text('created_at'),
  updatedAt: text('updated_at'),
});

export const nanduUsers = pgTable('nandu_users', {
  id: text('id').primaryKey(),
  type: text('type'),
  name: text('name').unique(),
  email: text('email').unique(),
  password: text('password'),
  passwordResetToken: text('password_reset_token'),
  passwordResetExpires: timestamp('password_reset_expires'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const nanduTokens = pgTable('nandu_tokens', {
  key: text('key').primaryKey(),
  token: text('token'),
  hidden: text('hidden'),
  cidrWhitelist: text('cidr_whitelist'),
  name: text('name'),
  lastUsed: timestamp('last_used'),
  useCount: integer('use_count').default(0),
  access: text('access'),
  userId: text('user_id'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const nanduPackages = pgTable('nandu_packages', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  readme: text('readme'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const nanduVersions = pgTable('nandu_versions', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  readme: text('readme'),
  version: text('version').notNull(),
  description: text('description'),
  repository: jsonb('repository'),
  keywords: text('keywords'),
  author: jsonb('author'),
  maintainers: jsonb('maintainers'),
  devDependencies: jsonb('dev_dependencies'),
  dependencies: jsonb('dependencies'),
  dist: jsonb('dist'),
  license: text('license'),
  packageId: text('package_id'),
  authorId: text('author_id'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const nanduAuthors = pgTable('nandu_authors', {
  id: text('id').primaryKey(),
  name: text('name'),
  email: text('email'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const nanduDistTags = pgTable('nandu_dist_tags', {
  id: text('id').primaryKey(),
  name: text('name'),
  version: text('version'),
  packageId: text('package_id'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const nanduHooks = pgTable('nandu_hooks', {
  id: text('id').primaryKey(),
  event: text('event'),
  target: text('target'),
  endpoint: text('endpoint'),
  secret: text('secret'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const nanduOrganizations = pgTable('nandu_organizations', {
  id: text('id').primaryKey(),
  name: text('name'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const nanduTeams = pgTable('nandu_teams', {
  id: text('id').primaryKey(),
  name: text('name'),
  orgId: text('org_id'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const nanduTarballs = pgTable('nandu_tarballs', {
  id: text('id').primaryKey(),
  key: text('key'),
  size: integer('size'),
  shasum: text('shasum'),
  integrity: text('integrity'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});


export const futureOrders = pgTable('future_orders', {
  brandId: text('brand_id').notNull().default('amfp').references(() => brands.id),
  id: text('id').primaryKey(),
  orderNumber: text('order_number').notNull(),
  customerName: text('customer_name').notNull(),
  customerId: text('customer_id'),
  orderDate: text('order_date').notNull(),
  deliveryDate: text('delivery_date').notNull(),
  notificationTime: text('notification_time'),
  items: jsonb('items').notNull(),
  totalAmount: doublePrecision('total_amount').notNull(),
  advancePaid: real('advance_paid').default(0),
  status: text('status').notNull(),
  isNotified: boolean('is_notified'),
  updatedAt: text('updated_at'),
});

export const checkoutGroups = pgTable('checkout_groups', {
  id: text('id').primaryKey(),
  customerId: text('customer_id'),
  customerName: text('customer_name'),
  brandIds: jsonb('brand_ids').notNull().default([]),
  totalPaise: integer('total_paise').notNull().default(0),
  paidPaise: integer('paid_paise').notNull().default(0),
  paymentMode: text('payment_mode').notNull().default('combined'),
  paymentMethod: text('payment_method').notNull(),
  splitPayments: jsonb('split_payments'),
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const paymentAllocations = pgTable('payment_allocations', {
  id: text('id').primaryKey(),
  checkoutId: text('checkout_id'),
  saleId: text('sale_id').notNull(),
  brandId: text('brand_id').notNull(),
  method: text('method').notNull(),
  amountPaise: integer('amount_paise').notNull(),
  reference: text('reference'),
  allocatedBy: text('allocated_by').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const invoiceAdjustments = pgTable('invoice_adjustments', {
  id: text('id').primaryKey(),
  saleId: text('sale_id').notNull(),
  kind: text('kind').notNull(),
  amountPaise: integer('amount_paise').notNull(),
  details: jsonb('details').notNull(),
  actor: text('actor').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const sharedExpenseGroups = pgTable('shared_expense_groups', {
  id: text('id').primaryKey(),
  description: text('description').notNull(),
  amountPaise: integer('amount_paise').notNull(),
  method: text('method').notNull(),
  actor: text('actor').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const sharedExpenseAllocations = pgTable('shared_expense_allocations', {
  groupId: text('group_id').notNull(),
  brandId: text('brand_id').notNull(),
  amountPaise: integer('amount_paise').notNull(),
});

export const accountingJournal = pgTable('accounting_journal', {
  id: text('id').primaryKey(),
  brandId: text('brand_id').notNull(),
  postingDate: text('posting_date').notNull(),
  sourceRef: text('source_ref').notNull(),
  description: text('description').notNull(),
  actor: text('actor').notNull(),
  debitAccount: text('debit_account').notNull(),
  creditAccount: text('credit_account').notNull(),
  amountPaise: integer('amount_paise').notNull(),
  supplierId: text('supplier_id'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const bankMatches = pgTable('bank_matches', {
  journalId: text('journal_id').primaryKey(),
  accountRef: text('account_ref').notNull(),
  statementRef: text('statement_ref').notNull(),
  statementDate: text('statement_date').notNull(),
  amountPaise: integer('amount_paise').notNull(),
  actor: text('actor').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const stockMovements = pgTable('stock_movements', {
  id: text('id').primaryKey(),
  productId: text('product_id').notNull(),
  brandId: text('brand_id').notNull(),
  warehouseId: text('warehouse_id'),
  movementType: text('movement_type').notNull(),
  quantityDelta: doublePrecision('quantity_delta').notNull(),
  stockAfter: doublePrecision('stock_after'),
  referenceType: text('reference_type'),
  referenceId: text('reference_id'),
  notes: text('notes'),
  actor: text('actor').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const inventoryTransfers = pgTable('inventory_transfers', {
  id: text('id').primaryKey(),
  fromBrandId: text('from_brand_id').notNull(),
  toBrandId: text('to_brand_id').notNull(),
  fromProductId: text('from_product_id').notNull(),
  toProductId: text('to_product_id'),
  quantity: doublePrecision('quantity').notNull(),
  fromWarehouseId: text('from_warehouse_id'),
  toWarehouseId: text('to_warehouse_id'),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('Completed'),
  actor: text('actor').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const auditLogs = pgTable('audit_logs', {
  id: text('id').primaryKey(),
  userId: text('user_id'),
  username: text('username'),
  userRole: text('user_role'),
  brandId: text('brand_id'),
  category: text('category').notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type'),
  entityId: text('entity_id'),
  beforeData: jsonb('before_data'),
  afterData: jsonb('after_data'),
  details: text('details'),
  ipAddress: text('ip_address'),
  createdAt: timestamp('created_at').defaultNow(),
});
