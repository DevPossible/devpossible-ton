"""TON-1. Public wire-format and Python consumer regressions."""

import asyncio
import json

import pytest

import devpossible_ton as ton


@pytest.mark.parametrize("source", ['{ id = "tie" }', '{"id":"tie"}', "{ id:string = 'tie' }"])
def test_ton_and_json_assignment(source):
    # @TestID: PRS-SYNTAX-101 F-012-01
    doc = ton.parse(source)
    assert doc.to_json() == {"id": "tie"}
    assert "id = " in ton.serialize(doc)
    assert ton.parse(ton.serialize(doc)).to_json() == doc.to_json()


@pytest.mark.parametrize("source", ['{id = "a", "id" = "b"}', r'{"\u0069d":"a", "id":"b"}'])
def test_strict_duplicate_is_scoped_and_localized(source):
    # @TestID: PRS-DUP-101 F-012-02, EDG-ERROR-008, EDG-EDGE-001
    assert ton.parse(source).to_json() == {"id": "b"}
    strict = ton.TonParseOptions(strict_mode=True)
    with pytest.raises(ton.TonParseError, match="Duplicate property.*id") as exc:
        ton.parse("{outer = [\n  " + source + "\n]}", strict)
    assert exc.value.line == 2
    assert exc.value.column == source.rfind('"id"') + 3
    assert ton.parse("[{id=1},{id=2}]", strict).to_json() == [{"id": 1}, {"id": 2}]


def test_comment_roundtrip_reflects_edits():
    # @TestID: SER-COMMENT-101 F-012-03, SER-COMPLEX-007, FMT-FORMAT-003
    source = '// rationale\r\n{ id = "old", /* note */ url = "https://x/#! /* string */" } // end'
    doc = ton.parse(source)
    doc.as_object()["id"] = "new"
    rendered = ton.serialize(doc)
    assert "old" not in rendered
    assert ton.parse(rendered).to_json() == {"id": "new", "url": "https://x/#! /* string */"}
    for text in (rendered, ton.TonFormatter.compact(rendered), ton.TonFormatter.pretty(rendered)):
        assert text.index("// rationale") < text.index("/* note */") < text.index("// end")
        assert text.count("/*") == 2
    stripped = ton.serialize(doc, ton.TonSerializeOptions(preserve_comments=False))
    assert "rationale" not in stripped
    assert "/* string */" in stripped


@pytest.mark.parametrize("space", [" ", "\n "])
def test_validate_embedded_schema_even_after_serialization(space):
    # @TestID: VAL-SCHEMA-101 F-012-04, PRS-COMPLEX-005, SER-COMPLEX-004
    schema = "#! {(ldl)" + space + "/id = string(required)" + space + "}"
    for body, valid in [("id = 1", False), ("", False), ('id = "tie"', True)]:
        doc = ton.parse("{(ldl) " + body + "}\n" + schema)
        assert doc.as_object().class_name == "ldl"
        for candidate in [doc, ton.parse(ton.serialize(doc))]:
            result = ton.validate(candidate)
            assert result.is_valid is valid
            if not valid:
                assert "id" in result.errors[0]
    doc = ton.parse("{ value = 42 }\n#! { /value = int(required) }")
    assert ton.validate(doc).is_valid
    assert "#! { /value = int(required) }" in ton.serialize(doc)


@pytest.mark.parametrize(
    "suffix",
    [
        "unexpected",
        "#!",
        "#! { /id = string(required)",
        "#! { /id = string(required) } junk",
        "#! { /id = string(required }",
        "#! { /id = nonsense }",
        "#! { /id = string(unknown) }",
        "#! { /id = string, /id = int }",
        "#! { /id = string(,required) }",
    ],
)
def test_invalid_schema_or_trailing_content_rejected(suffix):
    # @TestID: PRS-ERROR-101 F-012-06
    with pytest.raises(ton.TonParseError):
        ton.parse("{id = 'x'}\n" + suffix)


def test_special_keys_and_values_survive_both_styles():
    # @TestID: PRS-KEY-101 F-012-07, SER-COMPLEX-005, SER-VALID-001
    literal_keys = ["@id", "@x", "enum", "enumSet", "ENUMSET", "TRUE", "FALSE", "Null", "UnDefined"]
    data = {
        **dict.fromkeys(literal_keys, 42),
        "__proto__": {"id:name": 7},
        "001": [1, 2, {}, [], None],
        "a-b": "\b\f\n\r\t\"'\\",
        "Case": "💻",
        "unicode_spaces": "\u00A0\n\u00A0",
        "_private": True,
        "null": "null",
        "": "empty",
        'a"b': "quoted",
    }
    doc = ton.parse("// LDL\n" + json.dumps(data))
    assert doc.to_json() == data
    for options in [ton.TonSerializeOptions.pretty(), ton.TonSerializeOptions.compact()]:
        text = ton.serialize(doc, options)
        quote = '"' if options.quote_style == "double" else "'"
        for key in literal_keys:
            assert f"{quote}{key}{quote} = " in text
        assert ton.parse(text).to_json() == data


def test_legacy_typed_objects_preserve_fields_and_reject_metadata_collisions():
    # @TestID: PRS-DUP-101 F-012-02, PRS-KEY-101 F-012-07
    doc = ton.parse("User{_instanceId=123}")
    assert doc.to_json() == {"_className": "User", "_instanceId": 123}
    assert ton.parse(ton.serialize(doc)).to_json() == doc.to_json()
    for source in ["User{_className='evil'}", "User{(Other) x=1}", "User(1){_instanceId=2}"]:
        with pytest.raises(ton.TonParseError, match="Duplicate"):
            ton.parse(source)


