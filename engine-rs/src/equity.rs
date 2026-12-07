// Static equity = score + leave + endgame adjustment (mirrors src/engine/equity.js).
use crate::consts::*;
use crate::leave::*;
use crate::movegen::Move;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind { Play, Exchange, Pass, Phony }

#[derive(Clone, Debug)]
pub struct Cand {
    pub kind: Kind, pub mv: Option<Move>, pub score: i32, pub used: String, pub n_tiles: u32,
    pub leave: String, pub leave_value: f64, pub adj: f64, pub equity: f64, pub exchanged: String,
    pub word: String, pub pos: String,
}

pub struct Ctx { pub bag: i32, pub opp_rack_value: i32 }

pub fn rack_from_str(s: &str) -> [i8; 27] {
    let mut r = [0i8; 27];
    for ch in s.chars() { if ch == '?' { r[BLANK] += 1; } else if ch.is_ascii_alphabetic() { r[(ch.to_ascii_uppercase() as u8 - b'A') as usize] += 1; } }
    r
}

pub fn subtract_used(rack: &[i8; 27], used: &str) -> Option<[i8; 27]> {
    let mut out = *rack;
    for ch in used.chars() {
        let i = if ch == '?' { BLANK } else { (ch as u8 - b'A') as usize };
        out[i] -= 1; if out[i] < 0 { return None; }
    }
    Some(out)
}

pub fn equity_of_play(m: &Move, rack: &[i8; 27], ctx: &Ctx) -> Option<Cand> {
    let left = subtract_used(rack, &m.used)?;
    let leave = leave_key(&left);
    let (mut lv, mut adj) = (0.0, 0.0);
    if ctx.bag == 0 { adj = if leave.is_empty() { 2.0 * ctx.opp_rack_value as f64 } else { -(rack_value(&left) as f64) }; }
    else { lv = leave_value(&left); }
    Some(Cand { kind: Kind::Play, mv: Some(m.clone()), score: m.score, used: m.used.clone(), n_tiles: m.n_tiles, leave, leave_value: lv, adj,
        equity: m.score as f64 + lv + adj, exchanged: String::new(), word: m.word.clone(), pos: String::new() })
}

pub fn best_exchange(rack: &[i8; 27], ctx: &Ctx) -> Option<Cand> {
    if ctx.bag < 7 { return None; }
    let idx: Vec<usize> = (0..27).filter(|&i| rack[i] != 0).collect();
    let all: i32 = idx.iter().map(|&i| rack[i] as i32).sum();
    let mut keep = [0i8; 27];
    let mut best: Option<Cand> = None;
    fn rec(p: usize, idx: &[usize], rack: &[i8; 27], keep: &mut [i8; 27], all: i32, best: &mut Option<Cand>) {
        if p == idx.len() {
            let total: i32 = idx.iter().map(|&i| keep[i] as i32).sum();
            if total == all { return; }
            let v = leave_value(keep);
            if best.as_ref().map_or(true, |b| v > b.leave_value) {
                let mut ex = [0i8; 27]; for &i in idx { ex[i] = rack[i] - keep[i]; }
                let exs = leave_key(&ex);
                *best = Some(Cand { kind: Kind::Exchange, mv: None, score: 0, used: exs.clone(), n_tiles: (all - total) as u32, leave: leave_key(keep), leave_value: v, adj: 0.0, equity: v, exchanged: exs, word: String::new(), pos: String::new() });
            }
            return;
        }
        let i = idx[p];
        for k in 0..=rack[i] { keep[i] = k; rec(p + 1, idx, rack, keep, all, best); }
        keep[i] = 0;
    }
    rec(0, &idx, rack, &mut keep, all, &mut best);
    best
}

pub fn pass_move(rack: &[i8; 27], ctx: &Ctx) -> Cand {
    let v = if ctx.bag == 0 { -(rack_value(rack) as f64) } else { leave_value(rack) };
    Cand { kind: Kind::Pass, mv: None, score: 0, used: String::new(), n_tiles: 0, leave: leave_key(rack), leave_value: if ctx.bag == 0 { 0.0 } else { v }, adj: if ctx.bag == 0 { v } else { 0.0 }, equity: v, exchanged: String::new(), word: String::new(), pos: String::new() }
}

pub fn rank_candidates(plays: &[Move], rack: &[i8; 27], ctx: &Ctx) -> Vec<Cand> {
    let mut list: Vec<Cand> = plays.iter().filter_map(|p| equity_of_play(p, rack, ctx)).collect();
    if let Some(e) = best_exchange(rack, ctx) { list.push(e); }
    list.push(pass_move(rack, ctx));
    list.sort_by(|a, b| b.equity.partial_cmp(&a.equity).unwrap_or(std::cmp::Ordering::Equal).then(b.score.cmp(&a.score)));
    list
}
