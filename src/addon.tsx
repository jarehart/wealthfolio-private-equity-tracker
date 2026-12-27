import type { AddonContext, AlternativeAssetHolding } from '@wealthfolio/addon-sdk';
import { useEffect, useRef, useState } from 'react';
import { Attribution } from '../shared/attribution.tsx';
import { decimalUnits, formatUnits, storedJson, todayUtc } from '../shared/addon-values.ts';
import { CsvEntry, ManualEntry, PositionsPreview, type InputRow } from './entry.tsx';
import {
  amountKeys, amounts, isStaleMark, knownAmount, mergePositions, portfolioTotals, previewPositions, readPositions,
  type Position, type Positions,
} from './positions.ts';
import '../shared/addon-layout.css';

type Api = AddonContext['api'];
type Asset = Pick<AlternativeAssetHolding, 'id' | 'name' | 'kind' | 'currency'>;
const storageKey = 'private-positions-v1';

function Portfolio({ positions, assets, selectedId, select }: {
  positions: Position[]; assets: Asset[] | null; selectedId: string; select: (id: string) => void;
}) {
  const assetNames = new Map(assets?.map(({ id, name }) => [id, name]));
  const today = todayUtc();
  return <section className="panel" aria-label="Private investment portfolio">
    <h2>Portfolio</h2>
    <p className="muted">Amounts use each position’s latest supplied figure. Estimates come from your sources and have separate dates.</p>
    {portfolioTotals(positions).map(([currency, current]) => <dl className="metrics" key={currency}>
      {amountKeys.map((key) => <div key={key}>
        <dt>{currency} {amounts[key].toLowerCase()}</dt>
        <dd>{formatUnits(current.amounts[key].known ? current.amounts[key].total : null, currency)}</dd>
        <div className="muted">{current.amounts[key].known} of {current.positions} positions reported</div>
      </div>)}
    </dl>)}
    <div className="table" role="region" aria-label="Scrollable positions" tabIndex={0}>
      <table><thead><tr><th>Position</th><th>Status</th><th>Wealthfolio asset</th>
        {amountKeys.map((key) => <th key={key}>{amounts[key]}</th>)}
      </tr></thead><tbody>{positions.map((position) => <tr key={position.positionId}>
        <th scope="row"><button type="button" aria-pressed={selectedId === position.positionId} onClick={() => select(position.positionId)}>
          {position.issuer} · {position.round}
        </button><div className="muted">{position.instrument}{position.history[0].platform && ` · ${position.history[0].platform}`}</div></th>
        <td>{position.history[0].status}</td>
        <td>{position.assetId ? assetNames.get(position.assetId) ?? 'Linked asset unavailable' : 'Unlinked'}</td>
        {amountKeys.map((key) => {
          const known = knownAmount(position, key);
          return <td key={key}>
            <span className="amount">{formatUnits(known?.value ?? null, position.currency)}</span>
            {known && <div className="muted">{known.asOf}{key === 'estimatedValue' && isStaleMark(known.asOf, today) && ' · Stale mark'}</div>}
          </td>;
        })}
      </tr>)}</tbody></table>
    </div>
  </section>;
}

