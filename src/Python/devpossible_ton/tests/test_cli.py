"""TON-1. Installed console script contracts."""

import pytest
from devpossible_ton import cli, parse_file


def test_validate_file(tmp_path, capsys):
    # @TestID: INT-PACKAGE-101 F-012-05, INT-VALID-001
    path = tmp_path / "value.ton"
    path.write_text("{id=42} #! { /id=int(required) }", encoding="utf-8")
    assert cli.validate([str(path)]) == 0
    path.write_text("{id=42} #! { /id=string(required) }", encoding="utf-8")
    assert cli.validate([str(path)]) == 1
    assert "Expected string" in capsys.readouterr().err
    path.write_text("{id=42,id=17}", encoding="utf-8")
    assert cli.validate([str(path)]) == 1
    assert "Duplicate property" in capsys.readouterr().err


def test_format_stdout_file_and_errors(tmp_path, capsys):
    # @TestID: INT-PACKAGE-101 F-012-05, FMT-BASIC-001, EDG-ERROR-029
    source = tmp_path / "input.ton"
    target = tmp_path / "result.ton"
    source.write_text('// why\n{"id":42}', encoding="utf-8")
    assert cli.format([str(source)]) == 0
    out = capsys.readouterr().out
    assert "// why" in out and "id = 42" in out
    assert cli.format([str(source), "-o", str(target)]) == 0
    assert parse_file(target).to_json() == {"id": 42}
    source.write_text("{invalid", encoding="utf-8")
    assert cli.format([str(source), "-o", str(target)]) == 1
    assert parse_file(target).to_json() == {"id": 42}
    assert cli.validate([str(tmp_path / "missing.ton")]) == 1
    with pytest.raises(SystemExit, match="2"):
        cli.format([])
