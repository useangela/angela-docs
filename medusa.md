# Medusa

`@fin-integrity/medusa` provides helpers to capture Medusa payments and refunds on the processor side from a subscriber, using the [Node core](/node).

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

Records a captured Medusa payment as a processor `payment` event.

### `captureMedusaRefund(fi, event)`

Records a Medusa refund as a processor `refund` event.

### `MedusaMoneyEvent`

| Field | Type | Required |
| --- | --- | --- |
| `orderId` | `string` | ✓ — used as the reconciliation `reference` |
| `externalId` | `string` | ✓ |
| `amountMinor` | `number` | ✓ |
| `currency` | `string` | ✓ |
| `status` | `string` | — |
| `occurredAt` | `string \| Date` | — |
| `metadata` | `Record<string, unknown>` | — |

## Ledger side

These helpers cover the **processor** side. Record your **ledger** writes (from your accounting/ERP integration) with the same `orderId` as the reference, using the [core `fi.ledger.record`](/node#fi-processor-record-input-fi-ledger-record-input).

Source: [github.com/HatemSaadallah/fin-integrity-medusa](https://github.com/HatemSaadallah/fin-integrity-medusa)
