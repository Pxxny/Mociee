// GCG parsing + replay (mirrors src/engine/gcg.js).
use crate::board::Board;
use crate::consts::*;
use crate::lexicon::Lexicon;
use crate::scoring::*;

#[derive(Clone, Debug, PartialEq)]
pub enum EvKind { Play, Pass, Exchange, LostChallenge, ChallengeBonus, TimePenalty, EndRack, Adjustment }

#[derive(Clone, Debug)]
pub struct Event {
    pub line: usize, pub nick: String, pub rack: Option<String>, pub score: i32, pub cum: i32, pub kind: EvKind,
    pub pos: String, pub word_tok: String, pub exchanged: Option<String>, pub exchanged_count: Option<i32>, pub end_rack: String,
}

pub struct Parsed {
    pub players: Vec<Option<(String, String)>>, pub pragmas: Vec<(String, String)>,
    pub events: Vec<Event>, pub errors: Vec<(usize, String)>,
}

fn is_rack(s: &str) -> bool { s.chars().all(|c| c.is_ascii_alphabetic() || c == '?') }
fn is_int(s: &str, signed_plus: bool) -> bool {
    let t = if s.starts_with('-') || (signed_plus && s.starts_with('+')) { &s[1..] } else { s };
    !t.is_empty() && t.bytes().all(|b| b.is_ascii_digit())
}
fn pi(s: &str) -> i32 { s.trim_start_matches('+').parse::<i32>().unwrap_or(0) }

pub fn parse_gcg(text: &str) -> Parsed {
    let mut out = Parsed { players: vec![], pragmas: vec![], events: vec![], errors: vec![] };
    let cleaned: String = text.trim_start_matches('\u{feff}').chars().filter(|&c| c != '«' && c != '»').collect();
    for (ln, raw) in cleaned.split('\n').enumerate() {
        let raw = raw.trim_end_matches('\r');
        let line = raw.trim();
        if line.is_empty() { continue; }
        let lno = ln + 1;
        if let Some(rest) = line.strip_prefix('#') {
            let mut it = rest.splitn(2, char::is_whitespace);
            let key = it.next().unwrap_or("").to_lowercase();
            let val = it.next().unwrap_or("").trim().to_string();
            if key.is_empty() { continue; }
            let pnum = if key == "player1" { Some(0) } else if key == "player2" { Some(1) } else { None };
            if let Some(pn) = pnum {
                let mut vi = val.splitn(2, char::is_whitespace);
                let nick = vi.next().unwrap_or("").to_string();
                if !nick.is_empty() {
                    let name = vi.next().map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).unwrap_or_else(|| nick.clone());
                    while out.players.len() <= pn { out.players.push(None); }
                    out.players[pn] = Some((nick, name));
                }
            } else { out.pragmas.push((key, val)); }
            continue;
        }
        let line = line.strip_prefix('>').unwrap_or(line);
        // ^([^:\s]+):\s+(.+)$
        let colon = match line.find(':') { Some(i) => i, None => { out.errors.push((lno, format!("Unrecognised line: \"{}\"", raw.trim()))); continue; } };
        let nick = &line[..colon];
        let after = &line[colon + 1..];
        if nick.is_empty() || nick.chars().any(char::is_whitespace) || !after.starts_with(char::is_whitespace) || after.trim().is_empty() {
            out.errors.push((lno, format!("Unrecognised line: \"{}\"", raw.trim()))); continue;
        }
        let mut toks: Vec<&str> = after.trim().split_whitespace().collect();
        if toks.len() < 3 { out.errors.push((lno, format!("Too few fields: \"{}\"", raw.trim()))); continue; }
        let cum_tok = toks.pop().unwrap(); let score_tok = toks.pop().unwrap();
        if !is_int(cum_tok, false) || !is_int(score_tok, true) { out.errors.push((lno, format!("Bad score fields: \"{}\"", raw.trim()))); continue; }
        let mut rack = None;
        if !toks.is_empty() && is_rack(toks[0]) && toks.len() >= 2 { rack = Some(toks.remove(0).to_uppercase()); }
        let mv = toks.join(" ");
        let mut ev = Event { line: lno, nick: nick.to_string(), rack, score: pi(score_tok), cum: pi(cum_tok), kind: EvKind::Play, pos: String::new(), word_tok: String::new(), exchanged: None, exchanged_count: None, end_rack: String::new() };
        let lower = mv.to_lowercase();
        if mv == "--" { ev.kind = EvKind::LostChallenge; }
        else if mv == "-" { ev.kind = EvKind::Pass; }
        else if mv.starts_with('-') && mv.len() > 1 && is_rack(&mv[1..]) { ev.kind = EvKind::Exchange; ev.exchanged = Some(mv[1..].to_uppercase()); }
        else if mv.starts_with('-') && mv.len() > 1 && mv[1..].bytes().all(|b| b.is_ascii_digit()) { ev.kind = EvKind::Exchange; ev.exchanged_count = mv[1..].parse().ok(); }
        else if lower == "(challenge)" { ev.kind = EvKind::ChallengeBonus; }
        else if lower == "(time)" { ev.kind = EvKind::TimePenalty; }
        else if mv.starts_with('(') && mv.ends_with(')') && mv.len() >= 2 && is_rack(&mv[1..mv.len() - 1]) { ev.kind = EvKind::EndRack; ev.end_rack = mv[1..mv.len() - 1].to_uppercase(); }
        else if mv.starts_with('(') && mv.ends_with(')') { ev.kind = EvKind::Adjustment; }
        else {
            let p: Vec<&str> = mv.split_whitespace().collect();
            if p.len() == 2 && parse_pos(p[0]).is_some() { ev.pos = p[0].to_string(); ev.word_tok = p[1].to_string(); }
            else { out.errors.push((lno, format!("Unrecognised move \"{}\"", mv))); continue; }
        }
        out.events.push(ev);
    }
    out
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum TKind { Play, Exchange, Pass }

