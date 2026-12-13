use super::{Document, Number, Object, Value};
use std::{collections::BTreeMap, fmt};

pub(crate) type Result<T> = std::result::Result<T, ParseError>;
pub(crate) const MAX_DEPTH: usize = 64;

/// Syntax error with one-based line and character offsets.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ParseError {
    pub line: usize,
    pub column: usize,
    pub message: String,
}

impl fmt::Display for ParseError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "{} at line {}, column {}",
            self.message, self.line, self.column
        )
    }
}

impl std::error::Error for ParseError {}

/// Parse a complete TON or JSON document. Later duplicate fields replace earlier ones.
pub fn parse(source: &str) -> Result<Document> {
    Parser::new(source, false).document()
}

/// Like [parse], but reject duplicate keys at every nesting level.
pub fn parse_strict(source: &str) -> Result<Document> {
    Parser::new(source, true).document()
}

pub(crate) struct Parser<'s> {
    source: &'s str,
    rest: &'s str,
    strict: bool,
    comments: Vec<String>,
}

impl<'s> Parser<'s> {
    fn new(source: &'s str, strict: bool) -> Self {
        let source = source.strip_prefix('\u{feff}').unwrap_or(source);
        Self {
            source,
            rest: source,
            strict,
            comments: Vec::new(),
        }
    }

    pub(crate) fn error(&self, message: impl Into<String>) -> ParseError {
        let before = &self.source[..self.source.len() - self.rest.len()];
        ParseError {
            line: before.bytes().filter(|b| *b == b'\n').count() + 1,
            column: before
                .rsplit('\n')
                .next()
                .unwrap_or_default()
                .chars()
                .count()
                + 1,
            message: message.into(),
        }
    }

    pub(crate) fn take(&mut self, token: &str) -> bool {
        if let Some(next) = self.rest.strip_prefix(token) {
            self.rest = next;
            return true;
        }
        false
    }

    pub(crate) fn require(&mut self, token: &str) -> Result<()> {
        if !self.take(token) {
            return Err(self.error(format!("expected '{token}'")));
        }
        Ok(())
    }

    pub(crate) fn scan(&mut self, predicate: impl Fn(char) -> bool) -> &'s str {
        let start = self.rest;
        self.rest = self.rest.trim_start_matches(predicate);
        &start[..start.len() - self.rest.len()]
    }

    pub(crate) fn skip(&mut self) -> Result<()> {
        loop {
            self.rest = self.rest.trim_start();
            let start = self.rest;
            if self.take("//") {
                self.scan(|ch| !matches!(ch, '\r' | '\n'));
            } else if self.take("/*") {
                let (_, tail) = self
                    .rest
                    .split_once("*/")
                    .ok_or_else(|| self.error("unterminated block comment"))?;
                self.rest = tail;
            } else {
                return Ok(());
            }
            self.comments
                .push(start[..start.len() - self.rest.len()].to_owned());
        }
    }

    fn document(mut self) -> Result<Document> {
        self.skip()?;
        let mut header = BTreeMap::new();
        if self.take("#@") {
            loop {
                self.skip()?;
                self.take("@");
                let name = self.key()?;
                self.skip()?;
                self.require("=")?;
                self.skip()?;
                let value = if self.rest.starts_with(['"', '\'']) {
                    self.string()?
                } else {
                    self.name()?
                };
                if header.insert(name, value).is_some() && self.strict {
                    return Err(self.error("duplicate header key"));
                }
                self.skip()?;
                if !self.take(",") {
                    break;
                }
            }
        }
        let root = self.value(0)?;
        self.skip()?;
        let mut schemas = Vec::new();
        while self.take("#!") {
            self.skip()?;
            schemas.push(self.schema()?);
            self.skip()?;
        }
        if !self.rest.is_empty() {
            return Err(self.error("unexpected trailing content"));
        }
        Ok(Document {
            root,
            header,
            comments: self.comments,
            schemas,
        })
    }

    pub(crate) fn name(&mut self) -> Result<String> {
        let name = self.scan(name_char);
        if name.is_empty() {
            Err(self.error("expected a name"))
        } else {
            Ok(name.to_owned())
        }
    }

    fn key(&mut self) -> Result<String> {
        if self.rest.starts_with(['"', '\'']) {
            self.string()
        } else {
            self.name()
        }
    }

    fn value(&mut self, depth: usize) -> Result<Value> {
        if depth > MAX_DEPTH {
            return Err(self.error("nesting limit exceeded"));
        }
        self.skip()?;
        match self.rest.chars().next() {
            Some(prefix @ ('$' | '%' | '&' | '^')) => {
                self.rest = &self.rest[1..];
                Ok(Value::Hinted(prefix, Box::new(self.value(depth + 1)?)))
            }
            Some('{')
                if self.rest.get(1..37).is_some_and(is_guid)
                    && self.rest.as_bytes().get(37) == Some(&b'}') =>
            {
                let guid = self.rest[1..37].to_owned();
                self.rest = &self.rest[38..];
                Ok(Value::Guid(guid))
            }
            Some('{') => self.object(depth).map(Value::Object),
            Some('[') => {
                self.take("[");
                self.skip()?;
                let mut items = Vec::new();
                while !self.take("]") {
                    items.push(self.value(depth + 1)?);
                    self.separator("]")?;
                }
                Ok(Value::Array(items))
            }
            Some('"' | '\'') => self.string().map(Value::String),
            Some('|') => {
                self.take("|");
                let mut items = Vec::new();
                if self.take("|") {
                    return Ok(Value::Enum(items));
                }
                loop {
                    items.push(self.name()?);
                    self.require("|")?;
                    if !self.rest.starts_with(name_char) {
                        break;
                    }
                }
                Ok(Value::Enum(items))
            }
            _ => {
                let token = self.scan(|c| name_char(c) || c == '+');
                match token {
                    "true" => Ok(Value::Bool(true)),
                    "false" => Ok(Value::Bool(false)),
                    "null" => Ok(Value::Null),
                    "undefined" => Ok(Value::Undefined),
                    s if is_guid(s) => Ok(Value::Guid(s.to_owned())),
                    _ => number(token)
                        .map(Value::Number)
                        .ok_or_else(|| self.error("expected a TON value")),
                }
            }
        }
    }

    fn separator(&mut self, end: &str) -> Result<()> {
        let before = self.rest;
        self.skip()?;
        if self.take(",") {
            self.skip()?;
        } else if before.len() == self.rest.len() && !self.rest.starts_with(end) {
            return Err(self.error(format!("expected separator or '{end}'")));
        }
        Ok(())
    }

    fn object(&mut self, depth: usize) -> Result<Object> {
        self.require("{")?;
        self.skip()?;
        let mut object = Object::default();
        if self.take("(") {
            self.skip()?;
            object.class_name = Some(self.name()?);
            self.skip()?;
            if self.take(":") {
                self.skip()?;
                let id = self.scan(|c| c.is_ascii_digit());
                object.instance_id =
                    Some(id.parse().map_err(|_| self.error("invalid instance id"))?);
                self.skip()?;
            }
            self.require(")")?;
            self.skip()?;
        }
        while !self.take("}") {
            if self.rest.starts_with('{') {
                if let Value::Object(child) = self.value(depth + 1)? {
                    object.children.push(child);
                } else {
                    return Err(self.error("expected a child object"));
                }
            } else {
                let key = self.key()?;
                if self.strict && object.fields.contains_key(&key) {
                    return Err(self.error(format!("duplicate key '{key}'")));
                }
                self.skip()?;
                if !self.take(":") {
                    self.require("=")?;
                }
                object.fields.insert(key, self.value(depth + 1)?);
            }
            self.separator("}")?;
        }
        Ok(object)
    }

    fn string(&mut self) -> Result<String> {
        // Scan before decoding so escaped quotes cannot end a triple-quoted string.
        let delimiter = ["\"\"\"", "'''", "\"", "'"]
            .into_iter()
            .find(|quote| self.take(quote))
            .ok_or_else(|| self.error("expected string"))?;
        let single = delimiter.starts_with('\'');
        let mut encoded = String::new();
        loop {
            encoded.push_str(self.scan(|c| !matches!(c, '"' | '\'' | '\\')));
            if self.take(delimiter) {
                break;
            }
            if self.take("\\") {
                let ch = self
                    .rest
                    .chars()
                    .next()
                    .ok_or_else(|| self.error("incomplete escape"))?;
                self.rest = &self.rest[ch.len_utf8()..];
                if !single || ch != '\'' {
                    encoded.push('\\');
                }
                encoded.push(ch);
            } else if self.take("\"") {
                encoded.push_str("\\\"");
            } else if self.take("'") {
                encoded.push('\'');
            } else {
                return Err(self.error("unterminated string"));
            }
        }
        // Dedent literal lines before decoding escape sequences and UTF-16 pairs.
        if delimiter.len() == 3 {
            encoded = dedent(&encoded).replace('\n', "\\n").replace('\t', "\\t");
        }
        serde_json::from_str(&format!("\"{encoded}\""))
            .map_err(|_| self.error("invalid string escape or control character"))
    }
}

