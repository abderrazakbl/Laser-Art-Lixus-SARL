"""Small production-minded backend for Laser ART Lixus' static storefront.

Private uploads and metadata live outside the web root. Configure ADMIN_PASSWORD,
SESSION_SECRET, and (in production) APP_COOKIE_SECURE=1 before starting the server.
"""
from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import time
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import Depends, FastAPI, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = Path(os.environ.get("APP_DATA_DIR", BASE_DIR.parent / f"{BASE_DIR.name}-private")).resolve()
UPLOAD_DIR = DATA_DIR / "uploads"
DB_PATH = DATA_DIR / "private.sqlite3"
CATALOG_PATH = BASE_DIR / "data" / "products.json"
SESSION_COOKIE = "lal_admin"
SESSION_SECONDS = 8 * 60 * 60
MAX_FILE_BYTES = 50 * 1024 * 1024
ALLOWED_EXTENSIONS = {".dxf", ".dwg", ".step", ".stp", ".iges", ".igs", ".pdf", ".svg", ".ai", ".eps", ".png", ".jpg", ".jpeg"}
SECRET = os.environ.get("SESSION_SECRET", "")
COOKIE_SECURE = os.environ.get("APP_COOKIE_SECURE", "0") == "1"
_upload_attempts: dict[str, list[float]] = {}
_login_attempts: dict[str, list[float]] = {}
_tracking_attempts: dict[str, list[float]] = {}


def connect_db() -> sqlite3.Connection:
    db = sqlite3.connect(DB_PATH, timeout=15)
    db.row_factory = sqlite3.Row
    return db


def init_db() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    with connect_db() as db:
        db.execute("""CREATE TABLE IF NOT EXISTS uploads (
            reference TEXT PRIMARY KEY,
            original_name TEXT NOT NULL,
            stored_name TEXT NOT NULL,
            size_bytes INTEGER NOT NULL,
            uploaded_at TEXT NOT NULL,
            expires_at TEXT NOT NULL
        )""")
        db.execute("""CREATE TABLE IF NOT EXISTS quote_requests (
            reference TEXT PRIMARY KEY,
            created_at TEXT NOT NULL,
            customer_name TEXT NOT NULL,
            customer_phone TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'received',
            updated_at TEXT NOT NULL
        )""")


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def purge_expired() -> int:
    if not DB_PATH.exists():
        return 0
    now = utc_now().isoformat()
    with connect_db() as db:
        expired = db.execute("SELECT reference, stored_name FROM uploads WHERE expires_at <= ?", (now,)).fetchall()
        for row in expired:
            path = UPLOAD_DIR / row["stored_name"]
            try:
                path.unlink(missing_ok=True)
            except OSError:
                pass
        db.executemany("DELETE FROM uploads WHERE reference = ?", [(row["reference"],) for row in expired])
    return len(expired)


async def expiry_worker() -> None:
    while True:
        await asyncio.to_thread(purge_expired)
        await asyncio.sleep(60 * 60)


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    task = asyncio.create_task(expiry_worker())
    yield
    task.cancel()
    try:
        await task
    except asyncio.CancelledError:
        pass


app = FastAPI(title="Laser ART Lixus", docs_url=None, redoc_url=None, lifespan=lifespan)


def admin_token(expiry: int, nonce: str) -> str:
    payload = f"{expiry}.{nonce}"
    signature = hmac.new(SECRET.encode(), payload.encode(), hashlib.sha256).hexdigest()
    return f"{payload}.{signature}"


def is_valid_token(token: str | None) -> bool:
    if not token or not SECRET:
        return False
    try:
        expiry_text, nonce, signature = token.split(".", 2)
        expiry = int(expiry_text)
    except (ValueError, TypeError):
        return False
    if expiry <= int(time.time()) or expiry > int(time.time()) + SESSION_SECONDS + 60:
        return False
    expected = admin_token(expiry, nonce).rsplit(".", 1)[1]
    return hmac.compare_digest(signature, expected)


def require_admin(request: Request) -> None:
    if not is_valid_token(request.cookies.get(SESSION_COOKIE)):
        raise HTTPException(status_code=401, detail="Admin sign-in required")


Admin = Annotated[None, Depends(require_admin)]


def check_same_origin(request: Request) -> None:
    origin = request.headers.get("origin")
    host = request.headers.get("host")
    scheme = request.headers.get("x-forwarded-proto", request.url.scheme).split(",", 1)[0].strip()
    if not origin or not host or urlsplit(origin).netloc.lower() != host.lower() or urlsplit(origin).scheme != scheme:
        raise HTTPException(status_code=403, detail="Same-origin request required")


def throttle(bucket: dict[str, list[float]], key: str, limit: int, window: int) -> None:
    now = time.time()
    recent = [t for t in bucket.get(key, []) if now - t < window]
    if len(recent) >= limit:
        raise HTTPException(status_code=429, detail="Too many attempts. Try again later.")
    recent.append(now)
    bucket[key] = recent


