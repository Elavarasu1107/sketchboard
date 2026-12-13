# Whiteboard

A modern, real-time collaborative infinite-canvas whiteboard built with **FastAPI** (Python + Poetry) and **React + TypeScript + Vite**.

> The legacy Django implementation is preserved on the `archive` branch.

## Features
- **Infinite Canvas:** Smooth pan (`Space + Drag`, Middle Mouse, or Hand tool) and zoom (`Ctrl + Wheel` or zoom controls).
- **Drawing & Creation Tools:** Freehand pen, rectangle, ellipse, line, arrow, text, and sticky notes with customizable stroke, fill, and size.
- **Undo / Redo:** Full local history (`Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z`) synced across collaborators.
- **Real-Time Collaboration:** WebSocket room sync with live named cursors and active presence indicators.
- **Sharing & Permissions:** Invite collaborators by username/email (`editor` or `viewer`) or generate shareable links with configurable access.
- **Export & Import:** Export boards as **PNG**, **SVG**, or **JSON** (and re-import JSON).

## Getting Started

### 1. Backend (FastAPI + Poetry)
```bash
cd backend
poetry install
poetry run alembic upgrade head
poetry run uvicorn app.main:app --reload --port 8000
```

Run backend tests:
```bash
cd backend
poetry run pytest -v
```

### 2. Frontend (React + Vite)
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173`.
