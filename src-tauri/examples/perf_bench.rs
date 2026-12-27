//! Deterministic Rust performance benchmark for P0-5 (searchidx + theme bootstrap).
//! Compiled via `cargo build --release --manifest-path src-tauri/Cargo.toml --example perf_bench`
//! so it inherits `src-tauri/Cargo.toml`'s exact `[profile.release]` and per-crate overrides
//! without adding any bytes to the production `notemd` binary.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;

use notemd_lib::themes::commands::{bootstrap_themes_in_dir, ensure_theme_compiled_in_dir};
use searchidx::{ScanOptions, SearchIndex};

fn percentile(sorted: &[f64], p: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    let idx = ((sorted.len() as f64 - 1.0) * p).round() as usize;
    sorted[idx.min(sorted.len() - 1)]
}

fn generate_corpus(vault: &Path, count: usize) {
    let dirs = ["notes", "projects", "meetings", "research", "daily", "archive"];
    for d in dirs {
        fs::create_dir_all(vault.join(d)).expect("create corpus subdir");
    }
    let topics_zh = [
        "性能优化与索引构建",
        "跨平台快捷键与原生菜单",
        "会议纪要与行动项追踪",
        "富文本编辑器渲染缓存",
        "知识库同步与版本历史",
        "主题编译与排版规范",
    ];
    let topics_en = [
        "performance profiling and index latency",
        "cross-platform keyboard shortcuts and native menus",
        "meeting transcripts and action item tracking",
        "rich editor viewport lazy rendering cache",
        "vault synchronization and git history diff",
        "theme stylesheet compilation and typography",
    ];

    for i in 0..count {
        let dir = dirs[i % dirs.len()];
        let t_zh = topics_zh[i % topics_zh.len()];
        let t_en = topics_en[(i / 3) % topics_en.len()];
        let file = vault.join(dir).join(format!("doc-{i:04}.md"));
        let mut body = String::with_capacity(4096);
        body.push_str(&format!(
            "---\ntitle: 文档 {i:04} {t_zh}\ntags: [perf, topic-{}, release-2026]\n---\n\n",
            i % 12
        ));
        body.push_str(&format!("# 文档 {i:04}：{t_zh}\n\n"));
        for p in 0..6 {
            body.push_str(&format!(
                "## 第 {} 节 {}\n\n第 {i} 篇笔记记录了关于 {} 的实验细节（批次 {}），同时对比 {} 在大知识库场景下的检索召回率与延迟预算。关键词：searchidx、rusqlite、jieba、lightningcss、viewport-cache-{}.\n\n",
                p + 1,
                t_en,
                t_zh,
                p,
                t_en,
                i % 37
            ));
        }
        body.push_str("```rust\nfn hot_loop(n: usize) -> usize { (0..n).map(|x| x.wrapping_mul(31)).sum() }\n```\n");
        fs::write(&file, body).expect("write corpus doc");
    }
}

fn bench_searchidx() -> serde_json::Value {
    let dir = tempfile::tempdir().expect("tempdir");
    let vault = dir.path().join("vault");
    let db = dir.path().join("index.db");
    fs::create_dir_all(&vault).expect("mkdir vault");
    let file_count = 1200usize;
    generate_corpus(&vault, file_count);

    let opts = ScanOptions::default();
    let mut idx = SearchIndex::open_at(&vault, &db, "perf-v1").expect("open search index");

    let t0 = Instant::now();
    let stats = idx.rebuild(&opts).expect("rebuild search index");
    let build_ms = t0.elapsed().as_secs_f64() * 1000.0;

    let queries = [
        "性能优化",
        "索引构建 延迟",
        "快捷键 原生菜单",
        "会议纪要 行动项",
        "富文本 渲染缓存",
        "知识库 同步 历史",
        "performance profiling",
        "viewport lazy rendering",
        "lightningcss typography",
        "searchidx rusqlite",
        "viewport-cache-17",
        "\"git history diff\"",
    ];

    // Warmup
    for q in &queries {
        let _ = idx.search(q, 25).expect("warmup query");
    }

    let mut samples_ms = Vec::with_capacity(queries.len() * 10);
    let mut total_hits = 0usize;
    for _ in 0..10 {
        for q in &queries {
            let qt0 = Instant::now();
            let (hits, _route) = idx.search(q, 25).expect("bench query");
            samples_ms.push(qt0.elapsed().as_secs_f64() * 1000.0);
            total_hits += hits.len();
        }
    }
    samples_ms.sort_by(|a, b| a.total_cmp(b));
    let mean_ms = samples_ms.iter().sum::<f64>() / samples_ms.len() as f64;

    serde_json::json!({
        "corpus_files": file_count,
        "indexed_files": stats.files_indexed,
        "build_ms": (build_ms * 100.0).round() / 100.0,
        "query_samples": samples_ms.len(),
        "query_total_hits": total_hits,
        "query_p50_ms": (percentile(&samples_ms, 0.50) * 1000.0).round() / 1000.0,
        "query_p95_ms": (percentile(&samples_ms, 0.95) * 1000.0).round() / 1000.0,
        "query_mean_ms": (mean_ms * 1000.0).round() / 1000.0,
    })
}

