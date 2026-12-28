# Alma 项目配置

在仓库根目录运行一次初始化脚本，就能在本机 Alma 中创建本项目的 5 个角色和 3 个聊天室。Git 保存角色说明、房间配置、技能和 MCP 依赖清单。会话、记忆、密钥和数据库 ID 留在本机。

## 首次使用或换电脑

1. 安装 Node.js 22.12 或更高版本、npm 和 Chrome。启动支持「机器人与房间」的本机 Alma，确认服务监听 `127.0.0.1:23001`。
2. 在 Alma 的服务商设置中配置密钥，启用 [project.json](project.json) 指定的模型。默认使用 `http://localhost:53187/v1` 上的 `gpt-6.3-astra`。若本机不同，在 Git 忽略的 `.alma/project.local.json` 中填写自己的 `providerBaseURL` 和 `model`，例如 `{"providerBaseURL":"http://localhost:1234/v1","model":"my-model"}`。服务地址和模型应恰好匹配一个已启用的服务商。
3. 在仓库根目录执行下面的命令。首次运行会用 npm 安装锁定的 MCP 依赖，需要能访问 npm 仓库。

```sh
node .alma/setup.mjs
```

脚本按当前检出目录查找或注册工作区，同步项目模型、优先技能和 MCP 允许列表，再创建缺少的角色与房间。它不发送消息，也不预先创建私聊。若执行中断，可解决报错后重新运行。成功时会显示本次新建数量。

## 在房间里协作

打开「设置 → 机器人与房间」查看角色和房间。进入房间后输入 `@` 选择成员，例如在「需求讨论」里发「@产品经理 请把这个需求拆成可验证的验收条件」。需要停止讨论时点「暂停」。使用本地房间无需绑定微信或 Telegram。

| 聊天室 | 成员 | 适合的任务 |
| --- | --- | --- |
| [需求讨论](rooms/需求讨论.json) | 产品经理、架构师、测试工程师 | 明确范围、约束、验收条件 |
| [研发协作](rooms/研发协作.json) | 产品经理、架构师、开发工程师、代码评审员、测试工程师 | 对齐方案、实现和评审，代码评审员担任评审 |
| [测试验收](rooms/测试验收.json) | 测试工程师、开发工程师、产品经理 | 复现、修复、回归 |

测试工程师可以参考[测试分工与用例示例](qa/README.md)。让角色操作文件前，可以先让它核对实际工作目录和可用工具。

## 调整团队

- 在 `project.json` 的 `bots` 中登记账号名和中文名，例如 `"alma-qa": "测试工程师"`。[bots/测试工程师.md](bots/测试工程师.md) 的首行是角色简介，全文作为初始 `SOUL.md`。
- [rooms/](rooms/) 里的 JSON 文件名决定房间名。`members` 填账号名，`reviewers` 可从成员里指定评审，`maxConsecutiveTurns` 填 1 到 20。房间说明写在 `description`。
- 团队配置只用于初始化。重跑时按账号名和工作区识别角色，按房间名和工作区识别聊天室。不会覆盖已存在的人格、模型和房间设置，也不会删除成员或历史记录。更新已有角色或房间时，在 Alma 里修改并同步维护项目文件。更改房间文件名会被视为新增房间。
- 账号名在同一台 Alma 服务上全局唯一。若账号属于其他工作区、已停用、名称不符，或同项目同名房间的成员不符，脚本会停止并提示检查。需要在同一服务上建立另一套团队时，给新团队换一组账号名，并同步修改房间成员和评审引用。

在仓库根目录运行 `node --test .alma/team.test.mjs` 可离线验证初始化逻辑，测试使用内存中的模拟服务。

## 试用项目对话

在侧边栏的 `alma` 项目中新建对话。输入 `/` 搜索技能名，选中后补上任务，
也可以直接描述需求。下面的例子可以逐条试用。

- 选 `systematic-debugging`，贴上报错和复现步骤，让它查明原因，先不改文件。
- 选 `test-driven-development`，说明预期行为，让它先写能复现问题的测试，再修复。
- 选 `verification-before-completion`，让它运行与改动相关的测试，列出实际结果和未验证项。
- Context7 可以这样试用，「用 Context7 查 Playwright 的 getByRole 用法，给一个 TypeScript 示例。」
- Playwright 可以这样试用，「用 Playwright 打开本机正在运行的网页，检查标题和控制台错误。」附上网页地址。Alma 桌面窗口使用原生界面，23001 端口提供后端 API。

## MCP 和技能

该项目的 MCP 允许列表包含 Context7 和 Playwright。两者使用
`mcp/package-lock.json` 锁定的依赖。Alma 的服务注册表由各项目共用，
其他项目也能看到这些服务。移动或删除目录会影响这些注册。若同名服务已指向
其他位置，检查原配置后可以用 `node .alma/setup.mjs --replace-mcp` 更新注册。
Playwright 使用独立的无头 Chrome，会将输出写入 Git 忽略的 `mcp/playwright-output/`。

三个技能来自 [Superpowers v7.1.0](https://github.com/obra/superpowers/tree/v7.1.0/skills)，
各目录保留 MIT 许可证。调试技能中的两处技能引用已改为 Alma 识别的名称。
