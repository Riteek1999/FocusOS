# FocusOS Vite Starter (with Tailwind + FastAPI + Docker)

This starter includes:
- Vite + React frontend (src/FocusOS_Prototype.jsx)
- Tailwind CSS setup
- FastAPI backend (backend/main.py) with simple in-memory session endpoints
- Dockerfiles for frontend & backend and docker-compose.yml to run both locally

## Run locally without Docker
1. Install dependencies (frontend):
```bash
cd focusos-vite-starter
npm install
```
2. Start frontend:
```bash
npm run dev
```
3. Start backend (in a new terminal):
```bash
cd backend
python -m pip install -r requirements.txt
uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

## Run with Docker (requires Docker & docker-compose)
From project root:
```bash
docker compose up --build
```
This will expose the frontend on http://localhost:5173 and backend on http://localhost:8000

## Notes on gaze scoring improvements
- The frontend now computes a simple gaze confidence (0..1) based on spread of recent gaze points.
- If WebGazer isn't fully loaded, a conservative fallback is used.
- The scoring uses smoothing and a weighted formula as before.

## Privacy
Camera processing is done in-browser by WebGazer. No frames are uploaded to the server.
