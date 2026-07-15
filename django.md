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

Point a Stripe webhook at that URL. Payments, refunds, **disputes** and **subscriptions** are recorded on the **processor** side automatically.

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

A subscription's actual charge. The view tags it with `subscription_id`, which is what lets reconciliation pair the charge to its billing period — [without it every renewal looks unpaid](/guide/disputes-and-subscriptions#tag-the-charge). An invoice with no subscription is a one-off and is skipped; its money already arrives via `charge.succeeded`.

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