def load_catalog() -> dict:
    try:
        return json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=500, detail="Catalogue data is unavailable") from exc


def save_catalog(catalog: dict) -> None:
    temp = CATALOG_PATH.with_suffix(".json.tmp")
    temp.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(temp, CATALOG_PATH)


class LoginBody(BaseModel):
    password: str = Field(min_length=1, max_length=512)


class QuoteSubmission(BaseModel):
    reference: str = Field(pattern=r"^DEV-[A-Z0-9-]{8,40}$")
    customer_name: str = Field(min_length=1, max_length=120)
    customer_phone: str = Field(min_length=5, max_length=40)
    payload: dict


class QuoteStatusUpdate(BaseModel):
    status: str = Field(pattern=r"^(received|reviewing|quoted|approved|in_production|quality_check|ready|shipped|completed|cancelled)$")


class Discount(BaseModel):
    min: int = Field(ge=2, le=1000000)
    rate: float = Field(ge=0, le=0.9, allow_inf_nan=False)


class MaterialPrice(BaseModel):
    priceKg: float = Field(ge=0, le=1000000, allow_inf_nan=False)
    cutFactor: float = Field(gt=0, le=1000, allow_inf_nan=False)


class MinSheet(BaseModel):
    w: float = Field(ge=0, le=10000, allow_inf_nan=False)
    h: float = Field(ge=0, le=10000, allow_inf_nan=False)


class PricingUpdate(BaseModel):
    setupCost: float = Field(ge=0, le=10000000, allow_inf_nan=False)
    minPurchaseKg: float = Field(default=0, ge=0, le=100000, allow_inf_nan=False)
    minSheet: MinSheet = MinSheet(w=0, h=0)
    minMaterialByThickness: dict[str, Annotated[float, Field(ge=0, le=10000000, allow_inf_nan=False)]] = {}
    holeFactor: float = Field(ge=0, le=1000, allow_inf_nan=False)
    bendPrice: float = Field(ge=0, le=1000000, allow_inf_nan=False)
    threadPrice: float = Field(ge=0, le=1000000, allow_inf_nan=False)
    deburrPerMeter: float = Field(ge=0, le=1000000, allow_inf_nan=False)
    cutRates: dict[str, Annotated[float, Field(ge=0, le=1000000, allow_inf_nan=False)]]
    discounts: list[Discount] = Field(max_length=30)
    materials: dict[str, MaterialPrice]
    finishes: dict[str, Annotated[float, Field(ge=0, le=1000000, allow_inf_nan=False)]]
    products: dict[str, Annotated[float, Field(ge=0.1, le=10, allow_inf_nan=False)]]


@app.get("/api/admin/session")
def session_status(request: Request):
    return {"authenticated": is_valid_token(request.cookies.get(SESSION_COOKIE)), "configured": bool(os.environ.get("ADMIN_PASSWORD") and SECRET)}


@app.post("/api/admin/login")
def login(body: LoginBody, request: Request, response: Response):
    check_same_origin(request)
    address = request.client.host if request.client else "unknown"
    throttle(_login_attempts, address, 8, 15 * 60)
    password = os.environ.get("ADMIN_PASSWORD", "")
    if not password or not SECRET:
        raise HTTPException(status_code=503, detail="Admin credentials are not configured on the server")
    if not hmac.compare_digest(body.password.encode(), password.encode()):
        raise HTTPException(status_code=401, detail="Incorrect password")
    expiry = int(time.time()) + SESSION_SECONDS
    response.set_cookie(SESSION_COOKIE, admin_token(expiry, secrets.token_urlsafe(12)), max_age=SESSION_SECONDS,
                        httponly=True, secure=COOKIE_SECURE, samesite="strict", path="/api/admin")
    return {"authenticated": True}


@app.post("/api/admin/logout")
def logout(response: Response, request: Request):
    check_same_origin(request)
    response.delete_cookie(SESSION_COOKIE, path="/api/admin", httponly=True, secure=COOKIE_SECURE, samesite="strict")
    return {"authenticated": False}


@app.get("/api/admin/pricing", dependencies=[Depends(require_admin)])
def get_pricing():
    catalog = load_catalog()
    pricing = catalog["pricing"]
    return {
        "pricing": pricing,
        "materials": [{"id": item["id"], "name": item["name"], "priceKg": item["priceKg"], "cutFactor": item["cutFactor"]} for item in catalog["materials"]],
        "finishes": [{"id": item["id"], "name": item["name"], "pricePerDm2": item["pricePerDm2"]} for item in catalog["finishes"]],
        "products": [{"id": item["id"], "name": item["name"], "priceFactor": item.get("priceFactor", 1)} for item in catalog["products"]],
        "currency": json.loads((BASE_DIR / "data" / "site.json").read_text(encoding="utf-8"))["currency"],
    }


