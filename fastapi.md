# FastAPI

`fin-integrity-fastapi` gives you a lifespan initializer for the [Python core](/python) and a drop-in Stripe webhook router.

## Install

```bash
pip install fin-integrity-fastapi
```

## Setup

```python
import os
from fastapi import FastAPI
from pydantic import BaseModel
from fin_integrity_fastapi import (
    create_stripe_webhook_router,
    finintegrity_lifespan,
    get_client,
)

app = FastAPI(
    lifespan=finintegrity_lifespan(
        api_key=os.environ["FIN_INTEGRITY_KEY"],
        environment="production",
    ),
)

# records Stripe payments/refunds on the processor side at POST /webhooks/stripe
app.include_router(
    create_stripe_webhook_router(secret=os.environ["STRIPE_WEBHOOK_SECRET"]),
)
```

## `finintegrity_lifespan(**config)`

Returns a FastAPI lifespan that initializes the client on startup and drains it on shutdown. Accepts the same keyword config as the core [`init()`](/python#configuration). Fail-open — a bad config never blocks startup.

```python
app = FastAPI(lifespan=finintegrity_lifespan(api_key="fi_sk_live_…"))
```

## `create_stripe_webhook_router(secret, path="/webhooks/stripe")`

Returns an `APIRouter` with a `POST` endpoint that verifies the Stripe signature and records payments, refunds, **disputes** and **subscriptions** on the **processor** side.

| Argument | Default | Description |
| --- | --- | --- |
| `secret` | — | Stripe webhook signing secret (`whsec_…`). |
| `path` | `"/webhooks/stripe"` | Route to mount the handler on. |

### Stripe event mapping

| Stripe event | Recorded as |
| --- | --- |
| `charge.succeeded`, `payment_intent.succeeded` | `payment`, status `succeeded` |
| `charge.refunded` | `refund`, status `succeeded` |
| `charge.dispute.created`, `.updated`, `.closed` | `dispute` — `parent_external_id` set to the charge |
| `customer.subscription.created`, `.updated`, `.deleted` | `record_subscription(...)` |
| `invoice.paid` | `payment` tagged with `subscription_id` |

Anything else is ignored. Events that can't be mapped are logged and skipped rather than sent — the reference is `metadata.reference`, falling back to the charge the event acts on, then the object id.

#### Dispute statuses

Stripe's `warning_*` variants are the same states during the early-fraud-warning phase, so they fold onto their base status:

| Stripe status | Recorded as |
| --- | --- |
| `needs_response`, `warning_needs_response` | `needs_response` |
| `under_review`, `warning_under_review` | `under_review` |
| `won` | `won` |
| `lost` | `lost` — **the only settled money-out state** |

Two statuses are **deliberately skipped**:

- **`charge_refunded`** — the dispute ended because the charge was refunded, and `charge.refunded` already books that money out. Recording it here too would count the same money twice.
- **`warning_closed`** — an early warning that never became a dispute. No money moved.

#### Subscription statuses

| Stripe status | Recorded as |
| --- | --- |
| `active` | `active` |
| `trialing` | `trialing` |
| `past_due` | `past_due` |
| `unpaid` | `past_due` — retries exhausted, but still a live container owed money |
| `canceled` | `canceled` |
| `paused` | `paused` |

**`incomplete` and `incomplete_expired` are deliberately skipped**: billing never started, so there is no period a charge is owed for. Recording one as `active` would manufacture a [`missing_subscription_charge`](/guide/disputes-and-subscriptions#missing-subscription-charge) incident for money that was never due.

#### `invoice.paid`

A subscription's actual charge. The router tags it with `subscription_id`, which is what lets reconciliation pair the charge to its billing period — [without it every renewal looks unpaid](/guide/disputes-and-subscriptions#tag-the-charge). An invoice with no subscription is a one-off and is skipped; its money already arrives via `charge.succeeded`.

## Record your ledger writes

```python
from fin_integrity_fastapi import get_client

class Checkout(BaseModel):
    reference: str
    amount_minor: int
    currency: str

@app.post("/checkout")
def checkout(body: Checkout):
    # …your payment + ledger logic…
    get_client().ledger.record(
        type="payment",
        reference=body.reference,
        external_id=f"journal_{body.reference}",
        amount_minor=body.amount_minor,
        currency=body.currency,
    )
    return {"ok": True}
```

::: tip Share the reference
Set `metadata={"reference": order.reference}` on the Stripe PaymentIntent so the webhook and your ledger write agree on the key.
:::

Source: [github.com/HatemSaadallah/fin-integrity-fastapi](https://github.com/HatemSaadallah/fin-integrity-fastapi)
