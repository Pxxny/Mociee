use std::sync::OnceLock;

pub const SIZE: usize = 15;
pub const CENTER: usize = 7;
pub const BLANK: usize = 26;
pub const TILE_COUNTS: [i16; 27] = [9, 2, 2, 4, 12, 2, 3, 2, 9, 1, 1, 4, 2, 6, 8, 2, 1, 6, 4, 6, 4, 2, 2, 1, 2, 1, 2];
pub const TILE_VALUES: [i32; 27] = [1, 3, 3, 2, 1, 4, 2, 4, 1, 8, 5, 1, 3, 1, 1, 3, 10, 1, 1, 1, 1, 4, 4, 8, 4, 10, 0];

pub fn is_vowel(i: usize) -> bool { matches!(i, 0 | 4 | 8 | 14 | 20) }

const ROWS_TOP: [&str; 8] = [
    "T..d...T...d..T",
    ".D...t...t...D.",
    "..D...d.d...D..",
    "d..D...d...D..d",
    "....D.....D....",
    ".t...t...t...t.",
    "..d...d.d...d..",
    "T..d...D...d..T",
];

/// 0 none, 1 DL, 2 TL, 3 DW, 4 TW
pub fn premium() -> &'static [u8; 225] {
    static P: OnceLock<[u8; 225]> = OnceLock::new();
    P.get_or_init(|| {
        let mut rows: Vec<&str> = ROWS_TOP.to_vec();
        for r in (0..7).rev() { rows.push(ROWS_TOP[r]); }
        let mut p = [0u8; 225];
        for (r, row) in rows.iter().enumerate() {
            for (c, ch) in row.chars().enumerate() {
                p[r * SIZE + c] = match ch { 'd' => 1, 't' => 2, 'D' => 3, 'T' => 4, _ => 0 };
            }
        }
        p
    })
}
