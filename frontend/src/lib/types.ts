export interface User {
  id: number;
  name: string;
  email: string;
  created_at: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface Category {
  id: number;
  name: string;
  kind: "expense" | "income" | "transfer";
  color: string;
}

export interface BankAccount {
  id: number;
  name: string;
  bank_name: string;
  account_last4: string | null;
  created_at: string;
}

export interface TransactionSplitInfo {
  id: number;
  total_paise: number;
  my_share_paise: number;
  others_total_paise: number;
}

export type TransactionType = "expense" | "income" | "transfer" | "refund";
export type Direction = "debit" | "credit";

export interface Transaction {
  id: number;
  date: string;
  description_raw: string;
  description_clean: string;
  merchant: string;
  amount_paise: number;
  direction: Direction;
  transaction_type: TransactionType;
  category: Category;
  is_excluded: boolean;
  is_manual: boolean;
  account_id: number;
  account_name: string;
  split: TransactionSplitInfo | null;
  created_at: string;
}

export interface TransactionList {
  items: Transaction[];
  total: number;
  limit: number;
  offset: number;
  months: string[];
}

export interface MonthTotals {
  total_spent_paise: number;
  total_income_paise: number;
  net_paise: number;
  transaction_count: number;
  split_recovered_paise: number;
}

export interface PreviousMonthTotals {
  month: string;
  total_spent_paise: number;
  total_income_paise: number;
  net_paise: number;
}

export interface CategorySpend {
  category_id: number;
  name: string;
  color: string;
  amount_paise: number;
  percentage: number;
  transaction_count: number;
}

export interface MerchantSpend {
  merchant: string;
  category_name: string;
  category_color: string;
  amount_paise: number;
  transaction_count: number;
  percentage: number;
}

export interface DailySpend {
  date: string;
  amount_paise: number;
}

export interface Dashboard {
  month: string;
  current_month: string;
  months: string[];
  summary: MonthTotals;
  previous: PreviousMonthTotals;
  categories: CategorySpend[];
  merchants: MerchantSpend[];
  daily: DailySpend[];
  recent_transactions: Transaction[];
  uncategorised_count: number;
  owed_to_you_paise: number;
}

export interface ImportRow {
  row_index: number;
  date: string;
  description_raw: string;
  description_clean: string;
  merchant: string;
  amount_paise: number;
  direction: Direction;
  category_id: number;
  category_name: string;
  category_color: string;
  transaction_type: TransactionType;
  is_excluded: boolean;
  duplicate: boolean;
}

export interface ImportRecord {
  id: number;
  account_id: number;
  account_name: string;
  filename: string;
  file_type: string;
  bank_name: string | null;
  status: "review" | "completed" | "cancelled" | "failed";
  row_count: number;
  debit_count: number;
  credit_count: number;
  imported_count: number;
  skipped_count: number;
  duplicate_count: number;
  total_debit_paise: number;
  total_credit_paise: number;
  error_message: string | null;
  created_at: string;
  committed_at: string | null;
}

export interface ImportPreview extends ImportRecord {
  rows: ImportRow[];
  parser: string | null;
}

export interface ImportCommitResult {
  imported_count: number;
  skipped_count: number;
  import_record: ImportRecord;
}

export interface SplitShare {
  id: number;
  member_name: string;
  is_me: boolean;
  share_paise: number;
}

export interface Split {
  id: number;
  transaction_id: number;
  transaction_date: string;
  merchant: string;
  description: string;
  category_name: string;
  category_color: string;
  total_paise: number;
  note: string;
  shares: SplitShare[];
  my_share_paise: number;
  others_total_paise: number;
  created_at: string;
}

export interface PersonBalance {
  person_name: string;
  owed_paise: number;
  settled_paise: number;
  balance_paise: number;
}

export interface Settlement {
  id: number;
  person_name: string;
  amount_paise: number;
  date: string;
  note: string;
  created_at: string;
}

export interface Balances {
  total_outstanding_paise: number;
  total_split_paise: number;
  total_my_share_paise: number;
  total_others_share_paise: number;
  total_settled_paise: number;
  people: PersonBalance[];
  settlements: Settlement[];
}
