import uuid
from sqlalchemy import Column, String, Float, DateTime
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from database import Base
from sqlalchemy import Date, Numeric
import datetime


class Vendor(Base):
    __tablename__ = "vendors"

    vendor_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String, nullable=True)
    category = Column(String, nullable=False)
    phone_number = Column(String, nullable=False, unique=True)
    language_pref = Column(String, nullable=False, default="hi")
    lat = Column(Float, nullable=True)
    lng = Column(Float, nullable=True)
    status = Column(String, nullable=False, default="closed")
    last_heartbeat = Column(DateTime(timezone=True), server_default=func.now())
    trust_score = Column(Float, nullable=False, default=0.5)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

class DailyItem(Base):
    __tablename__ = "daily_items"

    item_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    vendor_id = Column(UUID(as_uuid=True), nullable=False)
    selling_date = Column(Date, nullable=False, default=datetime.date.today)
    name = Column(String, nullable=False)
    raw_name = Column(String, nullable=False)
    price = Column(Numeric(10, 2), nullable=False)
    unit = Column(String, nullable=False, default="kg")
    quantity_available = Column(Float, nullable=True)
    status = Column(String, nullable=False, default="available")
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    last_updated = Column(DateTime(timezone=True), server_default=func.now())    

class Buyer(Base):
    __tablename__ = "buyers"

    buyer_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String, nullable=True)
    phone_number = Column(String, unique=True, nullable=True)
    current_lat = Column(Float, nullable=True)
    current_lng = Column(Float, nullable=True)
    reliability_score = Column(Float, nullable=False, default=1.0)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class Reservation(Base):
    __tablename__ = "reservations"

    reservation_id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    buyer_id = Column(UUID(as_uuid=True), nullable=False)
    item_id = Column(UUID(as_uuid=True), nullable=False)
    vendor_id = Column(UUID(as_uuid=True), nullable=False)
    quantity_requested = Column(Numeric(10, 2), nullable=False)
    status = Column(String, nullable=False, default="pending")
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    expires_at = Column(DateTime(timezone=True), nullable=False)