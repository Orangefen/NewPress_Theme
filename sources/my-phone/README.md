# My Phone · 产品宣传

My Phone 是 NewPress 的产品宣传主题。内置手机演示使用 WebGL，滚动依次展开显示屏、中框、主板、电池和相机模组。自定义产品使用站长提供的图片和文案，保留双栏布局和滚动切换。主题资源随安装包提供，运行时无需 Node、外部 CDN 或模型服务。

## 特殊说明

本主题作为特殊类动效模板参考，用户可基于源码自行进行二次开发与设计。可按产品需求调整页面布局、视觉风格和滚动交互，替换模型并重新设计拆解动画。素材与代码的使用遵循项目附带的许可说明。

## 安装与配置

在部署目录执行 `newpress theme install <my-phone-1.2.2.zip 的绝对路径>`，再到后台启用 My Phone。使用配套当前 NewPress，本版的首屏和章节图片字段明确声明图片控件。

1. **外观 → 首页模块**：选择「自定义产品（图文）」，按需打开「技术规格」和「产品动态」。保留「内置手机」时，可继续修改演示手机的副标题、说明和规格；默认数据为概念机参数。
2. **外观 → 自定义产品 · 首屏**：填写产品名和简介，将产品图上传到媒体库，复制以 `/media/` 开头的链接。购买、询价或联系按钮要同时填写文字和链接，可指向站内页面或 HTTPS 地址。
3. **章节 1–5**：按顺序填写需要展示的章节。标题留空即隐藏本章。首屏和每个展示章节都配图时，主页才启用滚动换图；没有配齐时，页面按普通图文排版。建议使用同一画布比例（如 3:2）的 WebP 或 PNG，给图片填写简短的替代文字。
4. **规格**：最多四行，自定义名称和值，单位直接写在值里。空行和只有名称或值的行不显示。模块固定放在产品展示后；本版不提供拖拽排序。
5. **产品动态**：在 NewPress 内容后台正常发布文章。首页自动显示最近三篇公开文章，无文章时隐藏区块；草稿、未到发布时间的文章和独立页面不会进入首页。卡片使用文章标题、摘要和可选封面，链接进入文章详情；「全部文章」进入 NewPress 的 `/explore/`，可在站点导航中另加文章分类、帮助页或更新记录入口。

发布前，在后台「外观」检查文案、图片和链接，再到公开首页确认滚动效果。外观预览不运行前台脚本，会逐章显示静态内容；文章搜索、归档和分页由 NewPress 提供。文章、独立页面和草稿预览使用主题的详情模板，沿用站点 SEO、菜单、评论设置与页脚。

## 为其他产品制作 3D 拆解

现有后台的自定义模式以图片展示产品。制作新产品的实时拆解，需要可分别控制的部件和对应的拆解顺序、位移、镜头、标注及每章备用图。项目中的内置手机在 `assets/js/phone-model.js` 定义部件，`assets/js/phone-art.js` 处理材质，`assets/js/scene.source.js` 定义拆解姿态。主题没有自动把任意 GLB 文件拆成可控部件的入口。内置模式在 WebGL 不可用或系统启用「减少动态效果」时使用备用图。

## 开发

在主题仓库根目录运行：

```powershell
npm ci
node scripts/build_theme.mjs --source sources/my-phone
node scripts/build_theme.mjs --source sources/my-phone --check
npm run package:my-phone
```

包路径为 `packages/themes/my-phone-1.2.2.zip`。打包器不会覆盖已存在的包。要启动隔离预览，从 NewPress 核心目录执行：

```powershell
$myPhonePreview = Join-Path (Get-Location) 'output/my-phone-preview'
$env:NEWPRESS_ADDR = '127.0.0.1:8765'
$env:NEWPRESS_PUBLIC_URL = 'http://127.0.0.1:8765'
$env:NEWPRESS_DATA_DIR = Join-Path $myPhonePreview 'data'
$env:NEWPRESS_THEMES_DIR = Join-Path $myPhonePreview 'themes'
$env:NEWPRESS_PLUGINS_DIR = Join-Path $myPhonePreview 'plugins'
$env:NEWPRESS_ACTIVE_THEME = 'my-phone'
go run ./cmd/newpress theme install '../NewPress_Theme/packages/themes/my-phone-1.2.2.zip'
go run ./cmd/newpress serve
```

浏览 `http://127.0.0.1:8765/`。
