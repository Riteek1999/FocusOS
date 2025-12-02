# app/database.py
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, declarative_base
import os

# fallback to sqlite file when DATABASE_URL not provided
DATABASE_URL = os.getenv("DATABASE_URL") or "sqlite:///./focusos.db"

# For sqlite, need check_same_thread for some setups; SQLAlchemy handles it via connect_args
engine_kwargs = {}
connect_args = {}

if DATABASE_URL.startswith("sqlite"):
    # use check_same_thread for sqlite file when using in the same thread/process
    connect_args = {"check_same_thread": False}
    engine = create_engine(DATABASE_URL, connect_args=connect_args, future=True)
else:
    engine = create_engine(DATABASE_URL, future=True)

SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
Base = declarative_base()
