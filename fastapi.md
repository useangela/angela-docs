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

Returns an `APIRouter` with a `POST` endpoint that verifies the Stripe signature and records `charge.succeeded` / `payment_intent.succeeded` / `charge.refunded` on the **processor** side.

| Argument | Default | Description |
| --- | --- | --- |
| `secret` | — | Stripe webhook signing secret (`whsec_…`). |
| `path` | `"/webhooks/stripe"` | Route to mount the handler on. |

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
