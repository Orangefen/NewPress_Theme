# BauMeet 设置说明

适用于 1.3.2。主题设置由核心验证、保存和生成外观 CSS，前台通过 `public/v1` 数据读取。设置不改变业务模块权限，也不创建路由。

## 品牌与首页

使用 107 项当前设置。品牌名称、品牌副标题、页脚介绍、首屏引导文字、本站介绍文字允许为空。

| 键 | 默认值或作用 |
| --- | --- |
| `use_site_icon` | `true`，品牌优先采用核心站点图标，缺失时使用几何标记 |
| `brand_label` | 空，使用核心站点标题 |
| `brand_caption`、`footer_note` | 空，隐藏相应补充文字 |
| `show_hero` | `true`，保留首屏总开关；同时遵守首页布局的显示设备设置 |
| `hero_eyebrow` | 空，隐藏引导文字 |
| `hero_title`、`hero_emphasis` | 首屏标题两行，默认“设计，”“就在日常。” |
| `hero_description` | 首屏简介 |
| `hero_action_label`、`hero_action_url` | 默认“浏览文章”、`/explore/`，链接仅限站内路径或页内锚点 |
| `show_about`、`intro_title`、`intro_description` | 介绍开关、标题与文字；文字为空时依次使用站点说明、标语，没有内容时隐藏 |
| `show_lab` | `false`，关闭构成演示区 |
| `show_join`、`join_title`、`join_description` | 账号入口区域的开关和文字，默认关闭 |
| `accent`、`paper` | 默认 `#df3d30`、`#f5f2e9`，映射 `--red`、`--paper` |
| `animate` | `true`，始终尊重系统减少动态效果偏好；关闭后个人中心弹层和提示也停止动画 |

介绍、构成演示和参与区域位于编排区域之后，通过各自的当前开关控制显示。

## 布局与卡片

| 键 | 取值与作用 |
| --- | --- |
| `layout_width` | 960–1440 px，默认 1248；`--shell-width` |
| `card_columns` | `2` / `3` / `4`，默认 `3`；生成 `baumeet-columns-*` 类，窄屏自动适配 |
| `card_ratio` | `landscape` / `square` / `wide`，对应 8:5、1:1、16:9；默认 8:5，映射 `--card-ratio` |
| `card_cover` | `all` / `real` / `none`，默认全部；无封面时可用主题几何图形 |
| `show_card_excerpt` | 默认 `true`，显示摘要 |
| `show_card_category` | 默认 `true`，显示分类 |
| `show_card_date` | 默认 `true`，显示发布日期 |
| `show_card_author` | 默认 `true`，显示作者 |

## 阅读与导航

| 键 | 默认值或作用 |
| --- | --- |
| `show_article_meta` | `true`，显示作者与发布日期 |
| `show_article_excerpt`、`show_article_cover` | `true`，显示文章摘要与封面 |
| `show_article_tags`、`show_article_series` | `true`，显示标签与所属专题；专题仍受模块状态限制 |
| `show_toc` | `true`，正文有小节标题时生成目录；无标题时不显示 |
| `show_reading_progress` | `true`，显示阅读进度 |
| `reading_width` | 600–960 px，默认 780；`--reading-width` |
| `reading_font_size` | 14–22 px，默认 15；`--reading-font-size` |
| `show_breadcrumbs` | `true`，显示面包屑导航 |
| `header_sticky` | `false`；生成 `baumeet-header-sticky` 或 `baumeet-header-static` |
| `show_header_search`、`show_header_account` | `true`，显示页眉搜索与账号入口 |
| `show_back_top` | `true`，显示页脚返回顶部按钮 |
| `paper_texture` | `true`；生成 `baumeet-texture` 或 `baumeet-plain` |

目录、阅读进度和增强导航在 JavaScript 可用时工作；关闭增强不会改变文章正文。

## 首页布局契约

主题声明 `home-layout/v1`，支持核心「首页布局」的三个区域。排序字段只接受注册模块键和有效自定义组件键；不使用任意 HTML 拼接模块结构。

