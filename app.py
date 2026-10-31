"""
Cafe ordering app (Flask): website + backend in one project.

Flow:
  1. Customer places order      -> POST /api/orders
  2. Backend asks the BANK API for a payment request (link / QR / UPI intent)
  3. Customer pays; BANK calls  -> POST /webhook/bank   (signature verified)
  4. Backend marks order PAID and dispatches it to RAPIDO automatically
  5. Rapido returns a tracking link, saved on the order
  6. Website calls              -> GET /api/orders/<id>  and shows a "Track Order" button
     that simply opens `tracking_url` (Rapido's own page shows captain + live location,
     so this server never polls for live updates).

The website itself lives in ./static and is served at "/".

NOTE: Bank and Rapido do not publish one universal API, so the two client
functions (bank_create_payment, rapido_create_delivery) are adapters. When the
owner gets API docs from each, only those two functions (and the field names
in the webhook) need adjusting. Everything else stays the same.

DEMO MODE: set MOCK_MODE=1 to simulate the bank and Rapido locally so the whole
flow can be tried with no keys. Always set MOCK_MODE=0 before going live,
otherwise anyone could mark their own order as paid.
"""

import hashlib
import hmac
import json
import os
import re
import sqlite3
import uuid
from contextlib import closing
from datetime import datetime, timezone
from html import escape

import requests
from flask import Flask, jsonify, redirect, request, g, send_from_directory
from dotenv import load_dotenv

try:  # only needed when a separate website (not /static) calls this API
    from flask_cors import CORS
except ImportError:  # pragma: no cover
    CORS = None

load_dotenv()

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# --------------------------------------------------------------------------
# Config (all from environment / .env)
# --------------------------------------------------------------------------
DB_PATH = os.getenv("DB_PATH", os.path.join(BASE_DIR, "cafe.db"))

CAFE_NAME = os.getenv("CAFE_NAME", "My Cafe")
CAFE_ADDRESS = os.getenv("CAFE_ADDRESS", "")
CAFE_PHONE = os.getenv("CAFE_PHONE", "")

PUBLIC_BASE_URL = os.getenv("PUBLIC_BASE_URL", "http://localhost:5000").rstrip("/")

BANK_API_BASE = os.getenv("BANK_API_BASE", "").rstrip("/")
BANK_API_KEY = os.getenv("BANK_API_KEY", "")
BANK_WEBHOOK_SECRET = os.getenv("BANK_WEBHOOK_SECRET", "")

RAPIDO_API_BASE = os.getenv("RAPIDO_API_BASE", "").rstrip("/")
RAPIDO_API_KEY = os.getenv("RAPIDO_API_KEY", "")

ADMIN_KEY = os.getenv("ADMIN_KEY", "")
ALLOWED_ORIGINS = os.getenv("ALLOWED_ORIGINS", "*")
MOCK_MODE = os.getenv("MOCK_MODE", "0") == "1"

REQUEST_TIMEOUT = 20

app = Flask(
    __name__,
    static_folder=os.path.join(BASE_DIR, "static"),
    static_url_path="/static",
)
if CORS is not None:
    CORS(app, origins=ALLOWED_ORIGINS.split(","))

# --------------------------------------------------------------------------
# Database (SQLite, simple and enough for one cafe)
# --------------------------------------------------------------------------
SCHEMA = """
CREATE TABLE IF NOT EXISTS menu (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    price REAL NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    image_url TEXT,
    available INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    customer_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    address TEXT NOT NULL,
    items_json TEXT NOT NULL,
    total REAL NOT NULL,
    status TEXT NOT NULL,
    payment_url TEXT,
    payment_ref TEXT,
    rapido_order_id TEXT,
    tracking_url TEXT,
    error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
"""

# Order status values
PENDING_PAYMENT = "PENDING_PAYMENT"
PAID = "PAID"
DISPATCHED = "DISPATCHED"
DELIVERED = "DELIVERED"
DISPATCH_FAILED = "DISPATCH_FAILED"
PAYMENT_FAILED = "PAYMENT_FAILED"

SUCCESS_STATES = ("SUCCESS", "PAID", "CAPTURED")
FAILURE_STATES = ("FAILED", "EXPIRED", "CANCELLED")

