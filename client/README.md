# Shopping Cart's Bestiary · Windows sync client

This is the source for the optional **OBR 资料库同步** tray app. The website and OBR Suite library work without it. Use the app if you maintain a personal public repository and want to publish cards and artwork from Windows. The WinForms interface is in Simplified Chinese. See [使用说明.txt](./使用说明.txt) for the detailed Chinese guide.

## Before you install

- Use 64-bit Windows with .NET Framework 4.8, PowerShell, Node.js 22 and Git for Windows with Git Credential Manager. The build uses the .NET Framework compiler. There is no npm install step.
- Fork this repository to your own GitHub account. Use a public fork with a writable `main` branch. The client expects the existing `cards/` library, the matching `tools/build-library.mjs` and both generated catalog markers in the root README. It cannot bootstrap an empty repository.
- Keep your checkout outside the watched folders. Start with an empty local library. The app publishes eligible files at launch and after edits. Only include material you have permission to publish. Images are uploaded even when no card uses them yet.

## Install and build

Run the following in PowerShell from the root of your checkout. This creates a separate workspace under your home folder. Use the exact folder names below. The worker finds the library two levels above the executable and refuses to publish from a plain source checkout.

```powershell
$ErrorActionPreference = 'Stop'
$library = Join-Path $HOME 'BestiaryWorkspace'
if (Test-Path -LiteralPath $library) { throw 'Choose a new workspace path.' }
$plugins = Join-Path $library '插件'
$client = Join-Path $plugins 'OBR资料库同步'
New-Item -ItemType Directory -Force -Path $plugins | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $library '敌人数据\自创敌人\tokens') | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $library '自创NPC') | Out-Null
Copy-Item -LiteralPath '.\client' -Destination $client -Recurse -Force
Set-Location -LiteralPath $client
& '.\程序\编译.ps1'
```

The build writes `资料库同步.exe` next to the `程序` directory. Keep both together. If you update the sources, exit the app first, preserve your local configuration and rebuild the executable.

## Configure and check the target

Create `repository.local.txt` next to the executable. Its only line must be the personal account and repository name, such as `your-account/your-fork`. **Never enter a password, access token, URL or a path to credentials.** The file is ignored by Git. There is no default online destination.

```powershell
$repo = Read-Host 'Your GitHub account/repository'
$repo | Set-Content -LiteralPath '.\repository.local.txt' -Encoding ASCII
$account = $repo.Split('/')[0]
git credential-manager github login --username $account --browser
node '.\程序\watch.mjs' --check
```

Confirm that the destination is your fork and review the JSON report. The check fetches the current branch and tests write access with a dry run. It does not publish or change local cards. If the report shows an unexpected path or an issue, resolve it before launching the app. Sign in through Git Credential Manager only. To switch repositories, exit the app and use a separate workspace so you do not publish the previous library to the new target.

## Everyday use

Double-click `资料库同步.exe` to start syncing. Closing the status window leaves the app running. Right-click its tray icon to pause (暂停自动同步), resume (恢复自动同步), run a check (立即核对并同步) or quit (退出同步). The app does not register itself for automatic startup.

| Relative path in the workspace | What the client publishes |
| --- | --- |
| `敌人数据/自创敌人/` | Enemy cards in UTF-8 JSON |
| `自创NPC/` | NPC cards in the same format |
| `敌人数据/自创敌人/tokens/` | PNG, JPG, JPEG, WebP and GIF files up to 25 MiB each |

- Each card file contains a nonempty `monster` array. Include `name`, `ENG_name`, `source`, `type`, `ac`, `hp.average` or `hp.special`, and `cr`. Keep `source` and `ENG_name` stable. Editing a card already in your fork requires first syncing its unchanged original bytes. The client skips conflicts.
- Place artwork in subfolders named `Tokens` and `Portraits`. Use 手动配图 to associate an image with a card or reserve a future filename. Manual matching is on by default. This controls pairing only. It does not prevent uploading.
- Treat watched folders as public. File names, directory names, image metadata and fields inside `monster` can be published. Keep private files outside these folders. A subdirectory named `不上传` is excluded. A top-level `"publish": false` skips a JSON file only. It does not exclude its images or retract earlier commits.
- The worker waits about eight seconds after edits, compares the remote state and pushes a single commit with new or changed files and regenerated indexes. Local deletion does not delete remote files. The client only writes avatar URLs into local cards after remote verification and backs up the originals first.
- Local state, manual assignments, previews, backups, logs and a bare Git cache are stored under `%LOCALAPPDATA%\ShoppingCartBestiary\account~repository`. Keep this folder private. The OBR Suite library base URL for your fork is `https://raw.githubusercontent.com/ACCOUNT/REPOSITORY/main`.

## Offline tests

From the `client` directory run `node --test ".\程序\测试\sync.test.mjs"`. The suite uses temporary files and local Git repositories. It needs no GitHub login or live workspace. Choose a regular writable temporary directory. The image importer intentionally refuses paths containing hidden or private folder names.

## Source and third-party files

- `程序/Tray.cs`, `PairingForm.cs` and `GalleryPane.cs` implement the tray, pairing and preview UI. `watch.mjs` drives scanning, matching and publishing. `repository.mjs` reads the destination and derives the image URL base.
- The bundled `build-library.mjs` must match the repository's `tools/build-library.mjs`. The worker checks the remote copy and uses its local implementation. The upstream raw URL in the shared builder only shortens README catalog links. It does not choose the Git push target.
- The original client code is covered by the repository's [license](../LICENSE). The bundled `程序/webp/webp_codec.wasm` is the unmodified WebP preview codec from Microsoft Playwright 1.62.1. Retain its [Apache 2.0 license](./程序/webp/LICENSE), [NOTICE](./程序/webp/NOTICE) and [libwebp copyright and conditions](./程序/webp/libwebp-COPYING) when redistributing it.
