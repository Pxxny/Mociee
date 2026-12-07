// Static review (mirrors the static path of src/engine/review.js). Simulation/endgame stay in JS.
use crate::board::Board;
use crate::equity::*;
use crate::gcg::*;
use crate::json::{self as j, r1};
use crate::leave::*;
use crate::lexicon::Lexicon;
use crate::movegen::*;
use crate::scoring::*;

#[derive(Clone, Copy)]
pub struct Thresholds { pub best: f64, pub excellent: f64, pub good: f64, pub inaccuracy: f64, pub mistake: f64, pub tau: f64 }

pub fn classify(loss: f64, t: &Thresholds) -> &'static str {
    if loss <= t.best { "Best" } else if loss <= t.excellent { "Excellent" } else if loss <= t.good { "Good" }
    else if loss <= t.inaccuracy { "Inaccuracy" } else if loss <= t.mistake { "Mistake" } else { "Blunder" }
}

pub struct Session { pub rep: Replay, pub th: Thresholds }

pub fn begin(gcg: &str, lex: &Lexicon, th: Thresholds) -> Session {
    let parsed = parse_gcg(gcg);
    Session { rep: replay_game(&parsed, lex), th }
}

fn placed_json(p: &[Placed]) -> String {
    j::arr(p.iter().map(|t| format!("{{\"r\":{},\"c\":{},\"ch\":{},\"blank\":{}}}", t.r, t.c, t.ch, t.blank)).collect())
}
fn words_json(w: &[ScoreWord]) -> String {
    j::arr(w.iter().map(|x| format!("{{\"word\":{},\"score\":{},\"main\":{},\"r\":{},\"c\":{},\"dir\":{}}}", j::s(&x.word), x.score, x.main, x.r, x.c, j::s(&(x.dir as char).to_string()))).collect())
}

impl Session {
    pub fn n_turns(&self) -> usize { self.rep.turns.len() }

    pub fn meta_json(&self) -> String {
        let r = &self.rep;
        let players = j::arr((0..2).map(|i| match r.players.get(i).and_then(|x| x.as_ref()) { Some((n, nm)) => format!("{{\"nick\":{},\"name\":{}}}", j::s(n), j::s(nm)), None => "null".into() }).collect());
        let pr = |k: &str| r.pragmas.iter().find(|(a, _)| a == k).map(|(_, v)| v.clone()).unwrap_or_default();
        let adj = j::arr(r.adjustments.iter().map(|a| format!("{{\"player\":{},\"kind\":{},\"value\":{},\"line\":{},\"afterTurn\":{},\"endRack\":{}}}", a.player, j::s(&a.kind), a.value, a.line, a.after_turn, j::s(&a.end_rack))).collect());
        let errs = j::arr(r.errors.iter().map(|(l, m)| format!("{{\"line\":{},\"message\":{}}}", l, j::s(m))).collect());
        format!("{{\"players\":{},\"title\":{},\"description\":{},\"date\":{},\"lexicon\":{},\"finalScores\":[{},{}],\"warnings\":{},\"errors\":{},\"stoppedAt\":{},\"adjustments\":{},\"nTurns\":{}}}",
            players, j::s(&pr("title")), j::s(&pr("description")), j::s(&pr("date")), j::s(&pr("lexicon")), r.final_scores[0], r.final_scores[1],
            j::strs(&r.warnings), errs, r.stopped_at.map_or("null".to_string(), |x| x.to_string()), adj, r.turns.len())
    }

    fn describe(&self, board: &Board, m: &Cand, with_cross: bool) -> String {
        let mut f: Vec<String> = vec![
            format!("\"type\":{}", j::s(match m.kind { Kind::Play => "play", Kind::Exchange => "exchange", Kind::Pass => "pass", Kind::Phony => "phony" })),
            format!("\"score\":{}", m.score), format!("\"used\":{}", j::s(&m.used)), format!("\"leave\":{}", j::s(&m.leave)),
            format!("\"leaveValue\":{}", j::f(r1(m.leave_value))), format!("\"adj\":{}", j::f(r1(m.adj))), format!("\"equity\":{}", j::f(r1(m.equity))), format!("\"nTiles\":{}", m.n_tiles),
        ];
        match m.kind {
            Kind::Play => {
                let mv = m.mv.as_ref().unwrap();
                let placed = move_placed(mv);
                f.push(format!("\"word\":{}", j::s(&mv.word))); f.push(format!("\"row\":{}", mv.row)); f.push(format!("\"col\":{}", mv.col));
                f.push(format!("\"dir\":{}", j::s(&(mv.dir as char).to_string()))); f.push(format!("\"pos\":{}", j::s(&pos_string(mv.row, mv.col, mv.dir)))); f.push(format!("\"bingo\":{}", mv.bingo));
                f.push(format!("\"placed\":{}", placed_json(&placed)));
                if with_cross {
                    match score_move(board, &placed, mv.dir) {
                        Ok(sc) => { f.push(format!("\"scoreCheck\":{}", sc.score == mv.score)); f.push(format!("\"words\":{}", words_json(&sc.words))); }
                        Err(_) => f.push("\"scoreCheck\":false".into()),
                    }
                }
            }
            Kind::Exchange => { f.push(format!("\"word\":{}", j::s(&format!("Exchange {}", m.exchanged)))); f.push(format!("\"exchanged\":{}", j::s(&m.exchanged))); }
            Kind::Phony => { f.push(format!("\"word\":{}", j::s(&m.word))); f.push(format!("\"pos\":{}", j::s(&m.pos))); }
            Kind::Pass => f.push("\"word\":\"Pass\"".into()),
        }
        format!("{{{}}}", f.join(","))
    }

