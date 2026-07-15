# What is fin·integrity?

fin·integrity is **reconciliation-as-you-code**. Instead of exporting nightly CSVs or handing over OAuth access to your payment processor, you drop a small SDK into your backend and emit two kinds of events from the code you already run:

- **Processor events** — what actually moved (a Stripe payment, a refund).
- **Ledger events** — what your own books recorded.

Both sides carry a shared **`reference`**. fin·integrity matches them continuously and raises an **incident** whenever they disagree: a missing entry, a duplicate, a wrong amount, a currency slip, a missing refund, a lost dispute you never booked, or a subscription period that billed nothing at all.

## Why capture from code?

Reconciliation usually breaks *quietly*. None of these throw an error at runtime:

- A ledger job retries and books the same charge twice.
- A refund lands at the processor but never in the ledger.
- A €50 charge gets recorded as $50.
- You lose a chargeback and the loss never reaches the books.
- A subscription renews and simply doesn't bill.

They sit in the gap between your processor and your books until month-end close turns into spreadsheet archaeology. Capturing both sides *as they happen* means the discrepancy surfaces the day it occurs, not the day you close.

## Install

Pick your runtime. Every package builds on one of two cores — `@fin-integrity/node` or `fin-integrity` (Python).

::: code-group

```bash [Node]
npm install @fin-integrity/node
```

```bash [Python]
pip install fin-integrity
```

:::

Framework adapters wrap the core with the idioms of your stack:

| Runtime | Package | Docs |
| --- | --- | --- |
| Node.js | `@fin-integrity/node` | [Node](/node) |
| Express | `@fin-integrity/express` | [Express](/express) |
| NestJS | `@fin-integrity/nestjs` | [NestJS](/nestjs) |
| Medusa | `@fin-integrity/medusa` | [Medusa](/medusa) |
| Python | `fin-integrity` | [Python](/python) |
| Django | `fin-integrity-django` | [Django](/django) |
| FastAPI | `fin-integrity-fastapi` | [FastAPI](/fastapi) |

## Your first reconciliation

### 1. Initialize the client

Create it once at startup and reuse it. The key comes from your fin·integrity dashboard (or the `FIN_INTEGRITY_KEY` environment variable).

::: code-group

```ts [Node]
import { init } from "@fin-integrity/node";

export const fi = init({
  apiKey: process.env.FIN_INTEGRITY_KEY,
  environment: "production",
});
```

```python [Python]
from fin_integrity import init

fi = init(
    api_key=os.environ["FIN_INTEGRITY_KEY"],
    environment="production",
)
```

:::

### 2. Record the processor side

When money moves, record it. With Stripe you can wrap the client and skip the boilerplate:

```ts
import { instrumentStripe } from "@fin-integrity/node";
const stripe = instrumentStripe(new Stripe(key), fi);
// payments & refunds now captured automatically
```

Or record any processor explicitly:

::: code-group

```ts [Node]
fi.processor.record({
  type: "payment",
  source: "stripe",
  reference: "order_10432",
  external_id: "ch_123",
  amount: { minor: 4999, currency: "usd" },
  status: "succeeded",
});
```

```python [Python]
fi.processor.record(
    type="payment",
    source="stripe",
    reference="order_10432",
    external_id="ch_123",
    amount_minor=4999,
    currency="usd",
    status="succeeded",
)
```

:::

### 3. Record the ledger side

Wherever you post to your own books, record it with the **same `reference`**:

::: code-group

```ts [Node]
fi.ledger.record({
  type: "payment",
  reference: "order_10432",
  external_id: "journal_5001",
  amount: { minor: 4999, currency: "usd" },
});
```

```python [Python]
fi.ledger.record(
    type="payment",
    reference="order_10432",
    external_id="journal_5001",
    amount_minor=4999,
    currency="usd",
)
```

:::

### 4. Flush before you exit

In a long-running server the SDK flushes on its own schedule. In a short-lived script or a serverless function, drain the queue before the process ends:

::: code-group

```ts [Node]
await fi.flush();      // send now
// or, on shutdown:
await fi.shutdown();   // drain + stop
```

```python [Python]
fi.flush()      # send now
# or, on shutdown:
fi.shutdown()   # drain + stop
```

:::

::: tip Wire up `onError` while you're here
It's the SDK's only channel back to you — it never throws into your money path. It's also where per-event rejections surface, because [a 2xx from ingest doesn't mean every event was stored](/guide/concepts#delivery-isn-t-the-same-as-storage).
:::

That's a complete round-trip. Next, learn [how matching and detection actually work →](/guide/concepts), or jump straight to [disputes & subscriptions →](/guide/disputes-and-subscriptions).
