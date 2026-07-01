from pydantic import BaseModel
from typing import Optional
from uuid import UUID
from datetime import date, datetime


class VendorCreate(BaseModel):
    name: Optional[str] = None
    category: str
    phone_number: str
    language_pref: str = "hi"


class VendorOut(BaseModel):
    vendor_id: UUID
    name: Optional[str]
    category: str
    phone_number: str
    status: str
    lat: Optional[float] = None
    lng: Optional[float] = None
    last_heartbeat: Optional[datetime] = None   # <-- added: drives the freshness ring on the buyer map

    class Config:
        from_attributes = True


class VendorUpdate(BaseModel):
    name: Optional[str] = None
    category: Optional[str] = None


class GoOpenRequest(BaseModel):
    lat: Optional[float] = None
    lng: Optional[float] = None


class ItemCreate(BaseModel):
    vendor_id: UUID
    name: str
    price: float
    unit: str = "kg"
    quantity_available: Optional[float] = None


class ItemOut(BaseModel):
    item_id: UUID
    vendor_id: UUID
    name: str
    price: float
    unit: str
    quantity_available: Optional[float]
    status: str
    selling_date: date

    class Config:
        from_attributes = True


class ReservationCreate(BaseModel):
    buyer_id: UUID
    item_id: UUID
    quantity_requested: float


class ReservationOut(BaseModel):
    reservation_id: UUID
    buyer_id: UUID
    item_id: UUID
    vendor_id: UUID
    quantity_requested: float
    status: str

    class Config:
        from_attributes = True


class BuyerOut(BaseModel):
    buyer_id: UUID
    name: Optional[str] = None
    phone_number: Optional[str]
    reliability_score: float

    class Config:
        from_attributes = True


class BuyerUpdate(BaseModel):
    name: Optional[str] = None


class IdentifyRequest(BaseModel):
    phone_number: str
    role: str
    name: Optional[str] = None
    category: Optional[str] = None


class IdentifyResponse(BaseModel):
    id: UUID
    role: str
    name: Optional[str] = None
    status: Optional[str] = None