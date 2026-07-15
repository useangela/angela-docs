# Python <Badge type="tip" text="core" />

`fin-integrity` is the core Python SDK. The Django and FastAPI adapters build on it.

- Zero runtime dependencies (stdlib only), Python 3.8+
- Background flush thread, non-blocking capture
- Fail-open — never raises into your money path
- Integer minor-units money model, deterministic idempotency

## Install

```bash
pip install fin-integrity
```

## Quickstart

```python
from fin_integrity import init

fi = init(api_key="fi_sk_live_…")   # or set FIN_INTEGRITY_KEY

# processor side — what actually moved
fi.processor.record(
    type="payment", source="stripe", reference="order_10432",
    external_id="ch_123", amount_minor=4999, currency="usd", status="succeeded",
)

# ledger side — your books, same reference ties them together
fi.ledger.record(
    type="payment", reference="order_10432",
    external_id="journal_5001", amount_minor=4999, currency="usd",
)

fi.flush()   # send now (short-lived script or request)
```

## `init(**config)`

Creates a `FinIntegrityClient`, stores it as the singleton, and returns it. `get_client()` returns the same instance elsewhere.

```python
from fin_integrity import init, get_client
init(api_key="fi_sk_live_…")
fi = get_client()
```

### Configuration

All keyword arguments:

| Option | Default | Description |
| --- | --- | --- |
| `api_key` | `env FIN_INTEGRITY_KEY` | Secret key. |
| `endpoint` | hosted default | Ingest base URL. Locally `http://localhost:3005`. |
| `environment` | — | Tags events with an environment. |
| `idempotency` | `"deterministic"` | `"deterministic"` (content hash) or `"uuid"`. |
| `batch_max_size` | `50` | Flush when the batch reaches this size. |
| `flush_interval` | `2.0` | …or after this many seconds. |
| `max_queue_size` | `1000` | Bound on the queue; oldest dropped past it. |
| `retries` | `3` | Retry attempts on 5xx / 429 / network errors. |
| `sample_rate` | `1.0` | Fraction of events kept. Keep at `1.0` for money. |
| `before_send` | — | `callable(envelope) -> envelope | None` to redact/drop. |
| `debug` | `False` | Log transport activity. |
| `dry_run` | `False` | Build + validate but never send. See `inspect()`. |
| `transport` | HTTP | Swap delivery (tests, custom sinks). |
| `on_error` | — | `callable(err)` — the SDK never raises into your code. |

## `fi.processor.record(...)` / `fi.ledger.record(...)`

Keyword-only arguments:

```python
fi.processor.record(
    type="payment",             # "payment" | "refund" | "dispute"
    reference="order_10432",    # shared key across both sides
    external_id="ch_123",       # id of this record on this side
    amount_minor=4999,          # integer minor units
    currency="usd",             # ISO-4217, lowercased for you
    source="stripe",            # optional
    status="succeeded",         # optional
    occurred_at=None,           # optional (datetime or ISO string)
    direction=None,             # optional "credit" | "debit"
    exponent=None,              # optional, for 0/3-decimal currencies
    metadata=None,              # optional dict
    fee_minor=None,             # optional processor fee, minor units
    fee_currency=None,          # optional, defaults to `currency`
    trace_id=None,              # optional correlation id
    payout_id=None,             # optional — the payout this settled in
    subscription_id=None,       # optional — the subscription this charge belongs to
    parent_external_id=None,    # optional — the charge a refund/dispute acts on
)
```