SAMPLE_MENU = [
    ("Cappuccino", 150, "Rich espresso, silky steamed milk and a cloud of foam."),
    ("Cold Coffee", 170, "Chilled, creamy and strong. Blended over ice."),
    ("Veg Sandwich", 120, "Toasted bread, fresh veggies, cheese and green chutney."),
    ("Paneer Wrap", 180, "Spiced paneer, crunchy salad and mint mayo in a warm wrap."),
    ("Brownie", 100, "Fudgy chocolate brownie with a crackly top."),
]


def get_db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
    return g.db


@app.teardown_appcontext
def close_db(_exc):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def init_db():
    with closing(sqlite3.connect(DB_PATH)) as db:
        db.executescript(SCHEMA)
        count = db.execute("SELECT COUNT(*) FROM menu").fetchone()[0]
        if count == 0:
            # Sample items. Replace with the cafe's real menu.
            db.executemany(
                "INSERT INTO menu (name, price, description) VALUES (?, ?, ?)",
                SAMPLE_MENU,
            )
        db.commit()


def now():
    return datetime.now(timezone.utc).isoformat()


def order_to_dict(row, include_private=False):
    data = {
        "id": row["id"],
        "customer_name": row["customer_name"],
        "items": json.loads(row["items_json"]),
        "total": row["total"],
        "status": row["status"],
        "payment_url": row["payment_url"],
        "tracking_url": row["tracking_url"],
        "created_at": row["created_at"],
    }
    if include_private:
        data.update(
            phone=row["phone"],
            address=row["address"],
            payment_ref=row["payment_ref"],
            rapido_order_id=row["rapido_order_id"],
            error=row["error"],
        )
    return data


def set_order(db, order_id, **fields):
    fields["updated_at"] = now()
    cols = ", ".join(f"{k} = ?" for k in fields)
    db.execute(f"UPDATE orders SET {cols} WHERE id = ?", (*fields.values(), order_id))
    db.commit()


# --------------------------------------------------------------------------
# BANK adapter  (adjust to the bank's API docs)
# --------------------------------------------------------------------------
def bank_create_payment(order_id, amount, customer_name, phone):
    """
    Ask the bank to create a payment request for this order.
    Must return: {"payment_ref": str, "payment_url": str}
      payment_url = hosted payment page, UPI intent link or QR image URL.
    The bank should send the customer back to  PUBLIC_BASE_URL/?order=<order_id>
    after payment so the website can show the order status.
    """
    if MOCK_MODE:
        return {"payment_ref": f"mock_{order_id}", "payment_url": f"/mock-pay/{order_id}"}
    if not BANK_API_BASE:
        raise RuntimeError("BANK_API_BASE is not set")

    resp = requests.post(
        f"{BANK_API_BASE}/payments",
        headers={
            "Authorization": f"Bearer {BANK_API_KEY}",
            "Content-Type": "application/json",
        },
        json={
            "reference": order_id,          # we use our order id as the reference
            "amount": round(amount, 2),
            "currency": "INR",
            "customer": {"name": customer_name, "phone": phone},
            "callback_url": f"{PUBLIC_BASE_URL}/webhook/bank",
            "return_url": f"{PUBLIC_BASE_URL}/?order={order_id}",
        },
        timeout=REQUEST_TIMEOUT,
    )
    resp.raise_for_status()
    data = resp.json()
    return {
        "payment_ref": data.get("id") or data.get("payment_ref"),
        "payment_url": data.get("payment_url") or data.get("url"),
    }


def verify_bank_signature(raw_body: bytes, signature: str) -> bool:
    if not BANK_WEBHOOK_SECRET:
        return False  # never accept unsigned webhooks
    expected = hmac.new(
        BANK_WEBHOOK_SECRET.encode(), raw_body, hashlib.sha256
    ).hexdigest()
    return hmac.compare_digest(expected, signature or "")


