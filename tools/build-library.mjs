// Run with Node.js 18+ from a checkout of this repository. No packages required.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("../", import.meta.url))
const checkOnly = process.argv.includes("--check")
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0

function* cardFiles(path) {
  const entries = readdirSync(path, { withFileTypes: true }).sort((a, b) => compare(a.name, b.name))
  for (const entry of entries) {
    const file = join(path, entry.name)
    if (entry.isDirectory()) yield* cardFiles(file)
    else if (entry.isFile() && /\.json$/i.test(entry.name)) yield file
  }
}

// Keep source and ENG_name stable. OBR Suite uses both to bind a placed token.
const sizes = { T: "超小型", S: "小型", M: "中型", L: "大型", H: "巨型", G: "超巨型" }
const groups = new Map()
const seen = new Map()
for (const file of cardFiles(join(root, "cards"))) {
  const doc = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""))
  if (!Array.isArray(doc.monster) || !doc.monster.length) throw Error("Missing monster array in " + file)
  for (const original of doc.monster) {
    const m = { ...original }
    if (!m.name?.trim() || !m.ENG_name?.trim() || !m.source?.trim()) throw Error("Missing name or source in " + file)
    const code = m.source.trim().toUpperCase()
    if (!/^[\p{L}\p{N}_-]+$/u.test(code) || code !== m.source) throw Error("Invalid source code in " + file)
    const key = code + "::" + m.ENG_name.trim().toLowerCase()
    if (seen.has(key)) throw Error("Duplicate " + key + " in " + seen.get(key) + " and " + file)
    seen.set(key, file)
    if (m.tokenHref?.type !== "external" || !m.tokenHref.url?.startsWith("https://")) throw Error("Missing HTTPS token in " + file)

    // The preview and the info panel expect an AC array and render size separately.
    if (typeof m.ac === "number") m.ac = [m.ac]
    const prefix = sizes[m.size?.[0]]
    if (prefix && typeof m.type === "string" && m.type.startsWith(prefix)) m.type = m.type.slice(prefix.length)
    if (!groups.has(code)) groups.set(code, [])
    groups.get(code).push(m)
  }
}
if (!seen.size) throw Error("No cards to publish")

const files = new Map()
const index = { x: [], m: { s: {} } }
const bestiary = {}
const books = []
for (const code of [...groups.keys()].sort(compare)) {
  const entries = groups.get(code).sort((a, b) => compare(a.ENG_name, b.ENG_name))
  const id = 9000 + books.length
  index.m.s[code] = id
  books.push({ id: code, source: code, name: code === "自制" ? "自创敌人与 NPC" : code })
  const filename = "bestiary-" + code + ".json"
  bestiary[code] = filename
  files.set("data/bestiary/" + filename, { monster: entries })
  for (const m of entries) {
    const u = [m.ENG_name, code].map(x => encodeURIComponent(x.trim().toLowerCase())).join("_")
    index.x.push({ id: index.x.length + 1, c: 1, n: m.ENG_name, cn: m.name, s: id, u, p: Number.isInteger(m.page) ? m.page : 0 })
  }
}
files.set("data/bestiary/index.json", bestiary)
files.set("data/books.json", { book: books })
// The global search loader asks every library for its weapon properties.
files.set("data/items-base.json", { itemProperty: [] })
files.set("search/index.json", index)

for (const [name, body] of files) {
  const out = join(root, name)
  const text = JSON.stringify(body, null, 2) + "\n"
  if (checkOnly) {
    if (readFileSync(out, "utf8").replace(/\r\n/g, "\n") !== text) throw Error("Rebuild required for " + name)
  } else {
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, text, "utf8")
  }
}
console.log((checkOnly ? "Verified " : "Built ") + seen.size + " cards, " + files.size + " library files")