| Argument | Required | Notes |
| --- | --- | --- |
| `type` | ✓ | `"payment"`, `"refund"`, or `"dispute"`. |
| `reference` | ✓ | Shared reconciliation key. |
| `external_id` | ✓ | Id of this record on this side. |
| `amount_minor` | ✓ | Integer minor units — see [money model](/guide/money-model). |
| `currency` | ✓ | ISO-4217 code. |
| `fee_minor` | — | Processor fee; enables net-of-fee reconciliation. |
| `parent_external_id` | — | The charge a refund or dispute acts on. |
| `subscription_id` | — | **Required on renewal charges** — see [tag the charge](/guide/disputes-and-subscriptions#tag-the-charge). |

A non-integer `amount_minor` is rejected via `on_error`, never raised.

### Recording a dispute

`type="dispute"` is money leaving against a charge. `status` carries the lifecycle — `needs_response | under_review | won | lost` — and **only `lost` is settled money-out**. Record every transition; [only `lost` is ever flagged](/guide/disputes-and-subscriptions#only-lost-is-settled-money-out).

```python
fi.processor.record(
    type="dispute",
    source="stripe",
    reference="order_10432",       # same key the charge used
    external_id="dp_123",
    parent_external_id="ch_123",   # the charge this dispute acts on
    amount_minor=4999,
    currency="usd",
    status="lost",
)
```

## `fi.processor.record_subscription(...)`

Records a recurring billing container — **not** money movement. It's what a charge is expected to arrive in, which is what lets reconciliation catch a billing period that produced no charge at all.

```python
from datetime import datetime, timezone

fi.processor.record_subscription(
    source="stripe",
    external_id="sub_123",      # the subscription's id — also its reconciliation key
    amount_minor=4999,          # billed each period
    currency="usd",
    status="active",            # active | past_due | canceled | paused | trialing
    interval="month",           # day | week | month | year
    current_period_start=datetime(2026, 6, 10, tzinfo=timezone.utc),
    current_period_end=datetime(2026, 7, 10, tzinfo=timezone.utc),
)
```

| Argument | Required | Notes |
| --- | --- | --- |
| `external_id` | ✓ | The subscription's id. |
| `amount_minor` | ✓ | Amount billed each period, integer minor units. |
| `currency` | ✓ | ISO-4217 code. |
| `status` | ✓ | `active` \| `past_due` \| `canceled` \| `paused` \| `trialing`. |
| `interval` | — | `day` \| `week` \| `month` \| `year`. |
| `current_period_start` | — | Start of the current period. |
| `current_period_end` | — | When the next charge is expected by. |
| `trace_id`, `occurred_at`, `source`, `metadata` | — | As on `record()`. |

::: tip Send it on every change
Created, renewed, status change — re-send it. `current_period_end` is part of the [idempotency basis](/guide/concepts#the-key-covers-identity-and-state), so a renewal is a new key and genuinely lands. Without `current_period_end` the missing-charge rule has no period to check and stays silent.
:::

## `fi.processor.record_payout(...)`

Records a processor payout (processor → bank). Stored separately; transactions link to it via their `payout_id`.

```python
fi.processor.record_payout(
    source="stripe",
    external_id="po_123",
    amount_minor=128400,
    currency="usd",
    arrival_at=datetime(2026, 7, 12, tzinfo=timezone.utc),
    status="pending",
)
```

`status` and `arrival_at` are in the idempotency basis, so re-send a payout as it goes `pending` → `paid`.

## Handling rejections

`on_error` is the SDK's only channel back to you — it never raises into your money path. Beyond transport failures, it's where **per-event rejections** surface: ingest validates each event and can reject some inside an otherwise-successful batch, delivered as a `RejectedEventsError` with `.rejected` (a list of `{"event_id", "error"}` dicts) and `.batch_size`. See [delivery isn't storage](/guide/concepts#delivery-isn-t-the-same-as-storage).

```python
from fin_integrity import init, RejectedEventsError

def on_error(err):
    if isinstance(err, RejectedEventsError):
        logger.error("fin-integrity rejected %d/%d events: %s",
                     len(err.rejected), err.batch_size, err)
    else:
        logger.error("fin-integrity: %s", err)

fi = init(api_key=os.environ["FIN_INTEGRITY_KEY"], on_error=on_error)
```

## Lifecycle

```python
fi.flush()      # send everything queued now
fi.shutdown()   # drain, stop the flush thread, stop accepting events
```

Call `flush()` before a short-lived process exits; call `shutdown()` on graceful shutdown.

## Testing with `dry_run`

```python
fi = init(dry_run=True)
fi.ledger.record(type="payment", reference="o1",
                 external_id="je1", amount_minor=100, currency="usd")

events = fi.inspect()            # built envelopes, never sent
assert events[0]["amount"] == {"minor": "100", "currency": "usd"}
```

## Framework adapters

- [Django](/django) — settings-based init + drop-in webhook view
- [FastAPI](/fastapi) — lifespan initializer + webhook router

Source: [github.com/HatemSaadallah/fin-integrity-python](https://github.com/HatemSaadallah/fin-integrity-python)
