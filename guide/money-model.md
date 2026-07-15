# The money model

Money bugs are the ones you can't afford. fin·integrity represents every amount the same way, everywhere, in every SDK.

## Minor units, never floats

An amount is an **integer count of the currency's minor units** plus an **ISO-4217 currency code**. Never a float.

```ts
{ minor: 4999, currency: "usd" }   // $49.99
{ minor: 1000, currency: "jpy" }   // ¥1000  (JPY has no minor unit)
```

Floats can't represent `0.10` exactly; repeated arithmetic drifts. Integers of the smallest unit are exact and are how processors themselves model money (Stripe's `amount` is already in minor units).

- **Node** accepts `number | bigint` for `minor` and serializes it as a string — large ledgers stay exact past `Number.MAX_SAFE_INTEGER`.
- **Python** takes an integer `amount_minor`; a non-integer is rejected (and, being fail-open, routed to your error hook rather than raised).

## Currency

Always a lowercase ISO-4217 code. The SDK lowercases it for you, so `"USD"` and `"usd"` are the same. **Currency is compared during matching** — the same reference booked in a different currency is a `currency_mismatch` incident, not a silent miss.

## Zero- and three-decimal currencies

Most currencies have 2 minor digits. Some have 0 (JPY, KRW) or 3 (BHD, KWD). When a currency's exponent isn't the default, pass it explicitly:

::: code-group

```ts [Node]
// 10.000 BHD  — three-decimal currency
fi.processor.record({
  type: "payment",
  reference: "order_88",
  external_id: "ch_88",
  amount: { minor: 10000, currency: "bhd", exponent: 3 },
});
```

```python [Python]
# 10.000 BHD — three-decimal currency
fi.processor.record(
    type="payment",
    reference="order_88",
    external_id="ch_88",
    amount_minor=10000,
    currency="bhd",
    exponent=3,
)
```

:::

## Payments, refunds and disputes

`type` is `"payment"`, `"refund"`, or `"dispute"`. Money leaving is recorded as its own event with a **positive `minor`** — never as a negative payment. This keeps the "missing" rules precise: a refund that never reached the ledger is a distinct, high-severity incident, not a rounding artifact in a running total.

| `type` | Direction of money | Points at its charge via |
| --- | --- | --- |
| `payment` | In | — |
| `refund` | Out | `parentExternalId` |
| `dispute` | Out, **if lost** | `parentExternalId` |

A **dispute** is money leaving against a charge — the same shape as a refund, so it reconciles through the same path. The difference is that a dispute has a lifecycle and only its `lost` end state is settled money-out. That, and the recurring containers that make an *un*-charged period detectable, are covered in [disputes & subscriptions](/guide/disputes-and-subscriptions).

If your books distinguish credits and debits, set `direction: "credit" | "debit"` for extra evidence on the incident.

## A worked example

An order for **$49.99** that gets refunded **$5.00**:

```ts
// original payment — both sides agree
fi.processor.record({ type: "payment", reference: "order_10432",
  external_id: "ch_1", amount: { minor: 4999, currency: "usd" } });
fi.ledger.record({ type: "payment", reference: "order_10432",
  external_id: "je_1", amount: { minor: 4999, currency: "usd" } });

// partial refund — processor issued it…
fi.processor.record({ type: "refund", reference: "order_10432",
  external_id: "re_1", amount: { minor: 500, currency: "usd" } });

// …if the matching ledger refund never gets recorded,
// fin·integrity raises "missing refund" — overstated income, caught same day.
```

Next up — pick your SDK: [Node](/node) · [Python](/python) and the framework adapters in the sidebar.
