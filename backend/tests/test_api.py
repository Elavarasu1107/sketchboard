import asyncio
import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

import app.database as db_mod
import app.ws.manager as ws_mod
from app.config import settings
from app.main import app


@pytest.fixture(autouse=True)
def temp_db(tmp_path, monkeypatch):
    db_path = tmp_path / "test_whiteboard.db"
    test_url = f"sqlite+aiosqlite:///{db_path}"
    monkeypatch.setattr(settings, "DATABASE_URL", test_url)
    monkeypatch.setattr(settings, "REDIS_ENABLED", False)

    engine = create_async_engine(test_url, echo=False)
    session_maker = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    monkeypatch.setattr(db_mod, "engine", engine)
    monkeypatch.setattr(db_mod, "AsyncSessionLocal", session_maker)
    monkeypatch.setattr(ws_mod, "AsyncSessionLocal", session_maker)
    yield
    asyncio.run(engine.dispose())


def register_user(client: TestClient, username: str, email: str, password: str = "secret123"):
    res = client.post(
        "/api/auth/register",
        json={"username": username, "email": email, "password": password},
    )
    assert res.status_code == 201
    return res.json()


def test_auth_flow():
    with TestClient(app) as client:
        data = register_user(client, "alice", "alice@example.com")
        token = data["access_token"]
        assert data["user"]["username"] == "alice"

        me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert me.status_code == 200
        assert me.json()["email"] == "alice@example.com"

        login_res = client.post(
            "/api/auth/login",
            json={"username": "alice", "password": "secret123"},
        )
        assert login_res.status_code == 200
        assert "access_token" in login_res.json()


def test_user_search_requires_three_chars():
    with TestClient(app) as client:
        alice = register_user(client, "alice", "alice@example.com")
        register_user(client, "bobby", "bobby@example.com")
        headers = {"Authorization": f"Bearer {alice['access_token']}"}

        # Fewer than 3 chars returns empty list
        short_res = client.get("/api/auth/users/search?q=bo", headers=headers)
        assert short_res.status_code == 200
        assert short_res.json() == []

        # 3+ chars returns matching users excluding self
        match_res = client.get("/api/auth/users/search?q=bob", headers=headers)
        assert match_res.status_code == 200
        users = match_res.json()
        assert len(users) == 1
        assert users[0]["username"] == "bobby"

        # Searching self returns empty
        self_res = client.get("/api/auth/users/search?q=ali", headers=headers)
        assert self_res.status_code == 200
        assert self_res.json() == []


def test_account_profile_password_and_delete():
    with TestClient(app) as client:
        alice = register_user(client, "alice", "alice@example.com")
        register_user(client, "bob", "bob@example.com")
        headers = {"Authorization": f"Bearer {alice['access_token']}"}

        # Update username & email
        upd = client.patch(
            "/api/auth/me",
            json={"username": "alice2", "email": "alice2@example.com"},
            headers=headers,
        )
        assert upd.status_code == 200
        assert upd.json()["username"] == "alice2"
        assert upd.json()["email"] == "alice2@example.com"

        # Username conflict returns 409
        conflict = client.patch("/api/auth/me", json={"username": "bob"}, headers=headers)
        assert conflict.status_code == 409

        # Wrong current password rejected
        bad_pw = client.post(
            "/api/auth/change-password",
            json={"current_password": "wrong", "new_password": "newsecret123"},
            headers=headers,
        )
        assert bad_pw.status_code == 401

        # Valid password change succeeds and allows login
        ok_pw = client.post(
            "/api/auth/change-password",
            json={"current_password": "secret123", "new_password": "newsecret123"},
            headers=headers,
        )
        assert ok_pw.status_code == 200
        login_new = client.post(
            "/api/auth/login",
            json={"username": "alice2", "password": "newsecret123"},
        )
        assert login_new.status_code == 200

        # Delete account requires correct password
        bad_del = client.request("DELETE", "/api/auth/me", json={"password": "wrong"}, headers=headers)
        assert bad_del.status_code == 401

        ok_del = client.request("DELETE", "/api/auth/me", json={"password": "newsecret123"}, headers=headers)
        assert ok_del.status_code == 204
        assert client.get("/api/auth/me", headers=headers).status_code == 401


