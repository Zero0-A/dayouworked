# 出勤日历 · DayouWorked

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/the-shop/mitnc/blob/main/LICENSE)

一款安静地待在 Windows 与 macOS 桌面右上角的半透明出勤日历。点一下「今天已打卡」，或者点日历里的任意一个过去日期，就能补记、取消当天的出勤；本周、本月各上了多少天班，一眼就能看到。记录日薪后，还能看到本月和每个历史月份的估算收入。

![出勤日历主界面](docs/screenshots/calendar.png)

![历史月份出勤](docs/screenshots/history.png)

![设置面板](docs/screenshots/settings.png)

## 功能

- **今天一键打卡**：顶部橙色卡片就是今天的打卡按钮，再点一次取消；周末、工作日会有不同的问候语。
- **日历补记 / 取消**：点击日历中的任意过去日期（包括上个月、下个月视图里的日期）即可记录或取消出勤。未来的日期不可勾选，主进程也会拒绝伪造的未来日期。
- **本周 / 本月自动计数**：周一为一周的开始，周日结束；本月按自然月统计。跨月的那一周会分别计入各自所在月份，同一天只计一次。浏览其他月份时，顶部的周计数始终是「当前真实的本周」，月计数则随正在查看的月份变化。
- **月份浏览**：左右箭头切换月份；不在本月时出现「回到本月」按钮。
- **历史月份出勤**：点击顶部的历史图标，打开「历史月份出勤」。默认显示最近 12 个完整自然月（没有出勤的月份也会显示 0 天），更早但有打卡记录的月份会自动保留、不会被截断；点击任意一行即可跳到那个月的日历。概览显示这些历史月份的合计出勤天数和估算收入。
- **日薪与收入估算**：点击主界面的「本月已赚」卡片，或在设置里填写日薪，按出勤天数估算本月收入。历史月份列表和概览同样会显示估算收入。日薪支持 0–999999.99 元，保留两位小数；设为 0 即清除。修改日薪后所有月份按当前日薪重算。
- **半透明毛玻璃外观**：圆角小卡片、暖橙点缀；「通透度」在 5%–35% 之间无级调节，数值越大，桌面背景越明显。
- **可拖动、可置顶**：按住顶部拖动位置，下次打开会记住；可在设置或图钉按钮中切换「始终置顶」。
- **偏好设置**：通透度、始终置顶、开机自动启动（Windows 安装版）/登录时自动启动（macOS 安装版）、回到右上角、打开数据文件夹、退出应用。
- **键盘可用**：方向键在日期格之间移动，`Enter` / `空格` 切换出勤；设置与历史面板支持 `Esc` 关闭和焦点循环；焦点和按下状态都有清晰样式。
- **菜单栏 / 系统托盘**：Windows 上点击托盘图标可显示或隐藏小日历，右键菜单可回到右上角、切换置顶和开机启动、退出。macOS 在菜单栏显示随深浅色菜单栏自动反色的模板图标，点击即可打开同样的菜单；正常情况下不占用 Dock。若菜单栏图标创建失败，macOS 会自动回退为带 Dock 图标和原生应用菜单的普通应用。
- **Windows 任务栏回退**：若当前 Windows 桌面不允许创建托盘图标，应用会自动改为保留任务栏按钮，此时「—」会最小化到任务栏，关闭窗口则正常退出，不会把窗口藏到找不到的地方。
- **本地持久化**：每次点击立即原子写入本机 JSON 文件，异常退出也不容易丢数据。所有数据只保存在自己的电脑上，应用不联网、不需要账号。

## 安装与更新

