import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import IAMUser, get_current_user, get_optional_user
from app.config import settings
from app.database import get_db
from app.models import Board, BoardCollaborator, BoardElement, BoardRole, PublicAccess
from app.schemas import (
    BoardCreate,
    BoardDetailOut,
    BoardElementSchema,
    BoardOut,
    BoardUpdate,
    CollaboratorAdd,
    CollaboratorOut,
    OwnershipTransfer,
)

router = APIRouter(prefix="/api/boards", tags=["boards"])


async def resolve_board_access(
    board: Board,
    user: IAMUser | None,
    share_token: str | None = None,
) -> str | None:
    if user and board.owner_id == user.id:
        return BoardRole.OWNER.value
    if user:
        for collab in board.collaborators:
            if collab.user_id == user.id:
                return collab.role
    if share_token and share_token == board.share_token and board.public_access != PublicAccess.NONE.value:
        return board.public_access
    return None


def _short_user_label(user_id: str) -> str:
    return user_id[:8]


async def _resolve_iam_users(
    user_ids: list[str], auth_header: str | None
) -> dict[str, dict[str, str]]:
    """Fetch display_name & email from IAM for org user IDs without a local users table."""
    unique_ids = list({uid for uid in user_ids if uid})
    if not unique_ids or not auth_header:
        return {}
    url = f"{settings.IAM_API_URL.rstrip('/')}/auth/users/resolve"
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.post(
                url,
                json={"user_ids": unique_ids},
                headers={"Authorization": auth_header},
            )
        if resp.status_code != 200:
            return {}
        return {
            item["user_id"]: {
                "display_name": item.get("display_name") or "",
                "email": item.get("email") or "",
            }
            for item in resp.json().get("users", [])
        }
    except httpx.RequestError:
        return {}


def to_board_out(
    board: Board, role: str, profiles: dict[str, dict[str, str]] | None = None
) -> BoardOut:
    prof = (profiles or {}).get(board.owner_id, {})
    owner_label = prof.get("display_name") or _short_user_label(board.owner_id)
    return BoardOut(
        id=board.id,
        name=board.name,
        owner_id=board.owner_id,
        owner_username=owner_label,
        share_token=board.share_token,
        public_access=board.public_access,
        role=role,
        created_at=board.created_at,
        updated_at=board.updated_at,
    )


@router.get("", response_model=list[BoardOut])
async def list_boards(
    request: Request,
    current_user: IAMUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(Board)
        .outerjoin(BoardCollaborator, Board.id == BoardCollaborator.board_id)
        .where(or_(Board.owner_id == current_user.id, BoardCollaborator.user_id == current_user.id))
        .options(selectinload(Board.collaborators))
        .distinct()
        .order_by(Board.updated_at.desc())
    )
    result = await db.execute(stmt)
    boards = result.scalars().all()

    profiles = await _resolve_iam_users(
        [b.owner_id for b in boards], request.headers.get("Authorization")
    )
    items: list[BoardOut] = []
    for b in boards:
        role = await resolve_board_access(b, current_user)
        if role:
            items.append(to_board_out(b, role, profiles))
    return items