def test_board_crud_and_collaborator_roles():
    with TestClient(app) as client:
        alice = register_user(client, "alice", "alice@example.com")
        bob = register_user(client, "bob", "bob@example.com")

        alice_headers = {"Authorization": f"Bearer {alice['access_token']}"}
        bob_headers = {"Authorization": f"Bearer {bob['access_token']}"}

        # Alice creates a board
        create_res = client.post("/api/boards", json={"name": "Sprint Plan"}, headers=alice_headers)
        assert create_res.status_code == 201
        board = create_res.json()
        board_id = board["id"]
        assert board["role"] == "owner"

        # Bob cannot access private board yet
        assert client.get(f"/api/boards/{board_id}", headers=bob_headers).status_code == 403

        # Alice adds Bob as viewer
        collab_res = client.post(
            f"/api/boards/{board_id}/collaborators",
            json={"username_or_email": "bob", "role": "viewer"},
            headers=alice_headers,
        )
        assert collab_res.status_code == 200
        assert collab_res.json()["role"] == "viewer"

        # Bob can now view board
        bob_view = client.get(f"/api/boards/{board_id}", headers=bob_headers)
        assert bob_view.status_code == 200
        assert bob_view.json()["role"] == "viewer"

        # Bob cannot import elements as viewer
        imp_res = client.post(
            f"/api/boards/{board_id}/import",
            json=[{"id": "el-1", "type": "rect", "x": 10, "y": 10, "width": 50, "height": 50}],
            headers=bob_headers,
        )
        assert imp_res.status_code == 403

        # Share link access
        patch_res = client.patch(
            f"/api/boards/{board_id}",
            json={"public_access": "viewer"},
            headers=alice_headers,
        )
        assert patch_res.status_code == 200
        share_token = patch_res.json()["share_token"]

        anon_view = client.get(f"/api/boards/{board_id}?share_token={share_token}")
        assert anon_view.status_code == 200
        assert anon_view.json()["role"] == "viewer"


def test_transfer_board_ownership():
    with TestClient(app) as client:
        alice = register_user(client, "alice", "alice@example.com")
        bob = register_user(client, "bob", "bob@example.com")
        alice_headers = {"Authorization": f"Bearer {alice['access_token']}"}
        bob_headers = {"Authorization": f"Bearer {bob['access_token']}"}

        board = client.post("/api/boards", json={"name": "Handover Board"}, headers=alice_headers).json()
        board_id = board["id"]

        client.post(
            f"/api/boards/{board_id}/collaborators",
            json={"username_or_email": "bob", "role": "viewer"},
            headers=alice_headers,
        )

        # Non-owner cannot transfer
        assert (
            client.post(
                f"/api/boards/{board_id}/transfer-ownership",
                json={"new_owner_id": bob["user"]["id"]},
                headers=bob_headers,
            ).status_code
            == 403
        )

        # Owner transfers to Bob
        res = client.post(
            f"/api/boards/{board_id}/transfer-ownership",
            json={"new_owner_id": bob["user"]["id"]},
            headers=alice_headers,
        )
        assert res.status_code == 200
        data = res.json()
        assert data["owner_id"] == bob["user"]["id"]
        assert data["owner_username"] == "bob"
        assert data["role"] == "editor"
        assert len(data["collaborators"]) == 1
        assert data["collaborators"][0]["username"] == "alice"
        assert data["collaborators"][0]["role"] == "editor"

        # Bob is now owner and Alice cannot delete
        assert client.get(f"/api/boards/{board_id}", headers=bob_headers).json()["role"] == "owner"
        assert client.delete(f"/api/boards/{board_id}", headers=alice_headers).status_code == 403


