# Node <Badge type="tip" text="core" />

`@fin-integrity/node` is the core JavaScript/TypeScript SDK. Every JS framework adapter (Express, NestJS, Medusa) builds on it.

- Dual ESM/CJS, first-class TypeScript types
- Async, batched, non-blocking capture
- Fail-open — never throws into your money path
- `stripe` is an optional peer dependency (only needed for `instrumentStripe`)

## Install

```bash
npm install @fin-integrity/node
```

## Quickstart

```ts
import { init, instrumentStripe } from "@fin-integrity/node";
import Stripe from "stripe";

const fi = init({ apiKey: process.env.FIN_INTEGRITY_KEY });

// processor side — wrap Stripe (payments & refunds captured automatically)
const stripe = instrumentStripe(new Stripe(process.env.STRIPE_KEY), fi);

// ledger side — same reference ties the two together
fi.ledger.record({
  type: "payment",
  reference: "order_10432",
  external_id: "journal_5001",
  amount: { minor: 4999, currency: "usd" },
});
```

## `init(config?)`

Creates a `FinIntegrityClient`, stores it as the singleton, and returns it. Call once at startup. `getClient()` returns the same instance elsewhere.

```ts
import { init, getClient } from "@fin-integrity/node";
init({ apiKey: "fi_sk_live_…" });
// …later, anywhere:
const fi = getClient();
```

### Configuration

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `apiKey` | `string` | `env FIN_INTEGRITY_KEY` | Secret key (`fi_sk_live_…` / `fi_sk_test_…`). |
| `endpoint` | `string` | hosted default | Ingest base URL. `/v1/events` is appended. Locally: `http://localhost:3005`. |
| `environment` | `string` | `NODE_ENV` | Tags events with an environment. |
| `idempotency` | `"deterministic" \| "uuid"` | `"deterministic"` | Content-hash keys (retry-safe) or unique per call. |
| `batch` | `{ maxSize?, flushMs? }` | `{ maxSize: 50, flushMs: 2000 }` | Flush when the batch hits `maxSize` **or** `flushMs` elapses. |
| `maxQueueSize` | `number` | `1000` | Bound on the queue; oldest are dropped past it. |
| `retries` | `number` | `3` | Retry attempts on 5xx / 429 / network errors. |
| `sampleRate` | `number` | `1.0` | Fraction of events kept, `[0,1]`. Keep at `1.0` for money. |
| `beforeSend` | `(e) => e \| null` | — | Mutate or drop each envelope before sending (redact PII). |
| `debug` | `boolean` | `false` | Log transport activity. |
| `dryRun` | `boolean` | `false` | Build + validate envelopes but never send. See `inspect()`. |
| `transport` | `Transport` | HTTP | Swap the delivery mechanism (tests, custom sinks). |
| `onError` | `(err) => void` | — | Called on any internal/transport error. The SDK never throws. |

## `fi.processor.record(input)` / `fi.ledger.record(input)`

Record one side of an event. Non-blocking — the envelope is queued and flushed later.

```ts
fi.processor.record({
  type: "payment",              // "payment" | "refund" | "dispute"
  source: "stripe",             // optional origin system
  reference: "order_10432",     // shared key across both sides
  external_id: "ch_123",        // id of this record on this side
  amount: { minor: 4999, currency: "usd" },
  status: "succeeded",          // optional
  occurred_at: new Date(),      // optional, defaults to now
  metadata: { region: "eu" },   // optional
});
```

### `RecordInput`

| Field | Type | Required |
| --- | --- | --- |
| `type` | `"payment" \| "refund" \| "dispute"` | ✓ |
| `reference` | `string` | ✓ |
| `external_id` | `string` | ✓ |
| `amount` | `{ minor: number \| bigint; currency: string; exponent?: number }` | ✓ |
| `fee` | `{ minor: number \| bigint; currency: string }` | — |
| `source` | `string` | — |
| `status` | `string` | — |
| `occurred_at` | `string \| Date` | — |
| `direction` | `"credit" \| "debit"` | — |
| `traceId` | `string` | — |
| `payoutId` | `string` | — |
| `subscriptionId` | `string` | — |
| `parentExternalId` | `string` | — |
| `metadata` | `Record<string, unknown>` | — |

See [the money model](/guide/money-model) for `amount`.