def test_schema_constraints_cannot_weaken_previous_rules_or_mismatch_the_type():
    # @TestID: VAL-SCHEMA-101 F-012-04, VAL-BASIC-004, VAL-BASIC-007
    for rule in ["number(min(3),min(1))", "number(min(3),range(1,10))", "number(minLength(2))"]:
        doc = ton.parse("{a=2} #! {/a=" + rule + "}")
        assert not ton.validate(doc).is_valid


def test_formatter_equivalence_includes_comments_headers_schemas_and_types():
    # @TestID: SER-COMMENT-101 F-012-03, VAL-SCHEMA-101 F-012-04, FMT-VALID-001
    source = "// note\n#@ tonVersion = '1'\n{(ldl) id=1, alt=undefined} #! {(ldl) /id=int(required)}"
    formatter = ton.TonFormatter()
    assert formatter.validate(source, formatter.sorted(source))
    for change in [
        source.replace("// note", ""),
        source.replace("tonVersion = '1'", "tonVersion = '2'"),
        source.split("#!")[0],
        source.replace("int(required)", "string(required)"),
        source.replace("undefined", "null"),
    ]:
        assert not formatter.validate(source, change)


def test_numeric_names_do_not_lose_leading_zeroes():
    # @TestID: NUM-EDGE-001, NUM-BASIC-002, NUM-BASIC-005, NUM-BASIC-006, NUM-BASIC-007
    doc = ton.parse("{ 0=1, 00=2, 01=3, 1property=4, 3.14=5, 1e3=6, @metadata=7 }")
    assert doc.as_object()[0] == 1
    assert doc.to_json() == {
        "0": 1,
        "00": 2,
        "01": 3,
        "1property": 4,
        "3.14": 5,
        "1e3": 6,
        "@metadata": 7,
    }
    assert ton.parse(ton.serialize(doc)).to_json() == doc.to_json()


@pytest.mark.parametrize(
    "source",
    [
        "{a 1}",
        "{a==1}",
        "|unclosed",
        "|a||b|",
        "0x",
        "0b2",
        "1e+",
        '"tail\\',
        r'"\u12g4"',
        r'"\uD800"',
        "1e999",
        "{} /*",
        "[1 2]",
        "[1,,2]",
    ],
)
def test_malformed_values_always_raise_parse_error(source):
    # @TestID: EDG-ERROR-022, EDG-ERROR-023, EDG-ERROR-018, EDG-ERROR-017, EDG-ERROR-014
    # @TestID: EDG-ERROR-015, EDG-ERROR-013, EDG-ERROR-009, EDG-ERROR-012, EDG-ERROR-025
    with pytest.raises(ton.TonParseError) as exc:
        ton.parse(source)
    assert exc.value.line >= 1 and exc.value.column >= 1


def test_wire_values_preserve_precision_types_and_enums():
    # @TestID: PRS-BASIC-007, SER-BASIC-007, PRS-BASIC-009, PRS-BASIC-010, EDG-EDGE-002
    doc = ton.parse("{ flags = |read|write|, values = [-0xF,-0b11,9007199254740993] }")
    assert doc.to_json() == {"flags": ["read", "write"], "values": [-15, -3, 9007199254740993]}
    text = ton.serialize(doc)
    assert "|read|write|" in text
    assert ton.parse(text).to_json() == doc.to_json()


def test_async_api_needs_no_optional_dependencies(tmp_path):
    # @TestID: INT-PACKAGE-101 F-012-05, INT-BASIC-003, INT-BASIC-004, FMT-BASIC-001
    path = tmp_path / "a.ton"
    other = tmp_path / "b.ton"
    ton.serialize_to_file(ton.parse('{ a = "Ω" }'), path)

    async def execute():
        formatter = ton.TonFormatter()
        await formatter.format_file_to_file_async(path, other)
        await formatter.format_file_in_place_async(other)
        assert await formatter.format_file_async(path) == await formatter.format_string_async(
            path.read_text(encoding="utf-8")
        )
        return await ton.TonParser().parse_file_async(other)

    assert asyncio.run(execute()).to_json() == ton.parse_file(path).to_json() == {"a": "Ω"}


def test_validator_reports_type_and_constraint_failures():
    # @TestID: VAL-BASIC-002, VAL-BASIC-004, VAL-FORMAT-005, VAL-ERROR-001
    schema = {
        "type": "object",
        "properties": {
            "a": {"type": "integer"},
            "b": {"type": "number"},
            "c": {"type": "string", "pattern": r"^[A-Z]{3}-\d{3}$"},
        },
    }
    result = ton.validate(ton.parse('{a: 1.5, b: true, c: "abc-123"}'), schema)
    assert not result.is_valid
    assert [error.split(":")[0] for error in result.errors] == ["a", "b", "c"]
    assert ton.validate(
        ton.TonDocument.from_object({"a": 2, "b": 4, "c": "ABC-123"}), schema
    ).is_valid
    assert not ton.validate(ton.parse("1"), {"type": "typo"}).is_valid


def test_class_specific_and_nested_schema_rules():
    # @TestID: VAL-NESTED-001, VAL-COMPLEX-003, VAL-EDGE-001, VAL-BASIC-008
    source = """{(user) details={age=-1}, 2024=3, products=[{(product) price=0}]}
        #! {(user) /details/age = int(required, min(0)), /2024 = int(required)}
        #! {(product) /price = float(required, min(1))}"""
    result = ton.validate(ton.parse(source))
    assert not result.is_valid
    assert "details.age" in result.errors[0]
    assert "products[0].price" in result.errors[1]
    assert ton.validate(
        ton.parse(source.replace("age=-1", "age=0").replace("price=0", "price=1"))
    ).is_valid
