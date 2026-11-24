# NewPress Theme

独立的 NewPress 主题源码与发行仓库。主题不随 NewPress 主程序源码包发布，通过主题市场或本地 ZIP 安装。

官方签名目录包含 **Nexora 1.1.1** 科技企业官网主题，以及 **DocsHub 2.0.2** 文档与教程主题，均使用 `public/v1` 展示契约。Nexora 扩充了首页模块、企业事实、合作伙伴、常见问题、新闻、联系资料、导航和阅读设置；DocsHub 在文档阅读与学习系列之外，覆盖问答、圈子、反馈、快讯、账户、资源商城和可编排首页。主题说明见 [Nexora](sources/nexora/README.md) 与 [DocsHub](sources/docshub/README.md)。两个主题均收录于序号 5 的官方签名目录，可通过主题市场安装。

![DocsHub 封面](sources/docshub/assets/images/preview.webp)

![Nexora 封面](sources/nexora/assets/images/preview.webp)

[My Phone](sources/my-phone/README.md) 是特殊类动效模板参考，用户可基于源码自行二次开发与设计。内置手机 3D 拆解，可切换为自定义产品图文；规格和产品动态可按需开启。[1.2.2 离线安装包](packages/themes/my-phone-1.2.2.zip) 可本地安装。

[BauMeet 1.3.2](sources/baumeet/README.md) 是包豪斯风格的内容主题，支持核心首页模块编排、文章、专题、圈子、链接、反馈、个人中心及账号注册与恢复，默认使用站点标题、图标与说明。提供响应式布局、卡片和阅读设置，首页编排默认只启用首屏与文章；支持本地开发与离线打包，尚未加入官方签名市场目录。

## 目录

- `sources/nexora/`：可独立安装的主题源码，含清单、模板、设置、图片和字体。
- `sources/docshub/`：面向文档、技术与教程站点的主题，统一 236 项当前设置。
- `sources/my-phone/`：面向硬件发布的单页主题，包含分阶段的 3D 结构演示与技术规格。
- `sources/baumeet/`：包豪斯风格的内容主题，含文章列表、阅读、搜索归档、评论与系列页面。
- `packages/themes/`：版本化 ZIP，已发布的同版本文件不可覆盖。
- `previews/themes/`：随签名目录发布的独立封面；由发布工具生成。
- `releases/`：发行说明与元数据。
- `tests/`：主题前端及真实核心集成检查；不进入安装包。
- `scripts/`：资源构建、ZIP 打包和核心集成测试助手。

## 开发与安装

```powershell
npm ci
npm run build
npm run check
npm test
python scripts/check_core.py --core "../newpress"
python scripts/check_core.py --core "../newpress" --theme docshub
```

发布包已包含浏览器资源，运行时不需要 Node 或 Python。使用接入官方主题源的 NewPress，进入后台「主题市场」，等待自动检查完成，安装 DocsHub 或 Nexora，然后点击「使用此主题」。显式部署配置可按 [部署配置](deployment.env.example) 指定目录与公钥。

离线安装：在 NewPress 部署目录执行 `newpress theme install <主题 ZIP 绝对路径>`（安装时停止占用主题目录的实例），启动后到后台使用此主题。当前离线包为 Nexora 1.1.1、DocsHub 2.0.2、My Phone 1.2.2 和 BauMeet 1.3.2，均使用配套当前核心。历史安装包作为审计产物保存；新版本使用新的 ZIP 文件名，打包器拒绝覆盖旧制品。

主题只实现公共展示；登录、后台、内容、媒体、评论、支付及权限仍由核心处理。主题设置保存在站点数据目录；切换和卸载不会删除文章或自定义设置。

## 仓库与发行目录

- GitHub 主仓库：[Orangefen/NewPress_Theme](https://github.com/Orangefen/NewPress_Theme)
- Gitee 镜像：[chunyangnet_0/NewPress_Theme](https://gitee.com/chunyangnet_0/NewPress_Theme)

两端使用相同的 `main` 提交，同时托管源码、签名目录、封面和安装包，与主程序和 `newpress_Plug` 分别发布。

核心的市场界面、安装校验和切换逻辑保留在 NewPress。此仓库只提供主题及已签名的目录，不包含服务器逻辑、站点数据或私钥。配套核心默认使用独立的主题目录和公钥；自定义源必须同时指定地址与公钥，插件源配置不会更改主题来源。

当前目录为 `catalog.themes-v1.json`（schema 2、序号 5），只列 Nexora 1.1.1 和 DocsHub 2.0.2，有效期至 **2027-11-24 00:00 UTC**。可读元数据见 `catalog.themes-v1.readable.json`，本次发行元数据见 `releases/catalog.themes-v1.sequence-5.metadata.json`，公钥副本见 `signing-public-key.txt`。更新目录需要递增序号并重新签名，不能依赖仓库中的公钥文件自动建立或更改信任。[发布说明](PUBLISHING.md) 包含后续发布与镜像同步流程。

## 许可证与素材

本仓库原创代码和文档继续采用 [Apache-2.0](LICENSE)。每个主题源码目录与新安装包都应携带完整 `LICENSE`；`theme.json` 中的许可名称不能代替许可正文。

项目配图为 AI 生成素材，不另列来源署名。Nexora、DocsHub 随包字体继续采用独立的 OFL-1.1，保留字体许可与版权声明。对应文件及许可正文见 [第三方素材说明](THIRD_PARTY_NOTICES.md) 和各主题的 `THIRD_PARTY_NOTICES.md`、`ASSETS.md`。

BauMeet 的封面为页面截图，几何图形由原创 CSS 与内联 SVG 绘制；其本地 Instrument Sans 字体保留 SIL OFL-1.1 许可与版权声明。

## 当前设置契约

Nexora CTA 使用完整站内路径或 HTTP(S) 地址。DocsHub 统一 236 项设置；DocsHub 与 BauMeet 的自定义内容统一使用 `home_custom_blocks`，每个实例保存自己的显示设备设置。图片字段明确声明图片控件，当前源码不声明旧单例 HTML 设置转换或数据兼容 OTA。
