# Core concepts

Everything in fin·integrity is built on a handful of ideas. Understand these and every SDK reads the same.

## The two sides

Every reconciliation has two sides:

| Side | What it represents | How you record it |
| --- | --- | --- |
| **processor** | What actually moved at your payment provider | `fi.processor.record(...)` |
| **ledger** | What your own books recorded | `fi.ledger.record(...)` |

A single economic event — an order, a refund — produces **one record on each side**. They're tied together by a shared `reference`.

## The event envelope

Both `.record()` calls build the same normalized envelope and send it to the ingest API. The fields you provide:

| Field | Required | Notes |
| --- | --- | --- |
| `type` | ✓ | `"payment"` or `"refund"`. |
| `reference` | ✓ | The shared key both sides agree on (your order id, invoice id, …). |
| `external_id` | ✓ | The id of *this* record on *this* side (charge id, journal-entry id). |
| `amount` | ✓ | Integer [minor units](/guide/money-model) + ISO-4217 currency. |
| `source` | — | Origin system (`"stripe"`, `"adyen"`, …). Defaults sensibly per side. |
| `status` | — | e.g. `"succeeded"`, `"pending"`. |
| `occurred_at` | — | When it happened. Defaults to now. |
| `direction` | — | `"credit"` or `"debit"` for finer-grained books. |
| `metadata` | — | Any extra JSON you want on the incident. |

::: warning Send metadata, never secrets
Record transaction fields — ids, amounts, currency, status. **Never** card numbers/PANs, keys, or credentials. Use `beforeSend` / `before_send` to redact anything sensitive before it leaves your process.
:::

## Matching

Reconciliation matches a processor record to a ledger record on **`reference` + `type`**, then **compares** amount and currency. This is the key design choice: a wrong amount doesn't fail to match and vanish — it matches and then surfaces as a mismatch.

## Detection rules

Five deterministic checks run over the matched (and unmatched) records. No model, no confidence score — each incident carries both records and the rule that fired.

| Rule | Severity | Fires when |
| --- | --- | --- |
| **Payment missing from ledger** | high | A settled processor payment has no matching ledger entry — unbooked cash. |
| **Duplicate ledger entry** | medium | The same reference is recorded twice in the ledger — a retry or import bug. |
| **Missing refund** | high | A processor refund the ledger never recorded — overstated income. |
| **Amount mismatch** | high | Matched on both sides, but the amounts differ. The delta is in the evidence. |
| **Currency mismatch** | critical | Same transaction, different currency — usually a mapping bug hitting many rows. |

### Timing guards

"Missing" rules are the ones prone to false alarms — a payment can simply arrive before its ledger write. Guards suppress those races (empty-ledger, a grace period, and a coverage watermark), so **an incident means a real discrepancy, not a timing artifact**.

## Idempotency

Every event carries an idempotency key. By default it is **deterministic** — a content hash of the record — so retrying the exact same event never creates a duplicate. Set `idempotency: "uuid"` if you'd rather each call be unique.

This means you can safely put `.record()` on a code path that retries (a webhook handler, a queue consumer) without worrying about double-counting.

## Fail-open

The SDK is built to sit next to code that moves money, so it **never throws into your path**. Internally it:

- **batches** events and sends them asynchronously (by size or interval);
- **retries** on 5xx / 429, honoring `Retry-After`;
- **bounds** its queue and drops oldest-first if you massively outpace the network, tracking a dropped count;
- routes every internal error to your `onError` / `on_error` hook instead of raising.

If fin·integrity is unreachable, your checkout still succeeds. Reconciliation catches up when the queue drains.

## Testing

Both cores support a **dry-run** mode: envelopes are built and validated but never sent, and you can inspect them.

::: code-group

```ts [Node]
const fi = init({ dryRun: true });
fi.processor.record({ /* … */ });
const events = fi.inspect();   // the built envelopes, for assertions
```

```python [Python]
fi = init(dry_run=True)
fi.processor.record(...)
events = fi.inspect()          # the built envelopes, for assertions
```

:::

Next: [the money model in detail →](/guide/money-model).
