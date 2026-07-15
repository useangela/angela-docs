# Disputes & subscriptions

Two kinds of money go missing without anyone writing a line of failing code: a chargeback you lost but never booked, and a renewal that silently never billed. Both are now first-class.

They sit at opposite ends of the model, and that difference is the whole point of this page:

| | Dispute | Subscription |
| --- | --- | --- |
| Is it money movement? | **Yes** — money leaving against a charge | **No** — a recurring *container* a charge is expected to arrive in |
| How you record it | `type: "dispute"` on `.record()` | `.recordSubscription()` / `.record_subscription()` |
| What it reconciles against | A ledger entry of `type: "dispute"` | Nothing. The defect **is** the absence of a charge |
| Incident it can raise | `missing_dispute` | `missing_subscription_charge` |

## Disputes

A dispute (chargeback) is money leaving against a charge — the same shape as a refund, so it reconciles through the same path. `type` is now `"payment" | "refund" | "dispute"`.

::: code-group

```ts [Node]
fi.processor.record({
  type: "dispute",
  source: "stripe",
  reference: "order_10432",       // same key the charge used
  external_id: "dp_123",          // the dispute's own id
  parentExternalId: "ch_123",     // the charge this dispute acts on
  amount: { minor: 4999, currency: "usd" },
  status: "lost",                 // needs_response | under_review | won | lost
});
```

```python [Python]
fi.processor.record(
    type="dispute",
    source="stripe",
    reference="order_10432",        # same key the charge used
    external_id="dp_123",           # the dispute's own id
    parent_external_id="ch_123",    # the charge this dispute acts on
    amount_minor=4999,
    currency="usd",
    status="lost",                  # needs_response | under_review | won | lost
)
```

:::

### Only `lost` is settled money-out

The four statuses are a lifecycle, and only its end state moves money:

| Status | Money moved? | Reconciled? |
| --- | --- | --- |
| `needs_response` | No — the dispute was raised, nothing is decided | Recorded, never flagged |
| `under_review` | No — still being decided | Recorded, never flagged |
| `won` | No — the funds stayed (or came back) to you | Recorded, never flagged |
| `lost` | **Yes** — the money is gone | Must be in the ledger, or `missing_dispute` |

::: tip Why record won / needs_response at all?
Because "never flagged" is not "not useful". Only a settled dispute belongs in the books, so only `lost` can be *missing* from them — flagging an open dispute would demand you book money that hasn't moved, which is a false positive by construction. But the earlier states are how the dispute gets to `lost`: they give you the lifecycle in the dashboard before the loss lands, and — since the idempotency basis now includes `status` — each transition genuinely reaches the server. Record the whole progression; reconciliation quietly picks up the one state that owes the ledger an entry.
:::

### `missing_dispute`

A **lost** dispute with no matching ledger entry — cash you no longer have but still count. Severity **high**.

To book it, record the ledger side with `type: "dispute"` and the **same reference**:

```ts
fi.ledger.record({
  type: "dispute",
  reference: "order_10432",     // matches the dispute event's reference
  external_id: "je_dispute_1",
  amount: { minor: 4999, currency: "usd" },
});
```

Booked with the wrong amount, it doesn't vanish — it matches and surfaces as an `amount_mismatch`, exactly like a payment. And the same [timing guards](/guide/concepts#timing-guards) apply: a lost dispute inside the grace period isn't flagged.

## Subscriptions

A subscription is **not money movement**. It's the recurring container a charge is expected to arrive in — and recording it is what makes a billing period that produced *no charge at all* detectable. Without the container there's nothing to compare against silence.

::: code-group

```ts [Node]
fi.processor.recordSubscription({
  source: "stripe",
  external_id: "sub_123",         // the subscription's own id — its reconciliation key
  status: "active",               // active | past_due | canceled | paused | trialing
  amount: { minor: 4999, currency: "usd" },   // billed each period
  interval: "month",              // day | week | month | year
  currentPeriodStart: new Date("2026-06-10T00:00:00Z"),
  currentPeriodEnd: new Date("2026-07-10T00:00:00Z"),  // next charge expected by
});
```

