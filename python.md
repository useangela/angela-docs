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
| `batch_max_size` | `20` | Flush when the batch reaches this size. |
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
    type="payment",             # "payment" | "refund"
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
)
```

| Argument | Required | Notes |
| --- | --- | --- |
| `type` | ✓ | `"payment"` or `"refund"`. |
| `reference` | ✓ | Shared reconciliation key. |
| `external_id` | ✓ | Id of this record on this side. |
| `amount_minor` | ✓ | Integer minor units — see [money model](/guide/money-model). |
| `currency` | ✓ | ISO-4217 code. |

A non-integer `amount_minor` is rejected via `on_error`, never raised.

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