#[derive(Clone, Debug)]
pub struct Turn {
    pub idx: usize, pub player: usize, pub nick: String, pub rack: Option<String>, pub kind: TKind,
    pub pos: Option<String>, pub dir: u8, pub row: i32, pub col: i32, pub word: Option<String>, pub placed: Vec<Placed>,
    pub score: i32, pub engine_score: Option<i32>, pub cum: [i32; 2], pub phony: bool, pub bingo: bool, pub words: Vec<ScoreWord>,
    pub exchanged: Option<String>, pub warnings: Vec<String>, pub invalid_words: Vec<String>,
}

pub struct Adjustment { pub player: usize, pub kind: String, pub value: i32, pub line: usize, pub after_turn: i64, pub end_rack: String }

pub struct Replay {
    pub players: Vec<Option<(String, String)>>, pub pragmas: Vec<(String, String)>, pub turns: Vec<Turn>, pub adjustments: Vec<Adjustment>,
    pub warnings: Vec<String>, pub errors: Vec<(usize, String)>, pub stopped_at: Option<usize>, pub final_scores: [i32; 2], pub states: Vec<Board>,
}

fn tokenize_word(tok: &str) -> Result<Vec<(Option<char>, bool)>, String> {
    let mut res = Vec::new(); let mut in_paren = false;
    for ch in tok.chars() {
        match ch {
            '(' => in_paren = true,
            ')' => in_paren = false,
            '.' => res.push((None, true)),
            c if c.is_ascii_alphabetic() => res.push((Some(c), in_paren)),
            c => return Err(format!("Invalid character \"{}\" in word \"{}\"", c, tok)),
        }
    }
    Ok(res)
}

