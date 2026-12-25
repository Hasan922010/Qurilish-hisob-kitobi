export type UserRole =
  | "SUPERADMIN"
  | "OPERATOR"
  | "DIRECTOR"
  | "ACCOUNTANT"
  | "PROJECT_MANAGER"
  | "OBSERVER";

export type Currency = "UZS" | "USD";
export type PaymentMethod = "CASH" | "BANK_TRANSFER";

export interface User {
  id: number;
  username: string;
  full_name: string;
  phone: string;
  role: UserRole;
  is_active: boolean;
  assigned_projects: number[];
}

export interface SystemSettings {
  company_name: string;
  company_subtitle: string;
  company_phone: string;
  company_address: string;
  company_inn: string;
  default_usd_rate: string;
  default_currency: Currency;
  low_stock_alerts_enabled: boolean;
  allow_operator_cancel: boolean;
  allow_operator_edit: boolean;
  period_lock_date: string | null;
  is_test_mode: boolean;
  updated_at: string;
  system_info?: {
    db_engine: string;
    channel_backend: string;
    active_users_count: number;
    projects_count: number;
    suppliers_count: number;
    materials_count: number;
    transactions_count: number;
  };
}

export interface ConstructionProject {
  id: number;
  name: string;
  code: string;
  address: string;
  floors_count: number;
  blocks_count: number;
  start_date: string;
  planned_end_date: string | null;
  budget_limit: string;
  status: "PLANNING" | "ACTIVE" | "PAUSED" | "COMPLETED";
  status_display: string;
}

export interface Supplier {
  id: number;
  name: string;
  phone: string;
  inn: string;
  contact_person: string;
  notes: string;
}

export interface MaterialCategory {
  id: number;
  code: string;
  name: string;
  unit_label: string;
  secondary_unit_label: string;
  display_order: number;
  is_system: boolean;
}

export interface Material {
  id: number;
  category: number;
  category_code: string;
  category_name: string;
  name: string;
  unit: string;
  secondary_unit: string;
  secondary_per_unit: string;
  specs: string;
  standard_length_m: string;
  min_stock_alert: string;
}

export interface ProjectStock {
  id: number;
  project: number;
  project_name: string;
  material: number;
  material_name: string;
  material_unit: string;
  material_secondary_unit: string;
  category_code: string;
  quantity_remaining: string;
  secondary_remaining: string;
  average_unit_price_uzs: string;
  total_value_uzs: string;
  min_stock_alert: string;
  is_low_stock: boolean;
}

export interface MaterialIncome {
  id: number;
  doc_group?: number | null;
  doc_number?: string;
  doc_status?: string;
  project: number;
  project_name: string;
  material: number;
  material_name: string;
  material_unit: string;
  material_secondary_unit: string;
  category_code: string;
  supplier: number;
  supplier_name: string;
  quantity: string;
  secondary_quantity: string | null;
  input_unit: string;
  input_quantity: string | null;
  input_unit_price: string | null;
  size_spec: string;
  total_meters?: string | null;
  unit_price: string;
  currency: Currency;
  exchange_rate: string;
  total_price_uzs: string;
  paid_amount_uzs: string;
  total_paid_uzs: string;
  debt_uzs: string;
  payment_method: PaymentMethod;
  invoice_number: string;
  date: string;
  notes: string;
  is_cancelled: boolean;
  cancel_reason: string;
  created_by_name: string;
}

export interface MaterialExpense {
  id: number;
  doc_group?: number | null;
  doc_number?: string;
  doc_status?: string;
  project: number;
  project_name: string;
  material: number;
  material_name: string;
  material_unit: string;
  material_secondary_unit: string;
  category_code: string;
  quantity: string;
  secondary_quantity: string | null;
  input_unit: string;
  input_quantity: string | null;
  unit_cost_snapshot: string;
  total_cost_uzs: string;
  block_or_floor: string;
  date: string;
  notes: string;
  is_cancelled: boolean;
  cancel_reason: string;
  created_by_name: string;
}

export interface MaterialTransfer {
  id: number;
  doc_group?: number | null;
  doc_number?: string;
  doc_status?: string;
  from_project: number;
  from_project_name: string;
  to_project: number;
  to_project_name: string;
  material: number;
  material_name: string;
  material_unit: string;
  material_secondary_unit: string;
  category_code: string;
  quantity: string;
  secondary_quantity: string | null;
  input_unit: string;
  input_quantity: string | null;
  unit_cost_snapshot: string;
  date: string;
  notes: string;
  is_cancelled: boolean;
  cancel_reason: string;
  created_by_name: string;
}

