# 主题目录发布

GitHub 为 Orangefen/NewPress_Theme，Gitee 镜像为 chunyangnet_0/NewPress_Theme。统一发布相同 main 提交。当前 catalog.themes-v1.json 使用 schema 2、序号 5，只列 Nexora 1.1.1 和 DocsHub 2.0.2；有效期至 2027-11-24T00:00:00Z。

主题使用 public/v1。Nexora CTA 只接受完整站内路径或 HTTP(S) URL；DocsHub 自定义内容统一使用 home_custom_blocks。当前发行不转换旧设置；两者的 data_compatible 均为 false。

新版本须更新 theme.json，并使用新的 ZIP 路径。先运行 npm run build、npm run check、npm test，以及 python scripts/check_core.py --core ../newpress --theme <slug>。新包必须包含 LICENSE、THIRD_PARTY_NOTICES.md、ASSETS.md 和字体 OFL.txt。保留历史 ZIP、封面和发行元数据原字节。

在配套核心目录执行：

```text
python scripts/build_extension.py --kind theme --source <主题源码绝对路径> --output <新版本ZIP绝对路径>
go run ./cmd/pluginmarket -schema 2 -themes-only -catalog-name catalog.themes-v1.json -key <仓库外原签名私钥路径> -out <全新发行目录> -sequence <大于5的序号> -expires <未来RFC3339时间> -themes <逗号分隔的当前主题ZIP绝对路径> -metadata <完整发行元数据JSON>
```

目录拥有独立签名身份。使用原私钥，不重新生成密钥，不上传私钥；主程序内置公钥才是信任根。data_compatible 仅在实际验证更新和代码回退均能使用现有数据后声明。

发布工具安装验证主题、导出封面并计算摘要和长度，随后签署目录；它不会上传。一次生成目录、可读目录、ZIP 和封面，审阅后合并至本仓库。相同语义版本的包与相同序号的目录都不可改写。

```text
git push origin main
git push gitee main
```

推送后分别匿名下载目录、封面和 ZIP，通过配套核心市场客户端验证签名、刷新、安装与模板加载。两个镜像使用同一签名和包字节。历史版本仅保留审计制品，当前目录不提供旧设置的适配版本。
