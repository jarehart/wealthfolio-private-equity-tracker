import Papa from 'papaparse';
import { z } from 'zod';
import { canonicalDecimal, currencyCode, decimalUnits, positiveDecimal, validDate } from '../shared/addon-values.ts';

export const instruments = ['Common equity', 'Preferred equity', 'SAFE', 'Convertible note', 'Debt', 'Revenue share', 'Other'] as const;
export const statuses = ['Active', 'Exited', 'Failed', 'Unknown'] as const;

const date = z.string().refine(validDate, 'Enter a valid date.');
const decimal = z.string().regex(positiveDecimal, 'Use a nonnegative decimal without currency symbols or grouping separators.')
  .transform(canonicalDecimal).nullable();
const text = (limit: number) => z.string().trim().max(limit).transform((value) => value || null).nullable();
const identity = z.object({
  positionId: z.string().trim().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/, 'Use up to 64 letters, numbers, dots, underscores, or hyphens.'),
  issuer: z.string().trim().min(1).max(100),
  round: z.string().trim().min(1).max(100),
  instrument: z.enum(instruments),
  currency: z.string().trim().toUpperCase().regex(currencyCode, 'Use a three-letter currency code.'),
});

const snapshot = z.object({
  asOf: date,
  investmentDate: date.nullable(),
  units: decimal,
  cost: decimal,
  estimatedValue: decimal,
  realizedProceeds: decimal,
  status: z.enum(statuses),
  platform: text(80),
  source: text(120),
  document: text(200),
  notes: text(300),
}).refine((row) => row.investmentDate === null || row.investmentDate <= row.asOf, {
  message: 'Investment date must be on or before the record date.', path: ['investmentDate'],
});

const position = identity.extend({
  assetId: z.string().min(1).nullable(),
  history: z.array(snapshot).min(1),
});
const saved = z.object({ version: z.literal(1), positions: z.array(position) });

type Identity = z.infer<typeof identity>;
export type Snapshot = z.infer<typeof snapshot>;
export type Position = z.infer<typeof position>;
type Draft = Identity & Snapshot;
export type Positions = z.infer<typeof saved>;
export type PreviewRow = {
  number: number;
  draft: Draft;
  previous?: Snapshot;
  result: 'New position' | 'New date' | 'Already saved' | 'Replace saved date' | 'Repeated row';
};
type Preview = { rows: PreviewRow[]; errors: string[] };
export const optionalColumns = ['investmentDate', 'units', 'cost', 'estimatedValue', 'realizedProceeds',
  'status', 'platform', 'source', 'document', 'notes'] as const;
const requiredColumns = ['positionId', 'issuer', 'round', 'instrument', 'currency', 'asOf'] as const;
export const csvColumns = [...requiredColumns, ...optionalColumns];
type Fields = Partial<Record<string, string>>;

export function readPositions(raw: string | null): Positions {
  return raw === null ? { version: 1, positions: [] } : saved.parse(JSON.parse(raw));
}

function rowIssue(error: z.ZodError) {
  const issue = error.issues[0];
  return `${issue.path.join('.')}: ${issue.message}`;
}

function parseDraft(fields: Fields) {
  const input = Object.fromEntries(csvColumns.map((column) => [column, fields[column]?.trim() || null]));
  const parsedIdentity = identity.safeParse(input);
  if (!parsedIdentity.success) throw new Error(rowIssue(parsedIdentity.error));
  const parsedSnapshot = snapshot.safeParse({ ...input, status: input.status ?? 'Unknown' });
  if (!parsedSnapshot.success) throw new Error(rowIssue(parsedSnapshot.error));
  const row = { ...parsedIdentity.data, ...parsedSnapshot.data };
  if (row.units !== null && (row.instrument === 'SAFE' || row.instrument === 'Debt' || row.instrument === 'Revenue share')) {
    throw new Error('units: Leave units blank for SAFE, debt, or revenue share records.');
  }
  return row;
}

function sameIdentity(left: Identity, right: Identity) {
  return left.issuer === right.issuer && left.round === right.round &&
    left.instrument === right.instrument && left.currency === right.currency;
}

function sameSnapshot(left: Snapshot, right: Snapshot) {
  return left.asOf === right.asOf && optionalColumns.every((column) => left[column] === right[column]);
}