@app.put("/api/admin/pricing", dependencies=[Depends(require_admin)])
def update_pricing(body: PricingUpdate):
    catalog = load_catalog()
    pricing = catalog["pricing"]
    pricing.update({key: getattr(body, key) for key in ("setupCost", "minPurchaseKg", "holeFactor", "bendPrice", "threadPrice", "deburrPerMeter")})
    current_rates = set(pricing["cutRates"])
    if set(body.cutRates) != current_rates:
        raise HTTPException(status_code=422, detail="Thickness rate keys must match the catalogue")
    pricing["cutRates"] = body.cutRates
    if not set(body.minMaterialByThickness) <= current_rates:
        raise HTTPException(status_code=422, detail="Unknown thickness in minimum material amounts")
    pricing["minSheet"] = body.minSheet.model_dump()
    pricing["minMaterialByThickness"] = body.minMaterialByThickness
    pricing.pop("minMaterialCost", None)
    mins = [discount.min for discount in body.discounts]
    if len(mins) != len(set(mins)):
        raise HTTPException(status_code=422, detail="Deux paliers de remise ont la même quantité")
    pricing["discounts"] = [discount.model_dump() for discount in sorted(body.discounts, key=lambda x: x.min)]
    for item in catalog["materials"]:
        if item["id"] not in body.materials:
            raise HTTPException(status_code=422, detail=f"Missing material: {item['id']}")
        item.update(body.materials[item["id"]].model_dump())
    for item in catalog["finishes"]:
        if item["id"] not in body.finishes:
            raise HTTPException(status_code=422, detail=f"Missing finish: {item['id']}")
        item["pricePerDm2"] = body.finishes[item["id"]]
    for item in catalog["products"]:
        if item["id"] not in body.products:
            raise HTTPException(status_code=422, detail=f"Missing product: {item['id']}")
        item["priceFactor"] = body.products[item["id"]]
    save_catalog(catalog)
    return {"saved": True}


@app.post("/api/quotes")
def create_quote(body: QuoteSubmission, request: Request):
    check_same_origin(request)
    address = request.client.host if request.client else "unknown"
    throttle(_upload_attempts, f"quote:{address}", 20, 60 * 60)
    payload_text = json.dumps(body.payload, ensure_ascii=False, separators=(",", ":"))
    if len(payload_text) > 200_000:
        raise HTTPException(status_code=413, detail="Quote summary is too large")
    now = utc_now().isoformat()
    with connect_db() as db:
        existing = db.execute("SELECT reference FROM quote_requests WHERE reference = ?", (body.reference,)).fetchone()
        if existing:
            row = db.execute("SELECT status FROM quote_requests WHERE reference = ?", (body.reference,)).fetchone()
            return {"reference": body.reference, "status": row["status"]}
        else:
            db.execute("INSERT INTO quote_requests VALUES (?, ?, ?, ?, ?, ?, ?)",
                       (body.reference, now, body.customer_name.strip(), body.customer_phone.strip(), payload_text, "received", now))
    return {"reference": body.reference, "status": "received"}


