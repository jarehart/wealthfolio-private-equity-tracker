export const positiveDecimal = /^\d{1,18}(?:\.\d{1,10})?$/;
export const currencyCode = /^[A-Z]{3}$/;
const scale = 10n ** 10n;

export function decimalUnits(value: string) {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * scale + BigInt(fraction.padEnd(10, '0'));
}

export function canonicalDecimal(value: string) {
  if (!positiveDecimal.test(value)) throw new Error('Enter a nonnegative decimal without grouping separators.');
  const units = decimalUnits(value);
  const fraction = (units % scale).toString().padStart(10, '0').replace(/0+$/, '');
  return fraction ? `${units / scale}.${fraction}` : String(units / scale);
}

export function formatUnits(units: bigint | null, currency: string) {
  if (units === null) return 'Unavailable';
  const amount = units < 0n ? -units : units;
  const whole = new Intl.NumberFormat('en', { maximumFractionDigits: 0 }).format(amount / scale);
  const fraction = (amount % scale).toString().padStart(10, '0').replace(/0+$/, '').padEnd(2, '0');
  return `${currency} ${units < 0n ? '−' : ''}${whole}.${fraction}`;
}

export function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1900-01-01' || value > '9998-12-31') return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

export function storedJson(value: unknown) {
  const json = JSON.stringify(value);
  if (new TextEncoder().encode(json).length > 240_000) {
    throw new Error('This add-on has reached the Wealthfolio storage limit.');
  }
  return json;
}
