import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { BudgetEntry, EntryKind } from './types';
import { loadEntries, saveEntries } from './storage';
import {
  avgHourly,
  formatMoney,
  isoToday,
  monthOf,
  safeNumber,
  sumBy,
  yearOf,
} from './utils';

type Tab = 'add' | 'entries';

function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    // @ts-expect-error randomUUID exists in modern browsers
    return crypto.randomUUID();
  }
  return `id_${Math.random().toString(16).slice(2)}_${Date.now().toString(16)}`;
}

function monthLabel(m: number): string {
  const d = new Date(2025, Math.max(0, Math.min(11, m - 1)), 1);
  return d.toLocaleString(undefined, { month: 'long' });
}

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

export default function App() {
  const [entries, setEntries] = useState<BudgetEntry[]>(() => loadEntries().sort((a, b) => b.createdAt - a.createdAt));
  const [tab, setTab] = useState<Tab>('add');
  const [currency, setCurrency] = useState<string>(() => localStorage.getItem('weekly_budget_currency_v1') || 'ARS');

  const todayIso = isoToday();
  const defaultYear = yearOf(todayIso);
  const defaultMonth = monthOf(todayIso);

  const years = useMemo(() => {
    const s = new Set<number>([defaultYear]);
    for (const e of entries) s.add(yearOf(e.date));
    return Array.from(s).sort((a, b) => b - a);
  }, [entries, defaultYear]);

  const [selectedYear, setSelectedYear] = useState<number>(defaultYear);
  const [selectedMonth, setSelectedMonth] = useState<number>(defaultMonth);

  useEffect(() => {
    saveEntries(entries);
  }, [entries]);

  useEffect(() => {
    localStorage.setItem('weekly_budget_currency_v1', currency);
  }, [currency]);

  const filteredMonthEntries = useMemo(() => {
    return entries.filter((e) => yearOf(e.date) === selectedYear && monthOf(e.date) === selectedMonth);
  }, [entries, selectedMonth, selectedYear]);

  const filteredYearEntries = useMemo(() => {
    return entries.filter((e) => yearOf(e.date) === selectedYear);
  }, [entries, selectedYear]);

  const totals = useMemo(() => {
    const monthIncome = sumBy(filteredMonthEntries, 'income');
    const monthHours = sumBy(filteredMonthEntries, 'hours');
    const yearIncome = sumBy(filteredYearEntries, 'income');
    const yearHours = sumBy(filteredYearEntries, 'hours');
    const allIncome = sumBy(entries, 'income');
    const allHours = sumBy(entries, 'hours');
    return {
      monthIncome,
      monthHours,
      monthRate: avgHourly(monthIncome, monthHours),
      yearIncome,
      yearHours,
      yearRate: avgHourly(yearIncome, yearHours),
      allIncome,
      allHours,
      allRate: avgHourly(allIncome, allHours),
    };
  }, [currency, entries, filteredMonthEntries, filteredYearEntries]);

  const [kind, setKind] = useState<EntryKind>('daily');
  const [date, setDate] = useState<string>(todayIso);
  const [hours, setHours] = useState<string>('');
  const [income, setIncome] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  const [error, setError] = useState<string>('');

  function noteForKind(k: EntryKind) {
    return k === 'daily'
      ? 'Ingreso diario: carga una fecha puntual.'
      : 'Ingreso semanal: la fecha se interpreta como “inicio de semana”.';
  }

  function resetForm(keepKind = true) {
    if (!keepKind) setKind('daily');
    setDate(todayIso);
    setHours('');
    setIncome('');
    setNotes('');
    setError('');
  }

  function addEntry() {
    setError('');
    const h = safeNumber(hours);
    const inc = safeNumber(income);

    if (!date || date.length !== 10) {
      setError('Ingresá una fecha válida (YYYY-MM-DD).');
      return;
    }
    if (h < 0 || inc < 0) {
      setError('Horas e ingresos deben ser valores positivos.');
      return;
    }
    if (h === 0 && inc === 0) {
      setError('Cargá al menos horas o ingresos.');
      return;
    }

    const entry: BudgetEntry = {
      id: uid(),
      kind,
      date,
      hours: h,
      income: inc,
      notes: notes.trim() ? notes.trim() : undefined,
      createdAt: Date.now(),
    };

    setEntries((prev) => [entry, ...prev].sort((a, b) => b.createdAt - a.createdAt));
    // If user is adding into a different month/year, keep selection aligned
    setSelectedYear(yearOf(date));
    setSelectedMonth(monthOf(date));
    setTab('entries');
    resetForm(true);
  }

  function removeEntry(id: string) {
    setEntries((prev) => prev.filter((e) => e.id !== id));
  }

  function clearAll() {
    if (!confirm('¿Seguro que querés borrar todos los registros? Esta acción no se puede deshacer.')) return;
    setEntries([]);
  }

  function exportJson() {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      currency,
      entries,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `budget_export_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  function importJsonFile(file: File) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as any;
        if (!parsed || !Array.isArray(parsed.entries)) {
          alert('Archivo inválido: no se encontraron entradas.');
          return;
        }
        const incoming: BudgetEntry[] = parsed.entries
          .map((x: any) => x as BudgetEntry)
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

        const merged = mergeById(entries, incoming);
        setEntries(merged.sort((a, b) => b.createdAt - a.createdAt));
        if (typeof parsed.currency === 'string' && parsed.currency.length === 3) {
          setCurrency(parsed.currency.toUpperCase());
        }
        setTab('entries');
      } catch {
        alert('No se pudo importar: JSON inválido.');
      }
    };
    reader.readAsText(file);
  }

  return (
    <div className="min-h-screen">
      <TopBar currency={currency} setCurrency={setCurrency} />
      <main className="mx-auto max-w-6xl px-4 pb-12">
        <section className="mt-6 grid gap-4 lg:grid-cols-3">
          <SummaryCard
            title={`${capitalize(monthLabel(selectedMonth))} ${selectedYear}`}
            income={totals.monthIncome}
            hours={totals.monthHours}
            rate={totals.monthRate}
            currency={currency}
          />
          <SummaryCard
            title={`Año ${selectedYear}`}
            income={totals.yearIncome}
            hours={totals.yearHours}
            rate={totals.yearRate}
            currency={currency}
          />
          <SummaryCard
            title="Total histórico"
            income={totals.allIncome}
            hours={totals.allHours}
            rate={totals.allRate}
            currency={currency}
          />
        </section>

        <section className="mt-6 rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-xl font-semibold">Budget de ingresos y horas</h1>
              <p className="mt-1 text-sm text-slate-600">
                Cargá ingresos diarios o semanales, y obtené totales por mes y por año.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200">
                <label className="text-sm text-slate-600">Mes</label>
                <select
                  className="rounded-lg bg-white px-2 py-1 text-sm ring-1 ring-slate-200"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(clamp(Number(e.target.value), 1, 12))}
                >
                  {Array.from({ length: 12 }).map((_, idx) => {
                    const m = idx + 1;
                    return (
                      <option key={m} value={m}>
                        {capitalize(monthLabel(m))}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200">
                <label className="text-sm text-slate-600">Año</label>
                <select
                  className="rounded-lg bg-white px-2 py-1 text-sm ring-1 ring-slate-200"
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                >
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <button
                  className={tabBtn(tab === 'add')}
                  onClick={() => setTab('add')}
                >
                  Agregar
                </button>
                <button
                  className={tabBtn(tab === 'entries')}
                  onClick={() => setTab('entries')}
                >
                  Registros
                </button>
              </div>
            </div>
          </div>

          <div className="p-4">
            {tab === 'add' ? (
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200">
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-semibold">Nuevo registro</h2>
                      <span className="text-xs text-slate-600">{noteForKind(kind)}</span>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Tipo">
                        <div className="flex items-center gap-2">
                          <RadioPill
                            checked={kind === 'daily'}
                            onClick={() => setKind('daily')}
                            label="Diario"
                          />
                          <RadioPill
                            checked={kind === 'weekly'}
                            onClick={() => setKind('weekly')}
                            label="Semanal"
                          />
                        </div>
                      </Field>

                      <Field label={kind === 'daily' ? 'Fecha' : 'Inicio de semana'}>
                        <input
                          className={inputCls()}
                          type="date"
                          value={date}
                          onChange={(e) => setDate(e.target.value)}
                        />
                      </Field>

                      <Field label="Horas trabajadas">
                        <input
                          className={inputCls()}
                          inputMode="decimal"
                          placeholder="Ej: 8"
                          value={hours}
                          onChange={(e) => setHours(e.target.value)}
                        />
                      </Field>

                      <Field label={`Ingreso (${currency})`}>
                        <input
                          className={inputCls()}
                          inputMode="decimal"
                          placeholder="Ej: 45000"
                          value={income}
                          onChange={(e) => setIncome(e.target.value)}
                        />
                      </Field>
                    </div>

                    <Field label="Notas (opcional)">
                      <textarea
                        className={inputCls('min-h-[96px] resize-y')}
                        placeholder="Cliente, proyecto, tarifa, observaciones..."
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                      />
                    </Field>

                    {error ? (
                      <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700 ring-1 ring-red-200">
                        {error}
                      </div>
                    ) : null}

                    <div className="flex flex-wrap gap-2">
                      <button className={primaryBtn()} onClick={addEntry}>
                        Guardar
                      </button>
                      <button className={secondaryBtn()} onClick={() => resetForm(true)}>
                        Limpiar
                      </button>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
                  <h2 className="text-base font-semibold">Atajos útiles</h2>
                  <ul className="mt-3 space-y-2 text-sm text-slate-700">
                    <li>
                      <span className="font-medium">Ingreso semanal:</span> cargá el total de la semana en una sola línea.
                    </li>
                    <li>
                      <span className="font-medium">Exportar/Importar:</span> usalo como backup o para mover tus datos.
                    </li>
                    <li>
                      <span className="font-medium">Totales:</span> el panel superior siempre refleja el mes/año seleccionados.
                    </li>
                  </ul>

                  <div className="mt-4 flex flex-wrap gap-2">
                    <button className={secondaryBtn()} onClick={exportJson}>
                      Exportar JSON
                    </button>
                    <button
                      className={secondaryBtn()}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      Importar JSON
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="application/json"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) importJsonFile(f);
                        e.currentTarget.value = '';
                      }}
                    />
                    <button className={dangerBtn()} onClick={clearAll}>
                      Borrar todo
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <EntriesView
                currency={currency}
                monthEntries={filteredMonthEntries}
                yearEntries={filteredYearEntries}
                selectedMonth={selectedMonth}
                selectedYear={selectedYear}
                onRemove={removeEntry}
                onExport={exportJson}
                onImport={() => fileInputRef.current?.click()}
                fileInput={
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) importJsonFile(f);
                      e.currentTarget.value = '';
                    }}
                  />
                }
              />
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

function mergeById(existing: BudgetEntry[], incoming: BudgetEntry[]): BudgetEntry[] {
  const map = new Map<string, BudgetEntry>();
  for (const e of existing) map.set(e.id, e);
  for (const e of incoming) map.set(e.id, e);
  return Array.from(map.values());
}

function capitalize(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

function tabBtn(active: boolean) {
  return `rounded-xl px-3 py-2 text-sm font-medium ring-1 transition ${
    active
      ? 'bg-slate-900 text-white ring-slate-900'
      : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'
  }`;
}

function inputCls(extra = '') {
  return `w-full rounded-xl bg-white px-3 py-2 text-sm ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-400 ${extra}`;
}

function primaryBtn() {
  return 'rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white ring-1 ring-slate-900 hover:bg-slate-800';
}

function secondaryBtn() {
  return 'rounded-xl bg-white px-4 py-2 text-sm font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50';
}

function dangerBtn() {
  return 'rounded-xl bg-red-600 px-4 py-2 text-sm font-medium text-white ring-1 ring-red-600 hover:bg-red-500';
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="mb-1 text-xs font-medium text-slate-700">{label}</div>
      {children}
    </label>
  );
}

function RadioPill({
  checked,
  onClick,
  label,
}: {
  checked: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-xl px-3 py-2 text-sm ring-1 transition ${
        checked
          ? 'bg-slate-900 text-white ring-slate-900'
          : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'
      }`}
    >
      {label}
    </button>
  );
}

