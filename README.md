# dnd-tokens
DND Custom Monster Tokens（dnd怪物token）

## OBR Suite 资料库

在 OBR Suite 设置中选择 **+ 添加库**，名称可填 **自创敌人与 NPC**。将以下整行粘贴到「基础 URL」栏。

```text
https://raw.githubusercontent.com/normalshoppingcar/dnd-tokens/main
```

启用后，在怪物图鉴的「来源筛选」输入 `自制`，或用角色的中文名、英文名搜索。已有同名同来源的本地卡时，插件优先使用本地版本。想使用在线版时，可先备份再移除相应的本地导入项。

[搜索索引](search/index.json) · [图鉴索引](data/bestiary/index.json) · [单卡原件](cards/) · [头像](tokens/)

| CR | 角色原件 | 作品 | 头像 |
| --- | --- | --- | --- |
| 1/2 | [疑问（绿色的黎明）](cards/enemies/Ordeals/Doubt_CR0.5.json) | 脑叶公司 | [PNG](tokens/ProjectMoon/Lobotomy-Corporation/Tokens/Ordeals/Dawn/doubt-token-512.png) |
| 1 | [甘德伦·寻岩者](cards/enemies/DND/Gundren%20Rockseeker%28cr1%29.json) | D&D | [PNG](tokens/DND/Tokens/Original/gundren-rockseeker-token-512.png) |
| 3 | [布伦戈·“咬斧者”](cards/enemies/DND/Brughor%20Axe-Biter%28cr3%29.json) | D&D | [PNG](tokens/DND/Tokens/Original/brughor-token-512.png) |
| 5 | [格罗尔王·克拉莫之主](cards/enemies/DND/King_Grol_CR5.json) | D&D | [PNG](tokens/DND/Tokens/Original/king-grol-token-512.png) |
| 26 | [堂吉诃德·游历费伦的化身](cards/npc/Limbus-Company/Don_Quixote_CR26.json) | 边狱公司 | [PNG](tokens/ProjectMoon/Limbus-Company/Tokens/old-don-quixote-token-512.png) |

## 更新卡片

1. 将带有 `monster` 数组的角色 JSON 放入 `cards/enemies/` 或 `cards/npc/` 下的作品目录。图片存放在 `tokens/`，卡片通过 `tokenHref.url` 引用公开的 HTTPS 地址。
2. 在仓库根目录用 Node.js 18 或更高版本运行 `node tools/build-library.mjs`，再运行 `node tools/build-library.mjs --check` 校验。发布版会兼容图鉴的 AC 与体型显示格式，原件保持不变。
3. 将原件、图片、生成的 `data/` 和 `search/` 一起提交，并按需更新上表。保留已有角色的 `source` 和 `ENG_name`，以兼容场景中已有的绑定。

这是公开仓库。只存放可公开的卡片和图片。
