---
layout: home

hero:
  name: "fin·integrity"
  text: "Reconciliation-as-you-code"
  tagline: Capture your payment-processor events and your ledger writes from your own code. We match both sides continuously and turn every mismatch into an incident — with the evidence attached.
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: Core concepts
      link: /guide/concepts
    - theme: alt
      text: View on GitHub
      link: https://github.com/HatemSaadallah/fin-integrity-node

features:
  - title: Two-sided by design
    details: Record the processor side (what moved) and the ledger side (your books) with a shared reference. We match on reference + type, then compare amount and currency.
  - title: Fail-open, always
    details: The SDK batches and sends events off your hot path and never throws into the code that moves money. If we're down, your checkout isn't.
  - title: One core, every framework
    details: A single package for Node or Python, with drop-in adapters for Express, NestJS, Medusa, Django, and FastAPI.
  - title: Deterministic money model
    details: Integer minor units + ISO-4217 currency, never floats. Retry-safe idempotency keys derived from event content.
  - title: Any processor
    details: Stripe today, with first-class helpers to wrap your client. Any processor by design — record events explicitly from anywhere.
  - title: Metadata, not credentials
    details: Send transaction fields your code already has — never card numbers, never keys. The SDK can't move a cent.
---

## Install

::: code-group

```bash [npm]
npm install @fin-integrity/node
```

```bash [pnpm]
pnpm add @fin-integrity/node
```

```bash [pip]
pip install fin-integrity
```

:::

## The whole idea in one screen

```ts
import { init, instrumentStripe } from "@fin-integrity/node";
import Stripe from "stripe";

const fi = init({ apiKey: process.env.FIN_INTEGRITY_KEY });

// processor side — wrap your Stripe client (payments & refunds captured automatically)
const stripe = instrumentStripe(new Stripe(process.env.STRIPE_KEY), fi);

// ledger side — record your own books with the SAME reference
fi.ledger.record({
  type: "payment",
  reference: "order_10432",
  external_id: "journal_5001",
  amount: { minor: 4999, currency: "usd" },
});
```

That's it. `order_10432` now has a processor record and a ledger record. If the amounts disagree, a currency is wrong, an entry is missing, or one is booked twice — fin·integrity opens an incident with both records and the exact delta.

<div style="margin-top: 2rem;">

**Next:** [What is fin·integrity? →](/guide/getting-started)

</div>
