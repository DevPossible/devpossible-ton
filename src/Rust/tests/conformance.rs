//! Approved cross-runtime scenarios from conformance.feature (TON-4).
use devpossible_ton::{Document, Value, format, parse, parse_strict};
use serde_json::json;

fn roundtrip(doc: &Document) {
    for text in [doc.serialize(), doc.pretty()] {
        assert_eq!(parse_strict(&text).as_ref(), Ok(doc), "{text}");
        assert_eq!(format(&text).unwrap(), doc.pretty());
    }
}

// @TestID: PRS-SYNTAX-101 F-012-01
#[test]
fn ton_and_json_write_equals() {
    for s in [r#"{ id = "tie" }"#, r#"{"id":"tie"}"#] {
        let doc = parse(s).unwrap();
        assert_eq!(doc.to_json(), json!({"id":"tie"}));
        assert_eq!(doc.serialize(), r#"{ id = "tie" }"#);
        roundtrip(&doc);
    }
}

// @TestID: PRS-DUP-101 F-012-02, EDG-EDGE-001 F-002-11, EDG-ERROR-008 F-002-12
#[test]
fn strict_duplicates_are_scoped_and_decoded() {
    let source = r#"{items=[{id='a', "\u0069d":"b"}]}"#;
    assert_eq!(parse(source).unwrap().to_json()["items"][0]["id"], "b");
    for source in [source, "{x=1,x=2}", "#@ key='a', @key='b'\n{}"] {
        assert!(
            parse_strict(source)
                .unwrap_err()
                .message
                .contains("duplicate")
        );
    }
    roundtrip(&parse_strict("{items=[{id=1}, {id=2}]}").unwrap());
}

// @TestID: SER-COMMENT-101 F-012-03
#[test]
fn edits_keep_comments_without_scanning_quoted_content() {
    let mut doc = parse_strict(
        "// rationale\r\n{ id = \"old\", /* note */ url = \"https://x/#! /* string */\" } // end",
    )
    .unwrap();
    let Value::Object(obj) = &mut doc.root else {
        panic!()
    };
    obj.fields.insert("id".into(), Value::String("new".into()));
    assert_eq!(doc.comments, ["// rationale", "/* note */", "// end"]);
    let text = doc.serialize();
    assert!(text.starts_with("// rationale\n/* note */\n// end\n"));
    assert_eq!(
        parse(&text).unwrap().to_json(),
        json!({"id":"new","url":"https://x/#! /* string */"})
    );
    roundtrip(&doc);
}

// @TestID: VAL-SCHEMA-101 F-012-04
#[test]
fn embedded_schema_single_and_multiline() {
    for gap in [" ", "\n "] {
        for (field, valid) in [
            ("id = 1", false),
            ("", false),
            ("id = 'tie'", true),
            ("id=undefined", false),
            ("id=null", false),
        ] {
            let text = format!("{{(ldl) {field}}}\n#! {{(ldl){gap}/id = string(required){gap}}}");
            let doc = parse(&text).unwrap();
            assert_eq!(doc.to_json()["_className"], "ldl");
            assert_eq!(doc.validate().is_empty(), valid, "{text}");
            assert!(doc.serialize().contains("#!"));
            roundtrip(&doc);
        }
    }
    let missing = parse("{(ldl)} #! {(ldl) /constructor = string(required) }").unwrap();
    assert_eq!(missing.validate(), ["/constructor is required"]);
}

// @TestID: INT-PACKAGE-101 F-012-05
#[test]
fn external_consumer_can_edit_validate_and_format() {
    let mut doc = parse_strict("{(item) id=1} #! {(item) /id=string(required)}").unwrap();
    assert!(!doc.validate().is_empty());
    let Value::Object(obj) = &mut doc.root else {
        panic!()
    };
    obj.fields.insert("id".into(), Value::String("tie".into()));
    assert!(
        parse(&format(&doc.serialize()).unwrap())
            .unwrap()
            .validate()
            .is_empty()
    );
}

// @TestID: PRS-ERROR-101 F-012-06
#[test]
fn invalid_schema_or_unconsumed_input_fails_closed() {
    for source in [
        "{} unexpected",
        "{} {}",
        "{} #!",
        "{} #! {(ldl) id = string(required)}",
        "{} #! {(ldl) /id = string(1)}",
        "{} #! enum(State) [1]",
        "{} #! {/p=bogus}",
        "{} #! {/p=int(required}",
        "{} #! {/p=string(maxLength(-1))}",
        "{} #! {/p=string(min(2))}",
        "{} #! {/p=int(min(bad))}",
        "{} #! {/p=int(range(5,1))}",
        "{} #! {/p=int(unique)}",
        "{} #! {/p=array:unknown}",
        "{} #! {/p=int(required), /x=bool} extra",
        "{} #! {/p=int} #!",
    ] {
        assert!(parse(source).is_err(), "{source}");
        assert!(format(source).is_err(), "{source}");
    }
}

// @TestID: PRS-KEY-101 F-012-07
#[test]
fn quoted_keys_are_literal() {
    let expected = json!({
        "__proto__":{"id:name":7}, "001":[1,2,{},[],null], "label":"café ☕", "fraction":3.125,
        "quote":"a\"b","path":"a\n\\foo","big":1e20,"true":true,"null":false,"undefined":null,"é":"🙃",
        "":"empty","some key":"yes","@metadata":"test","@id":1,"@x":2,
        "enum":3,"enumSet":4,"ENUMSET":5,"TRUE":6,"FALSE":7,"Null":8,"UnDefined":9
    });
    let doc = parse_strict(&expected.to_string()).unwrap();
    assert_eq!(doc.to_json(), expected);
    let text = doc.serialize();
    for key in [
        "id:name",
        "001",
        "true",
        "null",
        "undefined",
        "é",
        "@id",
        "@x",
        "enum",
        "enumSet",
        "ENUMSET",
        "TRUE",
        "FALSE",
        "Null",
        "UnDefined",
    ] {
        assert!(text.contains(&format!("\"{key}\" = ")), "{text}");
    }
    assert!(text.contains("1e"), "{text}");
    roundtrip(&doc);
}
