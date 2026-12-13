"""Sets one known password on the demo users. Local demos only. Run: python -m scripts.set_demo_passwords"""
import pathlib

from sqlalchemy import select

from app.config import ROOT
from app.db import session_factory
from app.models import User
from app.security import hash_password

PASSWORD = "BreachBack@2026"
DEMO = ("admin", "finance", "viewer", "customer")

with session_factory()() as db:
    users = db.scalars(select(User).where(User.email.in_([f"{r}@demo.example.com" for r in DEMO]))).all()
    for user in users:
        user.password_hash = hash_password(PASSWORD)
    db.commit()

env = ROOT / ".env"
lines = [l for l in env.read_text().splitlines() if not l.startswith("SEED_PASSWORD=")]
env.write_text("\n".join([*lines, f"SEED_PASSWORD={PASSWORD}"]) + "\n")
print(f"{len(users)} demo users updated")
