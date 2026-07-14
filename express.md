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

Returns an Express handler that verifies the Stripe signature and records `charge.succeeded` / `payment_intent.succeeded` / `charge.refunded` on the **processor** side.

| Option | Type | Description |
| --- | --- | --- |
| `stripe` | `Stripe` | Your Stripe client (used to verify the webhook signature). |
| `secret` | `string` | The webhook signing secret (`whsec_…`). |

The handler uses `metadata.reference` on the Stripe object as the reconciliation reference, falling back to the object id.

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
