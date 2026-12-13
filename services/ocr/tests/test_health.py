from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_reports_service_metadata() -> None:
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "service": "ocr", "version": "0.1.0"}


def test_ready() -> None:
    response = client.get("/ready")

    assert response.status_code == 200
    assert response.json() == {"status": "ready"}


def test_unknown_route_returns_404() -> None:
    assert client.get("/extract").status_code == 404
