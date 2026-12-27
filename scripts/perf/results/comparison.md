# P0 Performance Baseline Comparison (BEFORE vs AFTER)

- **BEFORE**: `4355bf9d` (moraya-core `1722a6d`, 2026-12-27T17:36:35.300Z)
- **AFTER**: `352c598b` (moraya-core `b7f42c0`, 2026-12-27T18:08:11.325Z)
- **Host**: darwin/arm64, 12 CPUs (Apple M4 Pro)
- **Regression budget**: +15% (binary max +1.0 MB)

| Metric | Before | After | Delta | Change | Status |
|---|---:|---:|---:|---:|---|
| notemd binary size (MB) | 19.428 MB | 20.418 MB | +0.990 MB | +5.1% | OK |
| searchidx build (1200 files) | 1003.48 ms | 654.16 ms | -349.320 ms | -34.8% | IMPROVED |
| searchidx query p50 | 5.977 ms | 4.123 ms | -1.854 ms | -31.0% | IMPROVED |
| searchidx query p95 | 22.009 ms | 16.616 ms | -5.393 ms | -24.5% | IMPROVED |
| themes bootstrap cold (6 themes) | 1.72 ms | 2.7 ms | +0.980 ms | +57.0% | OK |
| themes bootstrap warm p50 (6 themes) | 1.37 ms | 0.14 ms | -1.230 ms | -89.8% | IMPROVED |
| editor typing 10KB p95 | 19.929 ms | 18.251 ms | -1.678 ms | -8.4% | IMPROVED |
| editor typing 100KB p95 | 219.002 ms | 184.523 ms | -34.479 ms | -15.7% | IMPROVED |
| SourceView 5000L highlight plain p95 | 1.788 ms | 1.853 ms | +0.065 ms | +3.6% | OK |
| SourceView 5000L highlight 500-hit p95 | 2.36 ms | 1.774 ms | -0.586 ms | -24.8% | IMPROVED |
| docCache 50KB tab switch warm p50 | 21.833 ms | 16.273 ms | -5.560 ms | -25.5% | IMPROVED |
| docCache 50KB tab switch warm p95 | 172.428 ms | 17.264 ms | -155.164 ms | -90.0% | IMPROVED |
| Mermaid 15-diagram mount render calls | 15 calls | 2 calls | -13.000 calls | -86.7% | IMPROVED |
| Mermaid 15-diagram theme-switch calls | 15 calls | 2 calls | -13.000 calls | -86.7% | IMPROVED |
| Mermaid 15-diagram reopen LRU calls | 15 calls | 0 calls | -15.000 calls | -100.0% | IMPROVED |
| macOS CLI startup median | 6.34 ms | 10.41 ms | +4.070 ms | +64.2% | OK |
