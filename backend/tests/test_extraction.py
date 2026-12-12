import io
from types import SimpleNamespace

import docx
import pytest

from app.errors import DomainError
from app.services import extraction


def field(name, value):
    return extraction.ProposedField(name=name, value_json=value, clause="1", page=None, quote="q", confidence="low")


def client_returning(proposal, stop="end_turn"):
    response = SimpleNamespace(stop_reason=stop, parsed_output=proposal, model="m")
    return SimpleNamespace(beta=SimpleNamespace(messages=SimpleNamespace(parse=lambda **kw: response)))


def proposal(*fields):
    return extraction.Proposal(fields=list(fields), effective_date=None, missing=["timezone"], ambiguities=[])


def test_missing_values_are_reported_not_invented():
    out = extraction.extract(b"text", extraction.TEXT, client_returning(proposal(field("currency", '"inr"'))))
    assert out["proposed_terms"] == {"currency": "inr"}
    assert any("timezone" in p for p in out["problems"])


def test_docx_text_is_read():
    buffer = io.BytesIO()
    document = docx.Document()
    document.add_paragraph("Uptime 99.9%")
    document.save(buffer)
    [block] = extraction._content(buffer.getvalue(), extraction.DOCX)
    assert "Uptime 99.9%" in block["text"]


@pytest.mark.parametrize("stop", ["refusal", "max_tokens"])
def test_incomplete_model_output_fails(stop):
    with pytest.raises(DomainError):
        extraction.extract(b"text", extraction.TEXT, client_returning(proposal(), stop))
