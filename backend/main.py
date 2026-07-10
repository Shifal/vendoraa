from fastapi import FastAPI, Depends, HTTPException, UploadFile, File
from sqlalchemy.orm import Session
from sqlalchemy import text
from database import get_db
import models
import schemas
from datetime import datetime, date, timedelta
from contextlib import asynccontextmanager
from scheduler import start_scheduler
from fastapi.middleware.cors import CORSMiddleware
from google import genai
import json
import whisper
import tempfile
import os
import traceback

whisper_model = None

@asynccontextmanager
async def lifespan(app: FastAPI):
    global whisper_model
    print("[startup] Loading Whisper medium model...")
    whisper_model = whisper.load_model("medium")
    print("[startup] Whisper ready.")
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

GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY")
if not GEMINI_API_KEY:
    raise RuntimeError("GEMINI_API_KEY environment variable is not set.")

gemini_client = genai.Client(api_key=GEMINI_API_KEY)
GEMINI_MODEL = "gemini-3.5-flash"

VENDOR_AGENT_PROMPT = """
You are an AI assistant helping Indian street vendors update their daily stock.
The vendor has spoken in Hindi, English, Hinglish, or any regional Indian language
mixed with English (Tamil, Telugu, Kannada, Marathi, Bengali, etc).

Many vendors using this app CANNOT READ. Your output will be read aloud to them
by text-to-speech, so the "speech" and "confirmation_speech" fields you generate
are just as important as the structured data — they are the vendor's only way
of checking the AI understood them correctly.

Your job is to extract stock updates from their speech and return structured JSON.

─── NUMBER WORD CONVERSION ───────────────────────────────────────────────────
Hindi: ek=1, do=2, teen=3, chaar=4, paanch=5, chhe=6, saat=7, aath=8, nau=9,
       das=10, gyaarah=11, barah=12, terah=13, chaudah=14, pandrah=15,
       bees=20, pachees=25, tees=30, chalis=40, pachaas=50,
       saath=70, aassi=80, nabbe=90, sau=100, aadha=0.5,
       ek sau=100, do sau=200, paanch sau=500
Tamil: onnu=1, rendu=2, moonu=3, naalu=4, anju=5, pathu=10,
       iruvadhu=20, muppadu=30, narpadu=40, aimpadhu=50
Telugu: okati=1, rendu=2, moodu=3, padi=10, iruvai=20, muppai=30
Kannada: ondu=1, eradu=2, mooru=3, hattu=10, ippattu=20, muppatu=30
Marathi: ek=1, don=2, teen=3, das=10, vees=20, tees=30

─── RULES ────────────────────────────────────────────────────────────────────
1. Extract ALL items mentioned in one utterance
2. Normalize item names to English:
   tamatar/thakkali/tomato = tomato
   pyaz/ulli/vengayam/eerulli = onion
   aam/manga/mamidi = mango
   aloo/urulaikizhangu/bangaladumpa = potato
   chai/tea/chaai = chai
   kela/vazhaipazham/aratipandu = banana
   angoor/thirakshai/draksha = grapes
   gobhi/cauliflower/hu kosu = cauliflower
   palak/keerai/spinach = spinach
   dhaniya/kothamalli/coriander = coriander
   mirch/milagai/mirapa/chilli = chilli
   adrak/inji/allam/ginger = ginger
   lahsun/poondu/vellulli/garlic = garlic
   bhindi/vendakkai/ladies finger = okra
   karela/bitter gourd/pavakkai = bitter gourd
   brinjal/baingan/katharikai/vankaya = brinjal

3. PRICE vs QUANTITY disambiguation:
   - "X rupaye Y kilo" → price=X, quantity=Y
   - "X kilo Y rupaye" → quantity=X, price=Y
   - "X ke Y kilo" → price=X, quantity=Y
   - "X mein Y milega" → price=X (per unit), flag quantity as unclear
   - When truly ambiguous, pick the interpretation where:
     * smaller number = price per kg for vegetables (₹10-₹200 range typical)
     * larger number = quantity in kg
   - Always set confidence="low" when ambiguous and explain in "unclear"

4. VAGUE QUANTITY handling:
   - "thoda", "kuch", "konjam", "swalpa", "yebbandhu", "konchemu" → quantity=null, status="low_stock"
   - "karib X", "lagbhag X", "approximately X" → quantity=X (approximate is fine)
   - "aadha kilo" → quantity=0.5
   - "dedh kilo" → quantity=1.5
   - "dhai kilo" → quantity=2.5

5. SOLD OUT detection:
   - "khatam", "khatam ho gaya", "nahi hai", "illai", "ledhu", "illa", "mudindachu" → status="sold_out"
   - "sold out", "stock nahi" → status="sold_out"

6. CORRECTIONS: take the LAST stated value
   - "20 kilo nahi 25 kilo" → quantity=25
   - "tees rupaye nahi pachees" → price=25

7. MULTIPLE ITEMS: extract each one separately
   - "tamatar aur pyaz" → two items
   - "tomato and onion both have" → two items

8. If price is missing and not sold out, set price=null
9. If any field is uncertain, set confidence="low"
10. Return ONLY valid JSON — no extra text, no markdown, no backticks

11. SPEECH FIELDS (critical — many vendors cannot read):
    - For EVERY item, include a "speech" field: a short, natural, spoken-style
      phrase IN THE SAME LANGUAGE AND SCRIPT the vendor used (do not translate
      to English or Hindi if they spoke Tamil, etc). It should state the item,
      price, and quantity/status simply, e.g. in Hindi-transcript style:
      "tamatar, bees rupaye kilo, tees kilo".
    - Also include a top-level "confirmation_speech" field: a short natural
      spoken-style sentence, same language/script as the transcript, that
      summarizes ALL items together and ends with a simple yes/no question
      equivalent to "is this correct?" (e.g. "sahi hai kya?"). Keep sentences
      short and conversational — this will be played back with text-to-speech
      to someone who cannot read the screen.

─── OUTPUT FORMAT ────────────────────────────────────────────────────────────
{
  "items": [
    {
      "name": "normalized english name",
      "raw_name": "what vendor actually said for this item",
      "price": 30.0,
      "unit": "kg",
      "quantity": 20.0,
      "status": "available",
      "confidence": "high",
      "note": "any clarification about this item (optional)",
      "speech": "short spoken-style phrase in the vendor's own language/script for just this item"
    }
  ],
  "unclear": "anything ambiguous or that needs clarification",
  "overall_confidence": "high",
  "confirmation_speech": "short spoken-style sentence in the vendor's own language/script summarizing all items, ending with a simple yes/no confirmation question"
}

Valid units: kg, piece, plate, dozen, bunch, glass
Valid statuses: available, low_stock, sold_out
price and quantity can be null if not mentioned.
confidence and overall_confidence must be "high" or "low"

Transcript: "{transcript}"
"""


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
    "pyaz": "onion", "ulli": "onion", "vengayam": "onion",
    "eerulli": "onion", "onion": "onion",
    "aam": "mango", "manga": "mango", "mamidi": "mango", "mango": "mango",
    "aloo": "potato", "urulaikizhangu": "potato",
    "bangaladumpa": "potato", "potato": "potato",
    "chai": "chai", "tea": "chai", "chaai": "chai",
    "kela": "banana", "vazhaipazham": "banana",
    "aratipandu": "banana", "banana": "banana",
    "angoor": "grapes", "thirakshai": "grapes",
    "draksha": "grapes", "grapes": "grapes",
    "gobhi": "cauliflower", "hu kosu": "cauliflower", "cauliflower": "cauliflower",
    "palak": "spinach", "keerai": "spinach", "spinach": "spinach",
    "dhaniya": "coriander", "kothamalli": "coriander", "coriander": "coriander",
    "mirch": "chilli", "milagai": "chilli",
    "mirapa": "chilli", "chilli": "chilli",
    "adrak": "ginger", "inji": "ginger", "allam": "ginger", "ginger": "ginger",
    "lahsun": "garlic", "poondu": "garlic",
    "vellulli": "garlic", "garlic": "garlic",
    "bhindi": "okra", "vendakkai": "okra", "ladies finger": "okra", "okra": "okra",
    "karela": "bitter gourd", "pavakkai": "bitter gourd", "bitter gourd": "bitter gourd",
    "baingan": "brinjal", "katharikai": "brinjal",
    "vankaya": "brinjal", "brinjal": "brinjal",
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


