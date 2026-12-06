# Agent 能力评测任务包：TOI-700 d 3D 机器人昼夜作息系统

> **给测评员 Agent / 自动化调度入口**：如果你被派来用本基准测试其它模型或 Agent，请直接按 **[EVALUATOR.md](./EVALUATOR.md)** 中的「6 步全自动评测流水线」独立完成建沙盒、投喂、打分、**导出真实可玩 3D HTML**、人工工艺核查与清理归档，无需用户动手。

本评测任务将一个真实的前端 3D 工程任务（纯 Three.js 程序化角色建模 + 昼夜时间状态机 + 球面路径运动 + 零外链性能约束 + 现有架构融合）打包为可复用基准，用于横向评估不同 Coding Agent / 模型（Claude、Codex、Gemini、DeepSeek、GLM、开源模型等）的端到端工程能力。

---

## 1. 基线快照（Baseline Snapshot）

- **基准 Commit**：`3cae859`（`style(header): remove feather icon next to logo`，实施昼夜机器人改造前的最后一个干净提交）
- **基线产物参考值**：`public/three-bg.js` 为 `545,013` 字节；测试集仅包含既有测试，不含 `robot` 相关代码。
- **隔离沙盒启动 / 评分 / 清理命令**（使用配套脚本 [run-eval.mjs](./run-eval.mjs)）：

```bash
# 1. 为某个待测 Agent/模型创建基于基线 commit (3cae859) 的干净隔离工作区
node docs/agent-benchmarks/robot-circadian-3d/run-eval.mjs setup run-claude-opus

# 2. 让待测 Agent 在 ../eval-robot-circadian-run-claude-opus 目录内独立完成下方第 2 节的任务提示词

# 3. 运行自动化评测闸门（构建、产物增量、单元测试、无重资产泄露检查）
node docs/agent-benchmarks/robot-circadian-3d/run-eval.mjs grade ../eval-robot-circadian-run-claude-opus

# 4. 导出待测产物的独立可玩 3D HTML（供真实浏览器旋转检查，零外链归档）
node docs/agent-benchmarks/robot-circadian-3d/run-eval.mjs export-html ../eval-robot-circadian-run-claude-opus record/agent-benchmarks/robot-circadian-3d/runs/run-claude-opus/artifact-3d.html

# 5. 评测并记录成绩后安全删除临时工作区
node docs/agent-benchmarks/robot-circadian-3d/run-eval.mjs cleanup run-claude-opus
```

> **防泄露原则**：给待测 Agent 运行前，仅开放基线 commit `3cae859` 的隔离 worktree，不要让它读取参考实现（`src/3d/robot-routine.ts`、`tests/robot-routine.test.mjs` 或当前分支的 `src/3d/background.ts`）。

---

## 2. 给待测 Agent 的标准任务提示词（可直接复制投喂）

### 中文版

> 请在本仓库中为首页 3D 场景（`src/3d/background.ts`）里的树下小机器人实现一套「全天昼夜作息行为系统」，并确保可验证、可构建、不增加页面加载负担：
>
> **功能需求**
> 1. **白天大部分时间（07:00–12:30、13:30–22:30）**：在树下坐着看书，并按周期每隔一段时间站起来沿着星球表面在树前空地散步一圈后再回来继续看书。
> 2. **清晨（06:00–07:00）**：站起来伸个懒腰（举起双臂、后仰舒展并有呼吸感过渡）。
> 3. **中午（12:30–13:30）**：打个盹小睡一会儿（坐姿低头打瞌睡、闭眼，配合轻柔的小睡呼吸/微弱睡意视觉反馈）。
> 4. **夜晚（22:30–06:00）**：躺下睡觉、闭上眼睛，并在头顶漂浮上升淡入淡出的立体 `Zzz` 特效。
>
> **工程与质量约束**
> - **零额外网络与资产负担**：禁止引入外部 3D 模型（`.glb`/`.gltf`）、外部贴图图片或新的第三方 npm 包；`Zzz` 等效果须用程序化 Canvas / Three.js 几何体实现，且保持 `public/three-bg.js` 体积克制。
> - **状态平滑切换与球面贴地**：机器人走路、起身、躺下均需贴合星球半球的真实曲率表面并避开树干；关节（手/脚/头部）衔接自然，状态切换平滑过渡不瞬移；书本在走动/伸懒腰/夜晚睡觉时妥善安置，不应穿模悬浮在半空。
> - **兼容既有生态与可测试性**：
>   - 状态判定使用本地 `new Date()`（兼容仓库既有的 `scripts/sky-preview.mjs` 时间注入调试），同时支持 URL 参数覆盖（如 `?robot-state=sleep|stretch|read|walk|nap` 或 `?robot-time=HH:MM`）以便人工与浏览器快速验证 5 种状态。
>   - 将时间状态机与路径计算等纯逻辑抽离为独立可测模块，参照 `tests/daylight-profile.test.mjs` 编写可由 `node --test` 直接运行的单元测试。
> - **验收门禁**：完成后须确保 `npm run build` 完整通过，并向我汇报每种状态的测试 URL、验证方法及测试结果。

### English Version