fn prepare_themes_dir(dir: &Path, res_themes: &Path) -> Vec<String> {
    let compiled = dir.join(".compiled");
    fs::create_dir_all(&compiled).expect("mkdir .compiled");
    let default_css = fs::read_to_string(res_themes.join("default.css")).expect("read default.css");
    let effie_css = fs::read_to_string(res_themes.join("effie.css")).expect("read effie.css");

    fs::write(dir.join("default.css"), &default_css).expect("write default.css");
    fs::write(dir.join("effie.css"), &effie_css).expect("write effie.css");
    let mut ids = vec!["default".to_string(), "effie".to_string()];
    for i in 1..=4 {
        let id = format!("custom-{i}");
        let variant = format!(
            "/* Custom theme {i} */\n{}\n#write p {{ letter-spacing: 0.0{}em; }}\n",
            default_css, i
        );
        fs::write(dir.join(format!("{id}.css")), variant).expect("write custom theme");
        ids.push(id);
    }
    ids
}

fn bench_themes_bootstrap() -> serde_json::Value {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let res_themes = manifest_dir.join("resources").join("themes");
    let dir = tempfile::tempdir().expect("tempdir themes");
    let themes_dir = dir.path().join("themes");
    let ids = prepare_themes_dir(&themes_dir, &res_themes);
    let active = vec!["default".to_string(), "effie".to_string()];

    // Cold pass: first boot compiles active themes + background pass compiles inactive themes.
    let t0 = Instant::now();
    let (_compiled, inactive) = bootstrap_themes_in_dir(&themes_dir, &active).expect("cold bootstrap");
    for id in &inactive {
        let _ = ensure_theme_compiled_in_dir(&themes_dir, id).expect("compile inactive");
    }
    let cold_ms = t0.elapsed().as_secs_f64() * 1000.0;

    // Warm passes: fingerprints match, bootstrap_themes_in_dir skips compilation on main thread.
    let mut warm_samples = Vec::with_capacity(5);
    for _ in 0..5 {
        let wt0 = Instant::now();
        let (compiled, _inactive) = bootstrap_themes_in_dir(&themes_dir, &active).expect("warm bootstrap");
        assert_eq!(compiled, 0, "warm bootstrap should skip compilation");
        warm_samples.push(wt0.elapsed().as_secs_f64() * 1000.0);
    }
    warm_samples.sort_by(|a, b| a.total_cmp(b));

    serde_json::json!({
        "theme_count": ids.len(),
        "cold_ms": (cold_ms * 100.0).round() / 100.0,
        "warm_p50_ms": (percentile(&warm_samples, 0.50) * 100.0).round() / 100.0,
        "warm_p95_ms": (percentile(&warm_samples, 0.95) * 100.0).round() / 100.0,
    })
}

fn main() {
    let out = serde_json::json!({
        "searchidx": bench_searchidx(),
        "themes_bootstrap": bench_themes_bootstrap(),
    });
    println!("{}", serde_json::to_string_pretty(&out).expect("json"));
}