打开仓库的 [Releases](https://github.com/Zero0-A/dayouworked/releases/latest) 页面，按系统下载：

### Windows

下载 `DayouWorked-Setup-1.2.0.exe` 并运行。安装包属于构建产物，不提交到 Git 历史中。从旧版升级时直接运行新安装包并沿用原来的安装目录即可，已有出勤记录会保留。

安装时你可以沿用默认安装位置，也可以自己选择目录。安装程序会创建桌面快捷方式和开始菜单快捷方式，并默认勾选「运行 出勤日历」。安装完成后，小日历会出现在桌面工作区的右上角，默认始终置顶、通透度 16%。

> Windows 安装包未做代码签名。如果 Windows SmartScreen 提示「Windows 已保护你的电脑」，请点「更多信息」→「仍要运行」。需要 Windows 10 / 11（x64）。

安装版首次启动后，可以在设置里打开「开机自动启动」；它会为当前 Windows 用户注册登录启动项，登录后自动出现在右上角。

### macOS

Apple Silicon（M1 及更新）下载 `DayouWorked-1.2.0-mac-arm64.dmg`，Intel Mac 下载 `DayouWorked-1.2.0-mac-x64.dmg`（也可以下载同名 `.zip`）。打开 DMG 后把「出勤日历」拖进「应用程序」文件夹，再推出磁盘映像。

> macOS 版使用 ad-hoc 签名，没有 Apple Developer ID 签名，也没有经过苹果公证。第一次打开时，如果提示无法验证开发者：
>
> 1. 打开「系统设置 → 隐私与安全性」，在底部找到被拦截的「出勤日历」，点「仍要打开」（macOS 14 及更早版本也可在「应用程序」里按住 Control 点按图标 →「打开」）。
> 2. 输入登录密码并确认「打开」。只需要确认一次。
>
> 如果仍提示应用已损坏或被隔离，可在终端执行 `xattr -dr com.apple.quarantine "/Applications/出勤日历.app"` 后重新打开。

安装版首次启动后，可在设置里打开「登录时自动启动」，或从菜单栏图标勾选同名选项。应用会通过 macOS 登录项注册自己；请先把 App 放进「应用程序」再开启。

### 从源码构建

按下方「从源码运行与构建」执行对应平台的命令即可。

## 使用

| 想做的事 | 怎么做 |
| --- | --- |
| 今天打卡 | 点击顶部橙色卡片「今天上班了」；已打卡时卡片显示「今天已打卡」，点击可取消。 |
| 补记某一天 | 点击日历中的那一天，变橙色即已记录；再点一次取消。 |
| 查看本周 / 本月 | 顶部两张统计卡：本周出勤 / 本月出勤，下方有日期范围和周进度点、月进度条。 |
| 查看别的月份 | 点击月份两侧的 ‹ › 箭头；点击「回到本月」回到当前月。 |
| 查看历史月份 | 点击顶部的历史图标，打开「历史月份出勤」；点击某一月份即可跳到该月的日历。 |
| 设置日薪 / 查看收入 | 点击「本月已赚」卡片，或在设置中找到「日薪」：输入金额后按「保存」或 `Enter`。清空并保存即停止估算。 |
| 移动小日历 | 在窗口顶部按住并拖动。位置会被自动记住；如果换了显示器导致窗口跑出屏幕，会自动挪回可见区域。 |
| 调节通透感 | 点击顶部中间的调节图标打开设置，拖动「通透度」滑块，立即生效并保存。 |
| 置顶 / 取消置顶 | 点击图钉图标，或在设置里切换「始终置顶」，或通过菜单栏 / 托盘菜单切换。 |
| 回到右上角 | 设置 →「回到右上角」。 |
| 找数据文件 | 设置 →「数据文件夹」，会在资源管理器 / 访达中打开。 |
| 收起小窗 | 点击右上角「—」。Mac 上从菜单栏图标的「隐藏小日历」恢复；Windows 有托盘时从托盘恢复，没有托盘时最小化到任务栏。再次运行程序，或点击 Dock 图标（若 macOS 回退显示 Dock 图标），也会把窗口唤回。 |
| 退出 | 设置 →「退出应用」；也可从菜单栏 / 托盘图标的「退出出勤日历」退出。 |

键盘操作：把焦点移到日期上后，方向键移动，`Enter` 或 `空格` 打卡 / 取消；顶部按钮、月份箭头、设置控件和历史月份行都可以用 `Tab` 聚焦，`Enter` / `空格` 激活。`Esc` 关闭设置或历史面板。macOS 下在输入框中同样可以使用 `⌘C` / `⌘V` / `⌘X` / `⌘A` / `⌘Z` / `⇧⌘Z`，不依赖菜单栏是否可见。

## 数据与隐私

- 数据位置（设置里「数据文件夹」可直接打开）：
  - Windows：`%APPDATA%\DayouWorked\attendance.json`
  - macOS：`~/Library/Application Support/DayouWorked/attendance.json`
- 文件内容示例：

  ```json
  {
    "version": 1,
    "checkedDates": ["2026-12-01", "2026-12-20"],
    "settings": { "transparency": 16, "alwaysOnTop": true, "launchAtLogin": false, "dailyWage": 300 },
    "window": { "x": 1313, "y": 18 }
  }
  ```

- 写入采用临时文件 + 原子替换；如果原文件不是合法 JSON，会先把原文件备份为 `attendance.corrupt-<时间戳>.json`，不会悄悄覆盖。
- 旧版的数据文件可以直接升级读取；没有 `dailyWage` 字段时按 0 处理（仅显示未设置收入），不会改动已有打卡记录。
- Windows 卸载程序默认**不删除**数据文件，macOS 把 App 移到废纸篓也不会删除数据；重新安装后记录还在。如需彻底清除，退出应用后手动删除上面对应的 `DayouWorked` 文件夹即可。
- Windows 与 macOS 的数据各自保存在本机，不会自动同步。换平台时，退出应用后把 `attendance.json` 复制到另一台电脑的对应目录即可迁移。
- 应用没有网络请求，不收集遥测，也没有账号系统。

## 从源码运行与构建

需要 Node.js（建议 22 或更新）和 npm。Windows x64 使用 PowerShell：

```powershell
npm ci
npm start             # 开发方式启动桌面小日历
npm test              # 运行全部单元测试（41 项）
npm run pack          # 生成免安装目录 release\win-unpacked
npm run dist:win      # 生成 NSIS 安装包 release\DayouWorked-Setup-1.2.0.exe
```

> 若当前终端设置了 `ELECTRON_RUN_AS_NODE=1`，`npm start` 会被 Electron 当作 Node 运行而无法打开窗口；启动前执行 `Remove-Item Env:ELECTRON_RUN_AS_NODE` 即可。

macOS 使用终端（DMG 只能在 macOS 上构建）：

```bash
npm ci
npm start                 # 开发方式启动；登录启动选项只对打包后的 App 生效
npm test                  # 运行全部单元测试（41 项）
npm run pack:mac          # 生成 release/mac*/出勤日历.app
npm run dist:mac:arm64    # Apple Silicon：release/DayouWorked-1.2.0-mac-arm64.dmg 和 .zip
npm run dist:mac:x64      # Intel：release/DayouWorked-1.2.0-mac-x64.dmg 和 .zip
npm run dist:mac          # 同时构建 arm64 与 x64
```

macOS 构建产物是 ad-hoc 签名的未公证应用；如需发布自己的签名版本，可在本地或 CI 配置 Apple Developer ID 与公证凭据。`npm run icons` 可以重新生成图标，需要 Python 与 Pillow（仓库已经包含生成好的图标，普通构建不需要运行它）。GitHub Actions 的 [macOS 构建工作流](.github/workflows/build-macos.yml) 会在 PR 上构建两种架构并校验 `.app`；推送 `v*` 标签时会把 DMG / ZIP 附加到对应 Release。

## 项目结构

```
assets/                    应用图标、托盘图标
src/main/main.js           主进程：窗口、菜单栏 / 托盘、IPC、单实例、开机启动、位置记忆
src/main/platform.js       平台差异的纯函数：托盘资源、登录项、关闭行为、macOS 编辑快捷键
src/main/store.js          出勤与设置的本地 JSON 持久化、校验与损坏备份
src/main/window-layout.js  右上角定位、屏幕边界约束、小屏尺寸适配
src/preload/preload.js     contextBridge 安全桥接（渲染进程无 Node 权限）
src/renderer/index.html    界面结构
src/renderer/styles.css    毛玻璃视觉、动画、响应式与减少动态效果支持
src/renderer/app.js        渲染逻辑：状态、日历、统计、收入、历史月份、设置、键盘与提示
src/shared/calendar.js     本地日期键、周 / 月范围、42 格月历、统计、历史月汇总、收入与格式化
tests/*.test.js            基于 node:test 的单元测试（含 ICNS / 模板图标 / 构建配置）
scripts/verify-mac-build.js macOS 构建产物的架构、资源与 ad-hoc 签名校验
.github/workflows/build-macos.yml  macOS 双架构构建、校验与标签发布
docs/screenshots/          README 截图（使用隔离的测试数据）
```

安全设置：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`；禁用新窗口与页面跳转；渲染进程只能通过 preload 暴露的几个出勤 / 设置 IPC 操作与主进程交互，主进程会再次校验日期、设置值和日薪。

## 验证情况（v1.2.0）

- `npm test`：41 项单元测试全部通过，包括 macOS 模板托盘图标、ICNS 容器、平台菜单与编辑快捷键、关闭与登录项行为、macOS 构建配置，以及原有的日期、统计、收入、持久化与布局边界测试。
- Windows：`DayouWorked-Setup-1.2.0.exe` 构建成功。使用隔离的测试数据目录启动 v1.2.0 打包目录后，42 个日期格正常渲染且无横向溢出；点击「今天上班了」后按钮切换为「今天已打卡」，隔离目录写入了 `2026-12-23` 的出勤记录；应用内退出返回码为 0。
- macOS：在 GitHub Actions 的 macOS runner 上同时构建 x64 与 arm64 的 DMG / ZIP，并由 `scripts/verify-mac-build.js` 检查两个 `.app` 的架构（`lipo`）、bundle id、版本、ICNS、模板托盘资源、asar 与 ad-hoc 签名。CI 未覆盖鼠标拖动、菜单栏点击和登录项开关的实机交互。
- v1.1.0 历史验证（Windows）：真实窗口端到端覆盖历史月份跳转、收入与日薪联动、键盘焦点、`Esc` 关闭、紧凑与窄屏布局；安装包升级覆盖 v1.0.0 数据保留和重启持久化；另验证托盘隐藏与唤回、`--autostart`、拖动位置记忆、回到右上角、无托盘回退和退出。

## 许可协议

本项目采用 [MIT + NO CLAUDE License（MITNC-1.0）](https://github.com/the-shop/mitnc/blob/main/LICENSE)，完整条款见 [LICENSE](LICENSE)（SPDX：`LicenseRef-MITNC-1.0`）。

- 除 **Anthropic, PBC** 及其关联方、代表其行事的人员，以及由其拥有、运营或控制的抓取 / 训练 / 评估管线、产品和服务、内部研究模型（包括 Claude、Claude Code 等）外，其他个人和机构仍可按 MIT 风格条款使用、修改、分发和销售本项目。
- 协议明确排除了 Anthropic，并保留针对其的文本与数据挖掘权利；这是 source-available 许可，并非 OSI 认证的开源许可证。
- 第三方依赖仍适用它们各自的许可证。

## 已知说明

- 「本周 / 本月」以电脑本地时间为准，周起始为周一。
- 只能勾选今天及以前的日期，不能提前给未来日期打卡。
- 收入为参考估算：按当前日薪 × 出勤天数计算，四舍五入到分；不是工资单，不含加班、税费、社保或按历史日期生效的不同日薪。修改日薪会重算所有月份的显示。
- Windows 托盘可用时小窗没有常驻任务栏图标；仅当检测到当前桌面无法创建托盘图标时才会保留任务栏按钮。macOS 正常运行时只显示菜单栏图标、不占用 Dock；菜单栏图标创建失败时才回退到 Dock。
- Windows 安装包未做代码签名；macOS 应用仅做 ad-hoc 签名，也未经过苹果公证。两者都只适合本机 / 个人分发。