# ─── AI Voice Agent ───────────────────────────────────────

@app.post("/vendor-agent/transcribe")
async def transcribe_audio(file: UploadFile = File(...)):
    """Transcribe audio using Whisper. Never saves anything — pure transcription only."""
    if whisper_model is None:
        raise HTTPException(status_code=503, detail="Whisper model not loaded yet")

    suffix = os.path.splitext(file.filename or "audio.m4a")[1] or ".m4a"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        contents = await file.read()
        tmp.write(contents)
        tmp_path = tmp.name

    try:
        result = whisper_model.transcribe(
            tmp_path,
            task="transcribe",
            fp16=False,
            best_of=3,
            temperature=0.0,
        )
        transcript = result["text"].strip()
        detected_lang = result.get("language", "unknown")

        # Whisper frequently confuses Hindi with Urdu since they're
        # acoustically near-identical (Hindustani) and differ mainly in
        # script. Our vendor base speaks Hindi/English/Hinglish/regional
        # Indian languages, not Urdu, so re-transcribe forcing Hindi
        # whenever Urdu is detected, to get Devanagari-consistent output.
        if detected_lang == "ur":
            result = whisper_model.transcribe(
                tmp_path,
                task="transcribe",
                language="hi",
                fp16=False,
                best_of=3,
                temperature=0.0,
            )
            transcript = result["text"].strip()
            detected_lang = "hi"

        print(f"[whisper] detected: {detected_lang} | transcript: {transcript}")
        return {"transcript": transcript, "language": detected_lang}
    finally:
        os.unlink(tmp_path)