pub fn replay_game(parsed: &Parsed, lex: &Lexicon) -> Replay {
    let mut players: Vec<Option<(String, String)>> = parsed.players.iter().take(2).cloned().collect();
    let mut warnings: Vec<String> = parsed.errors.iter().map(|e| e.1.clone()).collect();
    let mut errors: Vec<(usize, String)> = vec![];
    let mut turns: Vec<Turn> = vec![]; let mut adjustments = vec![]; let mut states: Vec<Board> = vec![];
    let mut board = Board::new(); let mut cum = [0i32; 2];
    let mut stopped_at: Option<usize> = None;
    for ev in &parsed.events {
        if stopped_at.is_some() { break; }
        let mut p: i32 = players.iter().position(|x| x.as_ref().map_or(false, |q| q.0 == ev.nick)).map_or(-1, |i| i as i32);
        if p < 0 { if players.len() < 2 { players.push(Some((ev.nick.clone(), ev.nick.clone()))); p = players.len() as i32 - 1; } }
        if p < 0 { errors.push((ev.line, format!("Unknown player \"{}\"", ev.nick))); continue; }
        let p = p as usize;
        cum[p] = ev.cum;
        let mk = |kind: TKind| Turn { idx: turns.len(), player: p, nick: ev.nick.clone(), rack: ev.rack.clone(), kind, pos: None, dir: 0, row: 0, col: 0, word: None, placed: vec![], score: ev.score, engine_score: None, cum, phony: false, bingo: false, words: vec![], exchanged: None, warnings: vec![], invalid_words: vec![] };
        match ev.kind {
            EvKind::Play => {
                let (prow, pcol, pdir) = parse_pos(&ev.pos).unwrap();
                let toks = match tokenize_word(&ev.word_tok) { Ok(t) => t, Err(e) => { errors.push((ev.line, e)); stopped_at = Some(turns.len()); break; } };
                let (dr, dc) = if pdir == b'V' { (1, 0) } else { (0, 1) };
                let mut placed: Vec<Placed> = vec![]; let mut word = String::new(); let mut bad: Option<String> = None;
                for (i, (tch, through)) in toks.iter().enumerate() {
                    if bad.is_some() { break; }
                    let (r, c) = (prow + dr * i as i32, pcol + dc * i as i32);
                    if r < 0 || c < 0 || r >= SIZE as i32 || c >= SIZE as i32 { bad = Some(format!("word runs off the board at {}", ev.pos)); break; }
                    let (ru, cu) = (r as usize, c as usize);
                    if !board.is_empty(ru, cu) {
                        let bch = board.ch(ru, cu).unwrap();
                        if let Some(t) = tch { if t.to_ascii_uppercase() != bch.to_ascii_uppercase() { bad = Some(format!("letter {} conflicts with {} already on the board ({})", t, bch, pos_string(r, c, b'H'))); } }
                        word.push(bch);
                    } else {
                        if *through || tch.is_none() { bad = Some(format!("through-tile marker on an empty square at {}", ev.pos)); break; }
                        let t = tch.unwrap();
                        placed.push(Placed { r: ru, c: cu, ch: t.to_ascii_uppercase() as u8 - b'A' + 1, blank: t.is_ascii_lowercase() });
                        word.push(t);
                    }
                }
                if let Some(b) = bad { errors.push((ev.line, b)); stopped_at = Some(turns.len()); break; }
                let sc = match score_move(&board, &placed, pdir) { Ok(s) => s, Err(e) => { errors.push((ev.line, format!("Illegal play {} {}: {}", ev.pos, ev.word_tok, e))); stopped_at = Some(turns.len()); break; } };
                let mut t = mk(TKind::Play);
                t.pos = Some(ev.pos.clone()); t.dir = pdir; t.row = prow; t.col = pcol; t.word = Some(word); t.placed = placed.clone();
                t.engine_score = Some(sc.score); t.bingo = sc.bingo; t.words = sc.words.clone();
                if sc.score != ev.score { t.warnings.push(format!("Score mismatch: GCG says {}, rules give {}", ev.score, sc.score)); }
                if let Some(rk) = &ev.rack {
                    let mut need = [0i8; 27]; for x in &placed { need[if x.blank { 26 } else { (x.ch - 1) as usize }] += 1; }
                    let mut have = [0i8; 27]; for ch in rk.chars() { have[if ch == '?' { 26 } else { (ch as u8 - b'A') as usize }] += 1; }
                    let mut miss = String::new();
                    for i in 0..27 { if need[i] > have[i] { miss.push(if i == 26 { '?' } else { (b'A' + i as u8) as char }); } }
                    if !miss.is_empty() { t.warnings.push(format!("Rack {} does not contain tiles used ({})", rk, miss)); }
                } else { t.warnings.push("Rack not given for this turn: cannot analyse alternatives".into()); }
                let bad: Vec<String> = sc.words.iter().filter(|w| !lex.has_word(&w.word)).map(|w| w.word.to_uppercase()).collect();
                if !bad.is_empty() { t.warnings.push(format!("Not in {}: {}", lex.name, bad.join(", "))); t.invalid_words = bad; }
                states.push(board.clone());
                for x in &placed { board.place(x.r, x.c, x.ch, x.blank); }
                turns.push(t);
            }
            EvKind::Exchange | EvKind::Pass => {
                states.push(board.clone());
                let mut t = mk(if ev.kind == EvKind::Exchange { TKind::Exchange } else { TKind::Pass });
                t.score = 0; t.exchanged = ev.exchanged.clone();
                turns.push(t);
            }
            EvKind::LostChallenge => {
                let ok = turns.last().map_or(false, |l| l.kind == TKind::Play && l.player == p && !l.phony);
                if ok {
                    let l = turns.last_mut().unwrap(); l.phony = true; l.cum = cum;
                    for x in &l.placed { board.remove(x.r, x.c); }
                } else { warnings.push("Lost-challenge line without a preceding play by the same player".into()); }
            }
            _ => {
                let kind = match ev.kind { EvKind::ChallengeBonus => "challengeBonus", EvKind::TimePenalty => "timePenalty", EvKind::EndRack => "endRack", _ => "adjustment" };
                adjustments.push(Adjustment { player: p, kind: kind.into(), value: ev.score, line: ev.line, after_turn: turns.len() as i64 - 1, end_rack: ev.end_rack.clone() });
                if let Some(l) = turns.last_mut() { l.cum = cum; }
            }
        }
    }
    Replay { players, pragmas: parsed.pragmas.clone(), turns, adjustments, warnings, errors, stopped_at, final_scores: cum, states }
}

pub fn unseen_counts(board: &Board, rack: &[i8; 27]) -> [i16; 27] {
    let bc = board.tile_counts(); let mut un = TILE_COUNTS;
    for i in 0..27 { un[i] -= bc[i] + rack[i] as i16; }
    un
}
