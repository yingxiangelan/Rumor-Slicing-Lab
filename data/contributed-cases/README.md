# 组员离线贡献案例包说明

这个文件夹用于收集组员各自整理好的候选案例包。每个组员可以复制 `example-case.json`，改名为自己的案例文件，例如：

```text
data/contributed-cases/member-a/bone-soup-case.json
```

整理好后运行：

```powershell
npm.cmd run import:contributed
```

脚本会统一检查字段、去重、导入到本地运行态数据。导入后的案例一律是“待审核”，不会自动变成已核验案例。

## 去哪里找文章

优先找公开、可追溯的权威辟谣或科普文章，例如：

- 中国互联网联合辟谣平台。
- 科学辟谣平台。
- 健康中国、国家或地方主管机构公开科普。
- 行业协会、专业机构发布且能追溯原文的内容。

不要填社交平台聊天截图、朋友圈截图、没有来源的网文、个人经验帖或无法确认出处的内容。

## 每篇文章怎么填

至少填写：

- `title`：案例展示标题。
- `source_name`：发布机构或平台名称。
- `source_url`：原文链接。
- `raw_text`：你整理的原文节选或摘要，注意不要复制整篇长文。
- `evidence_points`：至少 1 条，并且必须有 `source_excerpt`。

可以填写：

- `published_at`：发布时间。
- `category`：主题分类，例如 `health`、`food_safety`、`science`、`consumer_scam`、`other`。
- `rumor_claim`：文章要回应的原始说法。
- `correct_statement`：文章中的正确说法，必须来自原文，不要自己发挥。
- `contributor`：整理人姓名或组内昵称。
- `contributor_notes`：你对来源、证据或不确定点的说明。

## 什么是 evidence excerpt

`evidence_points[].source_excerpt` 是原文里能支撑这个案例的关键证据片段。它应该回答：

- 原文到底说了什么？
- 这句话能支撑哪个判断？
- 它来自哪个来源 URL？

示例：

```json
{
  "claim": "骨头汤不能作为高效补钙方式",
  "source_excerpt": "原文指出，骨头汤中真正溶出的钙含量有限，不能替代均衡饮食和正规补钙建议。",
  "support_level": "medium"
}
```

不要写“网上都这么说”“老师说过”“常识判断”这类无法追溯的内容。

## 什么内容不能填

- 不能填敏感政治、正在发酵的公共事件争议。
- 不能填人身攻击、地域攻击、群体歧视内容。
- 不能填未经核实的聊天记录、截图、短视频转述。
- 不能编造机构、专家、数据、实验或日期。
- 不能把自己的判断写成权威结论。

## 为什么不能自己标 verified

贡献包只是候选材料。即使你找的是权威网站，主项目仍要统一做来源审核、去重、证据检查和人工复核。

所以即使 JSON 里写了 `source_status: "verified"`，导入脚本也会降级为：

```json
{
  "source_status": "pending_review",
  "needs_human_review": true,
  "review": {
    "status": "pending"
  }
}
```

这可以避免“组员整理材料”被误当成已经通过最终审核的权威案例。

## 合格案例包示例

请参考同目录的 `example-case.json`。复制后改名再填写，不要直接提交覆盖示例文件。
