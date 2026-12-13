from dataclasses import dataclass
from typing import Any

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect, status
from sqlalchemy import select, update
from sqlalchemy.orm import selectinload

from app.auth import decode_access_token
from app.database import AsyncSessionLocal
from app.models import Board, BoardElement, BoardRole, User
from app.routers.boards import resolve_board_access

router = APIRouter(tags=["ws"])

CURSOR_COLORS = [
    "#ef4444",
    "#3b82f6",
    "#10b981",
    "#f59e0b",
    "#8b5cf6",
    "#ec4899",
    "#06b6d4",
    "#f97316",
]


@dataclass
class ClientConnection:
    websocket: WebSocket
    client_id: str
    username: str
    role: str
    color: str


class BoardConnectionManager:
    def __init__(self) -> None:
        self.rooms: dict[str, list[ClientConnection]] = {}

    async def connect(self, board_id: str, client: ClientConnection) -> None:
        await client.websocket.accept()
        self.rooms.setdefault(board_id, []).append(client)
        await self.broadcast_presence(board_id)

    async def disconnect(self, board_id: str, client: ClientConnection) -> None:
        room = self.rooms.get(board_id, [])
        if client in room:
            room.remove(client)
        if not room and board_id in self.rooms:
            del self.rooms[board_id]
        else:
            await self.broadcast_presence(board_id)

    async def broadcast_presence(self, board_id: str) -> None:
        room = self.rooms.get(board_id, [])
        users = [
            {
                "client_id": c.client_id,
                "username": c.username,
                "role": c.role,
                "color": c.color,
            }
            for c in room
        ]
        await self.broadcast(board_id, {"type": "presence", "users": users})

    async def broadcast(
        self,
        board_id: str,
        message: dict[str, Any],
        exclude: ClientConnection | None = None,
    ) -> None:
        room = list(self.rooms.get(board_id, []))
        for client in room:
            if client is exclude:
                continue
            try:
                await client.websocket.send_json(message)
            except Exception:
                pass


manager = BoardConnectionManager()


@router.websocket("/ws/boards/{board_id}")
async def board_websocket(
    websocket: WebSocket,
    board_id: str,
    token: str | None = Query(default=None),
    share_token: str | None = Query(default=None),
    client_id: str = Query(default="anon"),
):
    async with AsyncSessionLocal() as db:
        user: User | None = None
        if token:
            payload = decode_access_token(token)
            if payload and payload.get("sub"):
                res = await db.execute(select(User).where(User.id == payload["sub"]))
                user = res.scalar_one_or_none()

        stmt = (
            select(Board)
            .where(Board.id == board_id)
            .options(selectinload(Board.collaborators))
        )
        res = await db.execute(stmt)
        board = res.scalar_one_or_none()
        if not board:
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
            return

        role = await resolve_board_access(board, user, share_token=share_token)
        if not role:
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
            return

    username = user.username if user else f"Guest-{client_id[:4]}"
    color = CURSOR_COLORS[abs(hash(client_id)) % len(CURSOR_COLORS)]
    client = ClientConnection(
        websocket=websocket,
        client_id=client_id,
        username=username,
        role=role,
        color=color,
    )

    await manager.connect(board_id, client)
    try:
        while True:
            data = await websocket.receive_json()
            msg_type = data.get("type")

            if msg_type == "cursor":
                await manager.broadcast(
                    board_id,
                    {
                        "type": "cursor",
                        "client_id": client.client_id,
                        "username": client.username,
                        "color": client.color,
                        "x": data.get("x", 0),
                        "y": data.get("y", 0),
                    },
                    exclude=client,
                )

            elif msg_type == "element_upsert":
                if client.role not in (BoardRole.OWNER.value, BoardRole.EDITOR.value):
                    await websocket.send_json({"type": "error", "detail": "View-only access"})
                    continue

                el_data = data.get("element", {})
                el_id = el_data.get("id")
                if not el_id:
                    continue

                async with AsyncSessionLocal() as db:
                    res = await db.execute(
                        select(BoardElement).where(
                            BoardElement.id == el_id, BoardElement.board_id == board_id
                        )
                    )
                    el = res.scalar_one_or_none()
                    if el:
                        el.type = el_data.get("type", el.type)
                        el.x = float(el_data.get("x", el.x))
                        el.y = float(el_data.get("y", el.y))
                        el.width = float(el_data.get("width", el.width))
                        el.height = float(el_data.get("height", el.height))
                        el.data = el_data.get("data", el.data)
                        el.z_index = int(el_data.get("z_index", el.z_index))
                        el.is_deleted = bool(el_data.get("is_deleted", False))
                        el.updated_by = user.id if user else None
                    else:
                        el = BoardElement(
                            id=el_id,
                            board_id=board_id,
                            type=el_data["type"],
                            x=float(el_data.get("x", 0)),
                            y=float(el_data.get("y", 0)),
                            width=float(el_data.get("width", 0)),
                            height=float(el_data.get("height", 0)),
                            data=el_data.get("data", {}),
                            z_index=int(el_data.get("z_index", 0)),
                            is_deleted=bool(el_data.get("is_deleted", False)),
                            updated_by=user.id if user else None,
                        )
                        db.add(el)
                    await db.commit()

                await manager.broadcast(
                    board_id,
                    {"type": "element_upsert", "element": el_data, "sender": client.client_id},
                    exclude=client,
                )

            elif msg_type == "element_delete":
                if client.role not in (BoardRole.OWNER.value, BoardRole.EDITOR.value):
                    await websocket.send_json({"type": "error", "detail": "View-only access"})
                    continue

                el_ids = data.get("ids", [])
                if el_ids:
                    async with AsyncSessionLocal() as db:
                        await db.execute(
                            update(BoardElement)
                            .where(BoardElement.board_id == board_id, BoardElement.id.in_(el_ids))
                            .values(is_deleted=True, updated_by=user.id if user else None)
                        )
                        await db.commit()
                    await manager.broadcast(
                        board_id,
                        {"type": "element_delete", "ids": el_ids, "sender": client.client_id},
                        exclude=client,
                    )

            elif msg_type == "board_clear":
                if client.role not in (BoardRole.OWNER.value, BoardRole.EDITOR.value):
                    await websocket.send_json({"type": "error", "detail": "View-only access"})
                    continue

                async with AsyncSessionLocal() as db:
                    await db.execute(
                        update(BoardElement)
                        .where(BoardElement.board_id == board_id)
                        .values(is_deleted=True, updated_by=user.id if user else None)
                    )
                    await db.commit()
                await manager.broadcast(
                    board_id,
                    {"type": "board_clear", "sender": client.client_id},
                    exclude=client,
                )

    except WebSocketDisconnect:
        await manager.disconnect(board_id, client)
    except Exception:
        await manager.disconnect(board_id, client)
