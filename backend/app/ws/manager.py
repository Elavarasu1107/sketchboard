import asyncio
import json
import logging
import math
import uuid
import zlib
from dataclasses import dataclass
from typing import Any

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect, status
from pydantic import ValidationError
from sqlalchemy import delete, select, update
from sqlalchemy.orm import selectinload

from app.auth import IAMUser, _claims_to_user, _is_session_active, decode_access_token_async
from app.database import AsyncSessionLocal
from app.models import Board, BoardElement, BoardRole
from app.redis_client import get_redis
from app.routers.boards import resolve_board_access
from app.schemas import BoardElementSchema

logger = logging.getLogger(__name__)

router = APIRouter(tags=["ws"])

UPSERT_DEBOUNCE_SECONDS = 0.2
PRESENCE_TTL_SECONDS = 3600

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


@dataclass
class PendingUpsert:
    element: BoardElementSchema
    user_id: str | None


class BoardConnectionManager:
    def __init__(self) -> None:
        self.instance_id: str = uuid.uuid4().hex
        self.rooms: dict[str, list[ClientConnection]] = {}
        self._pubsub_tasks: dict[str, asyncio.Task[None]] = {}
        self._pending_upserts: dict[str, dict[str, PendingUpsert]] = {}
        self._flush_tasks: dict[str, asyncio.Task[None]] = {}

    @staticmethod
    def _channel_name(board_id: str) -> str:
        return f"sketchboard:board:{board_id}"

    @staticmethod
    def _presence_key(board_id: str) -> str:
        return f"sketchboard:presence:{board_id}"

    def _ensure_pubsub_listener(self, board_id: str) -> None:
        if board_id in self._pubsub_tasks:
            return
        if get_redis() is None:
            return
        self._pubsub_tasks[board_id] = asyncio.create_task(self._listen_redis(board_id))

    async def _stop_pubsub_listener(self, board_id: str) -> None:
        task = self._pubsub_tasks.pop(board_id, None)
        if task is not None:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass

    async def _listen_redis(self, board_id: str) -> None:
        redis = get_redis()
        if redis is None:
            return
        pubsub = redis.pubsub()
        channel = self._channel_name(board_id)
        try:
            await pubsub.subscribe(channel)
            async for raw_msg in pubsub.listen():
                if raw_msg.get("type") != "message":
                    continue
                try:
                    envelope = json.loads(raw_msg["data"])
                except Exception:
                    continue
                if envelope.get("origin") == self.instance_id:
                    continue
                payload = envelope.get("payload")
                exclude_id = envelope.get("exclude_client_id")
                if isinstance(payload, dict):
                    await self._send_local(board_id, payload, exclude_client_id=exclude_id)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning("Redis pub/sub listener error for board %s: %s", board_id, exc)
        finally:
            try:
                await pubsub.unsubscribe(channel)
                await pubsub.aclose()
            except Exception:
                pass

    async def _set_redis_presence(self, board_id: str, client: ClientConnection) -> None:
        redis = get_redis()
        if redis is None:
            return
        key = self._presence_key(board_id)
        payload = json.dumps({
            "client_id": client.client_id,
            "username": client.username,
            "role": client.role,
            "color": client.color,
        })
        try:
            await redis.hset(key, client.client_id, payload)
            await redis.expire(key, PRESENCE_TTL_SECONDS)
        except Exception as exc:
            logger.warning("Failed to set Redis presence for board %s: %s", board_id, exc)

    async def _remove_redis_presence(self, board_id: str, client_id: str) -> None:
        redis = get_redis()
        if redis is None:
            return
        try:
            await redis.hdel(self._presence_key(board_id), client_id)
        except Exception as exc:
            logger.warning("Failed to remove Redis presence for board %s: %s", board_id, exc)

    async def _get_presence_users(self, board_id: str) -> list[dict[str, str]]:
        raw_list: list[dict[str, str]] = []
        redis = get_redis()
        if redis is not None:
            try:
                raw_users = await redis.hvals(self._presence_key(board_id))
                if raw_users:
                    raw_list = [json.loads(item) for item in raw_users]
            except Exception as exc:
                logger.warning("Failed to read Redis presence for board %s: %s", board_id, exc)

        if not raw_list:
            room = self.rooms.get(board_id, [])
            raw_list = [
                {
                    "client_id": c.client_id,
                    "username": c.username,
                    "role": c.role,
                    "color": c.color,
                }
                for c in room
            ]

        deduped: dict[str, dict[str, str]] = {}
        for item in raw_list:
            key = item["client_id"] if item["username"].startswith("Guest-") else item["username"]
            deduped[key] = item
        return list(deduped.values())

    def queue_upsert(self, board_id: str, element: BoardElementSchema, user_id: str | None) -> None:
        """Buffer element upserts and debounce DB persistence for smooth live drawing."""
        board_queue = self._pending_upserts.setdefault(board_id, {})
        board_queue[element.id] = PendingUpsert(element=element, user_id=user_id)

        existing_task = self._flush_tasks.pop(board_id, None)
        if existing_task is not None and not existing_task.done():
            existing_task.cancel()
        self._flush_tasks[board_id] = asyncio.create_task(self._debounced_flush(board_id))

    async def _debounced_flush(self, board_id: str) -> None:
        try:
            await asyncio.sleep(UPSERT_DEBOUNCE_SECONDS)
            await self.flush_board_writes(board_id)
        except asyncio.CancelledError:
            raise

    def drop_pending_writes(self, board_id: str, element_ids: list[str] | None = None) -> None:
        """Discard queued upserts when elements or the entire board are deleted."""
        if element_ids is None:
            self._pending_upserts.pop(board_id, None)
            task = self._flush_tasks.pop(board_id, None)
            if task is not None and not task.done():
                task.cancel()
            return

        board_queue = self._pending_upserts.get(board_id)
        if board_queue:
            for el_id in element_ids:
                board_queue.pop(el_id, None)

    async def flush_board_writes(self, board_id: str) -> None:
        """Persist all buffered element upserts for a board in a single transaction."""
        task = self._flush_tasks.pop(board_id, None)
        current = asyncio.current_task()
        if task is not None and task is not current and not task.done():
            task.cancel()

        pending = self._pending_upserts.pop(board_id, None)
        if not pending:
            return

        async with AsyncSessionLocal() as db:
            res = await db.execute(
                select(BoardElement).where(
                    BoardElement.board_id == board_id,
                    BoardElement.id.in_(list(pending.keys())),
                )
            )
            existing_by_id = {el.id: el for el in res.scalars().all()}

            for el_id, item in pending.items():
                el_data = item.element
                el = existing_by_id.get(el_id)
                if el:
                    el.type = el_data.type
                    el.x = el_data.x
                    el.y = el_data.y
                    el.width = el_data.width
                    el.height = el_data.height
                    el.data = el_data.data
                    el.z_index = el_data.z_index
                    el.is_deleted = el_data.is_deleted
                    el.updated_by = item.user_id
                else:
                    db.add(
                        BoardElement(
                            id=el_data.id,
                            board_id=board_id,
                            type=el_data.type,
                            x=el_data.x,
                            y=el_data.y,
                            width=el_data.width,
                            height=el_data.height,
                            data=el_data.data,
                            z_index=el_data.z_index,
                            is_deleted=el_data.is_deleted,
                            updated_by=item.user_id,
                        )
                    )
            await db.commit()

    async def shutdown(self) -> None:
        for board_id in list(self._pending_upserts):
            await self.flush_board_writes(board_id)
        for board_id, clients in list(self.rooms.items()):
            for client in clients:
                await self._remove_redis_presence(board_id, client.client_id)
        for board_id in list(self._pubsub_tasks):
            await self._stop_pubsub_listener(board_id)

    async def connect(self, board_id: str, client: ClientConnection) -> None:
        await client.websocket.accept()
        self.rooms.setdefault(board_id, []).append(client)
        self._ensure_pubsub_listener(board_id)
        await self._set_redis_presence(board_id, client)
        await self.broadcast_presence(board_id)

    async def disconnect(self, board_id: str, client: ClientConnection) -> None:
        room = self.rooms.get(board_id, [])
        if client in room:
            room.remove(client)
        await self._remove_redis_presence(board_id, client.client_id)
        await asyncio.shield(self.flush_board_writes(board_id))
        if not room and board_id in self.rooms:
            del self.rooms[board_id]
            await self.broadcast_presence(board_id)
            await self._stop_pubsub_listener(board_id)
        else:
            await self.broadcast_presence(board_id)

    async def broadcast_presence(self, board_id: str) -> None:
        users = await self._get_presence_users(board_id)
        await self.broadcast(board_id, {"type": "presence", "users": users})

    async def _send_local(
        self,
        board_id: str,
        message: dict[str, Any],
        exclude: ClientConnection | None = None,
        exclude_client_id: str | None = None,
    ) -> None:
        room = list(self.rooms.get(board_id, []))
        for client in room:
            if client is exclude or (exclude_client_id and client.client_id == exclude_client_id):
                continue
            try:
                await client.websocket.send_json(message)
            except Exception:
                pass

    async def broadcast(
        self,
        board_id: str,
        message: dict[str, Any],
        exclude: ClientConnection | None = None,
    ) -> None:
        await self._send_local(board_id, message, exclude=exclude)
        redis = get_redis()
        if redis is not None:
            envelope = json.dumps({
                "origin": self.instance_id,
                "exclude_client_id": exclude.client_id if exclude else None,
                "payload": message,
            })
            try:
                await redis.publish(self._channel_name(board_id), envelope)
            except Exception as exc:
                logger.warning("Failed to publish to Redis for board %s: %s", board_id, exc)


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
        user: IAMUser | None = None
        if token:
            payload = await decode_access_token_async(token)
            if payload and payload.get("sub"):
                candidate = _claims_to_user(payload)
                if await _is_session_active(token, candidate.session_id):
                    user = candidate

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
    color = CURSOR_COLORS[zlib.crc32(client_id.encode("utf-8")) % len(CURSOR_COLORS)]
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
                raw_x = data.get("x", 0)
                raw_y = data.get("y", 0)
                if (
                    isinstance(raw_x, (int, float))
                    and not isinstance(raw_x, bool)
                    and math.isfinite(raw_x)
                    and isinstance(raw_y, (int, float))
                    and not isinstance(raw_y, bool)
                    and math.isfinite(raw_y)
                ):
                    await manager.broadcast(
                        board_id,
                        {
                            "type": "cursor",
                            "client_id": client.client_id,
                            "username": client.username,
                            "color": client.color,
                            "x": float(raw_x),
                            "y": float(raw_y),
                        },
                        exclude=client,
                    )

            elif msg_type == "element_upsert":
                if client.role not in (BoardRole.OWNER.value, BoardRole.EDITOR.value):
                    await websocket.send_json({"type": "error", "detail": "View-only access"})
                    continue

                raw_el = data.get("element")
                if not isinstance(raw_el, dict):
                    await websocket.send_json({"type": "error", "detail": "Invalid element payload"})
                    continue

                try:
                    validated_el = BoardElementSchema.model_validate(raw_el)
                except ValidationError:
                    await websocket.send_json({"type": "error", "detail": "Invalid element payload"})
                    continue

                await manager.broadcast(
                    board_id,
                    {
                        "type": "element_upsert",
                        "element": validated_el.model_dump(),
                        "sender": client.client_id,
                    },
                    exclude=client,
                )
                manager.queue_upsert(board_id, validated_el, user.id if user else None)

            elif msg_type == "element_delete":
                if client.role not in (BoardRole.OWNER.value, BoardRole.EDITOR.value):
                    await websocket.send_json({"type": "error", "detail": "View-only access"})
                    continue

                raw_ids = data.get("ids")
                if not isinstance(raw_ids, list):
                    await websocket.send_json({"type": "error", "detail": "Invalid element IDs"})
                    continue
                el_ids = [item for item in raw_ids if isinstance(item, str) and item]
                if el_ids:
                    manager.drop_pending_writes(board_id, el_ids)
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

                manager.drop_pending_writes(board_id)
                async with AsyncSessionLocal() as db:
                    await db.execute(
                        delete(BoardElement).where(BoardElement.board_id == board_id)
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
