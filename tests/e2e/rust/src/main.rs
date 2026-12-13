//! TON-4. Consume the Rust crate through its public API.

use devpossible_ton::{Value, parse_strict};
use serde_json::{Value as Json, json};
use std::io::{self, BufRead};

fn consume(input: &Json) -> Json {
    let mut doc = match parse_strict(input["source"].as_str().expect("Missing source")) {
        Ok(doc) => doc,
        Err(error) => return json!({"error": error.to_string()}),
    };
    if let Some(edit) = input["edit"].as_str() {
        let Value::Object(object) = &mut doc.root else {
            panic!("Expected an object to edit");
        };
        object
            .fields
            .insert("id".to_owned(), Value::String(edit.to_owned()));
    }
    json!({
        "data": doc.to_json(),
        "valid": doc.validate().is_empty(),
        "text": doc.serialize(),
    })
}

fn main() -> io::Result<()> {
    for line in io::stdin().lock().lines() {
        let input = serde_json::from_str(&line?)?;
        println!("{}", consume(&input));
    }
    Ok(())
}