    pub fn turn_json(&self, i: usize, lex: &Lexicon) -> String {
        let t = &self.rep.turns[i];
        let kind = match t.kind { TKind::Play => "play", TKind::Exchange => "exchange", TKind::Pass => "pass" };
        let is_play = t.kind == TKind::Play;
        let head = format!(
            "\"idx\":{},\"player\":{},\"nick\":{},\"rack\":{},\"kind\":{},\"pos\":{},\"dir\":{},\"row\":{},\"col\":{},\"word\":{},\"placed\":{},\"score\":{},\"engineScore\":{},\"cum\":[{},{}],\"phony\":{},\"bingo\":{},\"words\":{},\"exchanged\":{},\"warnings\":{}",
            t.idx, t.player, j::s(&t.nick), j::opt_s(&t.rack), j::s(kind), j::opt_s(&t.pos),
            if is_play { j::s(&(t.dir as char).to_string()) } else { "null".into() }, if is_play { t.row.to_string() } else { "null".into() }, if is_play { t.col.to_string() } else { "null".into() },
            j::opt_s(&t.word), placed_json(&t.placed), t.score, t.engine_score.map_or("null".to_string(), |x| x.to_string()), t.cum[0], t.cum[1], t.phony, t.bingo,
            words_json(&t.words), j::opt_s(&t.exchanged), j::strs(&t.warnings));
        format!("{{{},\"analysis\":{}}}", head, self.analyze_turn(i, lex))
    }

