from fastapi import FastAPI, Depends, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import text
from database import get_db
import models
import schemas
from datetime import datetime, date, timedelta
from contextlib import asynccontextmanager
from scheduler import start_scheduler
from fastapi.middleware.cors import CORSMiddleware


@asynccontextmanager
async def lifespan(app: FastAPI):
    scheduler = start_scheduler()
    yield
    scheduler.shutdown()


app = FastAPI(title="Vendoraa API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ─── Health ───────────────────────────────────────────────

@app.get("/")
def root():
    return {"message": "Vendoraa backend is running"}


@app.get("/health/db")
def check_db_connection(db: Session = Depends(get_db)):
    result = db.execute(text("SELECT 1"))
    return {"db_connected": result.scalar() == 1}


# ─── Vendors ──────────────────────────────────────────────

@app.post("/vendors", response_model=schemas.VendorOut)
def create_vendor(vendor: schemas.VendorCreate, db: Session = Depends(get_db)):
    existing = db.query(models.Vendor).filter(
        models.Vendor.phone_number == vendor.phone_number
    ).first()
    if existing:
        raise HTTPException(status_code=400, detail="Phone number already registered")
    new_vendor = models.Vendor(**vendor.model_dump())
    db.add(new_vendor)
    db.commit()
    db.refresh(new_vendor)
    return new_vendor


@app.get("/vendors", response_model=list[schemas.VendorOut])
def list_vendors(db: Session = Depends(get_db)):
    return db.query(models.Vendor).all()


@app.get("/vendors/{vendor_id}", response_model=schemas.VendorOut)
def get_vendor(vendor_id: str, db: Session = Depends(get_db)):
    vendor = db.query(models.Vendor).filter(
        models.Vendor.vendor_id == vendor_id
    ).first()
    if not vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")
    return vendor


@app.patch("/vendors/{vendor_id}/profile", response_model=schemas.VendorOut)
def update_vendor_profile(
    vendor_id: str, update: schemas.VendorUpdate, db: Session = Depends(get_db)
):
    vendor = db.query(models.Vendor).filter(
        models.Vendor.vendor_id == vendor_id
    ).first()
    if not vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")
    if update.name is not None:
        vendor.name = update.name
    if update.category is not None:
        vendor.category = update.category
    db.commit()
    db.refresh(vendor)
    return vendor


@app.patch("/vendors/{vendor_id}/go-open")
def vendor_go_open(
    vendor_id: str,
    req: schemas.GoOpenRequest = None,
    db: Session = Depends(get_db),
):
    vendor = db.query(models.Vendor).filter(
        models.Vendor.vendor_id == vendor_id
    ).first()
    if not vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")
    vendor.status = "open"
    vendor.last_heartbeat = datetime.utcnow()
    if req and req.lat is not None:
        vendor.lat = req.lat
    if req and req.lng is not None:
        vendor.lng = req.lng
    db.commit()
    db.refresh(vendor)
    return vendor


@app.patch("/vendors/{vendor_id}/go-closed")
def vendor_go_closed(vendor_id: str, db: Session = Depends(get_db)):
    vendor = db.query(models.Vendor).filter(
        models.Vendor.vendor_id == vendor_id
    ).first()
    if not vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")
    vendor.status = "closed"
    db.commit()
    db.refresh(vendor)
    return vendor


@app.patch("/vendors/{vendor_id}/heartbeat")
def vendor_heartbeat(vendor_id: str, db: Session = Depends(get_db)):
    vendor = db.query(models.Vendor).filter(
        models.Vendor.vendor_id == vendor_id
    ).first()
    if not vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")
    vendor.last_heartbeat = datetime.utcnow()
    db.commit()
    return {"status": vendor.status, "last_heartbeat": vendor.last_heartbeat}


# ─── Items ────────────────────────────────────────────────

TAXONOMY = {
    "tamatar": "tomato", "thakkali": "tomato", "tomato": "tomato",
    "pyaz": "onion", "ulli": "onion", "onion": "onion",
    "aam": "mango", "mango": "mango",
    "aloo": "potato", "potato": "potato",
    "chai": "chai", "tea": "chai",
}

def normalize_name(raw: str) -> str:
    return TAXONOMY.get(raw.strip().lower(), raw.strip().lower())


@app.post("/items", response_model=schemas.ItemOut)
def create_or_update_item(item: schemas.ItemCreate, db: Session = Depends(get_db)):
    today = date.today()
    normalized = normalize_name(item.name)

    existing = db.query(models.DailyItem).filter(
        models.DailyItem.vendor_id == item.vendor_id,
        models.DailyItem.selling_date == today,
        models.DailyItem.name == normalized,
    ).first()

    if existing:
        existing.price = item.price
        existing.unit = item.unit
        existing.quantity_available = item.quantity_available
        existing.status = "available"
        existing.raw_name = item.name
        db.commit()
        db.refresh(existing)
        return existing

    new_item = models.DailyItem(
        vendor_id=item.vendor_id,
        selling_date=today,
        name=normalized,
        raw_name=item.name,
        price=item.price,
        unit=item.unit,
        quantity_available=item.quantity_available,
        status="available",
    )
    db.add(new_item)
    db.commit()
    db.refresh(new_item)
    return new_item


@app.get("/vendors/{vendor_id}/items", response_model=list[schemas.ItemOut])
def get_vendor_items_today(vendor_id: str, db: Session = Depends(get_db)):
    today = date.today()
    return db.query(models.DailyItem).filter(
        models.DailyItem.vendor_id == vendor_id,
        models.DailyItem.selling_date == today,
        models.DailyItem.status != "sold_out",
    ).all()


@app.patch("/items/{item_id}/sold-out", response_model=schemas.ItemOut)
def mark_sold_out(item_id: str, db: Session = Depends(get_db)):
    item = db.query(models.DailyItem).filter(
        models.DailyItem.item_id == item_id
    ).first()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    item.status = "sold_out"
    db.commit()
    db.refresh(item)
    return item


# ─── Reservations ─────────────────────────────────────────

@app.post("/reservations", response_model=schemas.ReservationOut)
def create_reservation(res: schemas.ReservationCreate, db: Session = Depends(get_db)):
    item = (
        db.query(models.DailyItem)
        .filter(models.DailyItem.item_id == res.item_id)
        .with_for_update()
        .first()
    )

    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    if item.status == "sold_out":
        raise HTTPException(status_code=400, detail="Item is sold out")
    if item.quantity_available is not None and res.quantity_requested > item.quantity_available:
        raise HTTPException(status_code=400, detail="Not enough stock left")

    new_reservation = models.Reservation(
        buyer_id=res.buyer_id,
        item_id=res.item_id,
        vendor_id=item.vendor_id,
        quantity_requested=res.quantity_requested,
        status="pending",
        expires_at=datetime.utcnow() + timedelta(minutes=15),
    )
    db.add(new_reservation)

    if item.quantity_available is not None:
        item.quantity_available -= res.quantity_requested
        if item.quantity_available <= 0:
            item.status = "sold_out"
        elif item.quantity_available < 2:
            item.status = "low_stock"

    db.commit()
    db.refresh(new_reservation)
    return new_reservation


# ─── Buyers ───────────────────────────────────────────────

@app.post("/buyers")
def create_buyer(phone_number: str, db: Session = Depends(get_db)):
    buyer = models.Buyer(phone_number=phone_number)
    db.add(buyer)
    db.commit()
    db.refresh(buyer)
    return buyer


@app.get("/buyers/{buyer_id}", response_model=schemas.BuyerOut)
def get_buyer(buyer_id: str, db: Session = Depends(get_db)):
    buyer = db.query(models.Buyer).filter(
        models.Buyer.buyer_id == buyer_id
    ).first()
    if not buyer:
        raise HTTPException(status_code=404, detail="Buyer not found")
    return buyer


@app.patch("/buyers/{buyer_id}", response_model=schemas.BuyerOut)
def update_buyer(
    buyer_id: str, update: schemas.BuyerUpdate, db: Session = Depends(get_db)
):
    buyer = db.query(models.Buyer).filter(
        models.Buyer.buyer_id == buyer_id
    ).first()
    if not buyer:
        raise HTTPException(status_code=404, detail="Buyer not found")
    if update.name is not None:
        buyer.name = update.name
    db.commit()
    db.refresh(buyer)
    return buyer


# ─── Auth / Identity ──────────────────────────────────────

@app.post("/identify", response_model=schemas.IdentifyResponse)
def identify_user(req: schemas.IdentifyRequest, db: Session = Depends(get_db)):
    if req.role == "buyer":
        existing = db.query(models.Buyer).filter(
            models.Buyer.phone_number == req.phone_number
        ).first()
        if existing:
            return schemas.IdentifyResponse(
                id=existing.buyer_id, role="buyer", name=existing.name
            )
        new_buyer = models.Buyer(phone_number=req.phone_number)
        db.add(new_buyer)
        db.commit()
        db.refresh(new_buyer)
        return schemas.IdentifyResponse(
            id=new_buyer.buyer_id, role="buyer"
        )

    elif req.role == "vendor":
        existing = db.query(models.Vendor).filter(
            models.Vendor.phone_number == req.phone_number
        ).first()
        if existing:
            return schemas.IdentifyResponse(
                id=existing.vendor_id, role="vendor",
                name=existing.name, status=existing.status,
            )
        if not req.category:
            raise HTTPException(
                status_code=400, detail="Category required for vendor registration"
            )
        new_vendor = models.Vendor(
            phone_number=req.phone_number,
            name=req.name,
            category=req.category,
        )
        db.add(new_vendor)
        db.commit()
        db.refresh(new_vendor)
        return schemas.IdentifyResponse(
            id=new_vendor.vendor_id, role="vendor",
            name=new_vendor.name, status=new_vendor.status,
        )

    else:
        raise HTTPException(
            status_code=400, detail="role must be 'buyer' or 'vendor'"
        )