- **`fee`** — the processor fee in minor units. Lets reconciliation match a ledger entry booked net-of-fee.
- **`parentExternalId`** — the charge a refund or dispute acts on.
- **`subscriptionId`** — the subscription a charge belongs to. **Required on renewal charges**, or every subscription looks unpaid — see [tag the charge](/guide/disputes-and-subscriptions#tag-the-charge).
- **`traceId`** — correlation id threading the whole transaction journey. Reuse the one from the browser SDK.

### Recording a dispute

`type: "dispute"` is money leaving against a charge. `status` carries the lifecycle — `needs_response | under_review | won | lost` — and **only `lost` is settled money-out**. Record every transition; [only `lost` is ever flagged](/guide/disputes-and-subscriptions#only-lost-is-settled-money-out).

```ts
fi.processor.record({
  type: "dispute",
  source: "stripe",
  reference: "order_10432",     // same key the charge used
  external_id: "dp_123",
  parentExternalId: "ch_123",   // the charge this dispute acts on
  amount: { minor: 4999, currency: "usd" },
  status: "lost",
});
```

## `fi.processor.recordSubscription(input)`

Records a recurring billing container — **not** money movement. It's what a charge is expected to arrive in, which is what lets reconciliation catch a billing period that produced no charge at all. Processor side only.

```ts
fi.processor.recordSubscription({
  source: "stripe",
  external_id: "sub_123",       // the subscription's id — also its reconciliation key
  status: "active",
  amount: { minor: 4999, currency: "usd" },   // billed each period
  interval: "month",
  currentPeriodStart: new Date("2026-06-10T00:00:00Z"),
  currentPeriodEnd: new Date("2026-07-10T00:00:00Z"),
});
```

### `SubscriptionInput`

| Field | Type | Required |
| --- | --- | --- |
| `external_id` | `string` | ✓ |
| `status` | `"active" \| "past_due" \| "canceled" \| "paused" \| "trialing"` | ✓ |
| `amount` | `{ minor: number \| bigint; currency: string; exponent?: number }` | ✓ |
| `interval` | `"day" \| "week" \| "month" \| "year"` | — |
| `currentPeriodStart` | `string \| Date` | — |
| `currentPeriodEnd` | `string \| Date` | — |
| `source` | `string` | — |
| `traceId` | `string` | — |
| `occurred_at` | `string \| Date` | — |
| `metadata` | `Record<string, unknown>` | — |

::: tip Send it on every change
Created, renewed, status change — re-send it. `currentPeriodEnd` is part of the [idempotency basis](/guide/concepts#the-key-covers-identity-and-state), so a renewal is a new key and genuinely lands. Without `currentPeriodEnd` the missing-charge rule has no period to check and stays silent.
:::

## `fi.processor.recordPayout(input)`

Records a processor payout (processor → bank). Stored separately; transactions link to it via their `payoutId`.

```ts
fi.processor.recordPayout({
  source: "stripe",
  external_id: "po_123",
  amount: { minor: 128400, currency: "usd" },
  arrivalAt: new Date("2026-07-12T00:00:00Z"),   // when funds land in the bank
  status: "pending",
});
```

| Field | Type | Required |
| --- | --- | --- |
| `external_id` | `string` | ✓ |
| `amount` | `{ minor: number \| bigint; currency: string; exponent?: number }` | ✓ |
| `arrivalAt` | `string \| Date` | — |
| `source` | `string` | — |
| `status` | `string` | — |
| `traceId` | `string` | — |
| `occurred_at` | `string \| Date` | — |
| `metadata` | `Record<string, unknown>` | — |

`status` and `arrivalAt` are in the idempotency basis, so re-send a payout as it goes `pending` → `paid`.

## Handling rejections

`onError` is the SDK's only channel back to you — it never throws into your money path. Beyond transport failures, it's where **per-event rejections** surface: ingest validates each event and can reject some inside an otherwise-successful batch, delivered as a `RejectedEventsError` with `.rejected` (`{ event_id, error }[]`) and `.batchSize`. See [delivery isn't storage](/guide/concepts#delivery-isn-t-the-same-as-storage).

```ts
import { init, RejectedEventsError } from "@fin-integrity/node";

const fi = init({
  apiKey: process.env.FIN_INTEGRITY_KEY,
  onError: (err) => {
    if (err instanceof RejectedEventsError) {
      // The batch arrived; these events were not stored. Nearly always a payload
      // the server won't accept, so retrying just sends the same thing again.
      for (const { event_id, error } of err.rejected) {
        logger.error({ event_id, error }, "fin-integrity rejected an event");
      }
      return;
    }
    logger.error({ err }, "fin-integrity");
  },
});
```

## `instrumentStripe(stripe, fi)`

Wraps a Stripe client so payments and refunds are captured on the processor side automatically — no change to your call sites. It wraps specific methods and runs capture off the hot path; it does **not** monkey-patch globals.

```ts
import Stripe from "stripe";
import { instrumentStripe } from "@fin-integrity/node";

const stripe = instrumentStripe(new Stripe(process.env.STRIPE_KEY), fi);

// use `stripe` exactly as before — captured behind the scenes
await stripe.paymentIntents.create({
  amount: 4999, currency: "usd",
  metadata: { reference: "order_10432" },   // becomes the reconciliation reference
});
```

::: tip Set the reference
Put your order/invoice id in Stripe `metadata.reference` so both sides share the same key. Without it, the Stripe object id is used as the reference.
:::

It wraps `charges.create`, `paymentIntents.create` and `refunds.create` — i.e. money **you** initiate. Disputes and subscriptions aren't calls you make, so they arrive by webhook: use the [Express](/express), [Django](/django) or [FastAPI](/fastapi) adapter, or call `record` / `recordSubscription` from your own handler.

## Lifecycle

```ts
await fi.flush();      // send everything queued right now
await fi.shutdown();   // flush, stop timers, and stop accepting events
```

Call `flush()` in serverless functions before returning; call `shutdown()` on `SIGTERM` in long-running services.

## Testing with `dryRun`

```ts
import { init } from "@fin-integrity/node";

const fi = init({ dryRun: true });
fi.ledger.record({
  type: "payment", reference: "o1", external_id: "je1",
  amount: { minor: 100, currency: "usd" },
});

const events = fi.inspect();          // built envelopes, never sent
expect(events[0].amount).toEqual({ minor: "100", currency: "usd" });
```

Or pass a custom `transport` to capture what *would* be sent over the wire.

## Framework adapters

Using a framework? Reach for the adapter instead of wiring the core by hand:

- [Express](/express) — webhook handler + flush-on-response middleware
- [NestJS](/nestjs) — injectable module
- [Medusa](/medusa) — subscriber helpers

Source: [github.com/HatemSaadallah/fin-integrity-node](https://github.com/HatemSaadallah/fin-integrity-node)
