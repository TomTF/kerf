//! The same work for many things, on all cores where there are any.

/// `f` of each, in the order they came.
pub fn each<T: Sync, R: Send>(all: &[T], f: impl Fn(&T) -> R + Sync) -> Vec<R> {
    #[cfg(not(target_arch = "wasm32"))]
    {
        use std::sync::atomic::{AtomicUsize, Ordering};
        // The language is one of the thread's own.
        let lang = kerf_i18n::lang();
        let n = std::thread::available_parallelism().map_or(1, |n| n.get().min(8));
        if n > 1 && all.len() > 1 {
            let next = AtomicUsize::new(0);
            let work = || {
                kerf_i18n::scoped(lang, || {
                    let mut out = vec![];
                    loop {
                        let i = next.fetch_add(1, Ordering::Relaxed);
                        let Some(x) = all.get(i) else { return out };
                        out.push((i, f(x)));
                    }
                })
            };
            let mut out: Vec<(usize, R)> = std::thread::scope(|s| {
                let hands: Vec<_> = (0..n.min(all.len())).map(|_| s.spawn(work)).collect();
                (hands.into_iter())
                    .flat_map(|h| h.join().unwrap_or_else(|e| std::panic::resume_unwind(e)))
                    .collect()
            });
            out.sort_by_key(|o| o.0);
            return out.into_iter().map(|o| o.1).collect();
        }
    }
    all.iter().map(f).collect()
}
