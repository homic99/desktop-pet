# 模组市场上架材料（desktop-pet v0.9.10）

本文件是提交到 [folium-compound](https://github.com/chthollyphile/folium-compound) 模组市场的操作手册与表单文案。表单模板以官方 `mod-submission.yml` 为准（标题 `[模组提交]`、标签 `mod-submission`）。

## 1. 基本信息

| 项目 | 内容 |
| --- | --- |
| 模组名称 | 桌面宠物 |
| 模组 id | `desktop-pet` |
| 当前版本 | `0.9.10` |
| 源码仓库 | <https://github.com/homic99/desktop-pet> |
| 版本 ref | `v0.9.10`（tag，指向发布 commit） |
| 模组目录 | 留空（仓库根目录即模组目录） |
| 发布渠道 | 正式发布 / Release（可按维护者建议调整） |
| 分类 | 界面与交互 / Interface（`interface`） |
| 许可证 | MIT |
| Folia 版本范围 | `>=0.8.0`（不写上界；使用 Folium 2 清单字段与 `contexts: ["main"]`，按市场说明需 >=0.8.0；已在 Folia 0.8.2 与 0.8.4 验证） |
| 权限 | `playback.read`、`playback.control`、`filesystem.data`、`platform.netease.read`、`platform.netease.write`；experimental：`platform.raw` |
| embedOrigins | 无 |
| 市场预览图 | `assets/preview.jpg`（1280×720 JPEG，约 180 KB，≤1MB） |
| 运行截图 | 提交 issue 时由本机 Folia 实机截取并直接拖入上传（只留在 issue，不进入仓库） |
| 许可证文件 | `LICENSE`（MIT）；`vendor/three.LICENSE.txt`（Three.js r171，MIT） |

> 仓库地址使用 `https://github.com/homic99/desktop-pet`。提交前必须确认该仓库已公开、已推送 `main` 与 `v0.9.10` tag；若最终仓库名不同，请同步修改 `mod.json` 的 `repository` / `bugs`、`README.md` 与本文件。

## 2. 提交 Issue 表单文案

在 <https://github.com/chthollyphile/folium-compound/issues/new?template=mod-submission.yml> 新建 issue，标题填：

```text
[模组提交] 桌面宠物
```

各字段粘贴以下内容：

### 模组 id / Mod id

```text
desktop-pet
```

### 源码仓库 / Source repository

```text
https://github.com/homic99/desktop-pet
```

### 版本 / Version (tag or commit)

```text
v0.9.10
```

### 模组目录 / Mod directory

留空（`mod.json` 在仓库根目录）。

### 发布渠道 / Channel

`正式发布 / Release`。

### 分类 / Category

`界面与交互 / Interface (interface)`。

### 模组说明 / Description

```text
桌面宠物住在 Folia 桌面上，会随播放状态陪你听歌、休息和散步，适合希望桌面更有陪伴感、同时常用 Folia 听歌的用户。

内置两套默认形象：原创 Q 版 3D「小核同学」与支持 10 套造型自动轮换的「噜噜」，均可开关实时 3D，WebGL 不可用或初始化失败时自动回退 2D；支持导入 PNG / GIF / APNG / WebP / JPEG 自定义形象（单图模式或按待机 / 听歌 / 休息 / 开心四态替换），也可复制默认皮肤修改。桌宠可自由拖动、鼠标穿透、调整尺寸（100–360px）；待机与听歌时会自主张望、伸懒腰、打哈欠、小跳等并偶尔冒泡，按固定节拍在桌面散步（每 4 次移动有 1 次小跑），右键可摸头、喂橘子、泡澡或「陪我歇会儿」。

听歌体验包括：透明侧边歌词（字号 8–24、透明 / 气泡样式与自定义颜色）、仅旁路读取 Folia 播放音频的节拍律动与五类歌曲氛围光晕（不访问麦克风）、本地成长档案、听歌陪伴统计与周报 PNG 导出；桌宠旁 300×78 悬浮迷你播放器显示真实歌曲封面、歌名歌手、氛围标签与可拖动进度条，支持上一曲 / 播放暂停 / 下一曲 / 打乱、红心收藏及收藏到自己的网易云歌单，提供暗色玻璃 / 轻透玻璃 / 透明三档外观与本地 toast 反馈。还有可关闭的天气联动自动换装（IP 粗略定位 + Open-Meteo，离线回退缓存），以及包含 28 项配置的「桌宠设置中心」（桌宠设置 / 形象管理 / 听歌陪伴三标签，与 Folia 设置页双向同步）和 21 条可绑定快捷键的命令。

不访问麦克风，不上传用户数据；配置、听歌统计与缓存均保存在本机模组数据目录。
```

### 权限说明 / Permissions

```text
- playback.read：读取 Folia 当前播放状态、歌曲信息、进度与旁路音频分析数据，用于歌词、封面、节拍律动和歌曲氛围联动；不访问麦克风。
- playback.control：迷你播放器与命令中的上一曲、播放 / 暂停、下一曲、打乱队列、拖动进度与红心收藏。
- filesystem.data：在模组数据目录保存配置、自定义形象、听歌统计、封面缓存、天气缓存与运行日志。
- platform.netease.read：通过 Folia 的网易云平台能力读取当前账号的红心收藏状态与自己创建的歌单列表。
- platform.netease.write：收藏 / 取消收藏当前歌曲，以及把当前歌曲加入自己创建的网易云歌单。
- experimental: platform.raw：调用宿主网易云平台原始接口读取歌单列表、歌曲收藏状态与执行歌单添加（user_playlist / playlist_tracks / song 详情）；音源未就绪时只在本机重探，不做任意外部请求。
- embedOrigins：无。contexts：main。不声明麦克风权限，不使用远程脚本 / 远程代码。

联网仅发生在：查询歌曲封面（music.163.com / *.126.net，经 Folia 平台能力或公开封面域名）；开启天气联动时访问 api.ip.sb、ipwho.is、api.bigdatacloud.net 做 IPv4 粗略定位，并访问 api.open-meteo.com 查询天气。关闭天气联动后停止定位与天气请求。所有数据只保存在本机，不上传用户使用数据。
```

### 许可证 / License

```text
MIT（见仓库 LICENSE；内置 Three.js r171 的 MIT 许可证见 vendor/three.LICENSE.txt）
```

### 运行截图 / Screenshot

把实机运行截图直接拖进该输入框上传（必须是 GitHub 上传的图片，不接受外部链接）。截图要求：

- 先重启 Folia，确认已加载本批修复后的 v0.9.10 文件；
- 在 Folia 0.8.4 中打开「模组」页（或能看出 Folia 版本 / 界面的页面），同时让桌面宠物、迷你播放器或桌宠设置中心出现在画面内；
- 用 `Win + Shift + S` 截取包含 Folia 窗口与桌宠的屏幕区域，检查没有露出私人账号信息后拖入上传。

### 确认 / Confirmations

三项全部勾选：

- [x] 我是这个模组的作者，或有权代表作者提交
- [x] 模组不收集或上传用户数据，也不下载并执行远程代码（除非这是它明确声明的功能）
- [x] 我了解每个新版本都要经过审查才会签名

## 3. 发布前检查清单

- [x] `mod.json` 已通过 Folia 官方 `validateManifest` 校验；字段仅包含 Folium 2 支持项（未添加不支持的 `license` / `homepage`）。
- [x] `mod.json` 的 `description` 已重写为当前版本（668 字符，无版本历史堆砌 / 番茄钟 / 喝水久坐提醒 / 偶尔小跑等过期文案），补充 `repository` 与 `bugs`。
- [x] `assets/preview.jpg` 已更新为 v0.9.10 当前功能预览：1280×720、接近 16:9、约 180 KB（上限 1MB），市场预览规则全部满足。
- [x] `folia` 范围保留 `>=0.8.0`，不写上界；与 `folium: 2` 清单及 `contexts` 用法一致。
- [x] 第三方库 Three.js r171 已附带 `vendor/three.LICENSE.txt`；根目录 `LICENSE` 为 MIT。
- [x] 权限、experimental、联网地址与隐私说明逐条写清；无麦克风权限。
- [x] 无符号链接、无 `folium.sig.json`、无 `node_modules`；Git 提交已忽略 `_research/` 与 `_backup/` 等开发目录。
- [x] 全量测试 178/178 通过；语法检查通过；打包 zip 仅含运行时文件、皮肤、Three.js 及许可证、预览图与说明文档。
- [x] `README.md`、`CHANGELOG.md`、`skins/lulu/skin.json` 已清理过期版本说明与「仅本地使用 / 需授权」旧表述。
- [ ] 在 GitHub 创建公开仓库 `homic99/desktop-pet`，推送 `main` 与 `v0.9.10` tag。
- [ ] 重启 Folia 后截取一张实机运行截图，拖入提交 issue 的「运行截图」框。

## 4. 提交步骤

1. 确认 GitHub 仓库已公开并包含 `v0.9.10` tag：
   ```powershell
   git push -u origin main
   git push origin v0.9.10
   ```
2. 打开官方提交表单：
   <https://github.com/chthollyphile/folium-compound/issues/new?template=mod-submission.yml>
3. 标题与正文按第 2 节复制，上传实机运行截图，勾选三项确认后提交。
4. CI 会在 issue 中回复检查结果与将签名的文件清单；按提示等待维护者审查 / 签名，后续新版本使用「模组更新 / Mod update」模板编辑或新开更新 issue。

## 5. 后续版本更新流程

1. 修改代码并更新 `mod.json` 的 `version`、`main.cjs` 的 `MOD_VERSION` 与测试中的版本断言。
2. 更新 `assets/preview.jpg`（如界面或功能有可见变化）、`README.md` 与 `CHANGELOG.md` 顶部。
3. 运行 `node --check` 与 `node --test`，重新打包 `desktop-pet-v<版本>.zip`。
4. 提交 commit，打 tag `v<版本>` 并推送到 GitHub。
5. 在市场上的原提交 issue 下按维护者要求更新，或使用官方「模组更新 / Mod update」表单；新版本必须经过审查才会重新签名。

## 6. 审核关注点速查

| 关注点 | 现状 |
| --- | --- |
| 第三方库与许可证 | Three.js r171（MIT）本地打包，无 CDN、无远程加载；附 `vendor/three.LICENSE.txt`。 |
| 远程代码 / 动态执行 | 无远程脚本下载或执行；网络请求只用于封面图片、定位 / 天气接口与宿主提供的网易云平台能力。 |
| 隐私 | 不上传遥测或听歌数据；听歌统计、配置、缓存与日志全部保存在本机模组数据目录；无麦克风权限。 |
| 网络请求范围 | 天气定位 / 天气仅在开启天气联动时请求，可一键关闭；关闭后仅保留歌曲封面与歌单按需联网。 |
| 宿主兼容 | Folium 2 清单 + `contexts: ["main"]`；无上界 `folia` 约束；兼容 Folia 0.8.2 内置网易云与 0.8.3+ 社区音源模组（音源未就绪自动重探）。 |
| 3D 失败兜底 | WebGL 不可用 / 初始化失败自动回退 2D；切换内置 3D 形象会重置失败标记重新尝试。 |
| 辅助窗口崩溃恢复 | 设置中心 / 迷你播放器 / 歌词浮窗崩溃后限频自动重载（60 秒内最多 2 次），并清理定时器与状态。 |
| 文件规模 | 远低于社区限制 300 文件 / 24MB（发布 zip 54 个文件、约 1.55MB）。 |