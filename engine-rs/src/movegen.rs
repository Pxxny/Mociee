// Appel-Jacobson move generation on the compact trie (mirrors src/engine/movegen.js step for step,
// so candidate order - and therefore tie-breaking - is identical).
use crate::board::Board;
use crate::consts::*;
use crate::lexicon::{Lexicon, TERM};
use crate::scoring::Placed;

const ALL: u32 = 0x3ff_ffff;

#[derive(Clone, Debug)]
pub struct Move {
    pub dir: u8, pub row: i32, pub col: i32, pub word: String, pub pmask: u32,
    pub score: i32, pub used: String, pub bingo: bool, pub n_tiles: u32,
}

struct Cross { mask: [u32; 225], sum: [i32; 225], has: [bool; 225] }

fn cross_info(b: &Board, lex: &Lexicon) -> Cross {
    let mut x = Cross { mask: [ALL; 225], sum: [0; 225], has: [false; 225] };
    for r in 0..SIZE { for c in 0..SIZE {
        if !b.is_empty(r, c) { continue; }
        let mut up = r; while up > 0 && !b.is_empty(up - 1, c) { up -= 1; }
        let mut dn = r; while dn < SIZE - 1 && !b.is_empty(dn + 1, c) { dn += 1; }
        if up == r && dn == r { continue; }
        let i = r * SIZE + c; x.has[i] = true;
        let mut node = Some(0u32); let mut s = 0i32; let mut m = 0u32;
        let mut k = up;
        while k < r && node.is_some() {
            let j = k * SIZE + c;
            node = lex.child(node.unwrap(), (b.letters[j] - 1) as u32);
            s += if b.blank[j] != 0 { 0 } else { TILE_VALUES[(b.letters[j] - 1) as usize] };
            k += 1;
        }
        for k in (r + 1)..=dn { let j = k * SIZE + c; s += if b.blank[j] != 0 { 0 } else { TILE_VALUES[(b.letters[j] - 1) as usize] }; }
        if let Some(nd) = node {
            for xl in 0..26u32 {
                let mut n = match lex.child(nd, xl) { Some(n) => Some(n), None => continue };
                let mut k = r + 1;
                while k <= dn && n.is_some() { n = lex.child(n.unwrap(), (b.letters[k * SIZE + c] - 1) as u32); k += 1; }
                if let Some(nn) = n { if lex.mask[nn as usize] & TERM != 0 { m |= 1 << xl; } }
            }
        }
        x.mask[i] = m; x.sum[i] = s;
    } }
    x
}

struct Gen<'a> {
    b: &'a Board, lex: &'a Lexicon, rack: [i8; 27], cross: Cross, transposed: bool, empty: bool,
    wl: [i8; 16], wb: [u8; 16], wp: [u8; 16], r: usize, anchor: usize, start_col: usize, out: &'a mut Vec<Move>,
}

impl<'a> Gen<'a> {
    fn is_anchor(&self, rr: usize, cc: usize) -> bool {
        let b = self.b;
        if !b.is_empty(rr, cc) { return false; }
        if self.empty { return rr == CENTER && cc == CENTER; }
        (rr > 0 && !b.is_empty(rr - 1, cc)) || (rr < SIZE - 1 && !b.is_empty(rr + 1, cc)) ||
            (cc > 0 && !b.is_empty(rr, cc - 1)) || (cc < SIZE - 1 && !b.is_empty(rr, cc + 1))
    }

    fn record(&mut self, end_col: usize) {
        let len = end_col - self.start_col;
        if len < 2 { return; }
        let (mut sum, mut mult, mut cross, mut placed, mut pmask) = (0i32, 1i32, 0i32, 0u32, 0u32);
        let mut word = String::new(); let mut used: Vec<u8> = Vec::new();
        for k in 0..len {
            let col = self.start_col + k; let idx = self.r * SIZE + col;
            let letter = self.wl[k] as usize; let ch = (b'A' + letter as u8) as char;
            if self.wp[k] != 0 {
                placed += 1; pmask |= 1 << k;
                let lv = if self.wb[k] != 0 { 0 } else { TILE_VALUES[letter] };
                let (mut v, mut wm) = (lv, 1);
                match premium()[idx] { 1 => v *= 2, 2 => v *= 3, 3 => wm = 2, 4 => wm = 3, _ => {} }
                sum += v; mult *= wm;
                if self.cross.has[idx] { cross += (self.cross.sum[idx] + v) * wm; }
                if self.wb[k] != 0 { word.push(ch.to_ascii_lowercase()); used.push(b'?'); } else { word.push(ch); used.push(ch as u8); }
            } else {
                sum += if self.wb[k] != 0 { 0 } else { TILE_VALUES[letter] };
                word.push(if self.wb[k] != 0 { ch.to_ascii_lowercase() } else { ch });
            }
        }
        if placed == 0 { return; }
        if self.transposed && placed == 1 {
            let k = pmask.trailing_zeros() as usize;
            if self.cross.has[self.r * SIZE + self.start_col + k] { return; }
        }
        let score = sum * mult + cross + if placed == 7 { 50 } else { 0 };
        used.sort();
        self.out.push(Move {
            dir: if self.transposed { b'V' } else { b'H' },
            row: if self.transposed { self.start_col as i32 } else { self.r as i32 },
            col: if self.transposed { self.r as i32 } else { self.start_col as i32 },
            word, pmask, score, used: String::from_utf8(used).unwrap(), bingo: placed == 7, n_tiles: placed,
        });
    }

