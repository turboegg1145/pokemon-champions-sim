# 宝可梦 Champions 对战模拟器

基于开源 [Pokémon Showdown](https://github.com/smogon/pokemon-showdown) 与 [Pokémon Showdown Client](https://github.com/smogon/pokemon-showdown-client) 构建的纯前端 **Pokémon Champions** 对战模拟器（支持直接部署为 Bilibili Toy，也支持本地浏览器运行）。

欢迎提 Issue 和 Pull Request 一起完善更多 Champions 规则、租借队伍、汉化与对战体验！

## 核心功能

- **原汁原味 Pokémon Showdown 战斗内核与画风**
  - 浏览器本地运行上游 `pokemon-showdown` `champions` Mod，完整支持 **Mega 进化**、**Champions Stat Points（SP 单项 0~32 / 总计上限 66）**、5 套赛制：
    - 随机单打 (`gen9championsrandombattle`)
    - 随机双打 (`gen9championsrandomdoublesbattle`)
    - 牧场大乱斗 10 选 4 双打 (`gen9championsrosterranchrumble`)
    - VGC 2026 双打 (`gen9championsvgc2026regmd`)
    - 级别单打 (`gen9championsbssregmd`)
  - Showdown 经典浅色面板、官方战场背景、左右半透明队伍侧边栏（2×3 宝可梦小图 + 未登场精灵球）与实时中文战报。

- **完整官方 Showdown 招式特效 + 跳过演出**
  - 直接集成官方完整的 `battle-animations-moves.ts`（934 个官方招式动画 + 45 个通用/Mega/治疗动画 + 11 个异常动画）与 68 张官方 `fx/` 贴图。
  - 自研零 jQuery `640×360` 伪 3D 特效渲染器与逐条演出队列，支持血条平滑扣血与伤害/克制/能力升降飘字。
  - 支持「跳过演出」按键（快捷键 `Space`）和「关动画」极速开关。

- **Showdown 同款悬停数据面板**
  - 鼠标移到场上宝可梦、左右队伍栏小图、替换按钮或赛前预览卡片上（手机端点击），即可查看实数/修正后能力、Champions 专属 `SP 0~32` 速度区间、特性/可能特性、道具消耗记录、VGC 明牌配招与 Champions 剩余 PP。

- **Champions 专属队伍构建器（Team Builder）**
  - 严格遵循 Champions 规则（固定 50 级、SP 0~32 滑块与总计 66 点上限、无 IV/太晶），内置 319 只合法宝可梦、178 件道具（专属 Mega 石自动置顶）、Champions 合法招式池、25 种中文性格、Showdown Paste 文本导入导出，以及本地官方 `TeamValidator` 合法性校验。
  - 内置 4 套校验通过的租借队伍（首推大嘴鸥 + 铝钢桥龙 + 幽尾玄鱼 + 超级具甲武者雨天队）。

- **双玩法模式 & BYOK 大模型斗蛐蛐**
  - **亲自上场对战**：免费内置本地启发式战术 AI，也支持填自己的 API Key 挑战大模型或召唤「AI 军师」（PvE 严格战争迷雾，绝不提前剧透对手选择）。
  - **AI 斗蛐蛐观战**：蓝红双方全自动对战，支持免费战术 AI 互殴、单 Key 双性格/双模型互殴、双 Key 跨厂商互殴。
  - **仅保留 3 套标准协议（OpenAI 兼容 / Anthropic / Google Gemini）**：支持云端 `/models` 动态拉取模型列表与接口声明的思考程度（`effort`）与最大输出上限（`max_tokens`），也支持自由输入。API Key 仅保存在本机浏览器或 B 站个人云存档，前端直连，不经过任何开发者服务器。

## 本地开发

```bash
# 安装依赖
npm install

# 启动本地开发服务器
npm run dev

# 构建生产包（输出到 dist/）
npm run build
```

> 仓库已包含预处理好的 Champions 战斗内核、官方招式脚本与本地 WebP 贴图，克隆后直接 `npm install && npm run dev` 即可运行。如需同步上游 `smogon/pokemon-showdown` 或 `smogon/pokemon-showdown-client` 的最新规则与动画，可参考 `scripts/prepare-showdown.mjs`、`scripts/prepare-showdown-anims.mjs` 与 `scripts/fetch-sprites.py`。

## 欢迎贡献（PR 指南）

欢迎任何形式的改进：
- 补充或优化 Champions 新赛季规则与租借队伍（`src/data/rentalTeams.ts`）
- 完善中文招式/特性/道具翻译与战报措辞（`src/engine/psBridge.ts`、`src/engine/battleState.ts`）
- 优化战术 AI 评分、双打协同逻辑或大模型 Prompt（`src/engine/tacticalAI.ts`、`src/engine/llmAI.ts`）
- 修复 UI、动画适配或移动端交互细节

提交 PR 前请先执行 `npm run build` 确保类型与构建通过，并**切勿提交任何 API Key**。

## 版权与致谢

- 本项目为非营利同人对战模拟器。Pokémon 及相关角色、名称与图像版权归 Nintendo、Creatures 与 GAME FREAK 所有。
- 战斗逻辑、规则数据、招式动画与部分美术资源来自开源项目 [smogon/pokemon-showdown](https://github.com/smogon/pokemon-showdown) 与 [smogon/pokemon-showdown-client](https://github.com/smogon/pokemon-showdown-client)（遵循各自开源许可协议）。
