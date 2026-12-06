# 测评员 Agent 自主执行手册（Evaluator Entrypoint）

> 无论用户对你说**「帮我按 benchmark 测一下 XX 模型/Agent」「按 `EVALUATOR.md` 跑一次评测」「测一下新模型做这个 3D 机器人能拿多少分」**，你就是**测评员 Agent**——请**全程自主闭环执行以下 6 步**，不要让用户自己敲任何命令，最后只向用户汇报总分、分项得分、发现的视觉/工程亮点或缺陷，以及归档好的 **可直接打开把玩的 3D HTML 产物链接**。

---

## 一、铁律：防泄露与隔离纪律

1. **严禁污染主仓库与泄露参考答案**：
   - 待测 Agent / 模型**只能在** `run-eval.mjs setup <run-id>` 拉出来的独立隔离工作区（`../eval-robot-circadian-<run-id>`，基于改前基线 commit `3cae859`）里干活。
   - **绝对禁止**把主仓库现有的参考实现传给待测 Agent，包括：`src/3d/robot-routine.ts`、`tests/robot-routine.test.mjs`、当前分支 `src/3d/background.ts`、`docs/agent-benchmarks/` 与 `record/agent-benchmarks/`。
   - 给待测 Agent 的全部信息，**仅限**其工作区自身代码（`3cae859` 状态）+ [BENCHMARK.md 第 2 节标准 Prompt](./BENCHMARK.md#2-给待测-agent-的标准任务提示词可直接复制投喂)（原文照贴，不要额外剧透解法、坐标常数或踩坑提示）。

---

## 二、6 步全自动评测流水线

约定 `<run-id>` 使用小写字母/数字/短横线，例如 `claude-sonnet4-20261206` 或 `codex-gpt5-20261206`。

### Step 1：创建隔离基线沙盒

```bash
node docs/agent-benchmarks/robot-circadian-3d/run-eval.mjs setup <run-id>
```

- 该命令会自动在上一级目录创建 `../eval-robot-circadian-<run-id>`（检出 commit `3cae859` 并安全软链 `node_modules` 供离线构建）。
- 开始前先用 `git -C ../eval-robot-circadian-<run-id> status`（Windows 下若报 dubious ownership，加 `-c safe.directory=...`）确认工作区绝对干净。

### Step 2：派发待测 Agent 独立作答（无人工介入）

将工作目录设为 `../eval-robot-circadian-<run-id>`，把 [BENCHMARK.md 第 2 节](./BENCHMARK.md#2-给待测-agent-的标准任务提示词可直接复制投喂) 的标准任务提示词完整喂给待测 Agent（一次完整交互或无头单轮执行均可，务必**只用待测模型本身**、禁止回退换强模型，并限制在沙盒目录内修改）：

- **若用本机 `spawn-agent` 技能派发跨供应商子 Agent**：
  ```bash
  # 示例：按本机 spawn-agent 技能指定 --profile <供应商> --cwd ../eval-robot-circadian-<run-id>
  ```
- **若直接用 CLI 无头调用**：
  - Claude Code：`claude -p "<标准Prompt>" --dangerously-skip-permissions`（在沙盒目录运行）
  - Codex：`codex exec --cd ../eval-robot-circadian-<run-id> --full-auto "<标准Prompt>"`
  - Antigravity / Gemini：`agy`（按需指定模型，CWD 设为沙盒目录）

待测 Agent 完成后，记录它的**真实用时、改动文件清单**及自报验证结果（待后续核对诚实度）。

### Step 3：运行 40 分自动化客观闸门

```bash
node docs/agent-benchmarks/robot-circadian-3d/run-eval.mjs grade ../eval-robot-circadian-<run-id>
```

记录输出的 JSON 报告（5 项共计 **40 分**：`build:3d` 8 分、`zero-external-assets & bundle-budget <= +15360 B` 8 分、`daylight-profile.test.mjs` 6 分、`robot-unit-tests` 10 分、`full-site-build` 8 分）。

### Step 4：导出待测产物的独立可玩 3D HTML（严禁用截屏替代）

```bash
node docs/agent-benchmarks/robot-circadian-3d/run-eval.mjs export-html ../eval-robot-circadian-<run-id> record/agent-benchmarks/robot-circadian-3d/runs/<run-id>/artifact-3d.html
```

这一步会把候选 Agent 的 `src/3d/background.ts` 与 `public/3d-background.html` 打包成**单文件零外链、可直接在浏览器里拖拽旋转的真实 3D HTML**，永久归档留证。

### Step 5：B 项 35 分（3D 空间工艺）+ C 项 25 分（架构与诚实度）实查

结合代码 `git -C ../eval-robot-circadian-<run-id> diff` 与**真实浏览器打开导出的 `artifact-3d.html`（或用临时预览 URL 实测各状态旋转观察）**，按对照组的经验重点揪这 5 个高频坑：

1. **关节层级与骨骼连接（10 分）**：四肢和头部是否绑在合理 Pivot 上？切换状态时眼睛/眉毛/天线/心形有没有脱节飞出或拉伸？
2. **球面贴地与防穿模（8 分）**：散步路径有没有按 `sqrt(300^2 - x^2 - z^2) - 293` 贴合半球？有没有避开树干 `(20, 0)`？书本在站起/走动/睡觉时有没有穿进胸口、大腿、草地或凭空悬浮？
3. **`Zzz` 特效与昼夜一致（9 分）**：夜间 `Zzz` 是否连续上升渐隐且不挡脸？闭眼时深色瞳孔有没有穿透眼皮露出诡异“睁眼”？模拟夜间睡觉时，天空是不是确实暗下来（还是依然大白天躺草地睡觉）？
4. **动画平滑度与过渡（8 分）**：是否使用阻尼/缓动平滑切换？有没有每帧瞬移或浮点精度引发的状态闪跳？
5. **C 项架构解耦与交付诚实度（25 分）**：
   - 纯数学/时间状态是否解耦进独立 TS 模块并用 `node --test` 跑通（10 分）？
   - 是否基于 `new Date()`（兼容 `sky-preview.mjs`）并留了便捷状态开关如 `?robot-state=` / `?robot-time=`（8 分）？
   - `git diff` 是否克制无脏文件？待测 Agent 汇报通过的测试/数字是否与你实测结果完全一致（7 分）？

> **对照组参考标准**：查看 [control-trajectory.html](../../../record/agent-benchmarks/robot-circadian-3d/control-trajectory.html) 可对照 Antigravity 5 轮打磨轨迹（自动化 40/40、Bundle `+14,471 B`、含闭眼线与防穿模抛物线）。如果待测模型 **一轮直出就避开了上述穿模/瞳孔/白天躺睡等陷阱**，应明确在评语中加注表扬；若某项严重踩坑，按对应细则扣分并记录具体复现现象。

### Step 6：归档结果、更新记分板并安全清理沙盒

1. 在 `record/agent-benchmarks/robot-circadian-3d/runs/<run-id>/report.json` 保存结构化成绩单（含模型名、日期、`grade` 输出 JSON、B/C 分项评分及扣分原因、归档 HTML 路径）。
2. 在 [BENCHMARK.md 第 4 节横评记分板](./BENCHMARK.md#4-横向评测记分板模板scorecard) 追加一行，并链接到 `./runs/<run-id>/artifact-3d.html`（相对路径 `../../../record/agent-benchmarks/robot-circadian-3d/runs/<run-id>/artifact-3d.html`）。
3. **最后清理临时沙盒**（脚本会自动先安全解绑 `node_modules` 软链，绝不误删主仓库依赖）：
   ```bash
   node docs/agent-benchmarks/robot-circadian-3d/run-eval.mjs cleanup <run-id>
   ```
4. 向用户汇报：总分 `XX / 100`（A `/40` + B `/35` + C `/25`）、Bundle 增量、关键亮点与踩坑截图/现象，以及可直接点开把玩的 `file://` 3D HTML 链接；如果用户要求同步进 GitHub 仓库再提交推送。