export interface SupplierPayment {
  id: number;
  doc_group?: number | null;
  doc_number?: string;
  doc_status?: string;
  project: number;
  project_name: string;
  supplier: number;
  supplier_name: string;
  material_income: number | null;
  category: number;
  category_code: string;
  category_name: string;
  amount: string;
  currency: Currency;
  exchange_rate: string;
  amount_uzs: string;
  payment_method: PaymentMethod;
  date: string;
  notes: string;
  is_cancelled: boolean;
  cancel_reason: string;
  created_by_name: string;
}

export interface WorkerPayrollTotals {
  active_count: number;
  accrued_uzs: string;
  paid_uzs: string;
  debt_uzs: string;
  cash_paid_uzs: string;
  bank_paid_uzs: string;
}

export interface Brigade {
  id: number;
  project?: number | null;
  project_name?: string;
  name: string;
  leader_name: string;
  phone: string;
  specialty: string;
  notes: string;
  created_at: string;
}

export interface BrigadeCard {
  brigade_id: number | null;
  project?: number | null;
  project_name?: string;
  name: string;
  leader_name: string;
  specialty: string;
  phone: string;
  entries_count: number;
  accrued_uzs: string;
  paid_uzs: string;
  debt_uzs: string;
}

export interface WorkerPayrollResponse extends Paginated<WorkerPayroll> {
  totals?: WorkerPayrollTotals;
  by_brigade?: BrigadeCard[];
}

export interface WorkerPayroll {
  id: number;
  doc_group?: number | null;
  doc_number?: string;
  doc_status?: string;
  project: number;
  project_name: string;
  brigade?: number | null;
  brigade_name?: string;
  worker_or_brigade_name: string;
  work_description: string;
  accrued_amount_uzs: string;
  paid_amount_uzs: string;
  debt_uzs: string;
  currency: Currency;
  exchange_rate: string;
  payment_method: PaymentMethod;
  date: string;
  notes: string;
  is_cancelled: boolean;
  cancel_reason: string;
  created_by_name: string;
}

export interface ExpenseType {
  id: number;
  code: string;
  name: string;
  display_order: number;
  is_system: boolean;
  created_at: string;
}

export interface ProjectExpense {
  id: number;
  doc_group?: number | null;
  doc_number?: string;
  doc_status?: string;
  project: number;
  project_name: string;
  category: string;
  category_display: string;
  title: string;
  amount: string;
  currency: Currency;
  exchange_rate: string;
  amount_uzs: string;
  payment_method: PaymentMethod;
  date: string;
  notes: string;
  is_cancelled: boolean;
  cancel_reason: string;
  created_by_name: string;
}

export interface ProjectRevenue {
  id: number;
  doc_group?: number | null;
  doc_number?: string;
  doc_status?: string;
  project: number;
  project_name: string;
  source_type: "APARTMENT_SALE" | "INVESTOR" | "LOAN" | "OPENING_BALANCE" | "OTHER";
  source_type_display: string;
  payer_name: string;
  apartment_info: string;
  amount: string;
  currency: Currency;
  exchange_rate: string;
  amount_uzs: string;
  payment_method: PaymentMethod;
  date: string;
  notes: string;
  is_cancelled: boolean;
  cancel_reason: string;
  created_by_name: string;
}

export interface HousePurchase {
  id: number;
  doc_group?: number | null;
  doc_number?: string;
  doc_status?: string;
  project: number;
  project_name: string;
  owner_name: string;
  owner_phone: string;
  house_address: string;
  cadastral_number: string;
  agreed_price: string;
  currency: Currency;
  exchange_rate: string;
  agreed_price_uzs: string;
  paid_uzs: string;
  debt_uzs: string;
  date: string;
  notes: string;
  is_cancelled: boolean;
  cancel_reason: string;
  created_by_name: string;
}

export interface HousePurchaseResponse extends Paginated<HousePurchase> {
  totals?: {
    active_count: number;
    agreed_uzs: string;
    paid_uzs: string;
    debt_uzs: string;
  };
}

export interface ApartmentAllowanceResponse extends Paginated<ApartmentAllowance> {
  totals?: {
    active_count: number;
    total_uzs: string;
    cash_uzs: string;
    bank_uzs: string;
  };
}

