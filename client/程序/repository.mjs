// Only an explicitly configured installation can publish. No credentials are stored here.
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export function parseRepository(text) {
  const value = text.trim();
  if (!/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?\/[a-zA-Z0-9_.-]{1,100}$/.test(value) ||
      /\/\.{1,2}$|\.git$|\.$/i.test(value))
    throw Error("repository.local.txt 应只包含 GitHub 用户名/仓库名，不含网址、.git 后缀或凭据。");
  return value;
}

const file = new URL("../repository.local.txt", import.meta.url);
export const repository = existsSync(file) ? parseRepository(readFileSync(file,"utf8")) : "";
export const owner = repository.split("/")[0];
export const profile = repository.replace("/", "~").toLowerCase() || "offline";
// Local Git integration tests work with no real destination or GitHub access.
export const rawBase = repository ? "https://raw.githubusercontent.com/"+repository+"/main/" : "https://example.invalid/offline/main/";

export function requireInstallation(expected) {
  if (!repository) throw Error("请先按 README.md 配置 repository.local.txt。");
  if (expected && expected !== repository) throw Error("发布目标发生变化，请退出并重启同步程序。");
  const app = fileURLToPath(new URL("../", import.meta.url));
  if (basename(app)!=="OBR资料库同步" || basename(dirname(app))!=="插件")
    throw Error("请先把 client 复制为资料目录下的 插件\\OBR资料库同步。");
  if (!process.env.LOCALAPPDATA) throw Error("未找到本机 LOCALAPPDATA 目录。");
}
