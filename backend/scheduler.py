from datetime import datetime, timedelta
from apscheduler.schedulers.background import BackgroundScheduler
from database import SessionLocal
import models

HEARTBEAT_STALE_AFTER = timedelta(minutes=15)
HEARTBEAT_CLOSE_AFTER = timedelta(minutes=60)


def expire_stale_reservations():
    """
    Finds pending reservations past their expiry time, marks them
    expired, and gives the reserved stock back to the item.
    This is what stops stock being locked away forever when a
    buyer reserves but never shows up.
    """
    db = SessionLocal()
    try:
        now = datetime.utcnow()
        expired = (
            db.query(models.Reservation)
            .filter(
                models.Reservation.status == "pending",
                models.Reservation.expires_at < now,
            )
            .all()
        )

        for reservation in expired:
            item = (
                db.query(models.DailyItem)
                .filter(models.DailyItem.item_id == reservation.item_id)
                .with_for_update()
                .first()
            )
            if item and item.quantity_available is not None:
                item.quantity_available += float(reservation.quantity_requested)
                if item.quantity_available > 0:
                    item.status = "available" if item.quantity_available >= 2 else "low_stock"

            reservation.status = "expired"

        if expired:
            db.commit()
            print(f"[scheduler] Expired {len(expired)} stale reservation(s)")
    finally:
        db.close()


def check_vendor_staleness():
    """
    Demotes vendors who silently went offline without tapping 'Closed'.
    open -> stale (no heartbeat for 15 min) -> closed (no heartbeat for 60 min)

    Thresholds are intentionally generous: a street vendor isn't
    expected to be actively checking their phone every minute while
    standing at their stall. These windows should mainly catch vendors
    who actually packed up and left, not ones who just aren't tapping
    their screen.
    """
    db = SessionLocal()
    try:
        now = datetime.utcnow()

        stale_cutoff = now - HEARTBEAT_STALE_AFTER
        going_stale = (
            db.query(models.Vendor)
            .filter(models.Vendor.status == "open", models.Vendor.last_heartbeat < stale_cutoff)
            .all()
        )
        for v in going_stale:
            v.status = "stale"

        close_cutoff = now - HEARTBEAT_CLOSE_AFTER
        going_closed = (
            db.query(models.Vendor)
            .filter(models.Vendor.status.in_(["open", "stale"]), models.Vendor.last_heartbeat < close_cutoff)
            .all()
        )
        for v in going_closed:
            v.status = "closed"

        if going_stale or going_closed:
            db.commit()
            print(f"[scheduler] {len(going_stale)} vendor(s) -> stale, {len(going_closed)} -> closed")
    finally:
        db.close()


def start_scheduler():
    scheduler = BackgroundScheduler()
    scheduler.add_job(expire_stale_reservations, "interval", seconds=60)
    scheduler.add_job(check_vendor_staleness, "interval", seconds=60)
    scheduler.start()
    return scheduler