| 排序字段 | 默认顺序 |
| --- | --- |
| `home_top_order` | `hero,notice,channels,categories,carousel,search_banner` |
| `home_main_order` | `feed,series,spotlight,community` |
| `home_aside_order` | `welcome,checkin,recent,authors,tags,stats,subscribe` |

每项均有 `home_<模块键>_visibility`，取 `both`、`desktop`、`mobile` 或 `hidden`。`hero` 与 `feed` 默认 `both`，其余默认 `hidden`。`sidebar_enabled` 默认 `true`，只有存在可见侧栏组件时才占用侧栏空间。

`home_module_gap` 为 12–32 px（默认 28），映射 `--home-module-gap`；`home_sidebar_width` 为 260–360 px（默认 292），映射 `--home-sidebar-width`。

### 内容、公告与自定义组件

| 键 | 默认值或作用 |
| --- | --- |
| `home_feed_title` | 默认“最新文章” |
| `home_feed_sort` | `published` / `updated` / `oldest`，默认按发布时间降序 |
| `feed_columns` | `list` / `grid`，默认 `grid`；网格列数由 `card_columns` 控制 |
| `home_notice_title`、`home_notice_text` | 默认“公告”和空正文；空公告不显示 |
| `home_notice_url`、`home_notice_link_label` | 可选站内链接，默认无链接，按钮默认“查看” |
| `home_featured_ids` | 可选的逗号分隔文章 ID，最多填写 12 个；核心按顺序投影最多 6 篇公开文章 |
| `home_category_count`、`home_series_count` | 1–8，默认 4；控制首页分类与专题数量 |
| `home_custom_blocks` | 受支持的 `home-html-blocks` 字符串；默认空，最多 12 个实例、64 KiB |

自定义组件由核心解析并净化。每个实例的标题最多 80 字，HTML 最多 4096 字；脚本、事件和不支持的 HTML 不会获得额外权限。空字符串或 `[]` 表示没有自定义实例，显示设备由每个实例的 `visibility` 字段控制。排序和设备可见性应在核心布局编辑器中调整。

### 图片轮播

四张图片分别使用 `home_slide_1_*` 至 `home_slide_4_*`，每张包含 `title`、`summary`、`image`、`url`。所有内容默认空，必须同时填写标题和图片才会进入核心轮播数据。图片和链接使用站内地址，图片字段明确使用图片控件。

- `home_carousel_animation`：`slide` / `fade`，默认滑动。
- `home_carousel_autoplay`：默认 `false`。
- `home_carousel_interval`：2–15 秒，默认 5 秒。
- `home_carousel_autohide`：默认 `false`。

轮播至少有两张图片时才需要切换。减少动态效果与暂停状态优先于自动播放设置。

### 背景搜索栏

`home_search_title`、`home_search_summary`、`home_search_placeholder` 分别控制标题、说明和输入提示。默认“搜索文章”、空、“输入关键词”。`home_search_terms` 用逗号或换行分隔，核心去重后最多投影 6 个词。

`home_search_background` 取 `gradient`、`image`、`video`，默认 `gradient`。`image` 使用静态图片；`home_search_poster`、`home_search_image`、`home_search_video` 均为空的可选站内媒体地址。

`home_search_motion` 仅控制渐变和视频背景，默认 `false`。启用后提供暂停按钮；系统减少动态效果或主题关闭动画时保持静态，省流量时默认暂停。访客可明确播放省流量模式下的背景；手动暂停状态不会因切换标签页或系统偏好而丢失。

## 设置保存

范围、枚举、颜色、URL、重复模块和自定义实例均由核心校验。外观预览不保存设置；保存、导入和导出使用核心 revision 与原子写入机制。主题不接受自定义 CSS 或服务端代码。

## 个人中心

`show_header_account` 控制页头账号入口；关闭后仍可通过页脚进入个人中心，并在快捷入口退出登录。页面宽度、强调色、背景色和动画设置同样应用于个人中心。账户角色、评论模块状态、钱包与会员规则、通知订阅条件由程序决定，不另设一套主题业务开关。
