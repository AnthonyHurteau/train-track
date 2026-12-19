//! What a refused request says: a code the web words in the user's language (`api.<code>` in
//! `web/src/lib/i18n/*.ts`), the values it fills in, and the English for logs, curl and tests.
//!
//! A request the app's own screens never send (a bad id, an unknown field, a malformed body…) gets one
//! code, `invalid`: `"…".into()` makes one, its English saying what was wrong. Anything a user can run
//! into from the app gets a code of its own (`Msg::new`), and the web a message for it (a web test checks
//! that every code here has one).

use serde_json::{Map, Value};
use std::fmt;

#[derive(Debug, Clone, PartialEq)]
pub struct Msg {
    pub code: &'static str,
    pub vars: Map<String, Value>,
    pub text: String,
}

impl Msg {
    pub const INVALID: &'static str = "invalid";

    pub fn new(code: &'static str, text: impl Into<String>) -> Self {
        Msg { code, vars: Map::new(), text: text.into() }
    }

    /// A value the web fills in (`{name}` in its message).
    pub fn with(mut self, name: &str, value: impl Into<Value>) -> Self {
        self.vars.insert(name.into(), value.into());
        self
    }

    /// Something wrong in block `n` (1-based) of a workout.
    pub fn in_block(self, n: usize) -> Self {
        let text = format!("block {n}: {}", self.text);
        Msg { text, ..self.with("block", n) }
    }
}

impl fmt::Display for Msg {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.text)
    }
}

impl From<&str> for Msg {
    fn from(text: &str) -> Self {
        Msg::new(Msg::INVALID, text)
    }
}

impl From<String> for Msg {
    fn from(text: String) -> Self {
        Msg::new(Msg::INVALID, text)
    }
}
