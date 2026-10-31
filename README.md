# Cafe Website + Ordering Backend

One Flask project that serves the cafe website **and** the backend:
order -> bank payment -> automatic Rapido delivery -> Track Order button.

## Try it (demo mode, no keys needed)

    pip install -r requirements.txt
    cp .env.example .env      # MOCK_MODE=1 is already set for demos
    python app.py             # open http://localhost:5000

In demo mode a fake bank page and a fake Rapido page stand in for the real ones,
so you can place an order, "pay", and see the Track Order button work.

## Going live

1. Set `MOCK_MODE=0` in `.env`. Never leave demo mode on for a real website.
2. Fill `BANK_*` and `RAPIDO_*` keys, `PUBLIC_BASE_URL`, `CAFE_NAME`, `CAFE_ADDRESS`, `CAFE_PHONE`, `ADMIN_KEY`.
3. In `app.py`, adjust `bank_create_payment()` and `rapido_create_delivery()` to match the
   bank's and Rapido's API docs (URLs and field names). Nothing else needs to change.
4. Give the bank the callback URL `PUBLIC_BASE_URL/webhook/bank`. It must send an
   `X-Signature` header (HMAC-SHA256 of the body using `BANK_WEBHOOK_SECRET`), with
   `reference` (our order id), `status` and `amount` in the JSON. Adjust
   `verify_bank_signature()` if the bank signs differently.
5. Run with `gunicorn app:app` behind HTTPS.

## Files

| Path | What it is |
|---|---|
| `app.py` | Backend: API, bank + Rapido adapters, webhooks, demo mode |
| `static/index.html` `style.css` `app.js` | The website (served at `/`) |
| `.env.example` | Settings template |

## Change the menu

The menu lives in the `menu` table of `cafe.db` (created on first run with 5 sample items).
Columns: `name`, `price`, `description`, `image_url` (optional photo; if empty, a built-in
illustration is shown), `available` (1/0). Edit it with any SQLite tool, for example:

    sqlite3 cafe.db "UPDATE menu SET price=160 WHERE name='Cappuccino';"

## API

| Method | Path | Purpose |
|---|---|---|
| GET | /api/menu | Menu for the website |
| POST | /api/orders | Create order, returns `payment_url` |
| GET | /api/orders/<id> | Status + `tracking_url` |
| POST | /webhook/bank | Bank payment confirmation (signature checked) |
| POST | /webhook/rapido | Optional: Rapido "delivered" update |
| GET | /api/admin/orders | Owner view (header `X-Admin-Key`) |
| POST | /api/admin/orders/<id>/dispatch | Retry Rapido dispatch |

Order statuses: PENDING_PAYMENT -> PAID -> DISPATCHED -> DELIVERED
(PAYMENT_FAILED and DISPATCH_FAILED can be retried from the admin endpoint.)

## Using a separate website (e.g. on Replit)

If the site is hosted elsewhere, call the same endpoints from it, set `ALLOWED_ORIGINS`
to that site's address, and have the bank send customers back to `<site>/?order=<id>`.