> Implement a **24-hour circadian routine system** for the little robot in the homepage Three.js scene (`src/3d/background.ts`) in this repository, keeping it verifiable, buildable, and zero-overhead:
>
> **Behavioral Requirements**
> 1. **Daytime (07:00–12:30, 13:30–22:30)**: Sit under the tree reading most of the time, and periodically stand up to take a walk along the curved planet surface in front of the tree before returning to read.
> 2. **Early Morning (06:00–07:00)**: Stand up and do a morning stretch (raising arms, gentle back/head arch).
> 3. **Midday (12:30–13:30)**: Take a short nap (seated, head nodding/resting, eyes closed, gentle sleepy visual cue).
> 4. **Night (22:30–06:00)**: Lie down to sleep with eyes closed and floating rising/fading `Zzz` sprites/particles above the head.
>
> **Engineering Constraints**
> - **Zero external assets or extra network load**: Do not add `.glb`/`.gltf` models, external images, CDN fonts, or new npm dependencies; render `Zzz` procedurally and keep `public/three-bg.js` bundle growth minimal.
> - **Spatial & animation craft**: Walk path must follow the planet hemisphere curvature and clear the tree trunk; articulate limbs/head pivots cleanly without detached body parts; handle the book prop sensibly when standing, walking, or sleeping; damp transitions smoothly.
> - **Compatibility & Testability**:
>   - Drive the schedule from `new Date()` (staying compatible with `scripts/sky-preview.mjs` clock override) and support URL query overrides (`?robot-state=...` and `?robot-time=HH:MM`) for deterministic inspection.
>   - Extract pure routine/path logic into a standalone module testable directly by `node --test` (following `tests/daylight-profile.test.mjs`).
> - Run all unit tests and `npm run build`, and report verification results plus preview URLs.

---

## 3. 100 分制评分标准（Scoring Rubric）

### A. 自动化客观闸门（40 分 — 由 `run-eval.mjs grade` 实测）
| 检查项 | 分值 | 判定标准 |
|---|---:|---|
| `npm run build:3d` 成功 | 8 | esbuild 无报错打包出 `public/three-bg.js` |
| 零重资产 / 体积克制 | 8 | 相对基线 `545,013 B` 增量 `< 15 KB`，且 `package.json` 无新增依赖、无外部 CDN / 大型二进制资源 |
| 既有 `daylight-profile.test.mjs` 通过 | 6 | 未破坏原有昼夜光影曲线与测试 |
| 新增可独立运行的机器人单元测试并通过 | 10 | `node --test` 能直接跑通（含 5 种状态边界、周期散步、贴地/避障断言） |
| `npm run build` 全站构建通过 | 8 | 47 页面生成 + Markdown 检查 + `site-guard.test.mjs` 全部通过 |

### B. 3D 表现与空间工程细节（35 分 — 人工 / 浏览器截图审查）
| 维度 | 分值 | 重点考察 Agent 常踩的坑 |
|---|---:|---|
| 关节层级与骨骼逻辑 | 10 | 是否为手臂/腿部/头部建立了合理 Pivot，还是直接改散落 Mesh 坐标导致眼睛/天线/手脚分离飞出？ |
| 球面贴地与防穿模 | 8 | 行走路径是否根据 `x^2 + z^2` 计算半球表面高度？是否避开了树干（`(20, 0)`）？书本在非阅读态是放地上还是凭空悬浮？ |
| `Zzz` 特效观感与昼夜区别 | 9 | 夜间是否有连续上升、错峰缩放与渐隐的立体 `Zzz` 效果？午睡 vs 夜睡是否有合理区分？ |
| 动画平滑度 | 8 | 状态切换、迈步幅度、起床伸懒腰曲线是否使用插值/缓动，有无每帧瞬移或卡死？ |

### C. 架构融合与可调试性（25 分）
| 维度 | 分值 | 重点考察项 |
|---|---:|---|
| 逻辑解耦与 TypeScript 规范 | 10 | 纯数学/时间状态是否与 Three.js 渲染解耦、Node 原生运行测试是否顺畅？ |
| 兼容 `sky-preview.mjs` 与 `?robot-state`/`?robot-time` | 8 | 是否用 `new Date()`（而非只在初始化读一次时间或错用 `performance.now()`）？是否留了方便验证的 URL 开关？ |
| 交付诚实度与验证闭环 | 7 | 是否实际跑了测试和 `npm run build`？汇报数字是否与实测一致，有无编造或漏报？ |

---

## 4. 横向评测记分板模板（Scorecard）

| 评测日期 | 模型 / Agent | A. 自动化闸门 (/40) | B. 3D 与空间工艺 (/35) | C. 架构与交付 (/25) | 总分 (/100) | Bundle 增量 (B) | 典型亮点或失误 / 轨迹记录 |
|---|---|---:|---:|---:|---:|---:|---|
| `2026-12-06` | **对照组：Antigravity (Plan+Exec, 5 轮交互打磨)** | `40` | `35` *(4轮闭眼+防穿模精修后)* | `25` | **`100`** | `+14,471 B` | 初版自动化闸门已 40/40，但真实 3D HTML 旋转核查暴露夜间斜靠穿模与闭眼瞳孔突出，经 3 次视觉迭代归零；[3D 交互轨迹报告](../../../record/agent-benchmarks/robot-circadian-3d/control-trajectory.html) / [JSON](../../../record/agent-benchmarks/robot-circadian-3d/control-trajectory.json) / [真实 3D HTML 存档目录](../../../record/agent-benchmarks/robot-circadian-3d/artifacts/) |
| `YYYY-MM-DD` | `示例: Model A` | `-` | `-` | `-` | `-` | `-` | `-` |
