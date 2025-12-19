import type { BudgetEntry } from './types';

const KEY = 'weekly_budget_entries_v1';

export function loadEntries(): BudgetEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((x) => x as BudgetEntry)
      .filter(
        (e) =>
          e &&
          typeof e.id === 'string' &&
          (e.kind === 'daily' || e.kind === 'weekly') &&
          typeof e.date === 'string' &&
          typeof e.hours === 'number' &&
          typeof e.income === 'number' &&
          typeof e.createdAt === 'number'
      );
  } catch {
    return [];
  }
}

export function saveEntries(entries: BudgetEntry[]) {
  localStorage.setItem(KEY, JSON.stringify(entries));
}
