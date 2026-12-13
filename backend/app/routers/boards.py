from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import get_current_user, get_optional_user
from app.database import get_db
from app.models import Board, BoardCollaborator, BoardElement, BoardRole, PublicAccess, User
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
    user: User | None,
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


def to_board_out(board: Board, role: str) -> BoardOut:
    return BoardOut(
        id=board.id,
        name=board.name,
        owner_id=board.owner_id,
        owner_username=board.owner.username,
        share_token=board.share_token,
        public_access=board.public_access,
        role=role,
        created_at=board.created_at,
        updated_at=board.updated_at,
    )


@router.get("", response_model=list[BoardOut])
async def list_boards(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(Board)
        .outerjoin(BoardCollaborator, Board.id == BoardCollaborator.board_id)
        .where(or_(Board.owner_id == current_user.id, BoardCollaborator.user_id == current_user.id))
        .options(selectinload(Board.owner), selectinload(Board.collaborators))
        .distinct()
        .order_by(Board.updated_at.desc())
    )
    result = await db.execute(stmt)
    boards = result.scalars().all()

    items: list[BoardOut] = []
    for b in boards:
        role = await resolve_board_access(b, current_user)
        if role:
            items.append(to_board_out(b, role))
    return items


@router.post("", response_model=BoardOut, status_code=status.HTTP_201_CREATED)
async def create_board(
    payload: BoardCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    board = Board(name=payload.name, owner_id=current_user.id)
    db.add(board)
    await db.commit()
    await db.refresh(board)

    stmt = (
        select(Board)
        .where(Board.id == board.id)
        .options(selectinload(Board.owner), selectinload(Board.collaborators))
    )
    result = await db.execute(stmt)
    board = result.scalar_one()
    return to_board_out(board, BoardRole.OWNER.value)


@router.get("/{board_id}", response_model=BoardDetailOut)
async def get_board(
    board_id: str,
    share_token: str | None = Query(default=None),
    current_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(Board)
        .where(Board.id == board_id)
        .options(
            selectinload(Board.owner),
            selectinload(Board.collaborators).selectinload(BoardCollaborator.user),
        )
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

    collaborators = [
        CollaboratorOut(
            user_id=c.user_id,
            username=c.user.username,
            email=c.user.email,
            role=c.role,
        )
        for c in board.collaborators
    ]

    return BoardDetailOut(
        **to_board_out(board, role).model_dump(),
        elements=elements,
        collaborators=collaborators,
    )


@router.patch("/{board_id}", response_model=BoardOut)
async def update_board(
    board_id: str,
    payload: BoardUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(Board)
        .where(Board.id == board_id)
        .options(selectinload(Board.owner), selectinload(Board.collaborators))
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
    return to_board_out(board, BoardRole.OWNER.value)


@router.delete("/{board_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_board(
    board_id: str,
    current_user: User = Depends(get_current_user),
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
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Board).where(Board.id == board_id))
    board = result.scalar_one_or_none()
    if not board:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Board not found")
    if board.owner_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only owner can manage collaborators")

    user_res = await db.execute(
        select(User).where(
            or_(User.username == payload.username_or_email, User.email == payload.username_or_email)
        )
    )
    target_user = user_res.scalar_one_or_none()
    if not target_user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    if target_user.id == current_user.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Owner is already on the board")

    existing_res = await db.execute(
        select(BoardCollaborator).where(
            BoardCollaborator.board_id == board_id, BoardCollaborator.user_id == target_user.id
        )
    )
    collab = existing_res.scalar_one_or_none()
    if collab:
        collab.role = payload.role
    else:
        collab = BoardCollaborator(board_id=board_id, user_id=target_user.id, role=payload.role)
        db.add(collab)

    await db.commit()
    return CollaboratorOut(
        user_id=target_user.id,
        username=target_user.username,
        email=target_user.email,
        role=collab.role,
    )


@router.delete("/{board_id}/collaborators/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_collaborator(
    board_id: str,
    user_id: str,
    current_user: User = Depends(get_current_user),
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
    current_user: User = Depends(get_current_user),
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
    if payload.new_owner_id == current_user.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You are already the owner")

    target_res = await db.execute(select(User).where(User.id == payload.new_owner_id))
    new_owner = target_res.scalar_one_or_none()
    if not new_owner:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Target user not found")

    await db.execute(
        delete(BoardCollaborator).where(
            BoardCollaborator.board_id == board_id,
            BoardCollaborator.user_id == new_owner.id,
        )
    )
    db.add(BoardCollaborator(board_id=board_id, user_id=current_user.id, role=BoardRole.EDITOR.value))
    board.owner_id = new_owner.id
    await db.commit()
    db.expire_all()

    refreshed = await db.execute(
        select(Board)
        .where(Board.id == board_id)
        .options(
            selectinload(Board.owner),
            selectinload(Board.collaborators).selectinload(BoardCollaborator.user),
        )
    )
    updated_board = refreshed.scalar_one()

    elem_res = await db.execute(
        select(BoardElement)
        .where(BoardElement.board_id == board_id, BoardElement.is_deleted.is_(False))
        .order_by(BoardElement.z_index.asc(), BoardElement.updated_at.asc())
    )
    elements = [BoardElementSchema.model_validate(el) for el in elem_res.scalars().all()]
    collaborators = [
        CollaboratorOut(
            user_id=c.user_id,
            username=c.user.username,
            email=c.user.email,
            role=c.role,
        )
        for c in updated_board.collaborators
    ]
    return BoardDetailOut(
        **to_board_out(updated_board, BoardRole.EDITOR.value).model_dump(),
        elements=elements,
        collaborators=collaborators,
    )


@router.post("/{board_id}/import", response_model=list[BoardElementSchema])
async def import_elements(
    board_id: str,
    elements: list[BoardElementSchema],
    share_token: str | None = Query(default=None),
    current_user: User | None = Depends(get_optional_user),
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
