export type Permission =
  | 'dashboard.view'
  | 'products.view' | 'products.add' | 'products.edit' | 'products.delete' | 'products.import' | 'products.export'
  | 'inventory.view' | 'inventory.add' | 'inventory.edit' | 'inventory.delete' | 'inventory.stock_adjustment' | 'inventory.stock_transfer' | 'inventory.view_cost_price'
  | 'sales.view' | 'sales.create' | 'sales.edit' | 'sales.cancel' | 'sales.delete' | 'sales.print' | 'sales.share' | 'sales.apply_discount' | 'sales.view_profit'
  | 'customers.view' | 'customers.add' | 'customers.edit' | 'customers.delete'
  | 'suppliers.view' | 'suppliers.add' | 'suppliers.edit' | 'suppliers.delete'
  | 'purchases.view' | 'purchases.create' | 'purchases.edit' | 'purchases.delete'
  | 'manufacturing.view' | 'manufacturing.create_batch' | 'manufacturing.edit_batch' | 'manufacturing.delete_batch' | 'manufacturing.view_cost'
  | 'expenses.view' | 'expenses.add' | 'expenses.edit' | 'expenses.delete'
  | 'reports.view_sales' | 'reports.view_purchase' | 'reports.view_inventory' | 'reports.view_profit' | 'reports.export'
  | 'employees.view' | 'employees.add' | 'employees.edit' | 'employees.delete'
  | 'settings.view' | 'settings.modify'
  | 'ai.allow'
  | 'backup.create' | 'backup.restore'
  | 'printer.print' | 'printer.configure'
  | 'cloud.enable' | 'cloud.disable'
  | 'access_control.view' | 'access_control.manage_roles' | 'access_control.manage_users'
  | 'audit.view'
  | 'sensitive.view_financials'
  | 'sensitive.view_revenue'
  | 'sensitive.view_dues'
  | 'sensitive.view_profit'
  | 'sensitive.view_cost';

export interface Role {
  id: string;
  name: string;
  description?: string;
  permissions: Permission[];
  isSystem?: boolean;
}

export type UserRole = 'super_admin' | 'admin' | 'manager' | 'sales_executive' | 'cashier' | 'store_keeper' | 'production_manager' | 'delivery_staff' | 'accountant' | 'employee' | 'custom';

export interface User {
  id: string;
  username: string;
  passwordHash: string;
  phone?: string;
  email?: string;
  employeeId?: string;
  department?: string;
  role: UserRole;
  customRoleId?: string; // If role is 'custom'
  allowedSensitiveInfo?: boolean; // Explicit Super Admin grant to view sensitive financials & revenue
  createdAt: string;
  isActive: boolean;
  isLocked?: boolean;
  profilePhoto?: string;
  lastLogin?: string;
  lastLoginIp?: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  userId: string;
  username: string;
  userRole: string;
  action: string;
  category: 'Auth' | 'Product' | 'Inventory' | 'Sales' | 'Purchase' | 'Customer' | 'Supplier' | 'Manufacturing' | 'Expense' | 'UserManagement' | 'RoleManagement' | 'Settings';
  details: string;
  ipAddress?: string;
  deviceInfo?: string;
}

export interface BusinessInfo {
  name: string;
  phone: string;
  address: string;
  gst?: string;
  logo?: string;
  tagline: string;
  upiId?: string;
}

export interface CustomField {
  id: string;
  label: string;
  value: string;
}

export type UpiQrPlacement = 'payment_section' | 'header_right' | 'footer_center' | 'custom_drag';

export interface TemplateSettings {
  applyToPrinting: boolean; // New: Master toggle for template application
  showLogo: boolean;
  logoSize: number; // 40 to 200
  showSKU: boolean;
  showRatePerUnit: boolean;
  showDues: boolean;
  footerText: string;
  termsText: string;
  brandColor: string;
  includeSignatures: boolean;
  fontSize: number; // 8 to 22
  lineSpacing: number; // 0.8 to 2.5
  compactMode: boolean; // Toggles dense packing
  borderWeight: number; // 0 to 4
  customFields: CustomField[];
  showUpiQr?: boolean;
  upiQrSize?: number;
  upiQrX?: number;
  upiQrY?: number;
  showUpiIdText?: boolean;
  upiQrPlacement?: UpiQrPlacement;
}

export interface UpiQr {
  id: string;
  name: string;
  imageData: string; // base64
}

export interface PriceHistoryEntry {
  rate: number;
  date: string;
}

export type ProductType = 'FinishedGood' | 'RawMaterial';

export interface InventoryBatch {
  batchNumber: string;
  quantity: number;
  manufacturingDate?: string;
  expiryDate?: string;
  warehouseId?: string;
}

export interface Product {
  brandId?: string;
  id: string;
  name: string;
  code?: string; // SKU
  productType?: ProductType;
  defaultRate: number;
  wholesaleRate?: number; 
  unit: string;
  currentStock?: number; 
  minThreshold?: number; 
  priceHistory?: PriceHistoryEntry[]; 
  batches?: InventoryBatch[];
  hsnCode?: string;
  gstPercent?: number;
  // QR/Barcode
  qrCodeData?: string;
  barcodeData?: string;
  barcodeType?: 'QR' | 'Code-128' | 'Code 128' | 'EAN-13' | 'EAN-8' | 'UPC-A' | 'UPC' | string;
  barcodeNumber?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string;
  email?: string;
  address?: string;
  gst?: string;
  createdAt: string;
  pendingBalance: number;
  updatedAt?: string | number;
}

