import json
from datetime import UTC, datetime, timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import Argon2Error
from cryptography.fernet import Fernet

from .config import settings

_hasher = PasswordHasher()


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(hashed: str, password: str) -> bool:
    try:
        return _hasher.verify(hashed, password)
    except Argon2Error:
        return False


def encrypt(value: str | dict) -> str:
    text = value if isinstance(value, str) else json.dumps(value)
    return Fernet(settings().encryption_key).encrypt(text.encode()).decode()


def decrypt(token: str) -> str:
    return Fernet(settings().encryption_key).decrypt(token.encode()).decode()


def make_token(user_id: str) -> str:
    expires = datetime.now(UTC) + timedelta(minutes=settings().token_minutes)
    return jwt.encode({"sub": user_id, "exp": expires}, settings().jwt_secret, "HS256")


def read_token(token: str) -> str:
    return jwt.decode(token, settings().jwt_secret, ["HS256"], options={"require": ["sub", "exp"]})["sub"]