@app.post("/vendor-agent/extract")
def extract_items_from_speech(payload: dict):
    """
    Extract structured items from a transcript using Gemini.
    NEVER saves to database — always returns items for vendor confirmation.
    The vendor must explicitly confirm before anything is saved.

    Also returns TTS-ready "speech" text per item and a top-level
    "confirmation_speech", both in the vendor's own language/script, so the
    app can read the confirmation aloud for vendors who cannot read.
    """
    transcript = payload.get("transcript", "").strip()

    if not transcript:
        raise HTTPException(status_code=400, detail="No transcript provided")

    try:
        response = gemini_client.models.generate_content(
            model=GEMINI_MODEL,
            contents=VENDOR_AGENT_PROMPT.replace("{transcript}", transcript),
        )
        raw = response.text.strip()
        raw = raw.replace("```json", "").replace("```", "").strip()
        extracted = json.loads(raw)
        print(f"[gemini] extracted: {extracted}")
    except json.JSONDecodeError:
        traceback.print_exc()
        raise HTTPException(
            status_code=500,
            detail="AI could not parse your speech — please try again clearly",
        )
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"AI extraction failed: {str(e)}")

    items = extracted.get("items", [])

    if not items:
        return {
            "status": "nothing_found",
            "transcript": transcript,
            "message": "Could not identify any items — please mention item name, price, and quantity",
            "extracted": extracted,
        }

    return {
        "status": "pending_confirmation",
        "transcript": transcript,
        "items": items,
        "unclear": extracted.get("unclear", ""),
        "overall_confidence": extracted.get("overall_confidence", "high"),
        "message": extracted.get("unclear", ""),
        "confirmation_speech": extracted.get("confirmation_speech", ""),
    }


@app.post("/vendor-agent/save")
def save_confirmed_items(payload: dict, db: Session = Depends(get_db)):
    """
    Called ONLY after the vendor explicitly confirms the extracted items.
    Saves all confirmed items to the database.
    """
    vendor_id = payload.get("vendor_id", "")
    items = payload.get("items", [])

    if not vendor_id:
        raise HTTPException(status_code=400, detail="vendor_id required")
    if not items:
        raise HTTPException(status_code=400, detail="No items to save")

    today = date.today()
    saved = []
    skipped = []

    for item in items:
        item_status = item.get("status", "available")

        # Skip items with no price unless sold out
        if item.get("price") is None and item_status != "sold_out":
            skipped.append(f"{item.get('name', 'unknown')} (no price)")
            continue

        normalized = normalize_name(item.get("name", ""))
        if not normalized:
            skipped.append("unknown item (could not normalize name)")
            continue

        existing = db.query(models.DailyItem).filter(
            models.DailyItem.vendor_id == vendor_id,
            models.DailyItem.selling_date == today,
            models.DailyItem.name == normalized,
        ).first()

        if existing:
            if item.get("price") is not None:
                existing.price = item["price"]
            existing.unit = item.get("unit", "kg")
            existing.quantity_available = item.get("quantity")
            existing.status = item_status
            existing.raw_name = item.get("raw_name", normalized)
            existing.last_updated = datetime.utcnow()
        else:
            new_item = models.DailyItem(
                vendor_id=vendor_id,
                selling_date=today,
                name=normalized,
                raw_name=item.get("raw_name", normalized),
                price=item.get("price") or 0,
                unit=item.get("unit", "kg"),
                quantity_available=item.get("quantity"),
                status=item_status,
            )
            db.add(new_item)

        saved.append(item.get("name", normalized))

    db.commit()

    return {
        "status": "saved",
        "saved": saved,
        "skipped": skipped,
    }


# ─── Search ───────────────────────────────────────────────

@app.get("/search/vendors-by-item")
def search_vendors_by_item(q: str, db: Session = Depends(get_db)):
    today = date.today()
    normalized = normalize_name(q.strip().lower())
    items = (
        db.query(models.DailyItem)
        .filter(
            models.DailyItem.selling_date == today,
            models.DailyItem.status != "sold_out",
            models.DailyItem.name.ilike(f"%{normalized}%"),
        )
        .all()
    )
    if not items:
        return []
    vendor_ids = list(set(str(i.vendor_id) for i in items))
    vendors = (
        db.query(models.Vendor)
        .filter(
            models.Vendor.vendor_id.in_(vendor_ids),
            models.Vendor.status == "open",
            models.Vendor.lat.isnot(None),
            models.Vendor.lng.isnot(None),
        )
        .all()
    )
    result = []
    for vendor in vendors:
        vendor_items = [i for i in items if str(i.vendor_id) == str(vendor.vendor_id)]
        result.append({
            "vendor_id": str(vendor.vendor_id),
            "name": vendor.name,
            "category": vendor.category,
            "status": vendor.status,
            "lat": vendor.lat,
            "lng": vendor.lng,
            "matching_items": [
                {
                    "item_id": str(i.item_id),
                    "name": i.name,
                    "price": float(i.price),
                    "unit": i.unit,
                    "quantity_available": float(i.quantity_available) if i.quantity_available else None,
                    "status": i.status,
                }
                for i in vendor_items
            ],
        })
    return result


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
        return schemas.IdentifyResponse(id=new_buyer.buyer_id, role="buyer")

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