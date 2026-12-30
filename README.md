# Shopping Cart's Bestiary

[Browse the bestiary](https://normalshoppingcar.github.io/dnd-tokens/) · [Windows downloads](https://github.com/normalshoppingcar/dnd-tokens/releases/latest) · [Client source](client/README.md) · [中文使用说明](client/使用说明.txt) · [License](LICENSE)

A searchable collection of homebrew D&D creatures and NPCs for the table. Find a creature by its Chinese or English name, filter by type and challenge rating, roll directly from a stat block, and download a single card for [OBR Suite](https://github.com/FullPeople/obr-suite).

The interface switches between Chinese and English. Card text stays in its original language. These cards use the revised monster format with 2014 player rules at this table.

## Use the library in OBR Suite

In the extension settings, add a library and paste **this exact base URL** into the Base URL field.

```text
https://raw.githubusercontent.com/normalshoppingcar/dnd-tokens/main
```

Name it **Shopping Cart's Bestiary**, enable it, then search by name or filter by the source `自制`. A locally imported card with the same source and English name can take priority over its online counterpart. Back it up before removing a local override.

You can also open a creature on the website and choose **Download JSON**. Each file wraps one complete record in a `monster` array and retains the original token URL.

## Browse on GitHub Pages

- Press `/` to focus search. Try `King Grol`, `力量豁免`, or `CR 1/2`. Use the sort button to cycle through descending CR, ascending CR and English name.
- Select a creature to open its sheet. Click an attack bonus, skill, check, save, damage roll or recharge die to roll it. Rolls happen in your browser, outside the tabletop.
- Use the star to save favorites on this browser. The link button copies a stable link to the selected creature. The printer button prints the sheet without the catalog.
- The site reads the [search index](search/index.json) and [bestiary manifest](data/bestiary/index.json) from the same deployment. It joins the records by source and English name. No API key, database, application server or site build is required.

<details>
<summary>Card files and tokens · 自动生成的角色目录</summary>

<!-- obr-cards:start -->
| CR | 角色原件 | 作品 | 头像 |
| --- | --- | --- | --- |
| 1/2 | [疑问（绿色的黎明）](cards/enemies/Ordeals/Doubt_CR0.5.json) | 脑叶公司 | [PNG](tokens/ProjectMoon/Lobotomy-Corporation/Tokens/Ordeals/Dawn/doubt-token-512.png) |
| 1 | [甘德伦·寻岩者](cards/enemies/DND/Gundren%20Rockseeker%28cr1%29.json) | D&D | [PNG](tokens/DND/Tokens/Original/gundren-rockseeker-token-512.png) |
| 3 | [布伦戈·“咬斧者”](cards/enemies/DND/Brughor%20Axe-Biter%28cr3%29.json) | D&D | [PNG](tokens/DND/Tokens/Original/brughor-token-512.png) |
| 5 | [格罗尔王·克拉莫之主](cards/enemies/DND/King_Grol_CR5.json) | D&D | [PNG](tokens/DND/Tokens/Original/king-grol-token-512.png) |
| 26 | [堂吉诃德·游历费伦的化身](cards/npc/Limbus-Company/Don_Quixote_CR26.json) | 边狱公司 | [PNG](tokens/ProjectMoon/Limbus-Company/Tokens/old-don-quixote-token-512.png) |
<!-- obr-cards:end -->

</details>

## Publish cards

**[Download the Windows x64 ZIP (v1.3.0)](https://github.com/normalshoppingcar/dnd-tokens/releases/download/v1.3.0/Shopping-Carts-Bestiary-Sync-v1.3.0-win-x64.zip)** · [SHA-256](https://github.com/normalshoppingcar/dnd-tokens/releases/download/v1.3.0/Shopping-Carts-Bestiary-Sync-v1.3.0-win-x64.zip.sha256) · [Setup guide](client/packaging/START-HERE.txt)

Extract the entire ZIP into a fresh writable folder, then run `Start.exe`. It includes Node.js and a bilingual first-run wizard. Use a personal fork of this repository, 64-bit Windows with .NET Framework 4.8, and [Git for Windows](https://gitforwindows.org/) with Git Credential Manager. No compilation is needed. The tray interface is in Chinese.

The optional [Windows tray app](client/README.md) watches local files, matches images and publishes changes to your own GitHub repository. The public source requires an explicit destination. It includes the C# interface, Node.js worker, PowerShell build script, tests and preview codec.

**Treat watched directories as public.** Images can be published before a card is linked, even with manual matching enabled. Keep private notes, credentials and unpublished assets outside those folders. Removing a local file does not delete an existing remote file.

To maintain the library manually, use Node.js 18 or newer and a checkout of this repository.

1. Put single-card or multi-card JSON files in [cards/enemies](cards/enemies/) or [cards/npc](cards/npc/). Each must have a nonempty `monster` array. Place public artwork in [tokens](tokens/) and reference an HTTPS URL in `tokenHref.url`.
2. Keep `source` and `ENG_name` stable. Together they identify a creature. Changing either can break existing links and bindings.
3. Run the commands below in the repository root. Commit the card files, any new images, the rebuilt indexes and the updated README together.

```sh
node tools/build-library.mjs
node tools/build-library.mjs --check
node --test tests/site.test.mjs
```

The builder owns the catalog between the two HTML comments above, as well as `data/` and `search/`. Leave the markers in place. Keep the repository and client copies of `build-library.mjs` identical when upgrading. A version mismatch stops automatic publishing.

## Run or host a copy

Run `python -m http.server 8000 --bind 127.0.0.1` from the repository root, then open [localhost:8000](http://localhost:8000/). The browser needs HTTP to fetch the JSON files. The desktop client is optional.

For a public fork, enable **Settings → Pages → Deploy from a branch → main → / (root)**. The included `.nojekyll` file lets Pages serve the static files as written. Each push to the publishing branch updates the site. For project sites under `OWNER.github.io/REPOSITORY/`, the site derives the GitHub link and OBR base URL from that address. For custom domains, set the fallback repository in [site/app.js](site/app.js) and update the URLs in this README. See [GitHub's Pages publishing guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

## Licensing and credits

The [MIT license](LICENSE) covers the original software and accompanying software documentation in this repository, including the site code, builder, tests and sync client. It does not grant rights to game content, character names, stat blocks, indexed data, token images, portraits or other artwork. Those materials remain subject to their respective rights and permissions. The masthead artwork was generated for this site.

The bundled WebP preview component has separate [Apache 2.0 terms](client/程序/webp/LICENSE), [notices](client/程序/webp/NOTICE) and [libwebp notices](client/程序/webp/libwebp-COPYING). This independent fan project is unaffiliated with the publishers of the referenced games, Owlbear Rodeo and OBR Suite.
