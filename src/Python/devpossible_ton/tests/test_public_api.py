"""TON-1. Public consumer and model contracts."""

import json

import pytest

import devpossible_ton as ton


def test_json_encoding_is_explicit_and_local():
    # @TestID: INT-CONVERT-002, INT-PACKAGE-101 F-012-05
    assert json.dumps.__module__ == "json"
    doc = ton.parse('{ _uid = "x", nested = [1, {b=true}] }')
    assert json.loads(json.dumps(doc, cls=ton.TonJSONEncoder)) == doc.to_json()
    assert json.loads(json.dumps(doc.root, cls=ton.TonJSONEncoder)) == doc.to_json()
    assert ton.serialize(ton.TonDocument.from_object(None)) == "null"


def test_lexer_tracks_real_columns_across_comments_and_escapes():
    # @TestID: LEX-BASIC-019, LEX-BASIC-020, LEX-BASIC-014, EDG-EDGE-021
    source = "\ufeff{\r\n  @metadata = {550e8400-e29b-41d4-a716-446655440000}, /* x\n */ a=0}"
    lexer = ton.TonLexer(source)
    tokens = lexer.tokenize()
    assert lexer.tokenize() == tokens
    assert [token.type for token in tokens[1:5]] == [
        ton.TokenType.AT,
        ton.TokenType.IDENTIFIER,
        ton.TokenType.EQUALS,
        ton.TokenType.GUID,
    ]
    assert (tokens[1].line, tokens[1].column) == (2, 3)
    assert (tokens[6].line, tokens[6].column) == (3, 5)


def test_compact_class_child_and_header():
    # @TestID: PRS-COMPLEX-004, PRS-COMPLEX-003, PRS-BASIC-017, SER-COMPLEX-006
    source = "#@ tonVersion = '1.0', @schema = 'test.ton'\n{(db:2) {(connection) host = 'x'}}"
    doc = ton.parse(source)
    assert doc.header == {"tonVersion": "1.0", "schema": "test.ton"}
    assert doc.is_object()
    assert doc.as_object().instance_count == 2
    assert doc.as_object().children[0]["host"] == "x"
    assert ton.serialize(doc, ton.TonSerializeOptions.Compact()) == source
    assert ton.parse(str(doc)).to_json() == doc.to_json()


def test_array_iteration_terminates_and_subscripts_match_python():
    # @TestID: ARR-ACCESS-001, ARR-MODIFY-001, ARR-ROOT-001
    doc = ton.parse("[1,2,3,]")
    assert doc.is_array()
    arr = doc.as_array()
    arr[0] = 4
    assert arr.length() == 3
    assert arr[-1] == 3
    assert list(arr) == [4, 2, 3]
    assert arr.to_array()[0] == 4
    assert arr.get(3) is None
    with pytest.raises(IndexError):
        _ = arr[3]
    assert arr == ton.parse("[4,2,3]").as_array()


def test_public_model_edits_and_metadata():
    # @TestID: INT-MAPPING-002, NUM-BASIC-007
    obj = ton.TonObject("Item", instance_count=2)
    obj.class_name = None
    obj.instance_count = None
    obj.set(1, 0)
    assert obj.has("1") and obj[1] == 0
    assert obj.keys() == ["1"] and obj.values() == [0]
    assert obj.entries() == [("1", 0)] and obj.size() == 1
    assert obj.delete(1) and not obj.delete(1)
    doc = ton.parse("null")
    assert doc.is_value() and doc.as_value().get_type() == "null"
    doc.as_value().set_value(3)
    assert doc.as_value().get_type() == "int"
    assert str(doc.as_value()) == "3"
    assert ton.parse("{a=1}").root == ton.parse("{a=1}").root


def test_enumeration_set_values_and_indices():
    # @TestID: SER-BASIC-006, SER-BASIC-007, VAL-BASIC-006
    enum = ton.TonEnum(["read", "write"])
    assert enum.contains("read") and enum.is_set()
    assert enum.to_json() == enum.get_values() == ["read", "write"]
    values = ton.TonEnumSet.parse("|read|7|")
    values.add("write")
    values.add("read")
    assert values.contains_index(7) and not values.contains_index(1)
    assert values.contains("write") and values.count() == 3
    assert values.get_names() == ["read", "write"] and values.get_indices() == [7]
    assert ton.TonEnumSet.parse("||").is_empty()
    assert ton.serialize(ton.TonDocument(values)) == "|read|7|write|"
    assert ton.parse(str(values)).to_json() == values.to_json()