function SummaryCard({
  title,
  income,
  hours,
  rate,
  currency,
}: {
  title: string;
  income: number;
  hours: number;
  rate: number;
  currency: string;
}) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <div className="text-sm font-semibold text-slate-900">{title}</div>
      <div className="mt-3 grid grid-cols-3 gap-3">
        <Metric label="Ingresos" value={formatMoney(income, currency)} />
        <Metric label="Horas" value={formatNumber(hours)} />
        <Metric label="$/hora" value={formatMoney(rate, currency)} />
      </div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
      <div className="text-xs text-slate-600">{label}</div>
      <div className="mt-1 text-sm font-semibold text-slate-900">{value}</div>
    </div>
  );
}

function formatNumber(n: number): string {
  try {
    return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n);
  } catch {
    return n.toFixed(2);
  }
}

function EntriesView({
  currency,
  monthEntries,
  yearEntries,
  selectedMonth,
  selectedYear,
  onRemove,
  onExport,
  onImport,
  fileInput,
}: {
  currency: string;
  monthEntries: BudgetEntry[];
  yearEntries: BudgetEntry[];
  selectedMonth: number;
  selectedYear: number;
  onRemove: (id: string) => void;
  onExport: () => void;
  onImport: () => void;
  fileInput: React.ReactNode;
}) {
  const [scope, setScope] = useState<'month' | 'year'>('month');
  const list = scope === 'month' ? monthEntries : yearEntries;

  return (
    <div className="grid gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <button className={tabBtn(scope === 'month')} onClick={() => setScope('month')}>
            Mes
          </button>
          <button className={tabBtn(scope === 'year')} onClick={() => setScope('year')}>
            Año
          </button>
          <span className="ml-1 text-sm text-slate-600">
            {scope === 'month'
              ? `${capitalize(monthLabel(selectedMonth))} ${selectedYear}`
              : `Año ${selectedYear}`}
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          <button className={secondaryBtn()} onClick={onExport}>
            Exportar JSON
          </button>
          <button className={secondaryBtn()} onClick={onImport}>
            Importar JSON
          </button>
          {fileInput}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
        <div className="grid grid-cols-12 border-b border-slate-200 bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-700">
          <div className="col-span-2">Fecha</div>
          <div className="col-span-2">Tipo</div>
          <div className="col-span-2 text-right">Horas</div>
          <div className="col-span-3 text-right">Ingreso</div>
          <div className="col-span-2">Notas</div>
          <div className="col-span-1 text-right"> </div>
        </div>

        {list.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-600">No hay registros para este período.</div>
        ) : (
          <div className="divide-y divide-slate-200">
            {list.map((e) => (
              <div key={e.id} className="grid grid-cols-12 items-start gap-2 px-4 py-3 text-sm">
                <div className="col-span-2 font-medium text-slate-900">{e.date}</div>
                <div className="col-span-2">
                  <span className="rounded-lg bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-200">
                    {e.kind === 'daily' ? 'Diario' : 'Semanal'}
                  </span>
                </div>
                <div className="col-span-2 text-right tabular-nums">{formatNumber(e.hours)}</div>
                <div className="col-span-3 text-right tabular-nums">{formatMoney(e.income, currency)}</div>
                <div className="col-span-2 truncate text-slate-700" title={e.notes || ''}>
                  {e.notes || '—'}
                </div>
                <div className="col-span-1 text-right">
                  <button
                    className="rounded-lg bg-white px-2 py-1 text-xs font-semibold text-red-600 ring-1 ring-red-200 hover:bg-red-50"
                    onClick={() => onRemove(e.id)}
                    title="Eliminar"
                  >
                    Eliminar
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function TopBar({
  currency,
  setCurrency,
}: {
  currency: string;
  setCurrency: (c: string) => void;
}) {
  return (
    <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="h-10 w-10 rounded-2xl bg-slate-900"></div>
          <div>
            <div className="text-sm font-semibold">Weekly Budget</div>
            <div className="text-xs text-slate-600">Ingresos & horas</div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-600">Moneda</span>
          <select
            className="rounded-xl bg-white px-3 py-2 text-sm ring-1 ring-slate-200"
            value={currency}
            onChange={(e) => setCurrency(e.target.value.toUpperCase())}
          >
            <option value="ARS">ARS</option>
            <option value="USD">USD</option>
            <option value="EUR">EUR</option>
            <option value="AUD">AUD</option>
            <option value="GBP">GBP</option>
          </select>
        </div>
      </div>
    </header>
  );
}
