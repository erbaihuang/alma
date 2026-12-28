# 测试 Bot 分工和角色模板

日常修复用一个综合测试 Bot 就够了。需求涉及前后端联动，或者需要分头复现问题时，可以把工作拆给三位专职测试。两种用法选一种，避免重复执行同一批测试。

## 选角色

[项目初始化](../README.md)会创建一位[测试工程师](../bots/测试工程师.md)。下面的模板可按需复制到 `SOUL.md`，不会额外创建机器人。

| 角色与模板 | 建议填写的角色专长 | 接到需求后的交付物 |
| --- | --- | --- |
| [综合测试](qa.md) | 从需求验收到缺陷回归 | 是否满足验收标准、实际证据、剩余风险 |
| [功能验收](functional.md) | 设计用例，验证用户流程，汇总回归 | 编号用例、优先级、最短复现步骤 |
| [接口测试](api.md) | 验证接口、业务逻辑和数据状态 | 输入输出、状态变化、失败断言 |
| [界面自动化](ui.md) | 验证网页和原生界面的交互 | 操作步骤、可见结果、失败位置 |

产品经理确认预期，开发者实现功能并补单元测试，评审员检查代码风险。测试角色独立验证用户能得到的结果。修复后，原来发现问题的人用同一编号复测。

## 在 Alma 里使用

1. 在「设置 → 机器人与房间 → 创建自定义机器人」填写名称和专长，点「创建机器人」。
2. 点「编辑」，选择「本地 GPT」下的 `GPT-6.3-Astra`，保存配置。把所选模板全文粘贴到人格编辑框，再点「保存 SOUL.md」。
3. 单人任务点「私聊」。多人协作时新建房间，选择成员，输入 `@` 后从候选项点选角色。每次交接附上用例编号、需求和已有证据。
4. 个人 Bot 的私聊有独立上下文。首条消息可用「目标项目是 Alma。先确认实际目录、版本和可用工具，列出验证计划，先别改文件。」如果要直接使用项目技能，也可以在 `alma` 项目新对话中粘贴角色模板和任务。

## 演练一次中文点名

场景取自[房间里的中文点名问题](../../postmortem/454-bot-mention-by-chinese-name.md)。测试数据中有「磐石 🪨」「磐石二号」和其他已启用成员。下表写的是期望结果，实际执行结果应另外记录。

| 编号 | 输入或操作 | 期望结果 |
| --- | --- | --- |
| M01 | 输入「请@磐石看一下」 | 正确识别「磐石 🪨」，本轮只选中该成员 |
| M02 | 输入「@磐石二号 看下」 | 只选中「磐石二号」，不额外选中「磐石 🪨」 |
| M03 | 输入「联系 me@alma.dev」 | 邮箱中的字符不构成点名。普通群聊仍可按自身规则回复 |
| M04 | 输入 `@`，按中文名搜索，选择一位成员 | 候选包含启用的对应成员，输入框写入该成员的实际账号名，发送时保留点名文本 |

**单人派工**。复制下面这段和上面的用例表。

> 请在本项目检查房间中文点名 M01–M04。先复用现有测试，不向真实房间发消息。逐条说明运行了什么、实际证明了什么、还有什么需要手动验证。若失败，给出最短复现步骤，先别改业务代码。

**三人协作**。先把用例表放在房间里，再用 `@` 分别选择成员。

- 功能验收先检查 M01–M04 的预期，补一个边界用例。最后按编号汇总实际结果。
- 接口测试核对 M01–M03 的名称解析和成员选择。分别说明哪些证据来自函数或服务端测试，哪些来自实际 HTTP 请求。
- 界面自动化核对 M04 的候选、选择和发送文本。明确说明是否在真实窗口里完成了全流程。

## 在仓库中复查

在已配置 Go 的终端，从仓库根目录运行。第一条覆盖后端 Bot 包，第二条只跑八项桌面端相关测试。

```powershell
go -C server-go test -count=1 ./internal/bots
go -C desktop-native test -count=1 -run '^(TestCmpRefRoomBots|TestBotsNewRoomBody|TestBotsNewRoomAutoTitle|TestBotRoomRoleSuffix|TestBotStartsOver|TestBotRoomEveryThinkerLightsUp|TestBotRoomSendsWhileItsMembersThink|TestSidebarDeduplicatesRoomsAndBotDMs)$' ./internal/app
```

本机若找不到 `go`，可先在当前 PowerShell 窗口运行 `$env:Path = "$env:LOCALAPPDATA\AlmaDev\go1.27.3\go\bin;$env:Path"`。

服务端的 [TestRoomRoutesChineseName 和 TestMentionByName](../../server-go/internal/bots/mentions_test.go) 覆盖中文点名和误识别。[TestCmpRefRoomBots](../../desktop-native/internal/app/composer_refs_bots_test.go) 覆盖候选、插入和发送文本处理。它们不能单独证明真实窗口、网络传输、模型回复全部正常。
