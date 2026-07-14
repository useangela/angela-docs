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
| `batch` | `{ maxSize?, flushMs? }` | `{ 20, 2000 }` | Flush when the batch hits `maxSize` **or** `flushMs` elapses. |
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
  type: "payment",              // "payment" | "refund"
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
| `type` | `"payment" \| "refund"` | ✓ |
| `reference` | `string` | ✓ |
| `external_id` | `string` | ✓ |
| `amount` | `{ minor: number \| bigint; currency: string; exponent?: number }` | ✓ |
| `source` | `string` | — |
| `status` | `string` | — |
| `occurred_at` | `string \| Date` | — |
| `direction` | `"credit" \| "debit"` | — |
| `metadata` | `Record<string, unknown>` | — |

See [the money model](/guide/money-model) for `amount`.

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
