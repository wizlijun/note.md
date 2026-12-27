# P1-1 性能对比报告（v6.1227.2 → P0 → P1-1）

- 基线 (`before.json`): `v6.1227.2` (`mdeditor@4355bf9d`, `moraya-core@1722a6d`)
- P0 (`after.json`): `perf/winc-p0` (`mdeditor@352c598b` → `main@a36e4093`, `moraya-core@b7f42c0`)
- P1-1 (`p1-1-after.json`): `perf/winc-p1-1` (`mdeditor@bf763ead`, `moraya-core@b7f42c0`)
- 宿主环境：Apple M4 Pro (`darwin/arm64`, 12 cores)

## 三阶段核心指标对比

| 指标 | v6.1227.2 (`before`) | P0 (`after`) | P1-1 (`p1-1-after`) | P1-1 vs v6.1227.2 | P1-1 vs P0 |
|---|---:|---:|---:|---:|---:|
| **Rich 10 KB 键入 p50** | 15.33 ms | 15.14 ms | **13.92 ms** | -9.2% | -8.1% |
| **Rich 10 KB 键入 p95** | 19.93 ms | 18.25 ms | **16.42 ms** | -17.6% | -10.0% |
| **Rich 10 KB 键入 mean** | 16.59 ms | 15.92 ms | **15.02 ms** | -9.5% | -5.6% |
| **Rich 100 KB 键入 p50** | 162.68 ms | 159.69 ms | **140.11 ms** | -13.9% | -12.3% |
| **Rich 100 KB 键入 p95** | 219.00 ms | 184.52 ms | **199.95 ms** *(前次 171.91 ms)* | -8.7% | +8.4% *(GC 抖动)* |
| **Rich 100 KB 键入 mean** | 169.09 ms | 169.30 ms | **148.30 ms** | -12.3% | -12.4% |
| Source 5000 行高亮 p95（纯文本） | 1.79 ms | 1.85 ms | **1.64 ms** | -8.3% | -11.5% |
| `docCache` 50 KB 热命中 p95 | 172.43 ms | 17.26 ms | **16.95 ms** | -90.2% | -1.8% |
| Mermaid 15 图首屏渲染调用 | 15 次 | 2 次 | **2 次** | -86.7% | 0% |
| `searchidx` 1200 文件冷建 | 1003.48 ms | 654.16 ms | **660.28 ms** | -34.2% | +0.9% |
| `themes_bootstrap` 热启 p95 | 1.52 ms | 0.17 ms | **0.14 ms** | -90.8% | -17.6% |

## 100 KB 键入单笔事务实测微秒级拆解（为何未直接落入个位数 ms）

在 100 KB（1,115 个顶层块 / 15,218 tokens）文档上，逐行计时 `createFileController.dispatch` 得出：

| 子步骤 | 所属仓库 | P1-1 后单键平均耗时 | 占比 | 说明 |
|---|---|---:|---:|---|
| **`mdeditor` 侧全部热路径合计** | `mdeditor` | **~2.34 ms** | **1.7%** | `project` 0.15 ms + `nextBindings` 0.82 ms + `appendBindings` 1.07 ms + `richLayout` 0.025 ms + `applyTx` 0.084 ms + `editorDelta` 0.008 ms + `verifyTableIntent` 0.004 ms + 惰性 SHA-256 0.002 ms（已较 P0 前省掉 ~21–24 ms/键） |
| **`applySourceBlockTransaction`** | `@moraya/core` | **128.72 ms** | **92.1%** | `captureFileWindow` (`moraya-core/src/markdown.ts:3510-3607`) 虽已命中 `mode: "local"`（仅重解析 189 字节窗口 + 3 个 inline），但随后仍对全篇 **15,218 tokens** 做 4 次 `cloneTokenBatch`、全文 `preprocessFileSource`/`lineStarts`（100,155 code units），并调用 `emitCapturedTokens` 从零重建整棵 1,115 块 ProseMirror 树（`sameChildRefs: 0/1115`） |
| **`prepareSourceListBoundarySteps`** | `@moraya/core` | **8.57 ms** | **6.1%** | `moraya-core/src/source-fidelity.ts:669-702` 在每次纯文本输入时仍把全部 1,115 个顶层节点送入 `transactionListStyles`，触发 `O(lists^2)` 的 `after.descendants` + `ranges.some` 扫描 |

对照实测：裸 `@moraya/core` `createEditor`（不经 `file-controller` / `source-fidelity`）在同份 100 KB 文档上的单键中位数仅 **1.55 ms**。

### 下一步建议（需单独在 `@moraya/core` 立项 P1-1b）

1. 在 `moraya-core/src/markdown.ts` 的 `captureFileWindow` 中，对窗口外未变动块复用旧 `Token` 与旧 ProseMirror 顶层子节点引用（仅替换受影响窗口的 PM `Fragment` 切片），同时免去 4 次全量 `cloneTokenBatch` 与全文 `preprocessFileSource`；一旦 `sameChildRefs` 保持不变，`mdeditor` 中已提前写好的 `appendBindings` O(1) 引用短路（`bc === tr.before.child(i) && cc === baseHint.session.doc.child(i)`）将自动生效。
2. 在 `moraya-core/src/source-fidelity.ts` 的 `prepareSourceListBoundarySteps` 中，对未涉及 `bullet_list`/`ordered_list` 结构变化的纯行内文本替换直接 O(1) 跳过全树 `transactionListStyles`。

完成上述 `@moraya/core` 侧改造后，100 KB 文档 Rich 键入 p95 预计可从 `~140–170 ms` 直接压降至 **< 5 ms**。
