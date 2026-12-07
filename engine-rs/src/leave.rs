// Heuristic leave values (identical to src/engine/leave.js). No trained table is shipped.
use crate::consts::*;

const SINGLE: [f64; 27] = [0.0, -2.0, 0.0, 0.5, 1.0, -2.0, -2.5, 0.5, -0.5, -2.5, -1.5, 0.5, 0.0, 0.5, -1.5, -0.5, -7.0, 1.5, 8.0, 0.0, -3.5, -5.5, -3.5, 3.0, -1.0, 4.5, 25.0];

pub fn leave_key(counts: &[i8; 27]) -> String {
    let mut s = String::new();
    for i in 0..27 { for _ in 0..counts[i].max(0) { s.push(if i == BLANK { '?' } else { (b'A' + i as u8) as char }); } }
    s
}

pub fn leave_value(counts: &[i8; 27]) -> f64 {
    let (mut n, mut v, mut cons, mut vow) = (0f64, 0f64, 0f64, 0f64);
    for i in 0..27 {
        let k = counts[i] as f64; if counts[i] == 0 { continue; }
        n += k; v += SINGLE[i] * k;
        if i != BLANK { if is_vowel(i) { vow += k; } else { cons += k; } }
        if counts[i] > 1 && i != BLANK {
            let extra = k - 1.0;
            v -= extra * if is_vowel(i) { 3.2 } else if i == 18 { 1.0 } else { 1.8 };
            if counts[i] > 2 { v -= (k - 2.0) * 2.0; }
        }
    }
    if counts[BLANK] > 1 { v -= 6.0; }
    if counts[16] != 0 && counts[20] != 0 { v += 5.0; }
    if n >= 3.0 {
        let ideal = 0.42 * n; let off = (vow - ideal).abs();
        v -= 1.6 * (off - 1.0).max(0.0);
    }
    if n > 0.0 && n <= 2.0 && cons == 0.0 && vow >= 2.0 { v -= 1.0; }
    v
}

pub fn rack_value(counts: &[i8; 27]) -> i32 { (0..26).map(|i| counts[i] as i32 * TILE_VALUES[i]).sum() }
