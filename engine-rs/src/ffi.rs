// C ABI for WebAssembly (no wasm-bindgen needed). JS glue: src/engine/wasm-engine.js
use crate::lexicon::Lexicon;
use crate::review::{begin, Session, Thresholds};
use std::cell::RefCell;

thread_local! {
    static LEX: RefCell<Option<Lexicon>> = RefCell::new(None);
    static SESSION: RefCell<Option<Session>> = RefCell::new(None);
    static OUT: RefCell<Vec<u8>> = RefCell::new(Vec::new());
}

unsafe fn text<'a>(ptr: *const u8, len: usize) -> &'a str { std::str::from_utf8_unchecked(std::slice::from_raw_parts(ptr, len)) }
fn set_out(s: String) -> usize { OUT.with(|o| { *o.borrow_mut() = s.into_bytes(); o.borrow().len() }) }

#[no_mangle] pub extern "C" fn alloc(len: usize) -> *mut u8 { let mut v = Vec::<u8>::with_capacity(len.max(1)); let p = v.as_mut_ptr(); std::mem::forget(v); p }
#[no_mangle] pub unsafe extern "C" fn dealloc(ptr: *mut u8, len: usize) { drop(Vec::from_raw_parts(ptr, 0, len.max(1))); }
#[no_mangle] pub extern "C" fn out_ptr() -> *const u8 { OUT.with(|o| o.borrow().as_ptr()) }

/// Returns the number of words, or -1 on failure.
#[no_mangle] pub unsafe extern "C" fn load_lexicon(name_ptr: *const u8, name_len: usize, text_ptr: *const u8, text_len: usize) -> i32 {
    match Lexicon::from_text(text(name_ptr, name_len), text(text_ptr, text_len)) {
        Ok(l) => { let n = l.size as i32; LEX.with(|x| *x.borrow_mut() = Some(l)); n }
        Err(_) => -1,
    }
}

/// Parses + replays a GCG. Returns the number of turns, or -1 if no lexicon is loaded.
#[no_mangle] pub unsafe extern "C" fn begin_game(gcg_ptr: *const u8, gcg_len: usize, best: f64, excellent: f64, good: f64, inaccuracy: f64, mistake: f64, tau: f64) -> i32 {
    let th = Thresholds { best, excellent, good, inaccuracy, mistake, tau };
    LEX.with(|l| match l.borrow().as_ref() {
        None => -1,
        Some(lex) => { let s = begin(text(gcg_ptr, gcg_len), lex, th); let n = s.n_turns() as i32; SESSION.with(|x| *x.borrow_mut() = Some(s)); n }
    })
}
/// Writes the JSON into the out buffer and returns its length.
#[no_mangle] pub extern "C" fn meta_json() -> usize { SESSION.with(|s| set_out(s.borrow().as_ref().map(|x| x.meta_json()).unwrap_or_else(|| "null".into()))) }
#[no_mangle] pub extern "C" fn turn_json(i: usize) -> usize {
    let r = LEX.with(|l| SESSION.with(|s| match (l.borrow().as_ref(), s.borrow().as_ref()) { (Some(lex), Some(ses)) if i < ses.n_turns() => ses.turn_json(i, lex), _ => "null".into() }));
    set_out(r)
}
