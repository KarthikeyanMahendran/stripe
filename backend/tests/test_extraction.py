import io
import docx
import pytest

from app.errors import DomainError
from app.services import extraction


def field(name, value):
    return extraction.ProposedField(name=name, value_json=value, clause="1", page=None, quote="q", confidence="low")


def client_returning(proposal, stop="stop"):
    return lambda payload: {"model": "m", "choices": [{"finish_reason": stop, "message": {"content": proposal.model_dump_json()}}]}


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


@pytest.mark.parametrize("stop", ["length", "content_filter"])
def test_incomplete_model_output_fails(stop):
    with pytest.raises(DomainError):
        extraction.extract(b"text", extraction.TEXT, client_returning(proposal(), stop))


def test_request_shape_and_pdf_input():
    seen = {}
    def call(payload):
        seen.update(payload)
        return {"model": "m", "choices": [{"finish_reason": "stop", "message": {"content": proposal().model_dump_json()}}]}
    extraction.extract(b"%PDF-1.4", extraction.PDF, call)
    assert seen["response_format"]["json_schema"]["strict"] is True
    assert "$ref" not in str(seen["response_format"]) and seen["messages"][1]["content"][0]["type"] == "file"