def test_websocket_sync_and_viewer_restriction():
    with TestClient(app) as client:
        alice = register_user(client, "alice", "alice@example.com")
        bob = register_user(client, "bob", "bob@example.com")
        alice_headers = {"Authorization": f"Bearer {alice['access_token']}"}

        board = client.post("/api/boards", json={"name": "Live Board"}, headers=alice_headers).json()
        board_id = board["id"]

        client.post(
            f"/api/boards/{board_id}/collaborators",
            json={"username_or_email": "bob", "role": "viewer"},
            headers=alice_headers,
        )

        with client.websocket_connect(
            f"/ws/boards/{board_id}?token={alice['access_token']}&client_id=c1"
        ) as ws_alice:
            presence1 = ws_alice.receive_json()
            assert presence1["type"] == "presence"

            with client.websocket_connect(
                f"/ws/boards/{board_id}?token={bob['access_token']}&client_id=c2"
            ) as ws_bob:
                # Both receive presence update
                p_alice = ws_alice.receive_json()
                p_bob = ws_bob.receive_json()
                assert len(p_alice["users"]) == 2
                assert len(p_bob["users"]) == 2

                # Alice draws a rectangle -> Bob receives it
                ws_alice.send_json({
                    "type": "element_upsert",
                    "element": {
                        "id": "rect-1",
                        "type": "rect",
                        "x": 20,
                        "y": 30,
                        "width": 100,
                        "height": 80,
                        "data": {"stroke": "#000000", "strokeWidth": 2},
                        "z_index": 1,
                    },
                })
                msg = ws_bob.receive_json()
                assert msg["type"] == "element_upsert"
                assert msg["element"]["id"] == "rect-1"

                # Bob (viewer) tries to draw -> receives error
                ws_bob.send_json({
                    "type": "element_upsert",
                    "element": {"id": "rect-2", "type": "rect", "x": 0, "y": 0},
                })
                err = ws_bob.receive_json()
                assert err["type"] == "error"

        # Allow debounced WS write / disconnect flush to commit
        time.sleep(0.35)

        # Verify persisted element via REST
        detail = client.get(f"/api/boards/{board_id}", headers=alice_headers).json()
        assert len(detail["elements"]) == 1
        assert detail["elements"][0]["id"] == "rect-1"


def test_import_same_element_id_across_boards_and_ws_validation():
    with TestClient(app) as client:
        alice = register_user(client, "alice", "alice@example.com")
        alice_headers = {"Authorization": f"Bearer {alice['access_token']}"}

        b1 = client.post("/api/boards", json={"name": "Board 1"}, headers=alice_headers).json()["id"]
        b2 = client.post("/api/boards", json={"name": "Board 2"}, headers=alice_headers).json()["id"]

        shared_el = [{"id": "shared-el-1", "type": "rect", "x": 5, "y": 5, "width": 20, "height": 20}]
        assert client.post(f"/api/boards/{b1}/import", json=shared_el, headers=alice_headers).status_code == 200
        assert client.post(f"/api/boards/{b2}/import", json=shared_el, headers=alice_headers).status_code == 200

        with client.websocket_connect(
            f"/ws/boards/{b1}?token={alice['access_token']}&client_id=c1"
        ) as ws:
            _ = ws.receive_json()  # presence
            # Invalid payload returns error without dropping connection
            ws.send_json({"type": "element_upsert", "element": {"id": "bad-el"}})
            err = ws.receive_json()
            assert err["type"] == "error"
            assert err["detail"] == "Invalid element payload"

            # Board clear still works on same connection
            ws.send_json({"type": "board_clear"})
            time.sleep(0.1)

        detail = client.get(f"/api/boards/{b1}", headers=alice_headers).json()
        assert detail["elements"] == []