pub(crate) fn name_char(c: char) -> bool {
    c.is_alphanumeric() || matches!(c, '_' | '-' | '.' | '@' | '$')
}

pub(crate) fn is_guid(s: &str) -> bool {
    s.len() == 36
        && s.bytes().enumerate().all(|(i, b)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
}

pub(crate) fn number(s: &str) -> Option<Number> {
    let unsigned = s.strip_prefix('-').unwrap_or(s);
    let radix = if unsigned.starts_with("0x") || unsigned.starts_with("0X") {
        16
    } else if unsigned.starts_with("0b") || unsigned.starts_with("0B") {
        2
    } else if s.contains(['e', 'E', '.']) {
        return s.parse().ok();
    } else {
        10
    };
    let digits = if radix == 10 {
        unsigned
    } else {
        &unsigned[2..]
    };
    if digits.starts_with('+') {
        return None;
    }
    let n = u64::from_str_radix(digits, radix).ok()?;
    if s.starts_with('-') {
        i64::try_from(-i128::from(n)).ok().map(Number::from)
    } else {
        Some(n.into())
    }
}

fn dedent(s: &str) -> String {
    if s.trim().is_empty() {
        return "\n".repeat(s.matches('\n').count());
    }
    let mut lines: Vec<_> = s.lines().collect();
    if lines.first().is_some_and(|line| line.trim().is_empty()) {
        lines.remove(0);
    }
    if lines.last().is_some_and(|line| line.trim().is_empty()) {
        lines.pop();
    }
    let indent = lines
        .iter()
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.chars().take_while(|c| matches!(c, ' ' | '\t')).count())
        .min()
        .unwrap_or(0);
    lines
        .iter()
        .map(|s| s.get(indent..).unwrap_or(""))
        .collect::<Vec<_>>()
        .join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn number_boundaries() {
        assert_eq!(number("-0x8000000000000000"), Some(i64::MIN.into()));
        assert_eq!(number("0Xffffffffffffffff"), Some(u64::MAX.into()));
        for bad in [
            "18446744073709551616",
            "-9223372036854775809",
            "1e9999",
            "0b2",
            "0x",
            "-+1",
        ] {
            assert!(number(bad).is_none(), "{bad}");
        }
    }
}