# --------------------------------------------------------------------------
# RAPIDO adapter  (adjust to Rapido's API docs once the owner has access)
# --------------------------------------------------------------------------
def rapido_create_delivery(order):
    """
    Create a delivery request with Rapido.
    Must return: {"rapido_order_id": str, "tracking_url": str}
    """
    if MOCK_MODE:
        return {
            "rapido_order_id": f"mock_rapido_{order['id']}",
            "tracking_url": f"/mock-track/{order['id']}",
        }
    if not RAPIDO_API_BASE:
        raise RuntimeError("RAPIDO_API_BASE is not set")

    items = json.loads(order["items_json"])
    resp = requests.post(
        f"{RAPIDO_API_BASE}/orders",
        headers={
            "Authorization": f"Bearer {RAPIDO_API_KEY}",
            "Content-Type": "application/json",
        },
        json={
            "reference": order["id"],
            "pickup": {
                "name": CAFE_NAME,
                "address": CAFE_ADDRESS,
                "phone": CAFE_PHONE,
            },
            "drop": {
                "name": order["customer_name"],
                "address": order["address"],
                "phone": order["phone"],
            },
            "items": [{"name": i["name"], "quantity": i["qty"]} for i in items],
            "payment_mode": "PREPAID",  # already paid through the bank
        },
        timeout=REQUEST_TIMEOUT,
    )
    resp.raise_for_status()
    data = resp.json()
    return {
        "rapido_order_id": data.get("order_id") or data.get("id"),
        "tracking_url": data.get("tracking_url") or data.get("track_url"),
    }


def dispatch_to_rapido(db, order_id):
    """Idempotent: only dispatches orders that are PAID (or failed before)."""
    order = db.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
    if order is None or order["status"] not in (PAID, DISPATCH_FAILED):
        return
    try:
        result = rapido_create_delivery(order)
        set_order(
            db,
            order_id,
            status=DISPATCHED,
            rapido_order_id=result["rapido_order_id"],
            tracking_url=result["tracking_url"],
            error=None,
        )
    except Exception as exc:  # keep the order, let the owner retry
        app.logger.exception("Rapido dispatch failed for %s", order_id)
        set_order(db, order_id, status=DISPATCH_FAILED, error=str(exc)[:500])


def process_bank_event(db, order_id, status, paid_amount=None):
    """Shared by the real bank webhook and the demo payment page."""
    order = db.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
    if order is None:
        return {"error": "unknown order"}, 404

    status = str(status).upper()
    if status in SUCCESS_STATES:
        if paid_amount is not None:
            try:
                mismatch = abs(float(paid_amount) - order["total"]) > 0.01
            except (TypeError, ValueError):
                return {"error": "invalid amount"}, 400
            if mismatch:
                if order["status"] == PENDING_PAYMENT:
                    set_order(db, order_id, status=PAYMENT_FAILED, error="amount mismatch")
                return {"error": "amount mismatch"}, 400
        if order["status"] == PENDING_PAYMENT:
            set_order(db, order_id, status=PAID)
            dispatch_to_rapido(db, order_id)   # automatic hand-off to Rapido
    elif status in FAILURE_STATES:
        if order["status"] == PENDING_PAYMENT:
            set_order(db, order_id, status=PAYMENT_FAILED)

    return {"ok": True}, 200


# --------------------------------------------------------------------------
# Website + API routes
# --------------------------------------------------------------------------
@app.get("/")
def home():
    return send_from_directory(app.static_folder, "index.html")


@app.get("/favicon.ico")
def favicon():
    return "", 204  # the site sets its own icon inline; this just avoids a 404 in logs


@app.get("/api/health")
def health():
    return jsonify(
        ok=True,
        cafe=CAFE_NAME,
        address=CAFE_ADDRESS,
        phone=CAFE_PHONE,
        mock=MOCK_MODE,
    )


@app.get("/api/menu")
def menu():
    rows = get_db().execute(
        "SELECT id, name, price, description, image_url FROM menu "
        "WHERE available = 1 ORDER BY id"
    ).fetchall()
    return jsonify([dict(r) for r in rows])