def test_schema_collection_and_explicit_definition():
    # @TestID: VAL-COMPLEX-003, VAL-BASIC-003, VAL-BASIC-005
    enum = ton.TonEnumDefinition.from_config({"name": "State", "values": ["OK", "Error"]})
    assert enum.get_value_at(0) == "OK" and enum.get_value_at(2) is None
    assert enum.get_index_of("ok") == 0 and enum.get_index_of("missing") == -1
    assert (
        enum.is_valid_value("error") and enum.is_valid_value("1") and not enum.is_valid_value("2")
    )
    collection = ton.TonSchemaCollection()
    collection.add_enum(enum)
    assert collection.get_enum("STATE") is enum
    assert collection.get_all_enums() == collection.enums == [enum]
    schema = ton.TonSchemaDefinition("Item")
    prop = ton.TonPropertySchema("name", "string")
    prop.add_validation(ton.TonValidationRule(ton.ValidationRuleType.NOT_NULL))
    prop.add_validation(ton.TonValidationRule(ton.ValidationRuleType.MIN_LENGTH, 2))
    assert not prop.allows_null and prop.get_default_value() is None
    schema.add_property("name", prop)
    collection.add_schema(schema)
    assert collection.get_all_schemas()["item"].get_property("name") is prop
    assert not ton.validate(ton.parse("{(item) name='x'}"), collection).is_valid
    assert ton.validate(ton.parse("{name='okay'}"), schema).is_valid
    assert collection.remove_schema("ITEM") and not collection.remove_schema("item")


@pytest.mark.parametrize(
    "fmt,valid",
    [
        ("email", "user@example.com"),
        ("url", "https://example.com"),
        ("date", "2024-01-15T10:30:00Z"),
        ("guid", "550e8400-e29b-41d4-a716-446655440000"),
    ],
)
def test_inline_formats(fmt, valid):
    # @TestID: VAL-FORMAT-001, VAL-FORMAT-002, VAL-FORMAT-003, VAL-FORMAT-004
    rule = f"#! {{ /value = string(format({fmt})) }}"
    assert ton.validate(ton.parse("{value='" + valid + "'}\n" + rule)).is_valid
    assert not ton.validate(ton.parse("{value='invalid'}\n" + rule)).is_valid


def test_wildcard_array_and_required_rules():
    # @TestID: VAL-COMPLEX-005, VAL-BASIC-008, VAL-BASIC-009, EDG-EDGE-030
    schema = (
        "#! { /servers/*/port = int(range(1, 65535)), "
        "/tags = array:int(required, unique, minCount(1), maxCount(2)) }"
    )
    assert ton.validate(ton.parse("{servers={a={port=1}},tags=[1,2]}" + schema)).is_valid
    for tags in ["[true]", "[1,1]", "[1,2,3]", "[]", "undefined"]:
        result = ton.validate(ton.parse("{servers={a={port=0}},tags=" + tags + "}" + schema))
        assert "servers.a.port" in result.errors[0]
        assert "tags" in result.errors[1]


def test_formatter_sort_hints_and_equivalence():
    # @TestID: FMT-FORMAT-004, FMT-FORMAT-009, FMT-VALID-001, FMT-ERROR-001
    source = "{b=%1,a=$'name',flag=&true}"
    text = ton.TonFormatter.sorted(source)
    assert text.index("a =") < text.index("b =")
    assert "%1" in text and "$" in text and "&true" in text
    assert ton.TonFormatter.pretty(text) == text
    assert ton.TonFormatter().validate(source, text)
    assert not ton.TonFormatter().validate(source, "invalid")


def test_circular_and_nonfinite_errors():
    # @TestID: INT-ERROR-003, EDG-EDGE-014, EDG-EDGE-003
    cyclic = []
    cyclic.append(cyclic)
    with pytest.raises(ton.TonSerializationError, match="Circular"):
        ton.serialize(ton.TonDocument(cyclic))
    with pytest.raises(ton.TonSerializationError, match="finite"):
        ton.serialize(ton.TonDocument(float("nan")))


def test_file_errors_do_not_truncate_invalid_input(tmp_path):
    # @TestID: EDG-ERROR-029, FMT-ERROR-001
    missing = tmp_path / "missing.ton"
    for read in [ton.parse_file, ton.TonFormatter.format_file]:
        with pytest.raises(FileNotFoundError):
            read(missing)
        with pytest.raises(ValueError):
            read("")
    broken = tmp_path / "broken.ton"
    broken.write_text("{broken", encoding="utf-8")
    with pytest.raises(ton.TonParseError):
        ton.TonFormatter.format_file_in_place(broken)
    assert broken.read_text(encoding="utf-8") == "{broken"


@pytest.mark.parametrize("delimiter", ['"""', "'''"])
@pytest.mark.parametrize("newline", ["\n", "\r\n", "\r"])
def test_multiline_escape_and_roundtrip(delimiter, newline):
    # @TestID: MLS-BASIC-004, MLS-COMPLEX-003, MLS-EDGE-005, MLS-EDGE-006, MLS-VALID-001
    text = newline.join(["", "  one", r"  two\t\u0041", ""])
    doc = ton.parse(delimiter + text + delimiter)
    assert doc.to_json() == "one\ntwo\tA"
    assert '"""' in ton.serialize(doc)
    assert ton.parse(ton.serialize(doc)).to_json() == doc.to_json()


def test_empty_enum_set_roundtrip():
    # @TestID: SER-BASIC-007, EDG-ERROR-017
    doc = ton.parse("{items=||}")
    assert doc.to_json() == {"items": []}
    assert ton.serialize(doc, ton.TonSerializeOptions.compact()) == "{items = ||}"
    with pytest.raises(ton.TonParseError):
        ton.parse("{items=|one||}")
