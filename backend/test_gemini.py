"""
Quick standalone test for the Gemini API connection.

Setup:
    pip install python-dotenv google-genai

Create a file named ".env" in the same folder as this script with:
    GEMINI_API_KEY=your-key-here

Then run: python test_gemini.py
"""

import os
from dotenv import load_dotenv
from google import genai

load_dotenv()

GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY")
if not GEMINI_API_KEY:
    raise RuntimeError("GEMINI_API_KEY not found -- check your .env file.")

client = genai.Client(api_key=GEMINI_API_KEY)

GEMINI_MODEL = "gemini-3.5-flash"

response = client.models.generate_content(
    model=GEMINI_MODEL,
    contents="say hi",
)

print(response.text)