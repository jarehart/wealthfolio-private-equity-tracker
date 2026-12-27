import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  isStaleMark, knownAmount, mergePositions, portfolioTotals, previewPositions, readPositionCsv, readPositions,
} from '../src/positions.ts';
import { decimalUnits } from '../shared/addon-values.ts';

const csv = readFileSync('fixtures/private-investments/positions.csv', 'utf8');
const inputs = readPositionCsv(csv);

test('private CSV preserves distinct equity, SAFE and debt positions and dated values', () => {
  const empty = readPositions(null);
  const preview = previewPositions(inputs, empty);
  assert.deepEqual(preview.errors, []);
  assert.deepEqual(preview.rows.map(({ result }) => result), ['New position', 'New date', 'New position', 'New position']);
  const portfolio = mergePositions(empty, preview, false);
  assert.deepEqual(portfolio.positions.map(({ instrument }) => instrument), ['Preferred equity', 'SAFE', 'Debt']);
  assert.equal(portfolio.positions[0].history[1].units, '37.125');
  assert.equal(portfolio.positions[1].history[0].units, null);
  assert.equal(knownAmount(portfolio.positions[1], 'estimatedValue'), null);
  assert.equal(knownAmount(portfolio.positions[1], 'realizedProceeds')?.value, 0n);
  assert.ok(portfolio.positions.every(({ assetId }) => assetId === null));

  const totals = portfolioTotals(portfolio.positions);
  assert.deepEqual(totals.map(([currency]) => currency), ['EUR', 'USD']);
  assert.equal(totals[0][1].amounts.realizedProceeds.total, decimalUnits('300'));
  assert.equal(totals[1][1].amounts.estimatedValue.known, 1);
  assert.equal(totals[1][1].amounts.estimatedValue.total, decimalUnits('1780.25'));
  assert.equal(totals[1][1].amounts.cost.total, decimalUnits('2034.56'));
  assert.equal(isStaleMark('2025-06-30', '2026-07-01'), true);
});

test('repeated imports preserve the asset link and require explicit same-date replacement', () => {
  const initial = readPositions(null);
  const portfolio = mergePositions(initial, previewPositions(inputs, initial), false);
  portfolio.positions[0].assetId = 'demo-existing-alternative-asset';
  const duplicates = previewPositions(inputs, portfolio);
  assert.ok(duplicates.rows.every(({ result }) => result === 'Already saved'));
  assert.deepEqual(mergePositions(portfolio, duplicates, false), portfolio);

  const changed = [{ ...inputs[1], fields: { ...inputs[1].fields, estimatedValue: '0.0000000001' } }];
  const preview = previewPositions(changed, portfolio);
  assert.equal(preview.rows[0].result, 'Replace saved date');
  assert.throws(() => mergePositions(portfolio, preview, false), /Confirm the replacement/);
  const merged = mergePositions(portfolio, preview, true);
  assert.equal(merged.positions[0].assetId, 'demo-existing-alternative-asset');
  assert.equal(merged.positions[0].history.length, 2);
  assert.equal(knownAmount(merged.positions[0], 'estimatedValue')?.value, 1n);
});

test('position preview rejects conflicting rounds, duplicate dates, invented SAFE units, and invalid money', () => {
  const initial = readPositions(null);
  const duplicate = { ...inputs[0], number: 8, fields: { ...inputs[0].fields, cost: '2' } };
  assert.match(previewPositions([inputs[0], duplicate], initial).errors[0], /different values/);
  assert.equal(previewPositions([inputs[0], { ...inputs[0], number: 8 }], initial).rows[1].result, 'Repeated row');
  const invalidRound = { ...inputs[1], fields: { ...inputs[1].fields, round: 'Accidental new round' } };
  assert.match(previewPositions([inputs[0], invalidRound], initial).errors[0], /different issuer, round/);
  const safeWithUnits = { ...inputs[2], fields: { ...inputs[2].fields, units: '2' } };
  assert.match(previewPositions([safeWithUnits], initial).errors[0], /Leave units blank/);
  const badAmount = { ...inputs[0], fields: { ...inputs[0].fields, cost: '1e4' } };
  assert.match(previewPositions([badAmount], initial).errors[0], /nonnegative decimal/);
  assert.throws(() => readPositionCsv('date,amount\n2025-12-01,200'), /Required CSV columns missing/);
});
