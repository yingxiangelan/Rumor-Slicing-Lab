# Frontend Skill Reference Pack

本目录保存后续前端重设计可参考的外部 skill 和项目内使用说明。它们不是新的产品规则，也不覆盖 `AGENTS.md`、`README.md`、`docs/ai/grounded-evidence-policy.md` 或 `docs/design/rumor-card-information-design.md`。

## 已下载的外部 skill

| 名称 | 本地路径 | 原始来源 | 用途 |
| --- | --- | --- | --- |
| Anthropic `frontend-design` | `docs/design/frontend-skills/external/anthropic-frontend-design/SKILL.md` | https://github.com/anthropics/skills/tree/main/skills/frontend-design | 作为视觉创意、反模板化、避免 AI 味的主要参考。 |
| Microsoft `frontend-design-review` | `docs/design/frontend-skills/external/microsoft-frontend-design-review/SKILL.md` | https://github.com/microsoft/skills/tree/main/.github/skills/frontend-design-review | 作为重设计后的审查清单，重点看信息到行动、视觉工艺、可信构建和设计系统一致性。 |

已同步保存相应 license 文件：

- `docs/design/frontend-skills/external/anthropic-frontend-design/LICENSE.txt`
- `docs/design/frontend-skills/external/microsoft-frontend-design-review/REPO_LICENSE`

## Claude / Antigravity 阅读顺序

后续如果把前端重设计交给 Claude Opus 或 Antigravity，请按这个顺序让模型阅读：

1. `AGENTS.md`
2. `README.md`
3. `前情提要.md`
4. `docs/ai/grounded-evidence-policy.md`
5. `docs/design/rumor-card-information-design.md`
6. `docs/design/frontend-skills/README.md`
7. `docs/design/frontend-skills/external/anthropic-frontend-design/SKILL.md`
8. `docs/design/frontend-skills/external/microsoft-frontend-design-review/SKILL.md`

前 5 个文件决定项目边界；后 3 个文件只决定前端设计方法。

## 推荐前端参考栈

这些不是必须安装项，而是后续迁移到 React/Tailwind 时的参考方向：

- shadcn/ui：https://github.com/shadcn-ui/ui
  - 适合表单、按钮、弹窗、Tabs、Badge、Sheet、Table 等基础组件。
  - 只能作为组件骨架，不能直接套默认黑白灰后台风格。
- Radix UI Primitives：https://github.com/radix-ui/primitives
  - 适合可访问性基础组件。
- TanStack Table：https://github.com/TanStack/table
  - 适合文章审查的多主张证据矩阵、筛选、排序和状态列。
- Recharts：https://github.com/recharts/recharts
  - 适合轻量统计图，例如案例质量、审查状态、证据充分性分布。
- xyflow：https://github.com/xyflow/xyflow
  - 可选，用于 AI pipeline / 输入到输出链路图；不要为了炫技过度使用。

## 本项目的设计方向

前端不应做成通用 SaaS 后台，也不应做成营销落地页。更合适的方向是：

- “证据工作台”：强调来源、材料粒度、证据状态、人工复核。
- “信息设计实验室”：强调主张切片、证据矩阵、多点卡片、可传播科普表达。
- “可解释 AI 链路”：强调 input -> prompt -> model output -> schema validation -> human review。

视觉上可以更有设计感，但必须克制：

- 不使用大面积紫蓝渐变、玻璃拟态、空洞 AI 光效。
- 不把谣言原文做成最大标题。
- 不隐藏来源、复核状态、证据不足和 AI 边界文案。
- 不用营销式 hero 取代实际工作台。

## 可以改的范围

UI 重设计模型可以改：

- `src/pages/*`
- `src/components/*`
- `src/styles.css`
- 必要的前端 view-model helper，例如 `src/core/*` 中只服务展示的纯函数。
- README 或 demo 文档中的截图说明。

## 默认不要改的范围

除非另有明确任务，不要改：

- `server.mjs`
- `lib/schema/*`
- `lib/llm/*`
- `lib/multimodal/*`
- `docs/ai/grounded-evidence-policy.md`
- `data/mock-cases.json` 的事实字段和来源语义
- `AGENTS.md` 的产品边界
- API 路由和静态访问边界

## 必须保留的页面信息

所有页面改版后仍必须可见或可访问：

- 项目不是 AI 独立真假裁判。
- 来源 URL、来源名称、发布时间、材料粒度。
- `needs_human_review` 或对应人工复核状态。
- 证据不足、待核对、skipped、unsupported 等失败/边界状态。
- 文章审查的多主张矩阵和 claim-level review。
- 多点 PNG 导出必须依赖 approved + evidence-backed claim。
- AI 链路页的 prompt、raw output、schema validation 和脱敏 run log。

## 验收命令

每次 UI 重设计后至少运行：

```powershell
npm.cmd test
npm.cmd run verify:demo
npm.cmd run verify:browser
```

同时人工检查：

- `#/`
- `#/manage`
- `#/case/case_verified_bone_soup_001`
- `#/audit/case_verified_bone_soup_001`
- `#/audit-card/case_verified_bone_soup_001`
- `#/runs`

