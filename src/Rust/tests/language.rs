use devpossible_ton::{Constraint, Value, format, parse, parse_strict};
use serde_json::json;

fn valid(source: &str) {
    let doc = parse(source).unwrap();
    assert_eq!(parse(&doc.serialize()).unwrap(), doc);
    assert_eq!(parse(&doc.pretty()).unwrap(), doc);
    assert_eq!(doc.validate(), Vec::<String>::new(), "{source}");
}

// @TestID: PRS-COMPLEX-002 F-008-19, PRS-COMPLEX-003 F-008-20, PRS-COMPLEX-004 F-008-21
#[test]
fn header_children_hints_and_typed_fields() {
    let source = "\u{feff}#@ tonVersion = '1.0', @schema = 'test.ton'
    {(db:2)
        {(connection) host=$'x', port=%443}
        {(connection) host='y', port=80}
    }
    #! {(connection) /* permitted */ /host=string(required), /port=int(range(1,65535))}
    #! {(db) /optional=bool}";
    valid(source);
    let doc = parse(source).unwrap();
    assert_eq!(doc.header["tonVersion"], "1.0");
    assert_eq!(doc.header["schema"], "test.ton");
    assert_eq!(doc.comments, ["/* permitted */"]);
    assert_eq!(
        doc.to_json(),
        json!({"_className":"db","_instanceId":2,
        "_children":[{"_className":"connection","host":"x","port":443},{"_className":"connection","host":"y","port":80}]})
    );
    assert!(doc.pretty().contains("port = %443"));
    let errors = parse(&source.replace("443", "65536")).unwrap().validate();
    assert!(errors[0].contains("/_children/0/port"));
}

// @TestID: ARR-MIXED-001 F-001-05, ARR-NUMBER-001 F-001-11, PRS-BASIC-008 F-008-10
#[test]
fn mixed_array_and_scalar_types() {
    let source = r#"[0xFF,-0B11,1.5e-10,null,true,false,undefined,|active|,|a|b|,550e8400-e29b-41d4-a716-446655440000,{123='ok',},[],]"#;
    valid(source);
    assert_eq!(
        parse(source).unwrap().to_json(),
        json!([255,-3,1.5e-10,null,true,false,null,["active"],["a","b"],"550e8400-e29b-41d4-a716-446655440000",{"123":"ok"},[]])
    );
}

