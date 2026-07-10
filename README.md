# (Vendoraa) — Vendor–Buyer Marketplace

A live, voice-first marketplace connecting street vendors to nearby buyers.
Vendors speak their daily stock updates (in Hindi, English, Tamil, or mixed
languages) and an AI agent transcribes, extracts, and confirms the update
before it goes live — no reading or typing required.

## Screenshots

### Vendor App

<p float="left">
  <img src="./frontend/screenshot/VendorScreen1.jpeg" width="160" alt="Vendor screen 1" />
  <img src="./frontend/screenshot/VendorScreen2.jpeg" width="160" alt="Vendor screen 2" />
  <img src="./frontend/screenshot/VendorScreen3.jpeg" width="160" alt="Vendor screen 3" />
  <img src="./frontend/screenshot/VendorScreen4.jpeg" width="160" alt="Vendor screen 4" />
</p>

### Buyer App

<p float="left">
  <img src="./frontend/screenshot/BuyerScreen1.jpeg" width="160" alt="Buyer screen 1" />
  <img src="./frontend/screenshot/BuyerScreen2.jpeg" width="160" alt="Buyer screen 2" />
</p>

## Demo Video

📺 [Watch the demo](./frontend/screenshot/Vendoraa-Demo.mp4)

---

## Table of Contents