@app.get("/api/quotes/{reference}")
def quote_status(reference: str, request: Request):
    if not re.fullmatch(r"DEV-[A-Z0-9-]{8,40}", reference):
        raise HTTPException(status_code=404, detail="Quote not found")
    address = request.client.host if request.client else "unknown"
    throttle(_tracking_attempts, f"status:{address}", 120, 60 * 60)
    with connect_db() as db:
        row = db.execute("SELECT reference, created_at, status, updated_at FROM quote_requests WHERE reference = ?", (reference,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Quote not found")
    return dict(row)


@app.get("/api/admin/quotes", dependencies=[Depends(require_admin)])
def admin_quotes():
    with connect_db() as db:
        rows = db.execute("SELECT reference, created_at, customer_name, customer_phone, payload_json, status, updated_at FROM quote_requests ORDER BY created_at DESC").fetchall()
    return [{**{key: row[key] for key in ("reference", "created_at", "customer_name", "customer_phone", "status", "updated_at")},
             "payload": json.loads(row["payload_json"])} for row in rows]


@app.patch("/api/admin/quotes/{reference}", dependencies=[Depends(require_admin)])
def update_quote_status(reference: str, body: QuoteStatusUpdate, request: Request):
    check_same_origin(request)
    with connect_db() as db:
        cursor = db.execute("UPDATE quote_requests SET status = ?, updated_at = ? WHERE reference = ?",
                            (body.status, utc_now().isoformat(), reference))
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="Quote not found")
    return {"reference": reference, "status": body.status}


@app.post("/api/uploads")
async def upload_files(request: Request, files: list[UploadFile] = File(...)):
    check_same_origin(request)
    address = request.client.host if request.client else "unknown"
    throttle(_upload_attempts, address, 30, 60 * 60)
    if not files or len(files) > 10:
        for file in files:
            await file.close()
        raise HTTPException(status_code=400, detail="Upload between 1 and 10 files at a time")
    await asyncio.to_thread(purge_expired)
    batch = []
    for file in files:
        original = Path((file.filename or "plan").replace("\\", "/")).name
        ext = Path(original).suffix.lower()
        if ext not in ALLOWED_EXTENSIONS:
            for pending in files:
                await pending.close()
            raise HTTPException(status_code=415, detail=f"Unsupported file type: {ext or 'unknown'}")
        safe_name = "".join(char for char in original if char.isprintable()).strip()[:250] or "plan" + ext
        batch.append((file, safe_name, ext))

    uploaded, written, rows = [], [], []
    current_target = None
    batch_size = 0
    try:
        for file, original, ext in batch:
            reference = f"LAL-{utc_now():%y%m%d}-{secrets.token_hex(4).upper()}"
            stored_name = reference + ext
            current_target = UPLOAD_DIR / stored_name
            size = 0
            with current_target.open("xb") as output:
                while chunk := await file.read(1024 * 1024):
                    size += len(chunk)
                    if size > MAX_FILE_BYTES:
                        raise HTTPException(status_code=413, detail="Each file must be 50 MB or smaller")
                    batch_size += len(chunk)
                    if batch_size > 100 * 1024 * 1024:
                        raise HTTPException(status_code=413, detail="A batch must be 100 MB or smaller")
                    output.write(chunk)
            written.append(current_target)
            uploaded_at = utc_now()
            expires_at = uploaded_at + timedelta(days=15)
            rows.append((reference, original, stored_name, size, uploaded_at.isoformat(), expires_at.isoformat()))
            uploaded.append({"reference": reference, "name": original[:250], "size": size, "expiresAt": expires_at.isoformat()})
        with connect_db() as db:
            db.executemany("INSERT INTO uploads VALUES (?, ?, ?, ?, ?, ?)", rows)
    except Exception:
        if current_target:
            current_target.unlink(missing_ok=True)
        for path in written:
            path.unlink(missing_ok=True)
        raise
    finally:
        for file in files:
            await file.close()
    return {"files": uploaded}


@app.get("/api/admin/uploads", dependencies=[Depends(require_admin)])
def list_uploads():
    purge_expired()
    with connect_db() as db:
        rows = db.execute("SELECT reference, original_name, size_bytes, uploaded_at, expires_at FROM uploads ORDER BY uploaded_at DESC").fetchall()
    return [dict(row) for row in rows]


@app.get("/api/admin/uploads/{reference}/download", dependencies=[Depends(require_admin)])
def download_upload(reference: str):
    with connect_db() as db:
        row = db.execute("SELECT original_name, stored_name FROM uploads WHERE reference = ?", (reference,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="File reference not found or expired")
    path = UPLOAD_DIR / row["stored_name"]
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Stored file not found")
    return FileResponse(path, filename=row["original_name"], media_type="application/octet-stream")


@app.delete("/api/admin/uploads/{reference}", dependencies=[Depends(require_admin)])
def delete_upload(reference: str):
    with connect_db() as db:
        row = db.execute("SELECT stored_name FROM uploads WHERE reference = ?", (reference,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="File reference not found")
        (UPLOAD_DIR / row["stored_name"]).unlink(missing_ok=True)
        db.execute("DELETE FROM uploads WHERE reference = ?", (reference,))
    return {"deleted": True}


class PublicSiteFiles(StaticFiles):
    """Serve only website pages/assets, never Python source or workspace files."""
    root_pages = {"index.html", "catalogue.html", "product.html", "devis.html", "contact.html", "admin.html", "suivi.html"}
    asset_dirs = {"css", "js", "data", "images"}

    async def get_response(self, path: str, scope):
        parts = Path(path).parts
        if parts and not (len(parts) == 1 and parts[0] in self.root_pages) and parts[0] not in self.asset_dirs:
            return Response(status_code=404)
        if any(part.startswith(".") or part == "__pycache__" for part in parts):
            return Response(status_code=404)
        if Path(path).suffix.lower() in {".py", ".pyc", ".sqlite", ".db", ".dxf", ".dwg", ".step", ".stp", ".iges", ".igs"}:
            return Response(status_code=404)
        response = await super().get_response(path, scope)
        # Revalidate pages and scripts on every load (cheap 304 via ETag) so updates are never stale.
        response.headers.setdefault("Cache-Control", "no-cache")
        return response


# Keep private storage outside the root and expose only known public web assets.
app.mount("/", PublicSiteFiles(directory=BASE_DIR, html=True), name="site")
