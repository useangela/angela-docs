# Django

`fin-integrity-django` initializes the [Python core](/python) from your Django settings and gives you a drop-in Stripe webhook view.

## Install

```bash
pip install fin-integrity-django
```

## 1. Add the app and configure it

```python
# settings.py
INSTALLED_APPS = [
    # …
    "fin_integrity_django",
]

FIN_INTEGRITY = {
    "api_key": os.environ["FIN_INTEGRITY_KEY"],
    "environment": "production",
}

STRIPE_WEBHOOK_SECRET = os.environ["STRIPE_WEBHOOK_SECRET"]
```

The app initializes the fin·integrity singleton on startup. It's **fail-open** — a bad config never blocks your app from booting. The `FIN_INTEGRITY` dict accepts the same keys as the core [`init()`](/python#configuration).

## 2. Wire up the webhook

```python
# urls.py
from django.urls import path
from fin_integrity_django.views import stripe_webhook

urlpatterns = [
    path("webhooks/stripe/", stripe_webhook),
]
```

Point a Stripe webhook at that URL. `charge.succeeded` / `payment_intent.succeeded` / `charge.refunded` are recorded on the **processor** side automatically.

## 3. Record your ledger writes

Wherever you post to your books, record the ledger side with the same reference:

```python
from fin_integrity_django import get_client

get_client().ledger.record(
    type="payment",
    reference=order.reference,        # same reference as the Stripe metadata
    external_id=journal_entry.id,
    amount_minor=order.total_minor,
    currency=order.currency,
)
```

::: tip Share the reference
Set `metadata={"reference": order.reference}` when you create the Stripe PaymentIntent so both sides use the same key. Otherwise the Stripe object id is used.
:::

## Optional Stripe extra

The webhook view uses the `stripe` package to verify signatures. Install it with the extra:

```bash
pip install "fin-integrity-django[stripe]"
```

Source: [github.com/HatemSaadallah/fin-integrity-django](https://github.com/HatemSaadallah/fin-integrity-django)