@router.post("", response_model=BoardOut, status_code=status.HTTP_201_CREATED)
async def create_board(
    payload: BoardCreate,
    request: Request,
    current_user: IAMUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    board = Board(name=payload.name, owner_id=current_user.id)
    db.add(board)
    await db.commit()
    await db.refresh(board)

    stmt = (
        select(Board)
        .where(Board.id == board.id)
        .options(selectinload(Board.collaborators))
    )
    result = await db.execute(stmt)
    board = result.scalar_one()
    profiles = await _resolve_iam_users([board.owner_id], request.headers.get("Authorization"))
    return to_board_out(board, BoardRole.OWNER.value, profiles)


@router.get("/{board_id}", response_model=BoardDetailOut)
async def get_board(
    board_id: str,
    request: Request,
    share_token: str | None = Query(default=None),
    current_user: IAMUser | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(Board)
        .where(Board.id == board_id)
        .options(selectinload(Board.collaborators))
    )
    result = await db.execute(stmt)
    board = result.scalar_one_or_none()
    if not board:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Board not found")

    role = await resolve_board_access(board, current_user, share_token=share_token)
    if not role:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    elem_stmt = (
        select(BoardElement)
        .where(BoardElement.board_id == board.id, BoardElement.is_deleted.is_(False))
        .order_by(BoardElement.z_index.asc(), BoardElement.updated_at.asc())
    )
    elem_res = await db.execute(elem_stmt)
    elements = [BoardElementSchema.model_validate(el) for el in elem_res.scalars().all()]

    user_ids = [board.owner_id, *[c.user_id for c in board.collaborators]]
    profiles = await _resolve_iam_users(user_ids, request.headers.get("Authorization"))
    collaborators = [
        CollaboratorOut(
            user_id=c.user_id,
            username=(profiles.get(c.user_id, {}).get("display_name") or _short_user_label(c.user_id)),
            email=profiles.get(c.user_id, {}).get("email", ""),
            role=c.role,
        )
        for c in board.collaborators
    ]

    return BoardDetailOut(
        **to_board_out(board, role, profiles).model_dump(),
        elements=elements,
        collaborators=collaborators,
    )


@router.patch("/{board_id}", response_model=BoardOut)
async def update_board(
    board_id: str,
    payload: BoardUpdate,
    request: Request,
    current_user: IAMUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(Board)
        .where(Board.id == board_id)
        .options(selectinload(Board.collaborators))
    )
    result = await db.execute(stmt)
    board = result.scalar_one_or_none()
    if not board:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Board not found")
    if board.owner_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only owner can update board")

    if payload.name is not None:
        board.name = payload.name
    if payload.public_access is not None:
        board.public_access = payload.public_access

    await db.commit()
    await db.refresh(board)
    profiles = await _resolve_iam_users([board.owner_id], request.headers.get("Authorization"))
    return to_board_out(board, BoardRole.OWNER.value, profiles)


@router.delete("/{board_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_board(
    board_id: str,
    current_user: IAMUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Board).where(Board.id == board_id))
    board = result.scalar_one_or_none()
    if not board:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Board not found")
    if board.owner_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only owner can delete board")

    await db.delete(board)
    await db.commit()


@router.post("/{board_id}/collaborators", response_model=CollaboratorOut)
async def add_collaborator(
    board_id: str,
    payload: CollaboratorAdd,
    request: Request,
    current_user: IAMUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Board).where(Board.id == board_id))
    board = result.scalar_one_or_none()
    if not board:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Board not found")
    if board.owner_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only owner can manage collaborators")

    target_user_id = payload.user_id.strip()
    if target_user_id == current_user.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Owner is already on the board")

    profiles = await _resolve_iam_users([target_user_id], request.headers.get("Authorization"))
    if target_user_id not in profiles:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found in organization",
        )

    existing_res = await db.execute(
        select(BoardCollaborator).where(
            BoardCollaborator.board_id == board_id, BoardCollaborator.user_id == target_user_id
        )
    )
    collab = existing_res.scalar_one_or_none()
    if collab:
        collab.role = payload.role
    else:
        collab = BoardCollaborator(board_id=board_id, user_id=target_user_id, role=payload.role)
        db.add(collab)

    await db.commit()
    prof = profiles[target_user_id]
    return CollaboratorOut(
        user_id=target_user_id,
        username=prof.get("display_name") or _short_user_label(target_user_id),
        email=prof.get("email", ""),
        role=collab.role,
    )


@router.delete("/{board_id}/collaborators/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_collaborator(
    board_id: str,
    user_id: str,
    current_user: IAMUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Board).where(Board.id == board_id))
    board = result.scalar_one_or_none()
    if not board:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Board not found")
    if board.owner_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only owner can manage collaborators")

    collab_res = await db.execute(
        select(BoardCollaborator).where(
            BoardCollaborator.board_id == board_id, BoardCollaborator.user_id == user_id
        )
    )
    collab = collab_res.scalar_one_or_none()
    if collab:
        await db.delete(collab)
        await db.commit()