export interface HousePurchasePayment {
  id: number;
  doc_group?: number | null;
  doc_number?: string;
  doc_status?: string;
  project: number;
  project_name: string;
  house_purchase: number;
  owner_name: string;
  house_address: string;
  amount: string;
  currency: Currency;
  exchange_rate: string;
  amount_uzs: string;
  payment_method: PaymentMethod;
  date: string;
  notes: string;
  is_cancelled: boolean;
  cancel_reason: string;
  created_by_name: string;
}

export interface ApartmentAllowance {
  id: number;
  doc_group?: number | null;
  doc_number?: string;
  doc_status?: string;
  project: number;
  project_name: string;
  house_purchase: number | null;
  house_label: string;
  recipient_name: string;
  recipient_phone: string;
  period_month: string;
  amount: string;
  currency: Currency;
  exchange_rate: string;
  amount_uzs: string;
  payment_method: PaymentMethod;
  date: string;
  notes: string;
  is_cancelled: boolean;
  cancel_reason: string;
  created_by_name: string;
}

export interface MaterialCard {
  code: string;
  kind: "material";
  title: string;
  unit_label: string;
  secondary_unit_label: string;
  total_quantity: string;
  secondary_quantity: string;
  used_quantity: string;
  remaining_quantity: string;
  remaining_secondary: string;
  total_cost_uzs: string;
  paid_uzs: string;
  debt_uzs: string;
  size_specs: { size_spec: string; quantity: string; meters?: string }[];
  total_meters?: string;
  used_meters?: string;
  remaining_meters?: string;
  route: string;
}

export interface FoodCard {
  code: "OZIQ_OVQAT";
  kind: "food";
  title: string;
  products_count: number;
  unit_label: string;
  total_quantity: string;
  used_quantity: string;
  remaining_quantity: string;
  total_cost_uzs: string;
  paid_uzs: string;
  debt_uzs: string;
  route: string;
}

export interface OpeningExpenseCard {
  code: "OSTATKA_XARAJAT";
  kind: "opening_expense";
  title: string;
  opening_uzs: string;
  subsequent_uzs: string;
  total_uzs: string;
  route: string;
}

export interface ExtraExpenseCard {
  code: "QOSHIMCHA_XARAJAT";
  kind: "extra_expense";
  title: string;
  total_uzs: string;
  route: string;
}

export interface PayrollCard {
  code: "ISHCHILAR_HAQI";
  kind: "payroll";
  title: string;
  accrued_uzs: string;
  paid_uzs: string;
  debt_uzs: string;
  route: string;
}

export interface HousePurchaseCard {
  code: "SOTIB_OLINGAN_UYLAR";
  kind: "house_purchase";
  title: string;
  houses_count: number;
  agreed_uzs: string;
  paid_uzs: string;
  debt_uzs: string;
  route: string;
}

export interface ApartmentAllowanceCard {
  code: "KVARTIRA_PULI";
  kind: "apartment_allowance";
  title: string;
  payments_count: number;
  total_uzs: string;
  route: string;
}

export interface FinanceTotalCard {
  code: "OPSHIY_SUMMA";
  kind: "finance_total";
  title: string;
  total_expense_uzs: string;
  total_revenue_uzs: string;
  net_balance_uzs: string;
  route: string;
}

export interface FinanceMethodCard {
  code: "NAQD_PUL" | "SHOT_PUL";
  kind: "finance_cash" | "finance_bank";
  title: string;
  expense_uzs: string;
  revenue_uzs: string;
  balance_uzs: string;
  route: string;
}

export interface DirectorCashCard {
  code: "BOSHLQ_KASSA";
  kind: "director_cash";
  title: string;
  taken_uzs: string;
  returned_uzs: string;
  held_uzs: string;
  route: string;
}

export interface DebtorsCard {
  code: "QARZDORLAR";
  kind: "debtors";
  title: string;
  total_uzs: string;
  paid_uzs: string;
  remaining_uzs: string;
  route: string;
}

export type DashboardCard =
  | MaterialCard
  | FoodCard
  | OpeningExpenseCard
  | ExtraExpenseCard
  | PayrollCard
  | HousePurchaseCard
  | ApartmentAllowanceCard
  | DirectorCashCard
  | DebtorsCard
  | FinanceTotalCard
  | FinanceMethodCard;

export interface ProjectComparisonRow {
  id: number;
  code: string;
  name: string;
  status: string;
  budget_limit: string;
  total_revenue_uzs: string;
  total_expense_uzs: string;
  total_debt_uzs: string;
  net_balance_uzs: string;
}