    fn extend_right(&mut self, node: u32, col: usize) {
        let k = col - self.start_col;
        if col >= SIZE || self.b.is_empty(self.r, col) {
            if col > self.anchor && self.lex.mask[node as usize] & TERM != 0 { self.record(col); }
            if col >= SIZE { return; }
            let mut avail = self.cross.mask[self.r * SIZE + col] & self.lex.mask[node as usize] & ALL;
            while avail != 0 {
                let low = avail & avail.wrapping_neg(); avail ^= low;
                let x = 31 - low.leading_zeros();
                let n = self.lex.child(node, x).unwrap();
                self.wl[k] = x as i8; self.wp[k] = 1;
                if self.rack[x as usize] > 0 { self.rack[x as usize] -= 1; self.wb[k] = 0; self.extend_right(n, col + 1); self.rack[x as usize] += 1; }
                if self.rack[BLANK] > 0 { self.rack[BLANK] -= 1; self.wb[k] = 1; self.extend_right(n, col + 1); self.rack[BLANK] += 1; }
            }
        } else {
            let i = self.r * SIZE + col;
            if let Some(n) = self.lex.child(node, (self.b.letters[i] - 1) as u32) {
                self.wl[k] = (self.b.letters[i] - 1) as i8; self.wp[k] = 0; self.wb[k] = self.b.blank[i];
                self.extend_right(n, col + 1);
            }
        }
    }

    fn left_part(&mut self, node: u32, k: usize, limit: usize) {
        self.start_col = self.anchor - k;
        self.extend_right(node, self.anchor);
        if k >= limit { return; }
        let mut avail = self.lex.mask[node as usize] & ALL;
        while avail != 0 {
            let low = avail & avail.wrapping_neg(); avail ^= low;
            let x = 31 - low.leading_zeros();
            let n = self.lex.child(node, x).unwrap();
            self.wl[k] = x as i8; self.wp[k] = 1;
            if self.rack[x as usize] > 0 { self.rack[x as usize] -= 1; self.wb[k] = 0; self.left_part(n, k + 1, limit); self.rack[x as usize] += 1; }
            if self.rack[BLANK] > 0 { self.rack[BLANK] -= 1; self.wb[k] = 1; self.left_part(n, k + 1, limit); self.rack[BLANK] += 1; }
        }
    }

    fn run(&mut self) {
        for r in 0..SIZE {
            self.r = r;
            for anchor in 0..SIZE {
                self.anchor = anchor;
                if !self.is_anchor(r, anchor) { continue; }
                if anchor > 0 && !self.b.is_empty(r, anchor - 1) {
                    let mut s = anchor; while s > 0 && !self.b.is_empty(r, s - 1) { s -= 1; }
                    let mut node = Some(0u32);
                    for c in s..anchor {
                        let i = r * SIZE + c;
                        node = self.lex.child(node.unwrap(), (self.b.letters[i] - 1) as u32);
                        if node.is_none() { break; }
                        self.wl[c - s] = (self.b.letters[i] - 1) as i8; self.wp[c - s] = 0; self.wb[c - s] = self.b.blank[i];
                    }
                    if let Some(n) = node { self.start_col = s; self.extend_right(n, anchor); }
                } else {
                    let mut limit = 0usize; let mut c = anchor as i32 - 1;
                    while c >= 0 && self.b.is_empty(r, c as usize) && !self.is_anchor(r, c as usize) { limit += 1; c -= 1; }
                    self.left_part(0, 0, limit.min(7));
                }
            }
        }
    }
}

fn gen_dir(b: &Board, rack: &[i8; 27], lex: &Lexicon, transposed: bool, out: &mut Vec<Move>) {
    let cross = cross_info(b, lex);
    let mut g = Gen { b, lex, rack: *rack, cross, transposed, empty: b.is_board_empty(), wl: [0; 16], wb: [0; 16], wp: [0; 16], r: 0, anchor: 0, start_col: 0, out };
    g.run();
}

pub fn generate_moves(board: &Board, rack: &[i8; 27], lex: &Lexicon) -> Vec<Move> {
    let mut out = Vec::new();
    gen_dir(board, rack, lex, false, &mut out);
    if !board.is_board_empty() { gen_dir(&board.transposed(), rack, lex, true, &mut out); }
    out
}

pub fn move_placed(m: &Move) -> Vec<Placed> {
    let (dr, dc) = if m.dir == b'V' { (1, 0) } else { (0, 1) };
    let mut v = Vec::new();
    for (k, w) in m.word.chars().enumerate() {
        if m.pmask & (1 << k) != 0 {
            v.push(Placed { r: (m.row + dr * k as i32) as usize, c: (m.col + dc * k as i32) as usize, ch: w.to_ascii_uppercase() as u8 - b'A' + 1, blank: w.is_ascii_lowercase() });
        }
    }
    v
}
