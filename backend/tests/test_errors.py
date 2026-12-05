"""Контракт помилок API: кожна помилка має машинний код (app.errors.ErrorCode)."""

import inspect
from pathlib import Path
from typing import Any

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

import app
from app import errors
from app.errors import ErrorCode

# Не фабрики помилок
_HELPERS = {"api_error", "field_error", "invalid_value", "jsonable_encoder"}
# Свідомо без коду з ErrorCode: 404 як для неіснуючого шляху, стандартний код pydantic і
# помилки pydantic, які project_incomplete лише переносить
_EXCEPTIONS = {"dev_login_disabled", "notification_organization_not_allowed", "project_incomplete"}


def _sample_argument(parameter: inspect.Parameter) -> Any:
    annotation = str(parameter.annotation)
    if "None" in annotation:
        return None
    if annotation.startswith("list"):
        return [1]
    return "name" if parameter.annotation is str else 1


def _error_factories() -> list[tuple[str, Any]]:
    return [
        (name, factory)
        for name, factory in inspect.getmembers(errors, inspect.isfunction)
        if factory.__module__ == errors.__name__ and name not in _HELPERS | _EXCEPTIONS
    ]


@pytest.mark.parametrize(("name", "factory"), _error_factories())
def test_every_error_has_code(name: str, factory: Any) -> None:
    arguments = [_sample_argument(p) for p in inspect.signature(factory).parameters.values()]
    exception = factory(*arguments)

    assert isinstance(exception, HTTPException)
    assert isinstance(exception.detail, list), f"{name}: detail має бути списком помилок"
    for error in exception.detail:
        assert error["type"] in set(ErrorCode), f"{name}: код {error['type']!r} не з ErrorCode"
        assert isinstance(error["loc"], list)
        assert isinstance(error["msg"], str) and error["msg"]


def test_every_code_is_used() -> None:
    # Код без жодного використання — застарілий: фронтенд перекладав би те, чого не буває
    sources = "\n".join(path.read_text() for path in Path(app.__file__).parent.rglob("*.py"))
    unused = [code.name for code in ErrorCode if f"ErrorCode.{code.name}" not in sources]
    assert unused == []


def test_not_found_response_format(client: TestClient) -> None:
    response = client.get("/api/projects/999999")

    assert response.status_code == 404
    assert response.json() == {
        "detail": [{"type": "project_not_found", "loc": [], "msg": "Project not found"}]
    }
