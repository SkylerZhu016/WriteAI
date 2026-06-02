import os
from dotenv import load_dotenv
from cryptography.fernet import Fernet
import base64
import hashlib
from backend.database import get_db_connection

load_dotenv()

def _get_fernet() -> Fernet:
    secret = os.getenv("SECRET_KEY", "writeai-default-secret")
    key = base64.urlsafe_b64encode(hashlib.sha256(secret.encode()).digest())
    return Fernet(key)

def get_config(key: str) -> str:
    conn = get_db_connection()
    try:
        cur = conn.execute("SELECT value FROM app_config WHERE key=?", (key,))
        row = cur.fetchone()
        if row is None:
            return None
        value = row[0]
        if key == "api_key":
            value = _get_fernet().decrypt(value.encode()).decode()
        return value
    finally:
        conn.close()

def set_config(key: str, value: str) -> None:
    conn = get_db_connection()
    try:
        if key == "api_key":
            value = _get_fernet().encrypt(value.encode()).decode()
        conn.execute("INSERT OR REPLACE INTO app_config (key, value, updated_at) VALUES (?, ?, datetime('now'))", (key, value))
        conn.commit()
    finally:
        conn.close()

def mask_api_key(key: str) -> str:
    if not key or len(key) < 8:
        return "***"
    return key[:3] + "..." + key[-4:]
