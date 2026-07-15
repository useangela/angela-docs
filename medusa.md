# Medusa

`@fin-integrity/medusa` provides helpers to capture Medusa payments, refunds, disputes and recurring plans on the processor side from a subscriber, using the [Node core](/node).

## Install

```bash
npm install @fin-integrity/node @fin-integrity/medusa
```

## Subscriber

Drop a subscriber in `src/subscribers/` that mirrors captured payments and refunds into fin·integrity. The Medusa `orderId` (or payment-collection id) becomes the reconciliation `reference` — both sides must agree on it.

```ts
// src/subscribers/fin-integrity.ts
import { init } from "@fin-integrity/node";
import { captureMedusaPayment, captureMedusaRefund } from "@fin-integrity/medusa";
import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework";

const fi = init({ apiKey: process.env.FIN_INTEGRITY_KEY });

export default async function paymentHandler({ event, container }: SubscriberArgs<{ id: string }>) {
  const paymentService = container.resolve("payment");
  const payment = await paymentService.retrievePayment(event.data.id, {
    relations: ["payment_collection"],
  });

  const money = {
    orderId: payment.payment_collection?.id ?? payment.id, // reconciliation reference
    externalId: payment.id,
    amountMinor: Number(payment.amount),
    currency: payment.currency_code,
    status: "captured",
  };

  if (event.name === "payment.captured") captureMedusaPayment(fi, money);
  if (event.name === "refund.created") captureMedusaRefund(fi, money);

  await fi.flush();
}

export const config: SubscriberConfig = {
  event: ["payment.captured", "refund.created"],
};
```

## API

### `captureMedusaPayment(fi, event)`

Records a captured Medusa payment as a processor `payment` event. Pass `subscriptionId` when the order came from a recurring plan.

### `captureMedusaRefund(fi, event)`

Records a Medusa refund as a processor `refund` event.

### `captureMedusaDispute(fi, event)`

Records a dispute (chargeback) raised against an order's payment as a processor `dispute` event.

Medusa has no native dispute object — it comes from the payment processor — but a merchant reconciling Medusa against that processor still has to record it, keyed to the order it acts on. It reconciles through the same path as a refund, so it keeps the `orderId` as its `reference` and points at the disputed payment via `paymentExternalId`.

```ts
captureMedusaDispute(fi, {
  orderId: "order_10432",            // reconciliation reference
  externalId: "dp_123",              // the dispute's own id
  paymentExternalId: "pay_123",      // the payment this dispute acts on
  amountMinor: 4999,
  currency: "usd",
  status: "lost",                    // needs_response | under_review | won | lost
});
```

**Only `status: "lost"` is settled money-out** — the other statuses record the dispute's progress without moving money, and are never flagged. Send each transition as it happens; [here's why](/guide/disputes-and-subscriptions#only-lost-is-settled-money-out).

### `captureMedusaSubscription(fi, event)`

Records a Medusa recurring plan so reconciliation knows a charge is due each period. Not money movement — it's the container a charge is expected to arrive in.

It spans many orders, so it has no `orderId`: the subscription id is its own reconciliation key.

```ts
captureMedusaSubscription(fi, {
  subscriptionId: "sub_123",
  status: "active",                  // active | past_due | canceled | paused | trialing
  amountMinor: 4999,                 // billed each period
  currency: "usd",
  interval: "month",                 // day | week | month | year
  currentPeriodStart: new Date("2026-06-10T00:00:00Z"),
  currentPeriodEnd: new Date("2026-07-10T00:00:00Z"),
});
```

Emit it whenever the plan changes — created, renewed, status change — so `currentPeriodEnd` stays current.

::: danger Pair it with a tagged renewal charge
`captureMedusaSubscription` alone is only half the story. The renewal order's payment must carry the matching `subscriptionId`:

```ts
captureMedusaPayment(fi, {
  orderId: "order_10432",
  externalId: "pay_456",
  amountMinor: 4999,
  currency: "usd",
  subscriptionId: "sub_123",   // ← without this, sub_123 looks unpaid every period
});
```

Reconciliation matches subscriptions against charges carrying their id. An untagged renewal charge makes the plan look unpaid and fires a [false incident every period](/guide/disputes-and-subscriptions#tag-the-charge).
:::

### `MedusaMoneyEvent`

| Field | Type | Required |
| --- | --- | --- |
| `orderId` | `string` | ✓ — used as the reconciliation `reference` |
| `externalId` | `string` | ✓ |
| `amountMinor` | `number` | ✓ |
| `currency` | `string` | ✓ |
| `status` | `string` | — |
| `occurredAt` | `string \| Date` | — |
| `subscriptionId` | `string` | — — tag renewal charges with it |
| `metadata` | `Record<string, unknown>` | — |

### `MedusaDisputeEvent`

`MedusaMoneyEvent` without `status` / `subscriptionId`, plus:

| Field | Type | Required |
| --- | --- | --- |
| `paymentExternalId` | `string` | ✓ — the disputed payment's `externalId` |
| `status` | `"needs_response" \| "under_review" \| "won" \| "lost"` | ✓ |

### `MedusaSubscriptionEvent`

| Field | Type | Required |
| --- | --- | --- |
| `subscriptionId` | `string` | ✓ — its own reconciliation key |
| `status` | `"active" \| "past_due" \| "canceled" \| "paused" \| "trialing"` | ✓ |
| `amountMinor` | `number` | ✓ — billed each period |
| `currency` | `string` | ✓ |
| `interval` | `"day" \| "week" \| "month" \| "year"` | — |
| `currentPeriodStart` | `string \| Date` | — |
| `currentPeriodEnd` | `string \| Date` | — |
| `occurredAt` | `string \| Date` | — |
| `metadata` | `Record<string, unknown>` | — |

## Ledger side

These helpers cover the **processor** side. Record your **ledger** writes (from your accounting/ERP integration) with the same `orderId` as the reference, using the [core `fi.ledger.record`](/node#fi-processor-record-input-fi-ledger-record-input).

Source: [github.com/HatemSaadallah/fin-integrity-medusa](https://github.com/HatemSaadallah/fin-integrity-medusa)
