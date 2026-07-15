# Express

`@fin-integrity/express` adds two things to the [Node core](/node): a drop-in Stripe webhook handler that records processor events, and middleware that drains the queue at the end of each request.

## Install

```bash
npm install @fin-integrity/node @fin-integrity/express
```

## Setup

```ts
import express from "express";
import Stripe from "stripe";
import { init } from "@fin-integrity/node";
import { stripeWebhookHandler, flushOnResponse } from "@fin-integrity/express";

const fi = init({ apiKey: process.env.FIN_INTEGRITY_KEY });
const stripe = new Stripe(process.env.STRIPE_KEY);

const app = express();

// Stripe needs the RAW body to verify the signature — mount this before express.json()
app.post(
  "/webhooks/stripe",
  express.raw({ type: "application/json" }),
  stripeWebhookHandler(fi, { stripe, secret: process.env.STRIPE_WEBHOOK_SECRET }),
);

app.use(express.json());

// drain queued events at the end of each request
app.use(flushOnResponse(fi));
```

## `stripeWebhookHandler(fi, options)`

Returns an Express handler that verifies the Stripe signature and records payments, refunds, **disputes** and **subscriptions** on the **processor** side.

| Option | Type | Description |
| --- | --- | --- |
| `stripe` | `Stripe` | Your Stripe client (used to verify the webhook signature). |
| `secret` | `string` | The webhook signing secret (`whsec_…`). |

The handler uses `metadata.reference` on the Stripe object as the reconciliation reference, falling back to the charge it acts on, then the object id. It's fail-open: a payload it can't map never breaks the webhook ack.

### Stripe event mapping

The handler dispatches on the payload's object type:

| Stripe object | Recorded as | Notes |
| --- | --- | --- |
| `charge`, `payment_intent` | `payment` | Uses `amount_received`, falling back to `amount`. |
| `refund` | `refund` | |
| `dispute` | `dispute` | `parentExternalId` is set to the charge it acts on. |
| `subscription` | `recordSubscription()` | Reads price, interval and period bounds. |
| `invoice` | `payment` tagged with `subscriptionId` | Only for invoices that belong to a subscription. |

Anything else is ignored.

#### Dispute statuses

Stripe's `warning_*` variants are the same states during the early-fraud-warning phase, so they fold onto their base status:

| Stripe status | Recorded as |
| --- | --- |
| `needs_response`, `warning_needs_response` | `needs_response` |
| `under_review`, `warning_under_review` | `under_review` |
| `won` | `won` |
| `lost` | `lost` — **the only settled money-out state** |

Two statuses are **deliberately skipped**:

- **`warning_closed`** — an early warning that never became a dispute. No money moved.
- **`charge_refunded`** — the dispute ended because the charge was refunded, and that refund already books the money out via its own refund event. Recording it as a dispute too would count the same money twice.

#### Subscription statuses

| Stripe status | Recorded as |
| --- | --- |
| `active` | `active` |
| `trialing` | `trialing` |
| `past_due` | `past_due` |
| `unpaid` | `past_due` — retries exhausted, but still a live container owed money |
| `canceled` | `canceled` |
| `paused` | `paused` |

**`incomplete` and `incomplete_expired` are deliberately skipped**: those subscriptions never activated, so no charge is owed for them. Recording one as `active` would manufacture a [`missing_subscription_charge`](/guide/disputes-and-subscriptions#missing-subscription-charge) incident for money that was never due.

#### `invoice.paid`

A subscription's actual charge. The handler tags it with `subscriptionId`, which is what lets reconciliation pair the charge to its billing period — [without it every renewal looks unpaid](/guide/disputes-and-subscriptions#tag-the-charge). An invoice with no subscription is a one-off and is skipped; its money already arrives via the charge.

It's recorded as `succeeded`, not Stripe's `paid` — the event only fires once the money has moved, and `paid` isn't a status the API accepts. Stripe's own value is kept in `metadata.invoice_status`.

### Statuses are mapped, never forwarded

Stripe uses a different, wider status vocabulary per object than the API accepts, so the handler maps every status onto a known one and **skips an event it can't map** rather than sending a value that would be rejected. Payment states that haven't settled — `processing`, `requires_payment_method`, `requires_action`, `requires_capture` — all fold onto `pending`, which is what reconciliation needs to know: the money hasn't moved.

This matters more than it looks. A rejected event is one reconciliation never sees, so it doesn't just vanish — it becomes a discrepancy that isn't real.

## `flushOnResponse(fi)`

Middleware that flushes the SDK queue when the response finishes — so events aren't stranded in a request-scoped process. Mount it once, after your JSON parser.

## Recording the ledger side

The adapter handles the processor side. Record your **ledger** writes wherever you post to your books, with the same reference:

```ts
app.post("/checkout", async (req, res) => {
  const { reference, amountMinor, currency } = req.body;
  // …write to your database / ledger…
  fi.ledger.record({
    type: "payment",
    reference,
    external_id: `journal_${reference}`,
    amount: { minor: amountMinor, currency },
  });
  res.json({ ok: true });
});
```

::: tip Share the reference
Set `metadata: { reference }` when you create the Stripe PaymentIntent so the webhook and your ledger write agree on the key.
:::

Source: [github.com/HatemSaadallah/fin-integrity-express](https://github.com/HatemSaadallah/fin-integrity-express)