@app.post("/api/orders")
def create_order():
    body = request.get_json(silent=True) or {}
    name = str(body.get("customer_name") or "").strip()
    phone = str(body.get("phone") or "").strip()
    address = str(body.get("address") or "").strip()
    cart = body.get("items") or []  # [{"id": 1, "qty": 2}, ...]

    if not (name and phone and address and cart):
        return jsonify(error="Please fill in your name, phone, address and add items."), 400
    if not isinstance(cart, list) or len(cart) > 30:
        return jsonify(error="invalid cart"), 400
    if len(name) > 80 or len(address) > 300:
        return jsonify(error="name or address is too long"), 400
    if not 10 <= len(re.sub(r"\D", "", phone)) <= 15:
        return jsonify(error="Please enter a valid phone number."), 400

    db = get_db()
    items, total = [], 0.0
    for line in cart:
        try:
            item_id, qty = int(line["id"]), int(line["qty"])
        except (KeyError, TypeError, ValueError):
            return jsonify(error="invalid item format"), 400
        if qty < 1 or qty > 50:
            return jsonify(error="invalid quantity"), 400
        row = db.execute(
            "SELECT * FROM menu WHERE id = ? AND available = 1", (item_id,)
        ).fetchone()
        if row is None:
            return jsonify(error="One of the items is no longer available."), 400
        # Price always comes from our DB, never from the browser.
        items.append({"id": row["id"], "name": row["name"], "price": row["price"], "qty": qty})
        total += row["price"] * qty

    order_id = uuid.uuid4().hex[:12]
    db.execute(
        "INSERT INTO orders (id, customer_name, phone, address, items_json, total, "
        "status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
        (order_id, name, phone, address, json.dumps(items), total,
         PENDING_PAYMENT, now(), now()),
    )
    db.commit()

    try:
        pay = bank_create_payment(order_id, total, name, phone)
        if not pay.get("payment_url"):
            raise RuntimeError("bank did not return a payment_url")
        set_order(db, order_id, payment_ref=pay["payment_ref"], payment_url=pay["payment_url"])
    except Exception as exc:
        app.logger.exception("Bank payment creation failed for %s", order_id)
        set_order(db, order_id, status=PAYMENT_FAILED, error=str(exc)[:500])
        return jsonify(error="Could not start payment, please try again."), 502

    row = db.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
    return jsonify(order_to_dict(row)), 201


@app.get("/api/orders/<order_id>")
def get_order(order_id):
    row = get_db().execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
    if row is None:
        return jsonify(error="order not found"), 404
    return jsonify(order_to_dict(row))


@app.post("/webhook/bank")
def bank_webhook():
    raw = request.get_data()
    if not verify_bank_signature(raw, request.headers.get("X-Signature", "")):
        return jsonify(error="invalid signature"), 401

    try:
        event = json.loads(raw or b"{}")
    except ValueError:
        return jsonify(error="invalid json"), 400

    body, code = process_bank_event(
        get_db(), event.get("reference"), event.get("status", ""), event.get("amount")
    )
    return jsonify(body), code


@app.post("/webhook/rapido")
def rapido_webhook():
    """Optional: lets Rapido tell us when the order is delivered.
    TODO: verify Rapido's signature here once their docs say how."""
    event = request.get_json(silent=True) or {}
    order_id = event.get("reference")
    if str(event.get("status", "")).upper() == "DELIVERED" and order_id:
        set_order(get_db(), order_id, status=DELIVERED)
    return jsonify(ok=True)


# ---- Demo mode pages (only when MOCK_MODE=1) -----------------------------
MOCK_STYLE = (
    "<style>body{font-family:system-ui,sans-serif;background:#fff6ea;color:#2b1a12;"
    "display:grid;place-items:center;min-height:100vh;margin:0;padding:20px}"
    ".c{background:#fff;border-radius:24px;padding:28px;max-width:380px;width:100%;"
    "box-shadow:0 20px 60px rgba(0,0,0,.12);text-align:center}"
    "h1{font-size:20px;margin:0 0 6px}p{color:#6b5a4e;margin:6px 0}"
    ".amt{font-size:38px;font-weight:800;margin:14px 0}"
    "button{font:inherit;font-weight:700;border:0;border-radius:99px;padding:14px 22px;"
    "width:100%;cursor:pointer;margin-top:10px;background:#111;color:#fff}"
    "button.alt{background:#eee;color:#111}.tag{display:inline-block;background:#ffe27a;"
    "border-radius:99px;font-size:12px;padding:4px 10px;font-weight:700}</style>"
)


