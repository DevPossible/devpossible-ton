use crate::{Constraint, Document, Object, ParseError, Schema, Value, parse};
use std::fmt::{self, Write};

/// Parse and pretty-print a document, retaining comments and embedded schemas.
pub fn format(source: &str) -> Result<String, ParseError> {
    Ok(parse(source)?.pretty())
}

impl Document {
    /// Canonical equals syntax with comments grouped in source order above the data.
    pub fn serialize(&self) -> String {
        self.render(false)
    }

    /// Indent nested data with two spaces.
    pub fn pretty(&self) -> String {
        self.render(true)
    }

    fn render(&self, pretty: bool) -> String {
        let mut out = String::new();
        for comment in &self.comments {
            writeln!(out, "{comment}").unwrap();
        }
        if !self.header.is_empty() {
            out.push_str("#@ ");
            for (i, (name, val)) in self.header.iter().enumerate() {
                if i != 0 {
                    out.push_str(", ");
                }
                if name != "tonVersion" {
                    out.push('@');
                }
                write!(out, "{} = {}", key(name), quote(val)).unwrap();
            }
            out.push('\n');
        }
        write_value(&mut out, &self.root, pretty, 0);
        for schema in &self.schemas {
            write!(out, "\n#! {schema}").unwrap();
        }
        out
    }
}

fn quote(s: &str) -> String {
    serde_json::to_string(s).expect("strings always serialize to JSON")
}

fn key(s: &str) -> String {
    if s.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_')
        && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
        && !["true", "false", "undefined", "null", "enum", "enumset"]
            .iter()
            .any(|reserved| s.eq_ignore_ascii_case(reserved))
    {
        s.to_owned()
    } else {
        quote(s)
    }
}

fn separator(out: &mut String, pretty: bool, depth: usize) {
    if pretty {
        out.push('\n');
        out.push_str(&"  ".repeat(depth));
    } else {
        out.push(' ');
    }
}

fn write_object(out: &mut String, object: &Object, pretty: bool, depth: usize) {
    out.push('{');
    if let Some(class) = &object.class_name {
        write!(out, "({class}").unwrap();
        if let Some(id) = object.instance_id {
            write!(out, ":{id}").unwrap();
        }
        out.push(')');
    }
    for (i, (name, val)) in object.fields.iter().enumerate() {
        if i != 0 {
            out.push(',');
        }
        separator(out, pretty, depth + 1);
        write!(out, "{} = ", key(name)).unwrap();
        write_value(out, val, pretty, depth + 1);
    }
    for (i, child) in object.children.iter().enumerate() {
        if i != 0 || !object.fields.is_empty() {
            out.push(',');
        }
        separator(out, pretty, depth + 1);
        write_object(out, child, pretty, depth + 1);
    }
    if !object.fields.is_empty() || !object.children.is_empty() {
        separator(out, pretty, depth);
    }
    out.push('}');
}

fn write_value(out: &mut String, v: &Value, pretty: bool, depth: usize) {
    match v {
        Value::Null => out.push_str("null"),
        Value::Undefined => out.push_str("undefined"),
        Value::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        Value::Number(n) => write!(out, "{n}").unwrap(),
        Value::Enum(items) => write!(out, "|{}|", items.join("|")).unwrap(),
        Value::Guid(guid) => out.push_str(guid),
        Value::Hinted(ch, value) => {
            out.push(*ch);
            write_value(out, value, pretty, depth);
        }
        Value::String(s) => out.push_str(&quote(s)),
        Value::Object(obj) => write_object(out, obj, pretty, depth),
        Value::Array(items) => {
            out.push('[');
            for (i, item) in items.iter().enumerate() {
                if i != 0 {
                    out.push(',');
                }
                if pretty || i != 0 {
                    separator(out, pretty, depth + 1);
                }
                write_value(out, item, pretty, depth + 1);
            }
            if pretty && !items.is_empty() {
                separator(out, pretty, depth);
            }
            out.push(']');
        }
    }
}

impl fmt::Display for Schema {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("{")?;
        if let Some(class) = &self.class_name {
            write!(f, "({class})")?;
        }
        for (i, rule) in self.rules.iter().enumerate() {
            if i != 0 {
                f.write_str(",")?;
            }
            write!(f, " /{} = {}", rule.path.join("/"), rule.kind)?;
            if !rule.constraints.is_empty() {
                f.write_str("(")?;
                for (i, constraint) in rule.constraints.iter().enumerate() {
                    if i != 0 {
                        f.write_str(", ")?;
                    }
                    write!(f, "{constraint}")?;
                }
                f.write_str(")")?;
            }
        }
        f.write_str(" }")
    }
}

impl fmt::Display for Constraint {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        use Constraint::*;
        match self {
            Required => f.write_str("required"),
            Unique => f.write_str("unique"),
            Min(n) => write!(f, "min({n})"),
            Max(n) => write!(f, "max({n})"),
            Range(lo, hi) => write!(f, "range({lo}, {hi})"),
            MinLength(n) => write!(f, "minLength({n})"),
            MaxLength(n) => write!(f, "maxLength({n})"),
            MinCount(n) => write!(f, "minCount({n})"),
            MaxCount(n) => write!(f, "maxCount({n})"),
        }
    }
}
