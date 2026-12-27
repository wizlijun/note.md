# P1-1 性能四阶段对比报告（v6.1227.2 → P0 → P1-1a → P1-1b）

- **v6.1227.2 (`before.json`)**: `mdeditor@4355bf9d`, `moraya-core@1722a6d`
- **P0 (`after.json`)**: `mdeditor@352c598b` → `main@a36e4093`, `moraya-core@b7f42c0`
- **P1-1a (`p1-1-after.json`)**: `mdeditor@bf763ead`（仅 `mdeditor` 侧）, `moraya-core@b7f42c0`
- **P1-1b (`p1-1b-after.json`)**: `mdeditor@153593e2`（`perf/winc-p1-1`）, `moraya-core@854801c`（`perf/winc-p1-1`）
- 宿主环境：Apple M4 Pro (`darwin/arm64`, 12 cores)

## 四阶段核心指标对比

| 指标 | v6.1227.2 (`before`) | P0 (`after`) | P1-1a (`mdeditor`) | P1-1b (`+moraya-core`) | P1-1b vs v6.1227.2 | P1-1b vs P0 |
|---|---:|---:|---:|---:|---:|---:|
| **Rich 10 KB 键入 p50** | 15.33 ms | 15.14 ms | 13.92 ms | **0.959 ms** | **-93.7% (16.0×)** | **-93.7%** |
| **Rich 10 KB 键入 p95** | 19.93 ms | 18.25 ms | 16.42 ms | **1.979 ms** | **-90.1% (10.1×)** | **-89.2%** |
| **Rich 10 KB 键入 mean** | 16.59 ms | 15.92 ms | 15.02 ms | **1.110 ms** | **-93.3% (14.9×)** | **-93.0%** |
| **Rich 100 KB 键入 p50** | 162.68 ms | 159.69 ms | 140.11 ms | **3.978 ms** | **-97.6% (40.9×)** | **-97.5%** |
| **Rich 100 KB 键入 p95** | 219.00 ms | 184.52 ms | 199.95 ms | **7.859 ms** | **-96.4% (27.9×)** | **-95.7%** |
| **Rich 100 KB 键入 mean** | 169.09 ms | 169.30 ms | 148.30 ms | **4.598 ms** | **-97.3% (36.8×)** | **-97.3%** |
| **Rich 100 KB 键入 max** | 233.29 ms | 423.85 ms | 217.60 ms | **9.806 ms** | **-95.8% (23.8×)** | **-97.7%** |
| Source 5000 行高亮 p95（纯文本） | 1.79 ms | 1.85 ms | 1.64 ms | **1.778 ms** | -0.6% | -4.0% |
| `docCache` 50 KB 热命中 p95 | 172.43 ms | 17.26 ms | 16.95 ms | **16.310 ms** | **-90.5%** | -5.5% |
| Mermaid 15 图首屏渲染调用 | 15 次 | 2 次 | 2 次 | **2 次** | **-86.7%** | 0% |
| `searchidx` 1200 文件冷建 | 1003.48 ms | 654.16 ms | 660.28 ms | **663.00 ms** | **-33.9%** | +1.3% |
| `themes_bootstrap` 热启 p95 | 1.52 ms | 0.17 ms | 0.14 ms | **0.150 ms** | **-90.1%** | -11.8% |

## P1-1a → P1-1b 100 KB 单笔事务实测拆解对比

在 100 KB（1,115 个顶层块 / 15,218 tokens）文档上：

| 子步骤 | P1-1a | P1-1b | 加速倍数 | 核心原因 |
|---|---:|---:|---:|---|
| `applySourceBlockTransaction` (`@moraya/core`) | 128.72 ms | **~3.4–4.1 ms** | **~31–38×** | `captureFileWindow` 分段 `TokenChunk` 复用（免 5 次全量 `cloneTokenBatch`）+ 仅对局部窗口 `emitCapturedTokens`（`pmEmissionTokenCount` 由 15,218 降至 **26**）+ 拼接复用未改 PM 子节点引用 |
| `prepareSourceListBoundarySteps` (`@moraya/core`) | 8.57 ms | **0.079 ms** | **108×** | 对 `classifyTransaction === 'stable'` 的纯行内事务 O(changed) 校验并跳过全树 `O(lists²)` 列表边界扫描 |
| `appendBindings` (`mdeditor`) | 1.07 ms | **0.095 ms** | **11.3×** | `sameChildRefs` 由 `0 / 1,115` 跃升至 **`1,112 / 1,115`（99.73%）**，直接激活 `mdeditor` 已就绪的 O(1) 子节点引用短路 |
| `nextBindings` (`mdeditor`) | 0.82 ms | **~0.35 ms** | **~2.3×** | 1-to-1 无变更复用冻结 `base.bindings`，消除每键 `Object.keys` 数组分配 |

## 构建产物与包体核查（`@moraya/core@854801c`）

- `dist/index.js`: 523.10 KB raw / **118.83 KB gzip**
- `dist/markdown.js`: 228.02 KB raw / **52.26 KB gzip**
- `dist/setup.js`: 321.39 KB raw / **73.84 KB gzip**
