import httpx
import asyncio

ITEM_ID = "040b7585-ab89-4a21-93c6-3356183f25f2"
BUYER_ID = "727d71d2-3de8-4ea6-be6b-fb4956bf331f"

async def try_reserve(label, qty):
    async with httpx.AsyncClient() as client:
        resp = await client.post(
            "http://127.0.0.1:8000/reservations",
            json={"buyer_id": BUYER_ID, "item_id": ITEM_ID, "quantity_requested": qty},
        )
        print(f"{label} -> {resp.status_code}: {resp.json()}")

async def main():
    # Fired at the same time, both asking for more than what's likely left
    await asyncio.gather(
        try_reserve("Request A", 15),
        try_reserve("Request B", 15),
    )

asyncio.run(main())