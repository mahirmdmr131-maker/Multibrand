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

export const brands = pgTable('brands', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  config: jsonb('config').notNull(),
});

export const products = pgTable('products', {
  brandId: text('brand_id').notNull().default('amfp').references(() => brands.id),
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  code: text('code'),
  productType: text('product_type'),
  defaultRate: real('default_rate').notNull(),
  wholesaleRate: real('wholesale_rate'),
  unit: text('unit').notNull(),
  currentStock: real('current_stock').default(0),
  minThreshold: real('min_threshold').default(0),
  photoUrl: text('photo_url'),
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