export interface PurchaseItem {
  id: string;
  productId?: string;
  productName: string;
  quantity: number;
  unit: string;
  rate: number;
  total: number;
}

export interface Purchase {
  id: string;
  invoiceNumber: string;
  date: string;
  supplierId?: string;
  supplierName: string;
  supplierContact?: string;
  items: PurchaseItem[];
  totalAmount: number;
  paymentMethod: PaymentMethod;
  createdBy: string;
  updatedAt?: string | number;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email?: string;
  address?: string;
  gst?: string;
  createdAt: string;
  pendingBalance: number;
  updatedAt?: string | number;
  category?: 'Retail' | 'Wholesale' | 'Distributor' | 'Restaurant' | 'Regular' | string;
  creditLimit?: number;
  notes?: string;
}

export interface SaleItem {
  productId?: string;
  id: string;
  productName: string;
  quantity: number;
  unit: string;
  rate: number;
  total: number;
  batchNumber?: string; 
  expiryDate?: string;
  gstPercent?: number;
  taxAmount?: number;
}

export type SplitTenderMethod = 'Cash' | 'UPI' | 'Card' | 'Bank Transfer' | 'Pending';

export interface PaymentSplitEntry {
  method: SplitTenderMethod;
  amount: number;
  reference?: string; // Optional transaction ID or note
}

export type PaymentMethod = 'Cash' | 'UPI' | 'Card' | 'Bank Transfer' | 'Pending' | 'Cash Settled' | 'Split';

export interface Sale {
  brandId?: string;
  checkoutId?: string;
  businessSnapshot?: BusinessInfo;
  id: string;
  invoiceNumber: string;
  date: string;
  dueDate?: string; 
  paidDate?: string; 
  customerId?: string;
  customerName: string;
  customerContact?: string; // New: Contact number for pending transactions
  items: SaleItem[];
  subTotal?: number;
  taxAmount?: number;
  discountAmount?: number;
  totalAmount: number;
  category: string;
  createdBy: string;
  isMistake?: boolean;
  paymentMethod: PaymentMethod;
  splitPayments?: PaymentSplitEntry[]; // Multi-tender breakdown (e.g. ₹500 Cash + ₹1200 UPI)
  amountPaid?: number; // Total amount settled upfront (excl. Pending/Credit)
  isPaid?: boolean; // New: Status flag for pending/credit
  originalPaymentMethod?: PaymentMethod; 
  selectedUpiQrId?: string; 
  includePreviousBalance?: boolean; 
  updatedAt?: string | number;
}

export interface FutureOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  customerId?: string;
  orderDate: string;
  deliveryDate: string;
  notificationTime?: string; 
  items: SaleItem[];
  totalAmount: number;
  advancePaid: number;
  status: 'Pending' | 'Delivered' | 'Cancelled';
  isNotified?: boolean;
  updatedAt?: string | number;
}

export interface Expense {
  id: string;
  date: string;
  dueDate?: string; 
  category: string;
  description: string;
  amount: number;
  paidAmount?: number;
  paymentMethod?: string;
  balance?: number;
  updatedAt?: string | number;
}

export interface RecycleBin {
  sales: (Sale & { deletedAt: string })[];
  expenses: (Expense & { deletedAt: string })[];
  customers: (Customer & { deletedAt: string })[];
  products: (Product & { deletedAt: string })[];
  futureOrders: (FutureOrder & { deletedAt: string })[];
}

export type DashboardWidgetType = 
  | 'kpi_sales' 
  | 'kpi_sales_today'
  | 'kpi_sales_week'
  | 'kpi_sales_month'
  | 'kpi_expenses' 
  | 'kpi_profit' 
  | 'kpi_customers' 
  | 'kpi_dues' 
  | 'chart_performance' 
  | 'list_activity'
  | 'list_low_stock'
  | 'list_expiry_alerts'
  | 'chart_inventory_dist'
  | 'chart_manufacturing_eff';

export interface DashboardWidget {
  id: string;
  type: DashboardWidgetType;
  title: string;
  color?: string;
  width: 'full' | 'half' | 'third' | 'two-thirds';
}

export type AppTheme = 'indigo' | 'emerald' | 'rose' | 'amber' | 'slate' | 'cyan' | 'dynamic';

export type AttendanceStatus = 'Present' | 'Absent' | 'Half-Day' | 'Leave';

export interface AttendanceRecord {
  id: string;
  userId: string;
  date: string; // YYYY-MM-DD
  status: AttendanceStatus;
  checkIn?: string; 
  checkOut?: string;
}

export interface PayrollRecord {
  id: string;
  userId: string;
  month: string; // YYYY-MM
  baseSalary: number;
  bonus: number;
  deductions: number;
  netPay: number;
  paidAt?: string;
  status: 'Pending' | 'Paid';
}

