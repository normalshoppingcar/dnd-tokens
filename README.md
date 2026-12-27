# dnd-tokens
DND Custom Monster Tokens（dnd怪物token）

## OBR Suite 资料库

在 OBR Suite 设置中选择 **+ 添加库**，名称可填 **自创敌人与 NPC**。将以下整行粘贴到「基础 URL」栏。

```text
https://raw.githubusercontent.com/normalshoppingcar/dnd-tokens/main
```

启用后，在怪物图鉴的「来源筛选」输入 `自制`，或用角色的中文名、英文名搜索。已有同名同来源的本地卡时，插件优先使用本地版本。想使用在线版时，可先备份再移除相应的本地导入项。

[搜索索引](search/index.json) · [图鉴索引](data/bestiary/index.json) · [单卡原件](cards/) · [头像](tokens/)

<!-- obr-cards:start -->
| CR | 角色原件 | 作品 | 头像 |
| --- | --- | --- | --- |
| 1/2 | [疑问（绿色的黎明）](cards/enemies/Ordeals/Doubt_CR0.5.json) | 脑叶公司 | [PNG](tokens/ProjectMoon/Lobotomy-Corporation/Tokens/Ordeals/Dawn/doubt-token-512.png) |
| 1 | [甘德伦·寻岩者](cards/enemies/DND/Gundren%20Rockseeker%28cr1%29.json) | D&D | [PNG](tokens/DND/Tokens/Original/gundren-rockseeker-token-512.png) |
| 3 | [布伦戈·“咬斧者”](cards/enemies/DND/Brughor%20Axe-Biter%28cr3%29.json) | D&D | [PNG](tokens/DND/Tokens/Original/brughor-token-512.png) |
| 5 | [格罗尔王·克拉莫之主](cards/enemies/DND/King_Grol_CR5.json) | D&D | [PNG](tokens/DND/Tokens/Original/king-grol-token-512.png) |
| 26 | [堂吉诃德·游历费伦的化身](cards/npc/Limbus-Company/Don_Quixote_CR26.json) | 边狱公司 | [PNG](tokens/ProjectMoon/Limbus-Company/Tokens/old-don-quixote-token-512.png) |
<!-- obr-cards:end -->

## 同步与维护

本机同步客户端运行时，保存角色 JSON 会更新对应原件、图鉴、搜索索引和上表。客户端也会同步指定 `tokens/` 目录内的 PNG、JPEG、WebP 和 GIF。给单张角色卡配图时，可以把图片命名为与 JSON 相同的文件名，例如 `Don_Quixote_CR26.png`。也支持用角色的中文名或英文名匹配。

图片和角色卡可以先后添加。匹配成功时，客户端会把图片和角色数据一起提交，确认上传后再回填本地头像链接。未匹配到角色的图片仍会公开上传，重名时会提示核对。私有图片与草稿请放到本地的「不上传」子文件夹。

使用插件已有绑定时，请尽量保持 `source` 和 `ENG_name` 不变。已导入的同名本地卡优先于线上版本。

手动维护仓库时，把带有 `monster` 数组的 JSON 放入 `cards/enemies/` 或 `cards/npc/` 的作品目录。使用 Node.js 18 或更新版本在仓库根目录执行以下命令。

```sh
node tools/build-library.mjs
node tools/build-library.mjs --check
```

将原件、更新后的 `data/`、`search/` 和 `README.md` 一起提交。请保留角色目录两侧的标记，方便下次建库。仓库公开，仅存放可公开的角色数据和图片。
