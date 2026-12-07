pub fn s(x: &str) -> String {
    let mut o = String::with_capacity(x.len() + 2); o.push('"');
    for c in x.chars() {
        match c { '"' => o.push_str("\\\""), '\\' => o.push_str("\\\\"), '\n' => o.push_str("\\n"), '\r' => o.push_str("\\r"), '\t' => o.push_str("\\t"),
            c if (c as u32) < 0x20 => o.push_str(&format!("\\u{:04x}", c as u32)), c => o.push(c) }
    }
    o.push('"'); o
}
pub fn f(x: f64) -> String { if x.is_finite() { format!("{}", x) } else { "null".into() } }
pub fn opt_s(x: &Option<String>) -> String { match x { Some(v) => s(v), None => "null".into() } }
pub fn arr(items: Vec<String>) -> String { format!("[{}]", items.join(",")) }
pub fn strs(items: &[String]) -> String { arr(items.iter().map(|x| s(x)).collect()) }
/// JS: Math.round(x * 100) / 100
pub fn r1(x: f64) -> f64 { ((x * 100.0) + 0.5).floor() / 100.0 }