export interface DashboardSummaryTotals {
  materials_count: number;
  materials_total_cost_uzs: string;
  materials_paid_uzs: string;
  materials_debt_uzs: string;
  food_products_count?: number;
  food_total_cost_uzs?: string;
  food_paid_uzs?: string;
  food_debt_uzs?: string;
  payroll_accrued_uzs: string;
  payroll_paid_uzs: string;
  payroll_debt_uzs: string;
  opening_expense_uzs?: string;
  subsequent_expense_uzs?: string;
  extra_expense_uzs: string;
  houses_count: number;
  houses_agreed_uzs: string;
  houses_paid_uzs: string;
  houses_debt_uzs: string;
  apartment_allowance_uzs: string;
  director_taken_uzs?: string;
  director_returned_uzs?: string;
  director_held_uzs?: string;
  debtors_total_uzs?: string;
  debtors_paid_uzs?: string;
  debtors_remaining_uzs?: string;
  total_debt_uzs: string;
}

export interface OpeningStock {
  id: number;
  project: number;
  project_name: string;
  material: number;
  material_name: string;
  material_unit: string;
  material_secondary_unit: string;
  category_code: string;
  quantity: string;
  secondary_quantity: string | null;
  input_unit: string;
  input_quantity: string | null;
  unit_price_uzs: string;
  total_value_uzs: string;
  date: string;
  notes: string;
  is_cancelled: boolean;
  cancel_reason: string;
  created_by_name: string;
}

export interface DirectorCashFlow {
  id: number;
  project: number;
  project_name: string;
  director_user: number | null;
  director_name: string;
  direction: "TAKE" | "RETURN";
  direction_display: string;
  amount: string;
  currency: Currency;
  exchange_rate: string;
  amount_uzs: string;
  payment_method: PaymentMethod;
  date: string;
  notes: string;
  is_cancelled: boolean;
  cancel_reason: string;
  created_by_name: string;
}

export interface DirectorCashResponse extends Paginated<DirectorCashFlow> {
  totals?: {
    active_count: number;
    taken_uzs: string;
    returned_uzs: string;
    held_uzs: string;
    cash_net_uzs: string;
    bank_net_uzs: string;
    by_director: {
      director_name: string;
      taken_uzs: string;
      returned_uzs: string;
      held_uzs: string;
    }[];
  };
}

export interface Debtor {
  id: number;
  project: number;
  project_name: string;
  debtor_name: string;
  phone: string;
  reason: string;
  total_debt: string;
  currency: Currency;
  exchange_rate: string;
  total_debt_uzs: string;
  paid_uzs: string;
  debt_uzs: string;
  date: string;
  notes: string;
  is_cancelled: boolean;
  cancel_reason: string;
  created_by_name: string;
}

export interface DebtorResponse extends Paginated<Debtor> {
  totals?: {
    active_count: number;
    total_uzs: string;
    paid_uzs: string;
    remaining_uzs: string;
  };
}

export interface DebtorPayment {
  id: number;
  project: number;
  project_name: string;
  debtor: number;
  debtor_name: string;
  debtor_reason: string;
  amount: string;
  currency: Currency;
  exchange_rate: string;
  amount_uzs: string;
  payment_method: PaymentMethod;
  date: string;
  notes: string;
  is_cancelled: boolean;
  cancel_reason: string;
  created_by_name: string;
}

export interface OpeningSupplierDebt {
  id: number;
  project: number;
  project_name: string;
  supplier: number;
  supplier_name: string;
  category: number;
  category_name: string;
  amount: string;
  currency: Currency;
  exchange_rate: string;
  amount_uzs: string;
  date: string;
  notes: string;
  is_cancelled: boolean;
  cancel_reason: string;
  created_by_name: string;
}

export interface DashboardResponse {
  cards: DashboardCard[];
  summary_totals: DashboardSummaryTotals;
  brigade_cards?: BrigadeCard[];
  today_date: string;
  today_expense_uzs: string;
  today_cash_expense_uzs?: string;
  today_bank_expense_uzs?: string;
  project_comparison: ProjectComparisonRow[];
}

export interface CategoryProductCard {
  id: number;
  name: string;
  unit: string;
  secondary_unit: string;
  specs: string;
  brought_quantity: string;
  brought_secondary: string;
  used_quantity: string;
  remaining_quantity: string;
  remaining_secondary: string;
  total_cost_uzs: string;
  remaining_value_uzs: string;
}

