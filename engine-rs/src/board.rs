use crate::consts::*;

#[derive(Clone)]
pub struct Board {
    pub letters: [u8; 225],
    pub blank: [u8; 225],
    pub count: u32,
}

impl Board {
    pub fn new() -> Board { Board { letters: [0; 225], blank: [0; 225], count: 0 } }
    #[inline] pub fn inb(&self, r: i32, c: i32) -> bool { r >= 0 && c >= 0 && (r as usize) < SIZE && (c as usize) < SIZE }
    #[inline] pub fn is_empty(&self, r: usize, c: usize) -> bool { self.letters[r * SIZE + c] == 0 }
    #[inline] pub fn is_board_empty(&self) -> bool { self.count == 0 }
    pub fn place(&mut self, r: usize, c: usize, letter1: u8, is_blank: bool) {
        let i = r * SIZE + c;
        if self.letters[i] == 0 { self.count += 1; }
        self.letters[i] = letter1;
        self.blank[i] = is_blank as u8;
    }
    pub fn remove(&mut self, r: usize, c: usize) {
        let i = r * SIZE + c;
        if self.letters[i] != 0 { self.count -= 1; }
        self.letters[i] = 0; self.blank[i] = 0;
    }
    pub fn transposed(&self) -> Board {
        let mut t = Board::new();
        t.count = self.count;
        for r in 0..SIZE { for c in 0..SIZE {
            t.letters[c * SIZE + r] = self.letters[r * SIZE + c];
            t.blank[c * SIZE + r] = self.blank[r * SIZE + c];
        } }
        t
    }
    /// uppercase = natural tile, lowercase = blank
    pub fn ch(&self, r: usize, c: usize) -> Option<char> {
        let i = r * SIZE + c; let l = self.letters[i];
        if l == 0 { return None; }
        let ch = (b'A' + l - 1) as char;
        Some(if self.blank[i] != 0 { ch.to_ascii_lowercase() } else { ch })
    }
    pub fn tile_counts(&self) -> [i16; 27] {
        let mut cnt = [0i16; 27];
        for i in 0..225 { if self.letters[i] != 0 { cnt[if self.blank[i] != 0 { 26 } else { (self.letters[i] - 1) as usize }] += 1; } }
        cnt
    }
}
