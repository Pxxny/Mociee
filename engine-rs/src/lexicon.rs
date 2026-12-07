pub const TERM: u32 = 1 << 26;

pub struct Lexicon {
    pub name: String,
    pub mask: Vec<u32>,
    pub first: Vec<u32>,
    pub size: usize,
}

impl Lexicon {
    pub fn from_text(name: &str, text: &str) -> Result<Lexicon, String> {
        let mut list: Vec<String> = Vec::new();
        for line in text.split('\n') {
            let w = line.trim().to_uppercase();
            if w.len() >= 2 && w.len() <= 15 && w.bytes().all(|b| b.is_ascii_uppercase()) { list.push(w); }
        }
        if list.is_empty() { return Err(format!("Lexicon {} is empty or has no valid words", name)); }
        list.sort();
        list.dedup();
        let words: Vec<&[u8]> = list.iter().map(|s| s.as_bytes()).collect();
        let mut qlo: Vec<u32> = vec![0];
        let mut qhi: Vec<u32> = vec![words.len() as u32];
        let mut qd: Vec<u32> = vec![0];
        let mut mask: Vec<u32> = Vec::new();
        let mut first: Vec<u32> = Vec::new();
        let mut i = 0;
        while i < qlo.len() {
            let mut lo = qlo[i] as usize;
            let hi = qhi[i] as usize;
            let d = qd[i] as usize;
            let mut m = 0u32;
            if words[lo].len() == d { m |= TERM; lo += 1; }
            first.push(qlo.len() as u32);
            let mut j = lo;
            while j < hi {
                let c = words[j][d] - b'A';
                let mut k = j + 1;
                while k < hi && words[k][d] - b'A' == c { k += 1; }
                m |= 1 << c;
                qlo.push(j as u32); qhi.push(k as u32); qd.push((d + 1) as u32);
                j = k;
            }
            mask.push(m);
            i += 1;
        }
        Ok(Lexicon { name: name.to_string(), mask, first, size: words.len() })
    }

    #[inline]
    pub fn child(&self, node: u32, c: u32) -> Option<u32> {
        let m = self.mask[node as usize];
        if (m >> c) & 1 == 0 { return None; }
        Some(self.first[node as usize] + (m & ((1u32 << c) - 1)).count_ones())
    }
    #[inline]
    pub fn is_terminal(&self, node: u32) -> bool { self.mask[node as usize] & TERM != 0 }

    pub fn has_word(&self, w: &str) -> bool {
        let w = w.to_uppercase();
        if w.len() < 2 { return false; }
        let mut n = 0u32;
        for b in w.bytes() {
            if !b.is_ascii_uppercase() { return false; }
            match self.child(n, (b - b'A') as u32) { Some(k) => n = k, None => return false }
        }
        self.is_terminal(n)
    }
}
