# NestJS

`@useangela/nestjs` wraps the [Node core](/node) in an injectable, global Nest module — no manual singleton wiring.

## Install

```bash
npm install @useangela/node @useangela/nestjs
```

## Register the module

`AngelaModule.forRoot(config)` is **global** — register it once in your root module and inject the client anywhere.

```ts
import { Module } from "@nestjs/common";
import { AngelaModule } from "@useangela/nestjs";

@Module({
  imports: [
    AngelaModule.forRoot({
      apiKey: process.env.ANGELA_KEY,
      environment: "production",
    }),
  ],
})
export class AppModule {}
```

`forRoot` takes the same [config object](/node#configuration) as the core `init()`.

## Inject the client

Inject `AngelaClient` by type in any provider or controller:

```ts
import { Body, Controller, Post } from "@nestjs/common";
import { AngelaClient } from "@useangela/node";

@Controller("checkout")
export class CheckoutController {
  constructor(private readonly fi: AngelaClient) {}

  @Post()
  async create(@Body() body: { reference: string; amountMinor: number; currency: string }) {
    // …your payment + ledger logic…
    this.fi.ledger.record({
      type: "payment",
      reference: body.reference,
      external_id: `journal_${body.reference}`,
      amount: { minor: body.amountMinor, currency: body.currency },
    });
    return { ok: true };
  }
}
```

You can also inject via the exported token if you prefer string-based DI:

```ts
import { Inject } from "@nestjs/common";
import { ANGELA_CLIENT } from "@useangela/nestjs";
import type { AngelaClient } from "@useangela/node";

constructor(@Inject(ANGELA_CLIENT) private readonly fi: AngelaClient) {}
```

## Everything from the core

Once injected, `fi` is the full [`AngelaClient`](/node) — `processor.record`, `processor.recordSubscription`, `processor.recordPayout`, `ledger.record`, `flush`, `shutdown`, `inspect`. Disputes and subscriptions are recorded through those same core methods:

```ts
this.fi.processor.record({
  type: "dispute",
  reference: "order_10432",
  external_id: "dp_123",
  parentExternalId: "ch_123",      // the charge this dispute acts on
  amount: { minor: 4999, currency: "usd" },
  status: "lost",                  // only `lost` is settled money-out
});
```

::: info No webhook adapter here
Unlike [Express](/express), [Django](/django) and [FastAPI](/fastapi), this package ships the module only — there's no Stripe webhook handler, so nothing maps Stripe's dispute/subscription/`invoice.paid` events for you. Pair it with `instrumentStripe` for the money you initiate, and write a Nest controller that verifies the signature and calls `fi.processor.record(...)` / `fi.processor.recordSubscription(...)` for the rest. If you do, tag renewal charges with `subscriptionId` — [it's the one thing that must not be missed](/guide/disputes-and-subscriptions#tag-the-charge).
:::

Source: [github.com/useangela/angela-nestjs](https://github.com/useangela/angela-nestjs)
