use crate::board::Board;
use crate::consts::*;
use std::collections::HashSet;

#[derive(Clone, Debug)]
pub struct Placed { pub r: usize, pub c: usize, pub ch: u8, pub blank: bool }

#[derive(Clone, Debug)]
pub struct ScoreWord { pub word: String, pub score: i32, pub main: bool, pub r: i32, pub c: i32, pub dir: u8 }

pub struct ScoreResult { pub score: i32, pub words: Vec<ScoreWord>, pub bingo: bool, pub dir: u8, pub row: i32, pub col: i32, pub main_word: String }

pub fn pos_string(row: i32, col: i32, dir: u8) -> String {
    let col_l = (b'A' + col as u8) as char; let row_n = row + 1;
    if dir == b'H' { format!("{}{}", row_n, col_l) } else { format!("{}{}", col_l, row_n) }
}

/// "8D" -> row 7 col 3 horizontal, "D8" -> vertical
pub fn parse_pos(s: &str) -> Option<(i32, i32, u8)> {
    let b = s.as_bytes();
    if b.is_empty() { return None; }
    let is_col = |x: u8| (b'A'..=b'O').contains(&x.to_ascii_uppercase());
    if b[0].is_ascii_digit() {
        let last = *b.last().unwrap();
        if !is_col(last) || b.len() < 2 || b.len() > 3 { return None; }
        let num = &s[..s.len() - 1];
        if !num.bytes().all(|x| x.is_ascii_digit()) { return None; }
        return Some((num.parse::<i32>().ok()? - 1, (last.to_ascii_uppercase() - b'A') as i32, b'H'));
    }
    if is_col(b[0]) {
        let num = &s[1..];
        if num.is_empty() || num.len() > 2 || !num.bytes().all(|x| x.is_ascii_digit()) { return None; }
        return Some((num.parse::<i32>().ok()? - 1, (b[0].to_ascii_uppercase() - b'A') as i32, b'V'));
    }
    None
}

struct Span { word: String, len: usize, score: i32, r: i32, c: i32 }

fn span(b: &Board, fresh: &HashSet<usize>, r: i32, c: i32, d: u8) -> Span {
    let (dr, dc) = if d == b'V' { (1, 0) } else { (0, 1) };
    let (mut r0, mut c0) = (r, c);
    while b.inb(r0 - dr, c0 - dc) && !b.is_empty((r0 - dr) as usize, (c0 - dc) as usize) { r0 -= dr; c0 -= dc; }
    let (mut sum, mut mult, mut len) = (0i32, 1i32, 0usize);
    let mut word = String::new();
    let (mut rr, mut cc) = (r0, c0);
    while b.inb(rr, cc) && !b.is_empty(rr as usize, cc as usize) {
        let i = rr as usize * SIZE + cc as usize;
        let mut v = if b.blank[i] != 0 { 0 } else { TILE_VALUES[(b.letters[i] - 1) as usize] };
        if fresh.contains(&i) {
            match premium()[i] { 1 => v *= 2, 2 => v *= 3, 3 => mult *= 2, 4 => mult *= 3, _ => {} }
        }
        sum += v; word.push(b.ch(rr as usize, cc as usize).unwrap()); rr += dr; cc += dc; len += 1;
    }
    Span { word, len, score: sum * mult, r: r0, c: c0 }
}

pub fn score_move(board: &Board, placed: &[Placed], dir: u8) -> Result<ScoreResult, String> {
    if placed.is_empty() { return Err("no tiles placed".into()); }
    let mut b = board.clone();
    let mut fresh = HashSet::new();
    for t in placed {
        if !b.is_empty(t.r, t.c) { return Err(format!("square {},{} already occupied", t.r + 1, t.c + 1)); }
        b.place(t.r, t.c, t.ch, t.blank);
        fresh.insert(t.r * SIZE + t.c);
    }
    let mut d = dir;
    if placed.len() == 1 {
        let t = &placed[0];
        let h = span(&b, &fresh, t.r as i32, t.c as i32, b'H');
        let v = span(&b, &fresh, t.r as i32, t.c as i32, b'V');
        if h.len < 2 && v.len < 2 { return Err("single tile forms no word".into()); }
        d = if h.len >= 2 { b'H' } else { b'V' };
    }
    let first = &placed[0];
    let main = span(&b, &fresh, first.r as i32, first.c as i32, d);
    for t in placed {
        let (tr, tc) = (t.r as i32, t.c as i32);
        let in_line = if d == b'H' { tr == main.r && tc >= main.c && tc < main.c + main.len as i32 }
                      else { tc == main.c && tr >= main.r && tr < main.r + main.len as i32 };
        if !in_line { return Err("tiles are not in one contiguous line".into()); }
    }
    if main.len < 2 { return Err("main word shorter than 2 letters".into()); }
    let mut words = vec![ScoreWord { word: main.word.clone(), score: main.score, main: true, r: main.r, c: main.c, dir: d }];
    let mut touches = main.len > placed.len();
    let cd = if d == b'H' { b'V' } else { b'H' };
    for t in placed {
        let w = span(&b, &fresh, t.r as i32, t.c as i32, cd);
        if w.len >= 2 { words.push(ScoreWord { word: w.word, score: w.score, main: false, r: w.r, c: w.c, dir: cd }); touches = true; }
    }
    if board.is_board_empty() {
        if !fresh.contains(&(CENTER * SIZE + CENTER)) { return Err("first move must cover the centre square".into()); }
    } else if !touches { return Err("play is not connected to existing tiles".into()); }
    let bingo = placed.len() == 7;
    let score: i32 = words.iter().map(|w| w.score).sum::<i32>() + if bingo { 50 } else { 0 };
    Ok(ScoreResult { score, words, bingo, dir: d, row: main.r, col: main.c, main_word: main.word })
}
