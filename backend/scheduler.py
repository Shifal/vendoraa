from datetime import datetime, timedelta
from apscheduler.schedulers.background import BackgroundScheduler
from database import SessionLocal
import models

# Generous windows — vendors manually control open/closed via the app toggle.
# These only kick in if they abandoned the app without tapping "Closed"
# (e.g. phone died, app crashed, or they just forgot).
# A full 24h window means a vendor who opens at 7am won't be auto-closed
# until 7am the next day, giving them a full working day without needing
# to keep tapping their phone.
HEARTBEAT_STALE_AFTER = timedelta(hours=12)   # open → stale after half a day of silence
HEARTBEAT_CLOSE_AFTER = timedelta(hours=24)   # stale → closed after a full day of silence


def expire_stale_reservations():
    """
    Finds pending reservations past their expiry time, marks them
    expired, and gives the reserved stock back to the item.
    Buyers have 15 minutes to show up — after that, stock is released.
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
                    item.status = (
                        "available" if item.quantity_available >= 2 else "low_stock"
                    )

            reservation.status = "expired"

        if expired:
            db.commit()
            print(f"[scheduler] Expired {len(expired)} stale reservation(s)")
    finally:
        db.close()


def check_vendor_staleness():
    """
    Safety net only — vendors are expected to manually toggle open/closed.
    This only auto-closes vendors who abandoned the app entirely
    (phone died, app crashed, forgot to tap Closed at end of day).

    Also runs a daily midnight cleanup: any vendor still marked 'open'
    at midnight gets auto-closed and their daily items archived,
    so the next day starts clean for everyone.
    """
    db = SessionLocal()
    try:
        now = datetime.utcnow()

        # ── Midnight daily reset ───────────────────────────────────────
        # If it's between 00:00 and 00:01 UTC (runs every 60s, so this
        # fires once per day), close all vendors still marked open/stale
        # and clear today's daily items so tomorrow starts fresh.
        if now.hour == 0 and now.minute == 0:
            midnight_reset(db, now)
            return

        # ── Staleness check (safety net for abandoned sessions) ────────
        stale_cutoff = now - HEARTBEAT_STALE_AFTER
        going_stale = (
            db.query(models.Vendor)
            .filter(
                models.Vendor.status == "open",
                models.Vendor.last_heartbeat < stale_cutoff,
            )
            .all()
        )
        for v in going_stale:
            v.status = "stale"

        close_cutoff = now - HEARTBEAT_CLOSE_AFTER
        going_closed = (
            db.query(models.Vendor)
            .filter(
                models.Vendor.status.in_(["open", "stale"]),
                models.Vendor.last_heartbeat < close_cutoff,
            )
            .all()
        )
        for v in going_closed:
            v.status = "closed"

        if going_stale or going_closed:
            db.commit()
            print(
                f"[scheduler] {len(going_stale)} vendor(s) -> stale, "
                f"{len(going_closed)} -> closed"
            )
    finally:
        db.close()


def midnight_reset(db, now: datetime):
    """
    Runs once at midnight (UTC).
    - Closes any vendor still marked open/stale (end of selling day)
    - Daily items auto-expire naturally via selling_date filter in the
      /items endpoint, so no deletion needed — they just stop appearing
      to buyers since tomorrow's date won't match today's rows.
    """
    from datetime import date

    still_open = (
        db.query(models.Vendor)
        .filter(models.Vendor.status.in_(["open", "stale"]))
        .all()
    )
    for v in still_open:
        v.status = "closed"

    if still_open:
        db.commit()
        print(
            f"[scheduler] Midnight reset: {len(still_open)} vendor(s) "
            f"auto-closed for end of day"
        )


def start_scheduler():
    scheduler = BackgroundScheduler()
    scheduler.add_job(expire_stale_reservations, "interval", seconds=60)
    scheduler.add_job(check_vendor_staleness, "interval", seconds=60)
    scheduler.start()
    return scheduler