export interface Settlement {
  id: string;
  customerId: string;
  customerName: string;
  date: string;
  amount: number;
  status: 'Settled' | 'Unsettled';
  paymentMethod?: 'Cash' | 'UPI' | 'Cheque' | 'Other';
  notes?: string;
  updatedAt?: string | number;
}

export interface QualityLog {
  id: string;
  date: string;
  batchNumber: string;
  productId: string;
  productName: string;
  temperature?: number;
  hygieneRating?: number; // 1 to 5
  inspector: string;
  notes?: string;
  status: 'Pass' | 'Fail' | 'Pending';
  updatedAt?: string | number;
}

export interface QualityLog {
  id: string;
  date: string;
  batchNumber: string;
  productId: string;
  productName: string;
  temperature?: number;
  hygieneRating?: number; // 1 to 5
  inspector: string;
  notes?: string;
  status: 'Pass' | 'Fail' | 'Pending';
  updatedAt?: string | number;
}

export interface ProductionRecord {
  id: string;
  recipeId: string;
  date: string;
  quantityProduced: number;
  costPerUnit: number;
  status: 'Planned' | 'In Progress' | 'Completed';
  notes?: string;
  updatedAt?: string | number;
}

export interface RecipeItem {
  productId: string;
  productName: string;
  quantityRequired: number;
  unit: string;
}

export interface Recipe {
  id: string;
  name: string;
  outputProductId: string;
  outputQuantity: number;
  ingredients: RecipeItem[];
  estimatedCost?: number;
}


export interface Equipment {
  id: string;
  name: string;
  model: string;
  serialNumber?: string;
  status: 'Operational' | 'Under Maintenance' | 'Broken';
  lastMaintenanceDate?: string;
  nextMaintenanceDate?: string;
  notes?: string;
  updatedAt?: string | number;
}

export interface MaintenanceLog {
  id: string;
  equipmentId: string;
  date: string;
  type: 'Routine' | 'Repair' | 'Inspection';
  technician: string;
  cost: number;
  notes: string;
  updatedAt?: string | number;
}

export interface Warehouse {
  id: string;
  name: string;
  type: 'Cold Storage' | 'Dry Storage' | 'Ambient' | 'Hazardous' | 'Other';
  capacity?: string;
  location?: string;
  manager?: string;
  updatedAt?: string | number;
}

export interface AppData {
  version?: string; // New: Version tracking for migrations
  business: BusinessInfo | null;
  users: User[];
  roles: Role[];
  attendance?: AttendanceRecord[];
  payroll?: PayrollRecord[];
  recipes?: Recipe[];
  equipments?: Equipment[];
  maintenanceLogs?: MaintenanceLog[];
  warehouses?: Warehouse[];
  productionRecords?: ProductionRecord[];
  qualityLogs?: QualityLog[];
  currentUser: User | null;
  adminRecoveryCode?: string; 
  customers: Customer[];
  suppliers?: Supplier[];
  products: Product[]; 
  purchases?: Purchase[];
  upiQrs: UpiQr[]; 
  sales: Sale[];
  futureOrders: FutureOrder[]; 
  expenses: Expense[];
  settlements: Settlement[]; // New: Settlement Management
  recycleBin: RecycleBin;
  dashboardWidgets: DashboardWidget[];
  isInitialized: boolean;
  theme: AppTheme;
  darkMode?: boolean;
  logoThemeColor?: string; 
  lastBackupDate?: string; 
  isLocalFolderConnected: boolean;
  localFolderName?: string;
  isLocalFolder2Connected: boolean;
  localFolder2Name?: string;
  syncImmediatelyLocal: boolean;
  snapshots: { date: string; data: string }[]; 
  isDriveConnected: boolean; 
  isOneDriveConnected: boolean;
  backupFolderName: string;
  autoLogoutMinutes?: number; 
  templateSettings: TemplateSettings;
  hideSensitiveFinancialsFromNonAdmins?: boolean; // Master toggle to protect Gross Revenue, Total Dues, Margins
  maskFinancialsOnPos?: boolean; // Mask financial metrics on POS / cashier displays
  auditLogs?: AuditLogEntry[];
  sidebarOrder?: NavigationTab[];
}

export enum NavigationTab {
  QualityControl = 'quality_control',
  Equipment = 'equipment',
  Warehouses = 'warehouses',
  Dashboard = 'dashboard',
  Customers = 'customers',
  Suppliers = 'suppliers',
  Products = 'products',
  Inventory = 'inventory',
  Purchases = 'purchases',
  Sales = 'sales',
  FutureOrders = 'future_orders', 
  Expenses = 'expenses',
  Invoices = 'invoices',
  Reports = 'reports',
  Employees = 'employees',
  AccessControl = 'access_control',
  AuditLogs = 'audit_logs',
  Manufacturing = 'manufacturing',
  BarcodeManager = 'barcode_manager',
  Settings = 'settings',
  About = 'about',
  AIAssistant = 'ai_assistant'
}

declare global {
  interface Window {
    __APPWRITE_HEALTHY__?: boolean;
  }
}
