import uuid
from typing import Annotated

import jwt
from fastapi import Depends, Query
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from ..db import get_db
from ..errors import DomainError
from ..models import User
from ..security import read_token

DB = Annotated[Session, Depends(get_db)]
_bearer = HTTPBearer(auto_error=False)


def current_user(db: DB, credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)]) -> User:
    try:
        user = db.get(User, uuid.UUID(read_token(credentials.credentials))) if credentials else None
    except (jwt.PyJWTError, ValueError):
        user = None
    if user is None:
        raise DomainError(401, "unauthorized", "sign in required")
    return user


def require(*roles: str):
    def check(user: Annotated[User, Depends(current_user)]) -> User:
        if user.role not in roles:
            raise DomainError(403, "forbidden", "your role does not allow this")
        return user

    return Depends(check)


Limit = Annotated[int, Query(ge=1, le=500)]
Year = Annotated[int, Query(ge=2000, le=2100)]
Month = Annotated[int, Query(ge=1, le=12)]
Staff = Annotated[User, require("admin", "finance", "viewer")]
Admin = Annotated[User, require("admin")]
Finance = Annotated[User, require("admin", "finance")]
Portal = Annotated[User, require("customer")]
