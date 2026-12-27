import { useEffect, useRef, useState } from 'react';
import { decimalUnits, formatUnits, todayUtc } from '../shared/addon-values.ts';
import { amountKeys, amounts, csvColumns, instruments, maxCsvBytes, readPositionCsv, statuses, type Position, type PreviewRow } from './positions.ts';

export type InputRow = ReturnType<typeof readPositionCsv>[number];

export function ManualEntry({ position, busy, preview, invalidate }: {
  position?: Position; busy: boolean; preview: (rows: InputRow[]) => void; invalidate: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  return <form ref={form} onChange={invalidate} onSubmit={(event) => event.preventDefault()}>
    <div className="grid">
      <label>Position ID<input name="positionId" defaultValue={position?.positionId} readOnly={Boolean(position)} placeholder="meadow-seed" />
        <span className="muted">Reuse this ID for later records for the same round and instrument.</span>
      </label>
      <label>Issuer<input name="issuer" defaultValue={position?.issuer} readOnly={Boolean(position)} placeholder="Company name" /></label>
      <label>Round or offering<input name="round" defaultValue={position?.round} readOnly={Boolean(position)} placeholder="Seed" /></label>
      <label>Instrument<select name="instrument" defaultValue={position?.instrument ?? 'Common equity'} disabled={Boolean(position)}>
        {instruments.map((name) => <option key={name}>{name}</option>)}
      </select></label>
      <label>Currency<input name="currency" defaultValue={position?.currency ?? 'USD'} readOnly={Boolean(position)} maxLength={3} /></label>
      <label>Record date<input name="asOf" type="date" defaultValue={todayUtc()} /></label>
      <label>Investment date<input name="investmentDate" type="date" /></label>
      <label>Status<select name="status" defaultValue={position?.history[0]?.status ?? 'Unknown'}>
        {statuses.map((name) => <option key={name}>{name}</option>)}
      </select></label>
      <label>Units<input name="units" inputMode="decimal" />
        <span className="muted">Leave blank for SAFE, debt, and revenue share.</span>
      </label>
      <label>Cost basis<input name="cost" inputMode="decimal" /></label>
      <label>Reported estimate<input name="estimatedValue" inputMode="decimal" /></label>
      <label>Cumulative realized proceeds<input name="realizedProceeds" inputMode="decimal" /></label>
      <label>Platform<input name="platform" placeholder="Direct, Wefunder, or another provider" /></label>
      <label>Source<input name="source" placeholder="Investor update or signed agreement" /></label>
      <label>Document reference<input name="document" placeholder="Private filename or reference" /></label>
      <label>Notes<textarea name="notes" rows={2} maxLength={300} /></label>
    </div>
    <p className="muted">Leave an unknown amount blank. Enter zero when the source reports zero.</p>
    <button type="button" className="primary" disabled={busy} onClick={() => {
      if (!form.current) return;
      const fields = Object.fromEntries(new FormData(form.current)) as Record<string, string>;
      if (position) fields.instrument = position.instrument;
      preview([{ fields, number: 1 }]);
    }}>Preview record</button>
  </form>;
}

export function CsvEntry({ busy, preview, invalidate, showError }: {
  busy: boolean; preview: (rows: InputRow[]) => void; invalidate: () => void; showError: (message: string) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [reading, setReading] = useState(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  async function read() {
    if (!file || reading) return;
    setReading(true);
    invalidate();
    try {
      if (file.size > maxCsvBytes) throw new Error('Choose a CSV smaller than 1 MB.');
      const source = await file.text();
      if (mounted.current) preview(readPositionCsv(source));
    } catch (cause) {
      if (mounted.current) showError(cause instanceof Error ? cause.message : 'Could not open this file.');
    } finally {
      if (mounted.current) setReading(false);
    }
  }
  return <>
    <p>Choose a CSV from your computer. Use the column names below to map an export or enter figures from a statement.</p>
    <details className="panel">
      <summary>CSV template columns</summary>
      <pre className="table" tabIndex={0}>{csvColumns.join(',')}</pre>
      <p className="muted">Required columns run from positionId through asOf. Use YYYY-MM-DD dates, three-letter currencies, and plain decimals. Enter instruments as {instruments.join(', ')}. Proceeds are cumulative per position.</p>
    </details>
    <div className="toolbar">
      <label>Choose an investment CSV file<input type="file" accept=".csv,text/csv" disabled={busy || reading} onChange={(event) => {
        setFile(event.target.files?.[0] ?? null);
        invalidate();
      }} /></label>
      <button type="button" className="primary" disabled={!file || busy || reading} onClick={read}>
        {reading ? 'Reading CSV…' : 'Preview CSV'}
      </button>
    </div>
  </>;
}

export function PositionsPreview({ rows }: { rows: PreviewRow[] }) {
  return <div className="table" role="region" aria-label="Scrollable preview records" tabIndex={0}>
    <table><thead><tr>
      <th>Row</th><th>Position</th><th>As of</th><th>Units</th>
      {amountKeys.map((key) => <th key={key}>{amounts[key]}</th>)}<th>Result</th>
    </tr></thead><tbody>{rows.map(({ number, draft, result, previous }) => <tr key={number}>
      <td>{number}</td><th scope="row">{draft.issuer} · {draft.round}<div className="muted">{draft.instrument} · {draft.positionId}</div></th>
      <td>{draft.asOf}</td><td>{draft.units ?? 'Unavailable'}
        {previous && previous.units !== draft.units && <div className="muted">Previously saved · {previous.units ?? 'Unavailable'}</div>}
      </td>
      {amountKeys.map((key) => <td className="amount" key={key}>
        {formatUnits(draft[key] === null ? null : decimalUnits(draft[key]), draft.currency)}
        {previous && previous[key] !== draft[key] && <div className="muted">Previously saved · {
          formatUnits(previous[key] === null ? null : decimalUnits(previous[key]), draft.currency)
        }</div>}
      </td>)}
      <td>{result}</td>
    </tr>)}</tbody></table>
  </div>;
}
