import type { BudgetEntry } from './types';

export function isoToday(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function parseIsoDate(iso: string): Date {
  // Interpret as local date.
  const [y, m, d] = iso.split('-').map((n) => Number(n));
  return new Date(y, (m || 1) - 1, d || 1);
}

export function yearOf(iso: string): number {
  return parseIsoDate(iso).getFullYear();
}

export function monthOf(iso: string): number {
  return parseIsoDate(iso).getMonth() + 1; // 1-12
}

export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    // fallback
    return `${currency} ${amount.toFixed(2)}`;
  }
}

export function safeNumber(value: string): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function sumBy(entries: BudgetEntry[], key: 'income' | 'hours'): number {
  return entries.reduce((acc, e) => acc + (Number.isFinite(e[key]) ? e[key] : 0), 0);
}

export function avgHourly(totalIncome: number, totalHours: number): number {
  if (totalHours <= 0) return 0;
  return totalIncome / totalHours;
}
