// Native CLI used for parity tests against the JS engine:  scrabble-rs <lexicon.txt> <game.gcg> [lexicon-name]
use scrabble_engine::{lexicon::Lexicon, review::{begin, Thresholds}};
fn main() {
    let a: Vec<String> = std::env::args().collect();
    if a.len() < 3 { eprintln!("usage: scrabble-rs <lexicon.txt> <game.gcg> [name]"); std::process::exit(2); }
    let lex = Lexicon::from_text(a.get(3).map(|s| s.as_str()).unwrap_or("CSW24"), &std::fs::read_to_string(&a[1]).expect("lexicon")).expect("lexicon");
    let gcg = std::fs::read_to_string(&a[2]).expect("gcg");
    let s = begin(&gcg, &lex, Thresholds { best: 0.05, excellent: 2.0, good: 5.0, inaccuracy: 12.0, mistake: 25.0, tau: 45.0 });
    let turns: Vec<String> = (0..s.n_turns()).map(|i| s.turn_json(i, &lex)).collect();
    println!("{{\"meta\":{},\"turns\":[{}]}}", s.meta_json(), turns.join(","));
}
