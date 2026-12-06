from typing import Optional
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.auth import SECRET_KEY, ALGORITHM

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login")
# Same scheme but returns None instead of 401 when no token is sent.
optional_oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)

def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
) -> User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        employee_id: str = payload.get("sub")
        if employee_id is None:
            raise credentials_exception
    except JWTError:
        raise credentials_exception

    user = db.query(User).filter(User.employee_id == employee_id).first()
    if user is None:
        raise credentials_exception
    if not user.active:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This user is inactive")
    return user


def require_role(*roles: str):
    def _check(user: User = Depends(get_current_user)) -> User:
        if user.role not in roles:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                f"This action requires role {', '.join(roles)}, not {user.role}",
            )
        return user

    return _check


def require_permission(*keys: str):
    """Route guard: the user's role must hold one of `keys` (Role Management screen).
    A key may be a screen ("gxp_it.periodic_review") or one of its actions (".edit")."""
    def _check(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> User:
        from app.permissions import full_label, has_permission
        if not any(has_permission(db, user, k) for k in keys):
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"Your role does not have access to {full_label(keys[0])}")
        return user

    return _check


def get_current_plant(
    token: str = Depends(oauth2_scheme),
) -> Optional[str]:
    """Plant selected at login (stored in the JWT). None = no plant scoping (legacy tokens)."""
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    except JWTError:
        return None
    return payload.get("plant") or None


def get_optional_plant(
    token: Optional[str] = Depends(optional_oauth2_scheme),
) -> Optional[str]:
    """Like get_current_plant, for endpoints that do not require a login."""
    if not token:
        return None
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    except JWTError:
        return None
    return payload.get("plant") or None


def get_session_modules(
    token: Optional[str] = Depends(optional_oauth2_scheme),
) -> Optional[list[str]]:
    """Modules selected at login (token claim). None = token issued before modules
    existed: no module restriction (backward compatible)."""
    if not token:
        return None
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    except JWTError:
        return None
    mods = payload.get("modules")
    return list(mods) if isinstance(mods, list) else None


def module_selected(modules: Optional[list[str]], module: str) -> bool:
    return modules is None or module in modules


def require_module(module: str):
    """Route guard: the session must have opened `module` at login."""
    def _check(modules: Optional[list[str]] = Depends(get_session_modules)) -> None:
        if not module_selected(modules, module):
            from app.constants import MODULE_LABELS
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                f"{MODULE_LABELS.get(module, module)} is not open in this session. Switch module or sign in again.",
            )
    return _check


def verify_current_password(user: User, password: Optional[str]) -> None:
    """Re-authentication ("e-signature") check: raises 401 unless `password` is the
    logged-in user's account password (or their action PIN for legacy accounts)."""
    from app.auth import verify_password

    if not password:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Password is required to perform this action")
    ok = False
    try:
        ok = bool(user.hashed_password) and verify_password(password, user.hashed_password)
    except Exception:  # noqa: BLE001
        ok = False
    if not ok and user.action_pin and password == user.action_pin:
        ok = True
    if not ok:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Incorrect password")
