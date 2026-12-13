#![doc = include_str!("../README.md")]
#![forbid(unsafe_code)]

pub use serde_json::Number;
use serde_json::Value as Json;
use std::collections::BTreeMap;

mod parser;
mod schema;
mod serializer;

pub use parser::{ParseError, parse, parse_strict};
pub use schema::{Constraint, Rule, Schema};
pub use serializer::format;

/// Object properties and optional TON metadata.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Object {
    pub class_name: Option<String>,
    pub instance_id: Option<u64>,
    pub fields: BTreeMap<String, Value>,
    pub children: Vec<Object>,
}

/// TON data. Numbers retain their integer or floating-point representation.
#[derive(Clone, Debug, PartialEq)]
pub enum Value {
    Null,
    Undefined,
    Bool(bool),
    Number(Number),
    String(String),
    Array(Vec<Value>),
    Object(Object),
    Enum(Vec<String>),
    Guid(String),
    Hinted(char, Box<Value>),
}

/// Parsed document. Comments include delimiters in source order.
#[derive(Clone, Debug, PartialEq)]
pub struct Document {
    pub header: BTreeMap<String, String>,
    pub root: Value,
    pub comments: Vec<String>,
    pub schemas: Vec<Schema>,
}

impl Document {
    /// JSON-compatible projection, without comments, header or schemas.
    pub fn to_json(&self) -> Json {
        self.root.to_json()
    }
}

impl Object {
    fn to_json(&self) -> Json {
        let mut data: serde_json::Map<_, _> = self
            .fields
            .iter()
            .map(|(key, value)| (key.clone(), value.to_json()))
            .collect();
        if let Some(class) = &self.class_name {
            data.insert("_className".into(), Json::from(class.clone()));
        }
        if let Some(id) = self.instance_id {
            data.insert("_instanceId".into(), Json::from(id));
        }
        if !self.children.is_empty() {
            data.insert(
                "_children".into(),
                self.children.iter().map(Object::to_json).collect(),
            );
        }
        Json::Object(data)
    }
}

impl Value {
    /// Undefined values become null. GUIDs become strings and enums become arrays.
    pub fn to_json(&self) -> Json {
        match self {
            Self::Null | Self::Undefined => Json::Null,
            Self::Bool(b) => Json::Bool(*b),
            Self::Number(n) => Json::Number(n.clone()),
            Self::String(s) | Self::Guid(s) => Json::String(s.clone()),
            Self::Enum(items) => Json::from(items.clone()),
            Self::Array(items) => items.iter().map(Value::to_json).collect(),
            Self::Object(obj) => obj.to_json(),
            Self::Hinted(_, value) => value.to_json(),
        }
    }
}
