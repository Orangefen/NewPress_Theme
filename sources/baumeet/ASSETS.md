# BauMeet 素材清单

- `assets/images/preview.webp`：主题桌面页面截图，用于本地主题管理和离线安装包封面。图形由原创 CSS 与内联 SVG 绘制。
- `templates/partials/art.html`、`templates/partials/icons.html`：主题几何图形及界面图标的内联 SVG。
- `templates/partials/account-icons.html`：账户界面 SVG 图标，随主题提供。账户 partial 对接 NewPress 核心 DOM 契约；业务脚本及表情素材由程序的 `/core-assets/` 提供。
- 品牌默认优先显示核心配置的站点图标；主题几何标记作为未配置图标或关闭此选项时的回退。站点图标由站点媒体管理。
- `assets/css/`：以 CSS 绘制圆、半圆、方块、条纹与网格，作为几何首屏、默认文章封面和构成实验室的视觉元素。
- `assets/fonts/instrument-sans.woff2`：从本仓库 My Phone 主题复用的 Instrument Sans 拉丁可变字体，完整许可见 `assets/fonts/INSTRUMENT-OFL.txt`。中文正文使用访客设备上的中文字体回退，不远程加载字体。

几何视觉为原创图形，不包含外部摄影素材。正式文章封面来自站点内容与媒体库，由站点自行管理。随包第三方资源及归属详见 [第三方说明](THIRD_PARTY_NOTICES.md)。