export function previewPositions(inputs: { fields: Fields; number: number }[], current: Positions): Preview {
  const rows: PreviewRow[] = [];
  const errors: string[] = [];
  const existing = new Map(current.positions.map((position) => [position.positionId, position]));
  const seenPositions = new Map<string, Identity>();
  const seenDates = new Map<string, Snapshot>();
  for (const { fields, number } of inputs) {
    try {
      const draft = parseDraft(fields);
      const position = existing.get(draft.positionId);
      const other = position ?? seenPositions.get(draft.positionId);
      if (other && !sameIdentity(other, draft)) {
        throw new Error('This position ID already identifies a different issuer, round, instrument, or currency. Use a separate ID or match the saved details.');
      }
      const dateKey = `${draft.positionId}:${draft.asOf}`;
      const previous = seenDates.get(dateKey);
      const recorded = position?.history.find((item) => item.asOf === draft.asOf);
      if (previous && !sameSnapshot(previous, draft)) throw new Error('The file lists different values for the same position and date.');
      const result = previous ? 'Repeated row' : recorded ? sameSnapshot(recorded, draft) ? 'Already saved' : 'Replace saved date'
        : other ? 'New date' : 'New position';
      rows.push({ draft, number, result, previous: result === 'Replace saved date' ? recorded : undefined });
      seenPositions.set(draft.positionId, draft);
      seenDates.set(dateKey, draft);
    } catch (cause) {
      errors.push(`Row ${number} · ${cause instanceof Error ? cause.message : 'Invalid record.'}`);
    }
  }
  return { rows, errors };
}

export const maxCsvBytes = 1_000_000;

export function readPositionCsv(csv: string) {
  if (csv.length > maxCsvBytes) throw new Error('Choose a CSV smaller than 1 MB.');
  const parsed = Papa.parse<string[]>(csv.replace(/^\uFEFF/, ''), { delimiter: ',', skipEmptyLines: 'greedy' });
  if (parsed.errors.length) throw new Error('Could not read the CSV. Check quoted fields and commas.');
  const [header, ...lines] = parsed.data;
  const headers = header?.map((cell) => cell.trim()) ?? [];
  const missing = requiredColumns.filter((column) => !headers.includes(column));
  if (missing.length) throw new Error(`Required CSV columns missing · ${missing.join(', ')}`);
  const unknown = headers.filter((column) => !csvColumns.some((allowed) => allowed === column));
  if (unknown.length || new Set(headers).size < headers.length) {
    throw new Error('Use the template header names once each. Remove or map extra columns.');
  }
  if (!lines.length) throw new Error('The CSV has a header and no investment rows.');
  if (lines.length > 1000) throw new Error('Split files into batches of 1,000 rows or fewer.');
  return lines.map((line, index) => {
    if (line.length !== headers.length) throw new Error(`CSV row ${index + 2} has a different number of fields than the header.`);
    return { number: index + 2, fields: Object.fromEntries(headers.map((label, column) => [label, line[column]])) };
  });
}

export function mergePositions(current: Positions, preview: Preview, replaceConfirmed: boolean): Positions {
  if (preview.errors.length) throw new Error('Resolve the rows with errors and run the preview again.');
  if (!replaceConfirmed && preview.rows.some(({ result }) => result === 'Replace saved date')) {
    throw new Error('Confirm the replacement of existing dates before saving.');
  }
  const positions = new Map(current.positions.map((item) => [item.positionId, item]));
  for (const { draft, result } of preview.rows) {
    if (result === 'Already saved' || result === 'Repeated row') continue;
    const { positionId, issuer, round, instrument, currency, ...record } = draft;
    const item = positions.get(positionId) ?? { positionId, issuer, round, instrument, currency, assetId: null, history: [] };
    const history = [...item.history.filter(({ asOf }) => asOf !== record.asOf), record];
    history.sort((left, right) => right.asOf.localeCompare(left.asOf));
    positions.set(positionId, { ...item, history });
  }
  return { version: 1, positions: [...positions.values()] };
}

export const amounts = { cost: 'Cost basis', estimatedValue: 'Reported estimate', realizedProceeds: 'Realized proceeds' } as const;
export type Amount = keyof typeof amounts;
export const amountKeys = Object.keys(amounts) as Amount[];

export function knownAmount(position: Position, amount: Amount) {
  const record = position.history.find((record) => record[amount] !== null);
  return record ? { value: decimalUnits(record[amount]!), asOf: record.asOf } : null;
}

export function portfolioTotals(positions: Position[]) {
  const totals = new Map<string, { positions: number; amounts: Record<Amount, { total: bigint; known: number }> }>();
  for (const position of positions) {
    const byCurrency = totals.get(position.currency) ?? {
      positions: 0, amounts: { cost: { total: 0n, known: 0 }, estimatedValue: { total: 0n, known: 0 }, realizedProceeds: { total: 0n, known: 0 } },
    };
    byCurrency.positions += 1;
    for (const key of amountKeys) {
      const value = knownAmount(position, key);
      if (!value) continue;
      byCurrency.amounts[key].known += 1;
      byCurrency.amounts[key].total += value.value;
    }
    totals.set(position.currency, byCurrency);
  }
  return [...totals].sort(([left], [right]) => left.localeCompare(right));
}

export function isStaleMark(date: string, today: string) {
  return Date.parse(today) - Date.parse(date) > 365 * 86_400_000;
}