// @TestID: MLS-BASIC-002 F-006-02, MLS-COMPLEX-001 F-006-03, FMT-VALID-001 F-003-18
#[test]
fn strings_unicode_and_format_idempotence() {
    let source = r#"{ code = """
         First
           second
         third
    """, other='''Hi''', quote='isn\'t "it"', text="it's \ud83d\ude42" }"#;
    assert_eq!(
        parse(source).unwrap().to_json(),
        json!({"code":"First\n  second\nthird","other":"Hi","quote":"isn't \"it\"","text":"it's 🙂"})
    );
    let first = format(source).unwrap();
    assert_eq!(format(&first).unwrap(), first);
    valid(source);
}

// @TestID: VAL-BASIC-003 F-011-03, VAL-BASIC-004 F-011-04, VAL-NESTED-001 F-011-09
#[test]
fn type_checks_bounds_missing_and_nested_paths() {
    let schema = "#! { /user/name=string(required,minLength(2),maxLength(3)), /age=int(min(0),max(150)), /optional=any }";
    for (fields, expected) in [
        ("user={name='é🌹'},age=0", 0),
        ("user={name='abc'},age=150", 0),
        ("user={name='defg'},age=151", 2),
        ("user={name='a'},age=-1", 2),
        ("user=2,age=true", 2),
        ("", 1),
        ("user={},age=1.5", 2),
    ] {
        let doc = parse(&format!("{{{fields}}}{schema}")).unwrap();
        assert_eq!(doc.validate().len(), expected, "{fields}");
        assert_eq!(parse(&doc.serialize()).unwrap(), doc);
    }
    valid("{n=9007199254740993} #! {/n=int(min(9007199254740993))}");
    assert!(
        !parse("{n=9007199254740992} #! {/n=int(min(9007199254740993))}")
            .unwrap()
            .validate()
            .is_empty()
    );
}

// @TestID: VAL-BASIC-007 F-011-07, VAL-BASIC-008 F-011-08, VAL-BASIC-009 F-011-19
#[test]
fn array_constraints_and_programmatic_edits() {
    let source = "{items=[1,2]} #! {/items=array:int(minCount(1),maxCount(2),unique)}";
    valid(source);
    for bad in ["[]", "[1,2,3]", "[1,1]", "[1,'2']", "true"] {
        let doc = parse(&source.replace("[1,2]", bad)).unwrap();
        assert_eq!(doc.validate().len(), 1, "{bad}");
    }
    let mut doc = parse(source).unwrap();
    doc.schemas[0].rules[0]
        .constraints
        .push(Constraint::MinCount(3));
    assert_eq!(doc.validate(), ["/items violates minCount(3)"]);
    assert_eq!(parse(&doc.serialize()).unwrap(), doc);
}

// @TestID: VAL-COMPLEX-003 F-011-17, VAL-COMPLEX-005 F-011-21
#[test]
fn class_scopes_and_wildcards() {
    let source = "{servers=[{(ws) port=80,name='first'},{(db) port=443,secure=true}]}
        #! {/servers/*/port=int(required,range(1,65535)), /servers/0/name=string(required)}
        #! {(db) /secure=bool(required)}
        #! {(ws) /name=string(required)}";
    valid(source);
    let errors = parse(
        &source
            .replace("443", "0")
            .replace("secure=true", "other=true"),
    )
    .unwrap()
    .validate();
    assert_eq!(
        errors,
        [
            "/servers/1/port violates range(1, 65535)",
            "/servers/1/secure is required"
        ]
    );
}

// @TestID: VAL-FORMAT-004 F-011-14, VAL-BASIC-002 F-011-02
#[test]
fn scalar_schema_types() {
    valid("{id=550e8400-e29b-41d4-a716-446655440000, role=|reader|, access=|read|write|, e=null, obj={}, a=[], b=false, f=1.23}
    #! {/id=guid,/role=enum,/access=enumSet,/e=null,/obj=object,/a=array,/b=boolean,/f=float}");
    valid("{id='550e8400-e29b-41d4-a716-446655440000'} #! {/id=guid}");
    assert_eq!(
        parse("{id='bad'} #! {/id=guid}").unwrap().validate(),
        ["/id must be of type guid"]
    );
    assert!(
        !parse("42 #! {/name=string(required)}")
            .unwrap()
            .validate()
            .is_empty()
    );
    assert_eq!(parse("null").unwrap().root, Value::Null);
}

// @TestID: MLS-COMPLEX-003 F-006-07
#[test]
fn escaped_multiline_and_delimiters() {
    for delim in ["\"\"\"", "'''"] {
        let source = format!("{delim}\n  a\n  \\\\foo\\t\\u0041\\{delim}\n{delim}");
        assert_eq!(
            parse(&source).unwrap().to_json(),
            format!("a\n\\foo\tA{delim}")
        );
    }
}

// @TestID: FMT-FORMAT-004 F-003-04, LEX-BASIC-014 F-005-15, PRS-COMPLEX-002 F-008-19
#[test]
fn all_hints_empty_enum_and_braced_guid() {
    let guid = "550e8400-e29b-41d4-a716-446655440000";
    let source = format!("{{ enabled=&true, values=^[1], empty=||, id={{{guid}}} }}");
    valid(&source);
    let doc = parse(&source).unwrap();
    assert_eq!(
        doc.to_json(),
        json!({"enabled":true,"values":[1],"empty":[],"id":guid})
    );
    assert!(doc.serialize().contains("enabled = &true"));
    assert!(parse(&format!("{{{{{guid}}}}}")).is_err());
}

// @TestID: VAL-COMPLEX-005 F-011-21
#[test]
fn object_wildcard_checks_each_field() {
    let source = "{servers={primary={port=0},secondary={port=80}}}
                  #! { /servers/*/port=int(range(1,65535)) }";
    assert_eq!(
        parse(source).unwrap().validate(),
        ["/servers/primary/port violates range(1, 65535)"]
    );
    valid(&source.replace("port=0", "port=443"));
}

// @TestID: PRS-ERROR-001 F-008-28
#[test]
fn syntax_errors_have_locations() {
    for bad in [
        "",
        "//",
        "/*",
        "[",
        "{",
        "{(bad:x)}",
        "{x=}",
        "{broken syntax}",
        "[1,,2]",
        "[truefalse]",
        "[{}{}]",
        "|a",
        "'a",
        "'''open",
        "\"\\",
        "\"\\uD800\"",
        "\"\\q\"",
        "1e400",
        "true //ok\nfalse",
    ] {
        assert!(parse_strict(bad).is_err(), "{bad}");
    }
    let duplicate = parse_strict("{\r\n  é=1,\r\n  é=2\n}").unwrap_err();
    assert_eq!((duplicate.line, duplicate.column), (3, 4));
    assert!(duplicate.to_string().contains("line 3, column 4"));
}

// @TestID: EDG-EDGE-017 F-002-45
#[test]
fn bounded_nesting() {
    for (open, close) in [("[", "]"), ("{a=", "}"), ("$", "")] {
        let text = format!("{}0{}", open.repeat(256), close.repeat(256));
        assert!(parse(&text).unwrap_err().message.contains("limit"));
    }
    let text = format!("{{}} #! {{ {}=int }}", "/x".repeat(256));
    assert!(parse(&text).is_err());
}