function PositionDetails({ position, assets, positions, busy, setLink, addDate }: {
  position: Position; assets: Asset[] | null; positions: Position[]; busy: boolean;
  setLink: (positionId: string, assetId: string | null) => void; addDate: () => void;
}) {
  const [assetId, setAsset] = useState(position.assetId ?? '');
  const options = assets?.filter(({ currency }) => currency === position.currency) ?? [];
  const missing = position.assetId && !options.some(({ id }) => id === position.assetId);
  const shared = assetId && positions.some((other) => other.positionId !== position.positionId && other.assetId === assetId);
  return <section className="panel" aria-label="Position details">
    <h2>{position.issuer} · {position.round}</h2>
    <p className="muted">{position.positionId} · {position.instrument} · {position.currency}</p>
    <div className="toolbar">
      <label>Existing Wealthfolio asset
        <select value={assetId} disabled={!assets} onChange={(event) => setAsset(event.target.value)}>
          <option value="">Unlinked</option>
          {missing && <option value={position.assetId ?? ''} disabled>Linked asset unavailable</option>}
          {options.map(({ id, name, kind }) => <option key={id} value={id}>{name} · {kind}</option>)}
        </select>
      </label>
      <button type="button" disabled={busy || !assets || (position.assetId ?? '') === assetId}
        onClick={() => setLink(position.positionId, assetId || null)}>Save asset link</button>
      <button type="button" disabled={busy} onClick={addDate}>Add dated record</button>
    </div>
    {!assets && <p className="muted">Wealthfolio assets are unavailable. You can still record investment figures.</p>}
    {assets && !options.length && <p className="muted">No alternative assets in {position.currency} are available in this profile.</p>}
    {shared && <p className="notice">Another position already links to this asset. Keep each round’s figures separate when linking both.</p>}
    <h3>Record history</h3>
    <div className="table" role="region" aria-label="Scrollable record history" tabIndex={0}>
      <table><thead><tr><th>As of</th><th>Units</th>{amountKeys.map((key) => <th key={key}>{amounts[key]}</th>)}
        <th>Source and notes</th></tr></thead>
        <tbody>{position.history.map((record) => <tr key={record.asOf}>
          <th scope="row">{record.asOf}<div className="muted">{record.status}</div></th><td>{record.units ?? 'Unavailable'}</td>
          {amountKeys.map((key) => <td key={key} className="amount">
            {formatUnits(record[key] === null ? null : decimalUnits(record[key]), position.currency)}
          </td>)}
          <td>{[record.source, record.platform, record.document, record.notes,
            record.investmentDate && `Invested ${record.investmentDate}`].filter(Boolean).join(' · ') || 'Unavailable'}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </section>;
}

function PrivateInvestments({ api }: { api: Api }) {
  const editor = useRef<HTMLElement>(null);
  const [state, setState] = useState<{ raw: string | null; value: Positions } | null>(null);
  const [assets, setAssets] = useState<Asset[] | null>(null);
  const [selectedId, setSelected] = useState('');
  const [draftId, setDraft] = useState('');
  const [mode, setMode] = useState<'manual' | 'csv' | null>(null);
  const [inputs, setInputs] = useState<InputRow[] | null>(null);
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true;
    api.storage.get(storageKey).then((raw) => {
      if (active) setState({ raw, value: readPositions(raw) });
    }).catch(() => { if (active) setError('Could not read saved investments in this profile.'); });
    api.alternativeAssets.getAll().then((items) => {
      if (active) setAssets(items.filter(({ kind }) => kind !== 'liability'));
    }).catch(() => {});
    return () => { active = false; };
  }, [api]);
  const positions = state?.value.positions ?? [];
  const selected = positions.find(({ positionId }) => positionId === selectedId);
  const draft = positions.find(({ positionId }) => positionId === draftId);
  const preview = state && inputs ? previewPositions(inputs, state.value) : null;
  const changes = preview?.rows.filter(({ result }) => result !== 'Already saved' && result !== 'Repeated row') ?? [];
  const replaces = changes.some(({ result }) => result === 'Replace saved date');

  function invalidate() {
    setInputs(null);
    setReplace(false);
    setError('');
    setNotice('');
  }

  function open(next: 'manual' | 'csv', id = '') {
    invalidate();
    setDraft(id);
    setMode(next);
    if (id) requestAnimationFrame(() => {
      editor.current?.focus({ preventScroll: true });
      editor.current?.scrollIntoView({ block: 'nearest' });
    });
  }

  async function update(change: (value: Positions) => Positions, message: string) {
    if (!state || busy) return false;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const raw = await api.storage.get(storageKey);
      if (state.raw !== raw) {
        setState({ raw, value: readPositions(raw) });
        setReplace(false);
        setError('Saved records changed. Review the refreshed records and try again.');
        return false;
      }
      const value = change(state.value);
      const output = storedJson(value);
      await api.storage.set(storageKey, output);
      setState({ raw: output, value });
      setNotice(message);
      return true;
    } catch (cause) {
      setError(cause instanceof Error && cause.message.includes('storage limit')
        ? cause.message : 'Could not save the change in Wealthfolio.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  function link(positionId: string, assetId: string | null) {
    void update((value) => ({
      ...value, positions: value.positions.map((item) => item.positionId === positionId ? { ...item, assetId } : item),
    }), assetId ? 'Wealthfolio asset linked.' : 'Wealthfolio asset link cleared.');
  }

  async function savePreview() {
    if (!preview || !changes.length || preview.errors.length || (replaces && !replace)) return;
    const message = changes.length === 1 ? 'Saved 1 investment record.' : `Saved ${changes.length} investment records.`;
    if (await update((value) => mergePositions(value, preview, replace), message)) {
      if (changes.length === 1) setSelected(changes[0].draft.positionId);
      setInputs(null);
      setReplace(false);
      setMode(null);
      setDraft('');
    }
  }

  return <main className="toolkit">
    <h1>Private Investments</h1>
    <p className="muted">Track private rounds, dated estimates, cost basis, and realized proceeds. Link records to assets already in Wealthfolio.</p>
    {error && <p className="notice" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    {!state && !error && <p role="status">Loading saved investment records…</p>}
    {state && <>
      <div className="toolbar" aria-label="Add investment records">
        <button type="button" className={!mode ? 'primary' : undefined} aria-pressed={mode === 'manual' && !draftId}
          disabled={busy} onClick={() => open('manual')}>Enter a record</button>
        <button type="button" aria-pressed={mode === 'csv'} disabled={busy} onClick={() => open('csv')}>Import CSV</button>
      </div>
      {mode && <section className="panel" ref={editor} tabIndex={-1} aria-label="Enter investment records">
        <h2>{mode === 'csv' ? 'Import an investment CSV' : draft ? `Add a record for ${draft.issuer} · ${draft.round}` : 'Enter an investment record'}</h2>
        {mode === 'manual' ? <ManualEntry key={draftId} position={draft} busy={busy} invalidate={invalidate}
          preview={(rows) => { invalidate(); setInputs(rows); }} />
          : <CsvEntry busy={busy} invalidate={invalidate} showError={setError}
            preview={(rows) => { invalidate(); setInputs(rows); }} />}
      </section>}
      {preview && <section className="panel" aria-label="Investment preview">
        <h2>Review investment records</h2>
        {preview.errors.length > 0 && <div className="notice" role="alert">
          <p>Correct these rows and run the preview again.</p><ul>{preview.errors.map((issue) => <li key={issue}>{issue}</li>)}</ul>
        </div>}
        {preview.rows.length > 0 && <PositionsPreview rows={preview.rows} />}
        {replaces && <label className="check"><input type="checkbox" checked={replace}
          onChange={(event) => setReplace(event.target.checked)} />Replace the saved dates marked in this preview</label>}
        {preview.errors.length === 0 && !changes.length && <p>All investment records are already saved.</p>}
        <button type="button" className="primary" disabled={busy || preview.errors.length > 0 || !changes.length || (replaces && !replace)}
          onClick={savePreview}>Save reviewed records</button>
      </section>}
      {positions.length > 0 ? <Portfolio positions={positions} assets={assets} selectedId={selectedId} select={setSelected} />
        : !mode && <p>Enter your first round or import a CSV to see the portfolio.</p>}
      {selected && <PositionDetails key={`${selected.positionId}:${selected.assetId}`} position={selected} assets={assets}
        positions={positions} busy={busy} setLink={link} addDate={() => open('manual', selected.positionId)} />}
    </>}
    <Attribution />
  </main>;
}

export default function enable(ctx: AddonContext) {
  ctx.router.add({
    id: 'private-investments', path: '/addons/family-toolkit-private-investments',
    title: 'Private Investments Tracker', component: () => <PrivateInvestments api={ctx.api} />,
  });
}
