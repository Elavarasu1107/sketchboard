import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app


@pytest.fixture(autouse=True)
def temp_db(tmp_path, monkeypatch):
    db_path = tmp_path / "test_whiteboard.db"
    test_url = f"sqlite+aiosqlite:///{db_path}"
    monkeypatch.setattr(settings, "DATABASE_URL", test_url)

    from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
    import app.database as db_mod
    import app.ws.manager as ws_mod

    engine = create_async_engine(test_url, echo=False)
    session_maker = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    monkeypatch.setattr(db_mod, "engine", engine)
    monkeypatch.setattr(db_mod, "AsyncSessionLocal", session_maker)
    monkeypatch.setattr(ws_mod, "AsyncSessionLocal", session_maker)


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

        # Verify persisted element via REST
        detail = client.get(f"/api/boards/{board_id}", headers=alice_headers).json()
        assert len(detail["elements"]) == 1
        assert detail["elements"][0]["id"] == "rect-1"