export interface CategorySummaryResponse {
  category: {
    id: number;
    code: string;
    name: string;
    unit_label: string;
    secondary_unit_label: string;
  };
  brought_quantity: string;
  brought_secondary: string;
  brought_meters?: string;
  used_quantity: string;
  used_meters?: string;
  remaining_quantity: string;
  remaining_secondary: string;
  remaining_meters?: string;
  total_cost_uzs: string;
  paid_uzs: string;
  debt_uzs: string;
  products?: CategoryProductCard[];
}

export interface DailyExpenseItem {
  id: string;
  raw_id: number;
  doc_group?: number | null;
  doc_number?: string;
  source_type:
    | "SUPPLIER_PAYMENT"
    | "WORKER_PAYROLL"
    | "PROJECT_EXPENSE"
    | "HOUSE_PURCHASE_PAYMENT"
    | "APARTMENT_ALLOWANCE";
  source_label: string;
  project_id: number;
  project_name: string;
  title: string;
  notes: string;
  payment_method: PaymentMethod;
  amount_uzs: string;
  date: string;
  created_by_name: string;
}

export interface DailyExpensesResponse {
  date: string;
  items: DailyExpenseItem[];
  totals: {
    cash_uzs: string;
    bank_uzs: string;
    total_uzs: string;
  };
}

export interface MonthlyRow {
  month: number;
  month_name: string;
  cash_expense_uzs: string;
  bank_expense_uzs: string;
  total_expense_uzs: string;
  cash_revenue_uzs: string;
  bank_revenue_uzs: string;
  total_revenue_uzs: string;
  net_uzs: string;
}

export interface MonthlyChartsResponse {
  year: number;
  months: MonthlyRow[];
  totals: {
    cash_expense_uzs: string;
    bank_expense_uzs: string;
    total_expense_uzs: string;
    cash_revenue_uzs: string;
    bank_revenue_uzs: string;
    total_revenue_uzs: string;
    net_uzs: string;
  };
}

export interface Paginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface DocumentGroup {
  id: number;
  doc_type:
    | "INCOME"
    | "EXPENSE"
    | "TRANSFER"
    | "PAYMENT"
    | "PAYROLL"
    | "EXTRA"
    | "REVENUE"
    | "HOUSE_PURCHASE"
    | "HOUSE_PAYMENT"
    | "ALLOWANCE";
  doc_number: string;
  status: "DRAFT" | "POSTED" | "CANCELLED";
  project: number | null;
  project_name: string;
  secondary_project: number | null;
  secondary_project_name: string;
  date: string;
  notes: string;
  header_payload: Record<string, unknown>;
  rows_payload: Record<string, unknown>[];
  rows_count: number;
  total_sum_uzs?: string;
  items_summary?: string;
  is_cancelled: boolean;
  cancel_reason: string;
  created_at: string;
  created_by_name: string;
  children?: Record<string, unknown>[];
}

export interface MaterialReturn {
  id: number;
  project: number;
  project_name: string;
  material: number;
  material_name: string;
  material_unit: string;
  supplier: number;
  supplier_name: string;
  quantity: string;
  secondary_quantity: string | null;
  unit_price_uzs: string;
  total_uzs: string;
  refund_method: "DEBT_REDUCTION" | "CASH_REFUND" | "BANK_REFUND";
  date: string;
  notes: string;
  is_cancelled: boolean;
  cancel_reason: string;
  created_at: string;
  created_by_name: string;
}

export interface InventoryAudit {
  id: number;
  project: number;
  project_name: string;
  material: number;
  material_name: string;
  material_unit: string;
  system_quantity: string;
  actual_quantity: string;
  difference_quantity: string;
  unit_cost_snapshot: string;
  difference_value_uzs: string;
  date: string;
  notes: string;
  is_cancelled: boolean;
  cancel_reason: string;
  created_at: string;
  created_by_name: string;
}

export interface AccountingReportResponse {
  report: "osv" | "akt_sverki" | "kassa_kitobi";
  title: string;
  headers: string[];
  rows: (string | number)[][];
  total_row: (string | number)[];
  money_cols: number[];
}

export interface GlobalSearchHit {
  kind: "document" | "income" | "supplier" | "material" | "debtor" | "brigade";
  id: number;
  title: string;
  subtitle: string;
  route: string;
}