1. [How it works](#how-it-works)
2. [Tech stack](#tech-stack)
3. [Project structure](#project-structure)
4. [Prerequisites](#prerequisites)
5. [Backend setup](#backend-setup)
6. [Frontend setup (Expo Go)](#frontend-setup-expo-go)
7. [Environment variables](#environment-variables)
8. [API reference](#api-reference)
9. [Voice agent flow](#voice-agent-flow)
10. [Known limitations (MVP scope)](#known-limitations-mvp-scope)
11. [Troubleshooting](#troubleshooting)

---

## How it works

- **Vendors** never manage a fixed product catalog. Each day's stock is a
  fresh, ephemeral list — vendors just speak what they have today, and
  yesterday's items are never carried over or shown to buyers.
- **Voice agent pipeline:** record → transcribe (Whisper) → extract structured
  items (Gemini) → vendor confirms out loud / on screen → only then is
  anything saved to the database.
- **Buyers** see a live list of what's actually available right now, with
  price, quantity, and freshness of the last update.

---

## Tech stack

| Layer            | Choice                              |
|-------------------|--------------------------------------|
| Backend            | Python, FastAPI                     |
| Database           | superbase         |
| Speech-to-text     | OpenAI Whisper (`medium` model)      |
| Extraction agent   | Google Gemini (`google-genai` SDK)   |
| Mobile app         | React Native + Expo Router           |
| Voice recording    | `expo-av`                             |
| Text-to-speech     | `expo-speech`                         |
| Haptics            | `expo-haptics`                        |
| Location           | `expo-location`                       |

---

## Project structure

```
vendoraa/
├── backend/
│   ├── main.py            # FastAPI app, all routes
│   ├── models.py          # SQLAlchemy models
│   ├── schemas.py         # Pydantic request/response schemas
│   ├── database.py        # DB session/engine setup
│   ├── scheduler.py       # Background jobs (staleness, reservation expiry)
│   └── requirements.txt
│
└── app/                    # Expo Router mobile app
    ├── app/
    │   ├── vendor-app.tsx      # Vendor screen (voice update + stock list)
    │   ├── vendor-detail.tsx   # Buyer-facing vendor detail + reserve
    │   └── ...
    └── utils/
        ├── config.ts           # API_BASE_URL
        ├── vendor-agent.ts     # Voice recording + extraction + save calls
        └── auth-storage.ts
```

---

## Prerequisites

- Python 3.10+
- Node.js 18+ and npm
- PostgreSQL running locally (or a connection string to a hosted instance)
- A phone with the **Expo Go** app installed ([iOS](https://apps.apple.com/app/expo-go/id982107779) / [Android](https://play.google.com/store/apps/details?id=host.exp.exponent))
- Your phone and your computer **on the same Wi-Fi network**
- A Google Gemini API key ([Google AI Studio](https://aistudio.google.com/))

---

## Backend setup

```bash
cd backend
python -m venv venv

# Windows
venv\Scripts\activate
# macOS/Linux
source venv/bin/activate

pip install -r requirements.txt
```

If you don't have a `requirements.txt` yet, at minimum you need:

```bash
pip install fastapi uvicorn sqlalchemy psycopg2-binary google-genai openai-whisper python-multipart
```

Set your environment variables (see [table below](#environment-variables)).
On Windows PowerShell:

```powershell
$env:GEMINI_API_KEY="your-gemini-api-key"
```

Run the server:

```bash
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

> **Important:** use `--host 0.0.0.0`, not the default `127.0.0.1`. Expo Go
> runs on your physical phone, not your computer, so the server must be
> reachable over your local network, not just `localhost`.

Check it's running by visiting `http://localhost:8000` in a browser — you
should see `{"message": "Vendoraa backend is running"}`.

---

## Frontend setup (Expo Go)

```bash
cd app
npm install

npx expo install expo-av expo-speech expo-haptics expo-location
```

### Point the app at your backend

Find your computer's local network IP address:

- **Windows:** `ipconfig` → look for `IPv4 Address` (e.g. `192.168.1.42`)
- **macOS/Linux:** `ifconfig` or `ip addr` → look for your Wi-Fi interface's `inet` address

Edit `utils/config.ts`:

```typescript
export const API_BASE_URL = "http://192.168.1.42:8000";
```

> Do **not** use `localhost` or `127.0.0.1` here — your phone can't resolve
> those to your computer. It must be your computer's LAN IP address.

### Start the app

```bash
npx expo start
```

This opens a QR code in your terminal / browser.

- **iOS:** open the Camera app and scan the QR code, tap the banner to open in Expo Go.
- **Android:** open the Expo Go app and use its built-in QR scanner.

The app should load on your phone. If it fails to connect, double-check:
1. Phone and computer are on the **same Wi-Fi network**
2. `API_BASE_URL` uses your computer's LAN IP, not `localhost`
3. Your computer's firewall isn't blocking port `8000`

---

## Environment variables

| Variable          | Where           | Required | Description                                   |
|--------------------|-----------------|----------|------------------------------------------------|
| `GEMINI_API_KEY`   | Backend (shell) | Yes      | API key for Gemini extraction agent            |
| `DATABASE_URL`     | Backend (`database.py`) | Yes | PostgreSQL connection string                  |
| `API_BASE_URL`     | Frontend (`utils/config.ts`) | Yes | Your backend's LAN address, e.g. `http://192.168.1.42:8000` |

**Never commit real API keys to source control.** If a key has been shared
or pasted anywhere outside your local machine, rotate it in Google AI Studio.

---

## API reference

| Method | Endpoint                              | Purpose                                      |
|--------|-----------------------------------------|-----------------------------------------------|
| GET    | `/`                                     | Health check                                  |
| GET    | `/health/db`                            | Database connectivity check                   |
| POST   | `/identify`                             | Create or fetch a vendor/buyer by phone number|
| POST   | `/vendors`                              | Create a vendor                               |
| GET    | `/vendors/{id}`                         | Get vendor details                            |
| PATCH  | `/vendors/{id}/profile`                 | Update vendor name/category                   |
| PATCH  | `/vendors/{id}/go-open`                 | Go live (captures GPS location)               |
| PATCH  | `/vendors/{id}/go-closed`               | Close for the day                             |
| PATCH  | `/vendors/{id}/heartbeat`               | Keep-alive ping while open                     |
| POST   | `/items`                                | Add or update a stock item (manual entry)     |
| GET    | `/vendors/{id}/items`                   | Get today's active stock for a vendor         |
| PATCH  | `/items/{id}/sold-out`                  | Mark an item sold out                         |
| POST   | `/vendor-agent/transcribe`              | Upload audio → returns transcript + language  |
| POST   | `/vendor-agent/extract`                 | Transcript → structured items (no DB write)   |
| POST   | `/vendor-agent/save`                    | Save vendor-confirmed items to the database   |
| GET    | `/search/vendors-by-item`               | Find open vendors currently selling an item   |
| POST   | `/reservations`                         | Reserve stock (atomic, prevents overselling)  |
| POST   | `/buyers`                               | Create a buyer                                |
| GET    | `/buyers/{id}`                          | Get buyer details                             |

---

## Voice agent flow

```
Vendor taps mic and speaks
        │
        ▼
POST /vendor-agent/transcribe   (Whisper → transcript + detected language)
        │
        ▼
POST /vendor-agent/extract      (Gemini → structured items, NOT saved yet)
        │
        ▼
App speaks + shows a confirmation card per item
        │
   Vendor edits / removes / confirms
        │
        ▼
POST /vendor-agent/save         (writes confirmed items to DailyItem table)
        │
        ▼
"Today's stock" list refreshes automatically
```

Nothing is written to the database until the vendor explicitly confirms —
this prevents a mis-transcription or mis-heard number from silently going
live.

---

## Known limitations (MVP scope)

Carried over from the product spec — these are intentionally deferred to a
later version:

- No trust scores, ratings, or price-mismatch reporting yet
- Multi-language support currently limited to the languages listed in
  `TTS_LOCALE_MAP` (Hindi, Tamil, Telugu, Kannada, Marathi, Bengali,
  Gujarati, Punjabi, Malayalam, English)
- No in-app payments
- No photo verification for vendors
- Reservation and staleness background jobs run via `scheduler.py`; verify
  it's wired up if reservations aren't auto-expiring

---

## Troubleshooting

**"AI extraction failed" / 500 error on `/vendor-agent/extract`**
Check your backend terminal for the full traceback (this project logs
tracebacks via `traceback.print_exc()`). Common causes: missing or invalid
`GEMINI_API_KEY`, or an unavailable Gemini model name.

**Vendor screen shows "Heard: Hello." with nothing extracted**
This is Whisper hallucinating on a silent/empty recording, not a real
transcription. Check the recorded file isn't empty — usually caused by
stopping the recording too quickly or a mic permission issue.

**App can't reach the backend from Expo Go**
Almost always an `API_BASE_URL` pointing at `localhost` instead of your
computer's LAN IP, or phone/computer on different networks. See
[Frontend setup](#frontend-setup-expo-go) above.

**Whisper is slow to load on startup**
The `medium` model is larger than `small` and needs more RAM. If your
machine struggles, drop back to `whisper.load_model("small")` in `main.py`,
at the cost of some accuracy on numbers and mixed-language speech.