@router.post("/{board_id}/transfer-ownership", response_model=BoardDetailOut)
async def transfer_ownership(
    board_id: str,
    payload: OwnershipTransfer,
    request: Request,
    current_user: IAMUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(Board)
        .where(Board.id == board_id)
        .options(selectinload(Board.collaborators))
    )
    result = await db.execute(stmt)
    board = result.scalar_one_or_none()
    if not board:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Board not found")
    if board.owner_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only owner can transfer ownership")
    new_owner_id = payload.new_owner_id.strip()
    if new_owner_id == current_user.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You are already the owner")

    owner_profiles = await _resolve_iam_users([new_owner_id], request.headers.get("Authorization"))
    if new_owner_id not in owner_profiles:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Target user not found in organization",
        )

    await db.execute(
        delete(BoardCollaborator).where(
            BoardCollaborator.board_id == board_id,
            BoardCollaborator.user_id == new_owner_id,
        )
    )
    db.add(BoardCollaborator(board_id=board_id, user_id=current_user.id, role=BoardRole.EDITOR.value))
    board.owner_id = new_owner_id
    await db.commit()
    db.expire_all()

    refreshed = await db.execute(
        select(Board)
        .where(Board.id == board_id)
        .options(selectinload(Board.collaborators))
    )
    updated_board = refreshed.scalar_one()

    elem_res = await db.execute(
        select(BoardElement)
        .where(BoardElement.board_id == board_id, BoardElement.is_deleted.is_(False))
        .order_by(BoardElement.z_index.asc(), BoardElement.updated_at.asc())
    )
    elements = [BoardElementSchema.model_validate(el) for el in elem_res.scalars().all()]
    user_ids = [updated_board.owner_id, *[c.user_id for c in updated_board.collaborators]]
    profiles = await _resolve_iam_users(user_ids, request.headers.get("Authorization"))
    collaborators = [
        CollaboratorOut(
            user_id=c.user_id,
            username=(profiles.get(c.user_id, {}).get("display_name") or _short_user_label(c.user_id)),
            email=profiles.get(c.user_id, {}).get("email", ""),
            role=c.role,
        )
        for c in updated_board.collaborators
    ]
    return BoardDetailOut(
        **to_board_out(updated_board, BoardRole.EDITOR.value, profiles).model_dump(),
        elements=elements,
        collaborators=collaborators,
    )


@router.post("/{board_id}/import", response_model=list[BoardElementSchema])
async def import_elements(
    board_id: str,
    elements: list[BoardElementSchema],
    share_token: str | None = Query(default=None),
    current_user: IAMUser | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(Board)
        .where(Board.id == board_id)
        .options(selectinload(Board.collaborators))
    )
    result = await db.execute(stmt)
    board = result.scalar_one_or_none()
    if not board:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Board not found")

    role = await resolve_board_access(board, current_user, share_token=share_token)
    if role not in (BoardRole.OWNER.value, BoardRole.EDITOR.value):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Edit permission required")

    if not elements:
        return []

    element_ids = [item.id for item in elements]
    existing_res = await db.execute(
        select(BoardElement).where(
            BoardElement.board_id == board_id,
            BoardElement.id.in_(element_ids),
        )
    )
    existing_by_id = {el.id: el for el in existing_res.scalars().all()}

    saved: list[BoardElement] = []
    for item in elements:
        el = existing_by_id.get(item.id)
        if el:
            el.type = item.type
            el.x = item.x
            el.y = item.y
            el.width = item.width
            el.height = item.height
            el.data = item.data
            el.z_index = item.z_index
            el.is_deleted = item.is_deleted
            el.updated_by = current_user.id if current_user else None
        else:
            el = BoardElement(
                id=item.id,
                board_id=board_id,
                type=item.type,
                x=item.x,
                y=item.y,
                width=item.width,
                height=item.height,
                data=item.data,
                z_index=item.z_index,
                is_deleted=item.is_deleted,
                updated_by=current_user.id if current_user else None,
            )
            db.add(el)
            existing_by_id[item.id] = el
        saved.append(el)

    await db.commit()
    return [BoardElementSchema.model_validate(el) for el in saved if not el.is_deleted]
