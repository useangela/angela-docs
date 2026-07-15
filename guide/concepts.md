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
| `type` | ✓ | `"payment"`, `"refund"`, or `"dispute"`. |
| `reference` | ✓ | The shared key both sides agree on (your order id, invoice id, …). |
| `external_id` | ✓ | The id of *this* record on *this* side (charge id, journal-entry id). |
| `amount` | ✓ | Integer [minor units](/guide/money-model) + ISO-4217 currency. |
| `source` | — | Origin system (`"stripe"`, `"adyen"`, …). Defaults sensibly per side. |
| `status` | — | e.g. `"succeeded"`, `"pending"`. For disputes it's the lifecycle — see [disputes](/guide/disputes-and-subscriptions#disputes). |
| `occurred_at` | — | When it happened. Defaults to now. |
| `direction` | — | `"credit"` or `"debit"` for finer-grained books. |
| `parentExternalId` | — | The charge a refund or dispute acts on. |
| `subscriptionId` | — | The subscription a charge belongs to. **Required on renewal charges** — see [why](/guide/disputes-and-subscriptions#tag-the-charge). |
| `metadata` | — | Any extra JSON you want on the incident. |

Two processor-side records aren't money movement and have their own calls: a **payout** (`recordPayout`) and a **subscription** ([`recordSubscription`](/guide/disputes-and-subscriptions#subscriptions)).

::: warning Send metadata, never secrets
Record transaction fields — ids, amounts, currency, status. **Never** card numbers/PANs, keys, or credentials. Use `beforeSend` / `before_send` to redact anything sensitive before it leaves your process.
:::

## Matching

Reconciliation matches a processor record to a ledger record on **`reference` + `type`**, then **compares** amount and currency. This is the key design choice: a wrong amount doesn't fail to match and vanish — it matches and then surfaces as a mismatch.

## Detection rules

Seven deterministic checks run over the matched (and unmatched) records. No model, no confidence score — each incident carries both records and the rule that fired.

| Rule | Type | Severity | Fires when |
| --- | --- | --- | --- |
| **Payment missing from ledger** | `payment_missing_ledger` | high | A settled processor payment has no matching ledger entry — unbooked cash. |
| **Duplicate ledger entry** | `duplicate_ledger` | medium | The same reference is recorded twice in the ledger — a retry or import bug. |
| **Missing refund** | `missing_refund` | high | A processor refund the ledger never recorded — overstated income. |
| **Amount mismatch** | `amount_mismatch` | high | Matched on both sides, but the amounts differ. The delta is in the evidence. |
| **Currency mismatch** | `currency_mismatch` | critical | Same transaction, different currency — usually a mapping bug hitting many rows. |
| **Missing dispute** | `missing_dispute` | high | A **lost** dispute the ledger never booked — cash you no longer have but still count. |
| **Missing subscription charge** | `missing_subscription_charge` | high | A live subscription whose billing period ended with no charge — uncollected revenue. |

The last two ship with the [disputes & subscriptions](/guide/disputes-and-subscriptions) model — start there for what they mean and how to avoid the one false-positive trap.

### Only settled money is reconcilable

A record is only checked once it represents money that actually moved. Pending, failed and canceled payments legitimately aren't in your books, so they're never "missing" from them. The same logic governs disputes: only `lost` is settled money-out, which is why a `won` or still-open dispute is recorded but never flagged.

### Timing guards

"Missing" rules are the ones prone to false alarms — a payment can simply arrive before its ledger write. Guards suppress those races (empty-ledger, a grace period, and a coverage watermark), so **an incident means a real discrepancy, not a timing artifact**. The subscription rule honours the same grace period: a renewal that just came due hasn't had a fair chance to arrive.

## Idempotency

Every event carries an idempotency key. By default it is **deterministic** — a content hash of the record — so retrying the exact same event never creates a duplicate. Set `idempotency: "uuid"` if you'd rather each call be unique.

This means you can safely put `.record()` on a code path that retries (a webhook handler, a queue consumer) without worrying about double-counting.

### The key covers identity *and* state

The hash basis is **identity + observed state**: `source`, `side`, `external_id` and `event_type`, plus the fields that legitimately change over a record's life — `status`, `amount`, `current_period_end`, `arrival_at`.

::: warning Behaviour change
The basis used to be identity alone. The server dedupes on this key and drops the event *before* it can update anything, so any change to an entity you'd already sent was silently discarded — a dispute could never progress past the first status you happened to record.
:::

The user-visible consequence is a rule worth internalizing: **re-send a fact whenever its state changes.**

- Re-send a **subscription** on every renewal and every status change. A new `current_period_end` is a new key, so the renewal reaches the server and upserts the row. Keep sending it and the period stays current; stop, and reconciliation is checking last month's expectation.
- Re-send a **dispute** as it progresses `needs_response` → `under_review` → `won` / `lost`. Only the final `lost` is money-out, and the whole point is that it now arrives.
- Re-send a **payout** as it goes `pending` → `paid`.

**Retry-collapse is unchanged.** The same fact in the same state produces the same key and still collapses to one row — a crashed worker replaying its queue is as safe as it ever was. Only a *real* change produces a new key.

## Delivery isn't the same as storage

::: warning A 2xx from ingest doesn't mean every event was stored
Ingest validates **per event** and reports the outcome of each one in the response body — a batch can be accepted at the HTTP level while individual events inside it are rejected (a malformed amount, an unknown status). Treating the response code as total success hides dropped money events behind a success log.
:::

The SDKs read that body for you and surface per-event rejections as a `RejectedEventsError` through your error hook. It is never raised into your code — which means **if you don't wire the hook, you won't hear about it**.

::: code-group

```ts [Node]
const fi = init({
  apiKey: process.env.FIN_INTEGRITY_KEY,
  onError: (err) => {
    // RejectedEventsError carries .rejected ({ event_id, error }[]) and .batchSize
    logger.error({ err }, "fin-integrity");
  },
});
```

```python [Python]
from fin_integrity import init, RejectedEventsError

def on_error(err):
    if isinstance(err, RejectedEventsError):
        # err.rejected -> [{"event_id": …, "error": …}], err.batch_size -> int
        logger.error("fin-integrity rejected %d events: %s", len(err.rejected), err)
    else:
        logger.error("fin-integrity: %s", err)

fi = init(api_key=os.environ["FIN_INTEGRITY_KEY"], on_error=on_error)
```

:::

Wire `onError` / `on_error` to whatever you already page on. It's the only channel the SDK has to tell you something went wrong.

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
