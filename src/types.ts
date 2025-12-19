export type EntryKind = 'daily' | 'weekly';

export type BudgetEntry = {
  id: string;
  kind: EntryKind;
  /** ISO date (YYYY-MM-DD). For weekly entries, this is the week start date. */
  date: string;
  hours: number;
  income: number;
  notes?: string;
  createdAt: number;
};