```python [Python]
fi.processor.record_subscription(
    source="stripe",
    external_id="sub_123",          # the subscription's own id — its reconciliation key
    status="active",                # active | past_due | canceled | paused | trialing
    amount_minor=4999,              # billed each period
    currency="usd",
    interval="month",               # day | week | month | year
    current_period_start=datetime(2026, 6, 10, tzinfo=timezone.utc),
    current_period_end=datetime(2026, 7, 10, tzinfo=timezone.utc),  # next charge expected by
)
```

:::

Send it **whenever the subscription changes** — created, renewed, status change — so `currentPeriodEnd` always names the period you're actually in. Subscriptions upsert on their `external_id`, and the [idempotency basis](/guide/concepts#idempotency) now includes the period end, so a renewal genuinely lands rather than being deduped away.

### Tag the charge, or every renewal looks unpaid {#tag-the-charge}

::: danger A subscription's charge MUST carry `subscriptionId`
This is the one way to get this wrong, and it fails loudly in the worst direction — **a false incident every single renewal**.

Reconciliation pairs a subscription to its charge by matching payments that carry that subscription's id. A renewal charge recorded without `subscriptionId` is invisible to the rule: the period ends, no tagged charge is found, and `missing_subscription_charge` fires on a subscription that was paid perfectly.

```ts
// ✅ the renewal charge, tagged
fi.processor.record({
  type: "payment",
  reference: "order_10432",
  external_id: "ch_456",
  amount: { minor: 4999, currency: "usd" },
  subscriptionId: "sub_123",     // ← without this, sub_123 looks unpaid forever
  status: "succeeded",
});
```

```python
# ✅ the renewal charge, tagged
fi.processor.record(
    type="payment",
    reference="order_10432",
    external_id="ch_456",
    amount_minor=4999,
    currency="usd",
    subscription_id="sub_123",   # ← without this, sub_123 looks unpaid forever
    status="succeeded",
)
```

The Stripe webhook adapters do this for you from `invoice.paid`. If you record renewals yourself, it's on you.
:::

### `missing_subscription_charge`

A live subscription whose billing period ended with no charge — **uncollected revenue**. Severity **high**.

This is the only rule that isn't two-sided: there is nothing to match, because the defect *is* the absence. Precisely, it fires when **all** of these hold:

- the subscription's status is `active` or `past_due` — nothing else is owed a charge;
- it has a `currentPeriodEnd`;
- that period end is older than the grace period (a renewal that just came due hasn't had a fair chance to arrive);
- no settled `payment` tagged with this subscription's id occurred at or after `currentPeriodStart`.

That last clause is per-period, not per-lifetime: a charge from a *previous* period doesn't excuse the current one. Each missed cycle gets its own incident, keyed by period end — a subscription that misses three months raises three.

#### Which statuses are owed a charge

| Status | Owed a charge? | Why |
| --- | --- | --- |
| `active` | ✓ | Live and billing. |
| `past_due` | ✓ | Billing is failing — which is exactly the money you want to hear about. |
| `canceled` | — | Legitimately stopped billing. |
| `paused` | — | Legitimately stopped billing. |
| `trialing` | — | Legitimately bills nothing yet. |

A canceled subscription is never nagged about — but note that it's `status` that decides this, which is another reason to keep sending the subscription as it changes.

## Stripe webhook adapters

The [Express](/express#stripe-event-mapping), [Django](/django#stripe-event-mapping) and [FastAPI](/fastapi#stripe-event-mapping) webhook adapters map Stripe's dispute, subscription and `invoice.paid` events automatically — including the `subscriptionId` tag on renewal charges. See each adapter's page for the exact status mapping and the events it deliberately skips.

Next: [the money model in detail →](/guide/money-model).
