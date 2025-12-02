# app/main.py
from fastapi import FastAPI, Request, Depends, HTTPException, Header
from fastapi.responses import RedirectResponse
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.sessions import SessionMiddleware

import os
import jwt
from sqlalchemy.orm import Session

from .auth import oauth
from .database import SessionLocal, Base, engine
from .models import User, SessionRecord
from dotenv import load_dotenv
load_dotenv()

# --- app setup ---
app = FastAPI()

# Session middleware (required by authlib / OAuth flows)
app.add_middleware(
    SessionMiddleware,
    secret_key=os.getenv("SESSION_SECRET", os.getenv("JWT_SECRET", "dev-session-secret")),
)

# CORS for frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# create tables (sqlite or configured DB)
Base.metadata.create_all(bind=engine)

# env config
FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:5173")
BASE_URL = os.getenv("BASE_URL", "http://localhost:8000")
JWT_SECRET = os.getenv("JWT_SECRET", "change_me_in_env")

# --- DB dependency ---
def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

# ---- OAuth: redirect to Google ----
@app.get("/auth/login")
async def login(request: Request):
    redirect_uri = f"{BASE_URL}/auth/callback"
    return await oauth.google.authorize_redirect(request, redirect_uri)

# app/main.py -- replace callback handler with this
import urllib.parse

@app.get("/auth/callback")
async def callback(request: Request, db: Session = Depends(get_db)):
    token = await oauth.google.authorize_access_token(request)
    # prefer id_token parse, fallback to userinfo
    userinfo = None
    try:
        if token and token.get("id_token"):
            userinfo = await oauth.google.parse_id_token(request, token)
    except Exception:
        userinfo = None

    if not userinfo:
        # try to fetch userinfo from known google endpoint (full URL)
        userinfo_endpoint = "https://openidconnect.googleapis.com/v1/userinfo"
        resp = await oauth.google.get(userinfo_endpoint, token=token)
        resp.raise_for_status()
        userinfo = resp.json()

    if not userinfo:
        raise HTTPException(status_code=400, detail="Failed to fetch user info from provider")

    sub = userinfo.get("sub")
    email = userinfo.get("email")
    name = userinfo.get("name")

    # upsert user (same as you had)
    user = db.query(User).filter(User.google_sub == sub).first()
    if not user:
        user = User(google_sub=sub, email=email, name=name)
        db.add(user)
        db.commit()
        db.refresh(user)

    jwt_token = jwt.encode({"sub": str(user.id), "email": email}, JWT_SECRET, algorithm="HS256")

    # Ensure FRONTEND_URL is valid and build an absolute redirect URL
    target = FRONTEND_URL or "http://localhost:5173"
    target = target.rstrip("/")  # remove trailing slash if any

    # urlencode token to be safe
    redirect_url = f"{target}/?token={urllib.parse.quote_plus(jwt_token)}"

    print("DEBUG: redirecting to:", redirect_url)  # check server logs
    return RedirectResponse(url=redirect_url)

# ---- simple auth dependency ----
# main.py (replace get_current_user with this safer version)
# add at top
import logging
import uuid
from sqlalchemy.exc import StatementError

logger = logging.getLogger("uvicorn.error")

def get_current_user(authorization: str = Header(None), db: Session = Depends(get_db)):
    if not authorization:
        logger.debug("Missing Authorization header")
        raise HTTPException(status_code=401, detail="Missing Authorization header")

    logger.debug("AUTH header raw: %r", authorization)

    try:
        parts = authorization.split()
        if len(parts) != 2 or parts[0].lower() != "bearer":
            raise Exception("Invalid auth scheme")
        token = parts[1]

        logger.debug("Raw token (first 120 chars): %r", (token[:120] + "...") if token and len(token) > 120 else token)

        # decode JWT
        data = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
        logger.debug("Decoded JWT payload: %s", data)

        user_id_raw = data.get("sub", None)
        if user_id_raw is None:
            raise Exception("Token 'sub' missing")

        # reject complex types
        if isinstance(user_id_raw, (dict, list)):
            raise Exception("Token 'sub' is not a scalar")

        # Try to coerce to integer (if your User.id is INT)
        user_id_cast = None
        try:
            user_id_cast = int(user_id_raw)
            logger.debug("Coerced sub to int: %s", user_id_cast)
        except Exception:
            # Try UUID next
            try:
                user_id_cast = uuid.UUID(str(user_id_raw))
                logger.debug("Coerced sub to UUID: %s", user_id_cast)
            except Exception:
                # Fallback to string (if User.id column is string)
                user_id_cast = str(user_id_raw)
                logger.debug("Using sub as string: %s", user_id_cast)

    except Exception as e:
        logger.exception("Invalid token or decode error: %s", e)
        raise HTTPException(status_code=401, detail=f"Invalid token: {str(e)}")

    # query DB safely and convert/handle StatementError
    try:
        user = db.query(User).filter(User.id == user_id_cast).first()
    except StatementError as e:
        logger.exception("SQLAlchemy StatementError when querying user: %s", e)
        raise HTTPException(status_code=401, detail="Invalid user id in token (type mismatch)")
    except Exception as e:
        logger.exception("Unexpected DB error: %s", e)
        raise HTTPException(status_code=500, detail="DB error")

    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


# ---- Endpoint to receive session records (authenticated) ----
@app.post("/api/sessions")
def save_session(payload: dict, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rec = SessionRecord(
        user_id=current_user.id,
        start_ts=payload.get("start_ts"),
        end_ts=payload.get("end_ts"),
        duration_sec=payload.get("duration_sec"),
        camera_used=payload.get("camera_used", False),
        final_score=payload.get("final_score", None),
        components=payload.get("components", {}),
        events=payload.get("events", []),
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return {"ok": True, "session_id": str(rec.id)}

# ---- List sessions for current user (dashboard) ----
@app.get("/api/sessions")
def list_sessions(limit: int = 50, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    items = (
        db.query(SessionRecord)
        .filter(SessionRecord.user_id == current_user.id)
        .order_by(SessionRecord.created_at.desc())
        .limit(limit)
        .all()
    )
    out = []
    for s in items:
        out.append(
            {
                "id": str(s.id),
                "start_ts": s.start_ts,
                "end_ts": s.end_ts,
                "duration_sec": s.duration_sec,
                "camera_used": s.camera_used,
                "final_score": s.final_score,
                "components": s.components,
                "events": s.events,
                "created_at": s.created_at.isoformat() if s.created_at else None,
            }
        )
    return {"ok": True, "sessions": out}

# ---- health ----
@app.get("/health")
def health():
    return {"ok": True}