def mock_order_or_404(order_id):
    if not MOCK_MODE:
        return None
    return get_db().execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()


@app.get("/mock-pay/<order_id>")
def mock_pay(order_id):
    order = mock_order_or_404(order_id)
    if order is None:
        return "Not found", 404
    if order["status"] != PENDING_PAYMENT:
        return redirect(f"/?order={order_id}")
    return (
        f"<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'>"
        f"<title>Demo bank</title>{MOCK_STYLE}<div class=c>"
        f"<span class=tag>DEMO BANK. NO REAL MONEY</span>"
        f"<h1>Pay {escape(CAFE_NAME)}</h1><div class=amt>₹{order['total']:g}</div>"
        f"<p>Order {escape(order_id)}</p>"
        f"<form method=post action='/mock-pay/{escape(order_id)}/confirm'>"
        f"<input type=hidden name=result value=SUCCESS><button>Pay now</button></form>"
        f"<form method=post action='/mock-pay/{escape(order_id)}/confirm'>"
        f"<input type=hidden name=result value=FAILED><button class=alt>Cancel payment</button></form>"
        f"</div>"
    )


@app.post("/mock-pay/<order_id>/confirm")
def mock_pay_confirm(order_id):
    order = mock_order_or_404(order_id)
    if order is None:
        return "Not found", 404
    result = "SUCCESS" if request.form.get("result") == "SUCCESS" else "FAILED"
    process_bank_event(get_db(), order_id, result, order["total"])
    return redirect(f"/?order={order_id}")


@app.get("/mock-track/<order_id>")
def mock_track(order_id):
    order = mock_order_or_404(order_id)
    if order is None:
        return "Not found", 404
    delivered = order["status"] == DELIVERED
    button = "" if delivered else (
        f"<form method=post action='/mock-track/{escape(order_id)}/delivered'>"
        f"<button>Demo: mark as delivered</button></form>"
    )
    return (
        f"<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'>"
        f"<title>Demo Rapido tracking</title>{MOCK_STYLE}<div class=c>"
        f"<span class=tag>DEMO RAPIDO PAGE</span>"
        f"<h1>{'Delivered 🎉' if delivered else 'Captain is on the way 🛵'}</h1>"
        f"<p>Order {escape(order_id)}</p>"
        f"<p>In real use, Rapido's own page shows the captain and live location here.</p>"
        f"{button}<a href='/?order={escape(order_id)}'><button class=alt>Back to the cafe</button></a>"
        f"</div>"
    )


@app.post("/mock-track/<order_id>/delivered")
def mock_track_delivered(order_id):
    order = mock_order_or_404(order_id)
    if order is None:
        return "Not found", 404
    if order["status"] == DISPATCHED:
        set_order(get_db(), order_id, status=DELIVERED)
    return redirect(f"/mock-track/{order_id}")


# ---- Owner/admin helpers (protected by ADMIN_KEY header) -----------------
def admin_ok():
    return bool(ADMIN_KEY) and hmac.compare_digest(
        request.headers.get("X-Admin-Key", ""), ADMIN_KEY
    )


@app.get("/api/admin/orders")
def admin_orders():
    if not admin_ok():
        return jsonify(error="unauthorized"), 401
    rows = get_db().execute(
        "SELECT * FROM orders ORDER BY created_at DESC LIMIT 100"
    ).fetchall()
    return jsonify([order_to_dict(r, include_private=True) for r in rows])


@app.post("/api/admin/orders/<order_id>/dispatch")
def admin_retry_dispatch(order_id):
    """Retry Rapido dispatch for a PAID / DISPATCH_FAILED order."""
    if not admin_ok():
        return jsonify(error="unauthorized"), 401
    db = get_db()
    dispatch_to_rapido(db, order_id)
    row = db.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
    if row is None:
        return jsonify(error="order not found"), 404
    return jsonify(order_to_dict(row, include_private=True))


init_db()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", 5000)), debug=False)