    fn analyze_turn(&self, i: usize, lex: &Lexicon) -> String {
        let t = &self.rep.turns[i];
        let skip = |reason: &str| format!("{{\"status\":\"skipped\",\"reason\":{}}}", j::s(reason));
        let rack_s = match &t.rack { Some(r) => r.clone(), None => return skip("No rack in GCG for this turn") };
        if t.kind == TKind::Exchange && t.exchanged.is_none() { return skip("Exchange does not list tiles (only a count); leave cannot be evaluated"); }
        let rack = rack_from_str(&rack_s);
        let nr: i32 = rack.iter().map(|&x| x as i32).sum();
        if nr > 7 || nr == 0 { return skip(&format!("Rack \"{}\" is not a legal rack size", rack_s)); }
        let board = &self.rep.states[i];
        let mut un = unseen_counts(board, &rack);
        let mut neg = false; for k in 0..27 { if un[k] < 0 { neg = true; un[k] = 0; } }
        let unseen_total: i32 = un.iter().map(|&x| x as i32).sum();
        let bag = (unseen_total - 7).max(0);
        let mut un_i8 = [0i8; 27]; for k in 0..27 { un_i8[k] = un[k].min(127) as i8; }
        let ctx = Ctx { bag, opp_rack_value: if bag == 0 { rack_value(&un_i8) } else { 0 } };
        let mut flags: Vec<String> = vec![];
        if neg { flags.push("Tile accounting inconsistent (more tiles seen than exist); unseen pool clamped".into()); }

        let plays = generate_moves(board, &rack, lex);
        let ranked = rank_candidates(&plays, &rack, &ctx);

        // actual move
        let actual_eq: Cand;
        let is_phony = t.kind == TKind::Play && t.phony;
        if is_phony {
            let e = equity_of_play(&Move { dir: b'H', row: 0, col: 0, word: String::new(), pmask: 0, score: 0, used: String::new(), bingo: false, n_tiles: 0 }, &rack, &ctx).unwrap();
            actual_eq = Cand { kind: Kind::Phony, mv: None, score: 0, used: String::new(), n_tiles: 0, leave: e.leave, leave_value: e.leave_value, adj: e.adj, equity: e.equity, exchanged: String::new(),
                word: t.word.clone().unwrap_or_default(), pos: t.pos.clone().unwrap_or_default() };
            flags.push("Play was challenged off (phony): treated as a lost turn".into());
        } else if t.kind == TKind::Pass {
            actual_eq = ranked.iter().find(|m| m.kind == Kind::Pass).unwrap().clone();
        } else if t.kind == TKind::Play {
            let mut used: Vec<char> = t.placed.iter().map(|x| if x.blank { '?' } else { (b'A' + x.ch - 1) as char }).collect(); used.sort();
            let mut pmask = 0u32;
            for x in &t.placed { pmask |= 1 << (if t.dir == b'H' { x.c as i32 - t.col } else { x.r as i32 - t.row }); }
            let mv = Move { dir: t.dir, row: t.row, col: t.col, word: t.word.clone().unwrap(), pmask, score: t.engine_score.unwrap_or(t.score), used: used.into_iter().collect(), bingo: t.placed.len() == 7, n_tiles: t.placed.len() as u32 };
            match equity_of_play(&mv, &rack, &ctx) { Some(e) => actual_eq = e, None => return skip("Rack does not contain the tiles played") }
        } else {
            let ex = t.exchanged.clone().unwrap();
            let mv_used = ex.clone();
            let left = match subtract_used(&rack, &mv_used) { Some(l) => l, None => return skip("Rack does not contain the tiles played") };
            let leave = leave_key(&left);
            let (mut lv, mut adj) = (0.0, 0.0);
            if ctx.bag == 0 { adj = if leave.is_empty() { 2.0 * ctx.opp_rack_value as f64 } else { -(rack_value(&left) as f64) }; } else { lv = leave_value(&left); }
            if bag < 7 { flags.push("Exchange played with fewer than 7 tiles in the bag (illegal in standard rules)".into()); }
            actual_eq = Cand { kind: Kind::Exchange, mv: None, score: 0, used: mv_used, n_tiles: ex.chars().count() as u32, leave, leave_value: lv, adj, equity: lv, exchanged: ex, word: String::new(), pos: String::new() };
        }
        if !t.invalid_words.is_empty() { flags.push(format!("Word(s) not in {}: {}", lex.name, t.invalid_words.join(", "))); }

        let best = &ranked[0];
        let mut loss = best.equity - actual_eq.equity;
        if loss < 0.0 { if loss < -0.05 { flags.push("Played move scores above the engine best (lexicon difference or engine limitation)".into()); } loss = 0.0; }
        let cls = classify(loss, &self.th);
        let rank = 1 + ranked.iter().filter(|m| m.equity > actual_eq.equity + 1e-9).count();
        let top = j::arr(ranked.iter().take(5).map(|m| self.describe(board, m, true)).collect());
        let mut actual_d = self.describe(board, &actual_eq, true);
        actual_d.pop(); actual_d.push_str(&format!(",\"rank\":{}", rank));
        if is_play_kind(t) { // JS: actualD.words = t.words
            actual_d.push_str(&format!(",\"words\":{}", words_json(&t.words)));
        }
        actual_d.push('}');
        let best_d = self.describe(board, best, true);
        let best_bingo = ranked.iter().find(|m| m.kind == Kind::Play && m.mv.as_ref().unwrap().bingo);
        let bingo_missed = best_bingo.is_some() && !(t.kind == TKind::Play && t.bingo);
        let best_bingo_d = if bingo_missed { self.describe(board, best_bingo.unwrap(), false) } else { "null".into() };
        let acc = 100.0 * (-(loss.max(0.0)) / self.th.tau).exp();
        format!("{{\"status\":\"done\",\"method\":\"static\",\"bag\":{},\"unseen\":{},\"legalPlays\":{},\"actual\":{},\"best\":{},\"top\":{},\"loss\":{},\"classification\":{},\"accuracy\":{},\"winPct\":null,\"bestWinPct\":null,\"rank\":{},\"flags\":{},\"bingoMissed\":{},\"bestBingo\":{},\"isBest\":{},\"unseenCounts\":[{}]}}",
            bag, unseen_total, plays.len(), actual_d, best_d, top, j::f(r1(loss)), j::s(cls), j::f(r1(acc)), rank, j::strs(&flags), bingo_missed, best_bingo_d, cls == "Best",
            un.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(","))
    }
}
fn is_play_kind(t: &Turn) -> bool { t.kind == TKind::Play }
