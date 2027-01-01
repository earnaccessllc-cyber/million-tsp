/**
 * Works out what each TSP fund holds after the user saves the allocation
 * editor. Pure (no I/O) so it can be tested against real account numbers.
 *
 * Two modes:
 *  - moveExisting = false: percentages only steer future contributions. Each
 *    fund keeps its units, re-valued at the latest closing price; a fund whose
 *    dollars were typed outright takes that figure.
 *  - moveExisting = true (interfund transfer): the whole TSP-funds balance,
 *    valued at the latest closing prices, is re-split to the new percentages
 *    and converted to units at those prices. The nightly job then tracks the
 *    units (it re-derives units as balance / share_price, so balance and
 *    share_price must be saved as a consistent pair — they are here).
 *
 * @param allocations editor rows: { fund_name, is_selected, allocation_percent,
 *                    dollar_balance, share_price, shares, entry_mode, dollar_value }
 * @param priceFor    (row) => latest closing price, or 0 if unknown
 * @returns { error } or { rows: [{ fund_name, balance, shares, share_price }], fundsTotal }
 */
export function planAllocationSave(allocations, priceFor, moveExisting) {
  const num = (v) => parseFloat(v) || 0;
  const selected = allocations.filter((a) => a.is_selected);

  if (moveExisting) {
    const pct = selected.reduce((s, a) => s + num(a.allocation_percent), 0);
    if (selected.length === 0 || Math.abs(pct - 100) > 0.05) {
      return { error: `Your selected funds add up to ${pct.toFixed(1)}%. Moving your balance needs exactly 100% across the TSP funds.` };
    }
    const unpriced = selected.filter((a) => num(a.allocation_percent) > 0 && !(priceFor(a) > 0));
    if (unpriced.length > 0) {
      return { error: `No current share price for ${unpriced.map((a) => a.fund_name).join(', ')}. Try again in a moment.` };
    }
  } else {
    const stranded = allocations.filter((a) => !a.is_selected && num(a.dollar_balance) > 0.01);
    if (stranded.length > 0) {
      return { error: `${stranded.map((a) => a.fund_name).join(', ')} still has a balance. Turn on "Move my current balance too" to transfer it into your other funds.` };
    }
  }

  // Current value of a row at the latest price, from the units it holds.
  const valueNow = (a) => {
    const stored = num(a.share_price);
    const bal = num(a.dollar_balance);
    const units = stored > 0 ? bal / stored : 0;
    const price = priceFor(a);
    return units > 0 && price > 0 ? units * price : bal;
  };

  const pool = allocations.reduce((s, a) => s + valueNow(a), 0);

  const rows = allocations.map((a) => {
    const price = priceFor(a) || num(a.share_price);
    if (!a.is_selected) return { fund_name: a.fund_name, balance: 0, shares: 0, share_price: price };

    let balance;
    if (moveExisting) {
      balance = pool * (num(a.allocation_percent) / 100);
    } else if (a.entry_mode === 'dollar' && String(a.dollar_value ?? '').trim() !== '') {
      balance = num(a.dollar_value);
    } else {
      balance = valueNow(a);
    }
    const shares = price > 0 ? balance / price : num(a.shares);
    return { fund_name: a.fund_name, balance, shares, share_price: price };
  });

  return { rows, fundsTotal: rows.reduce((s, r) => s + r.balance, 0) };
}
