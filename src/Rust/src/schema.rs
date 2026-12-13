use crate::parser::{MAX_DEPTH, Parser, Result, is_guid, name_char, number};
use crate::{Document, Number, Object, Value};
use std::cmp::Ordering;

/// Class-specific rules apply to every matching object. Untyped schemas target the root.
#[derive(Clone, Debug, PartialEq)]
pub struct Schema {
    pub class_name: Option<String>,
    pub rules: Vec<Rule>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Rule {
    pub path: Vec<String>,
    pub kind: String,
    pub constraints: Vec<Constraint>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Constraint {
    Required,
    Unique,
    Min(Number),
    Max(Number),
    Range(Number, Number),
    MinLength(usize),
    MaxLength(usize),
    MinCount(usize),
    MaxCount(usize),
}

impl Parser<'_> {
    pub(crate) fn schema(&mut self) -> Result<Schema> {
        self.require("{")?;
        self.skip()?;
        let class_name = if self.take("(") {
            self.skip()?;
            let class = self.name()?;
            self.skip()?;
            self.require(")")?;
            self.skip()?;
            Some(class)
        } else {
            None
        };
        let mut rules = Vec::new();
        while !self.take("}") {
            self.require("/")?;
            let mut path = Vec::new();
            loop {
                if path.len() == MAX_DEPTH {
                    return Err(self.error("schema path too deep"));
                }
                path.push(if self.take("*") {
                    "*".into()
                } else {
                    self.name()?
                });
                if !self.take("/") {
                    break;
                }
            }
            self.skip()?;
            self.require("=")?;
            self.skip()?;
            let kind = self.scan(|c| name_char(c) || c == ':').to_owned();
            if !known_kind(kind.strip_prefix("array:").unwrap_or(&kind)) {
                return Err(self.error("unknown schema type"));
            }
            self.skip()?;
            let mut constraints = Vec::new();
            if self.take("(") {
                loop {
                    self.skip()?;
                    constraints.push(self.constraint(&kind)?);
                    self.skip()?;
                    if self.take(")") {
                        break;
                    }
                    self.require(",")?;
                }
                self.skip()?;
            }
            rules.push(Rule {
                path,
                kind,
                constraints,
            });
            if self.take(",") {
                self.skip()?;
            }
        }
        Ok(Schema { class_name, rules })
    }

    fn bound(&mut self) -> Result<Number> {
        self.skip()?;
        let token = self.scan(|c| name_char(c) || c == '+');
        let n = number(token).ok_or_else(|| self.error("expected numeric bound"))?;
        self.skip()?;
        Ok(n)
    }

    fn constraint(&mut self, kind: &str) -> Result<Constraint> {
        use Constraint::*;
        let name = self.name()?;
        let array = kind == "array" || kind.starts_with("array:");
        match name.as_str() {
            "required" => return Ok(Required),
            "unique" if array => return Ok(Unique),
            "min" | "max" | "range"
                if matches!(kind, "int" | "integer" | "float" | "double" | "number") => {}
            "minLength" | "maxLength" if kind == "string" => {}
            "minCount" | "maxCount" if array => {}
            _ => return Err(self.error("unknown or incompatible constraint")),
        }
        self.skip()?;
        self.require("(")?;
        let n = self.bound()?;
        let constraint = match name.as_str() {
            "min" => Min(n),
            "max" => Max(n),
            "range" => {
                self.require(",")?;
                let end = self.bound()?;
                if compare(&n, &end).is_gt() {
                    return Err(self.error("inverted range"));
                }
                Range(n, end)
            }
            _ => {
                let count = n
                    .as_u64()
                    .and_then(|n| usize::try_from(n).ok())
                    .ok_or_else(|| self.error("expected nonnegative count"))?;
                match name.as_str() {
                    "minLength" => MinLength(count),
                    "maxLength" => MaxLength(count),
                    "minCount" => MinCount(count),
                    _ => MaxCount(count),
                }
            }
        };
        self.require(")")?;
        Ok(constraint)
    }
}

fn compare(a: &Number, b: &Number) -> Ordering {
    match (a.as_i128(), b.as_i128()) {
        (Some(a), Some(b)) => a.cmp(&b),
        _ => a
            .as_f64()
            .partial_cmp(&b.as_f64())
            .expect("JSON numbers are finite"),
    }
}

fn plain(mut value: &Value) -> &Value {
    while let Value::Hinted(_, inner) = value {
        value = inner;
    }
    value
}

fn known_kind(kind: &str) -> bool {
    matches!(
        kind,
        "any"
            | "string"
            | "bool"
            | "boolean"
            | "object"
            | "array"
            | "int"
            | "integer"
            | "float"
            | "double"
            | "number"
            | "guid"
            | "enum"
            | "enumSet"
            | "null"
    )
}

fn matches_type(kind: &str, value: &Value) -> bool {
    match (kind, plain(value)) {
        ("any", _)
        | ("string", Value::String(_))
        | ("bool" | "boolean", Value::Bool(_))
        | ("null", Value::Null)
        | ("object", Value::Object(_))
        | ("array", Value::Array(_))
        | ("number" | "float" | "double", Value::Number(_))
        | ("guid", Value::Guid(_))
        | ("enumSet", Value::Enum(_)) => true,
        ("guid", Value::String(guid)) => is_guid(guid),
        ("enum", Value::Enum(values)) => values.len() == 1,
        ("int" | "integer", Value::Number(n)) => n.is_i64() || n.is_u64(),
        (_, Value::Array(items)) => kind
            .strip_prefix("array:")
            .is_some_and(|ty| items.iter().all(|v| matches_type(ty, v))),
        _ => false,
    }
}

impl Constraint {
    fn accepts(&self, value: &Value) -> bool {
        use Constraint::*;
        match (self, value) {
            (Required, _) => true,
            (Min(n), Value::Number(v)) => !compare(v, n).is_lt(),
            (Max(n), Value::Number(v)) => !compare(v, n).is_gt(),
            (Range(a, b), Value::Number(v)) => !compare(v, a).is_lt() && !compare(v, b).is_gt(),
            (MinLength(n), Value::String(s)) => s.chars().count() >= *n,
            (MaxLength(n), Value::String(s)) => s.chars().count() <= *n,
            (MinCount(n), Value::Array(a)) => a.len() >= *n,
            (MaxCount(n), Value::Array(a)) => a.len() <= *n,
            (Unique, Value::Array(a)) => {
                let mut seen = std::collections::HashSet::new();
                a.iter().all(|v| seen.insert(v.to_json()))
            }
            _ => false,
        }
    }
}

impl Document {
    /// Return all embedded schema violations, including the failing property path.
    pub fn validate(&self) -> Vec<String> {
        let mut errors = Vec::new();
        for schema in &self.schemas {
            schema.visit(&self.root, "", &mut errors);
        }
        errors
    }
}

impl Schema {
    fn visit(&self, value: &Value, path: &str, errors: &mut Vec<String>) {
        match plain(value) {
            Value::Object(object) => self.object(object, path, errors),
            Value::Array(items) if self.class_name.is_some() => {
                for (i, v) in items.iter().enumerate() {
                    self.visit(v, &format!("{path}/{i}"), errors);
                }
            }
            _ if self.class_name.is_none() => errors.push("expected object at root".into()),
            _ => {}
        }
    }

    fn object(&self, obj: &Object, path: &str, errors: &mut Vec<String>) {
        if self.class_name.is_none() || self.class_name == obj.class_name {
            for rule in &self.rules {
                if let Some((name, tail)) = rule.path.split_first() {
                    rule.check(
                        obj.fields.get(name),
                        tail,
                        &format!("{path}/{name}"),
                        errors,
                    );
                }
            }
        }
        if self.class_name.is_some() {
            for (name, v) in &obj.fields {
                self.visit(v, &format!("{path}/{name}"), errors);
            }
            for (i, child) in obj.children.iter().enumerate() {
                self.object(child, &format!("{path}/_children/{i}"), errors);
            }
        }
    }
}

impl Rule {
    fn check(&self, value: Option<&Value>, tail: &[String], path: &str, errors: &mut Vec<String>) {
        let value = match value.map(plain) {
            None | Some(Value::Undefined) => {
                if self.constraints.contains(&Constraint::Required) {
                    errors.push(format!("{path} is required"));
                }
                return;
            }
            Some(value) => value,
        };

        if let Some((name, rest)) = tail.split_first() {
            match value {
                Value::Object(obj) if name == "*" => {
                    for (key, v) in &obj.fields {
                        self.check(Some(v), rest, &format!("{path}/{key}"), errors);
                    }
                }
                Value::Object(obj) => self.check(
                    obj.fields.get(name),
                    rest,
                    &format!("{path}/{name}"),
                    errors,
                ),
                Value::Array(items) if name == "*" => {
                    for (i, v) in items.iter().enumerate() {
                        self.check(Some(v), rest, &format!("{path}/{i}"), errors);
                    }
                }
                Value::Array(items) => self.check(
                    name.parse::<usize>().ok().and_then(|i| items.get(i)),
                    rest,
                    &format!("{path}/{name}"),
                    errors,
                ),
                _ => errors.push(format!("{path} must be an object or array")),
            }
        } else if !matches_type(&self.kind, value) {
            errors.push(format!("{path} must be of type {}", self.kind));
        } else {
            for rule in &self.constraints {
                if !rule.accepts(value) {
                    errors.push(format!("{path} violates {rule}"));
                }
            }
        }
    }
}
