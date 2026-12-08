var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/features/power-pack/host.ts
var host_exports = {};
__export(host_exports, {
  apply: () => apply,
  id: () => id,
  inject: () => inject
});

// src/features/power-pack/host/skill-links.ts
import { mkdir, rm, symlink } from "node:fs/promises";
import { join as join2 } from "node:path";

// src/common/dsh-home.ts
import { homedir } from "node:os";
import { join } from "node:path";
function resolveDshHome() {
  const configured = process.env.DSH_HOME?.trim();
  if (configured) return configured;
  return join(homedir(), ".dsh");
}

// src/features/power-pack/host/skill-links.ts
function powerPacksRoot() {
  return join2(resolveDshHome(), "all-in-one", "power-packs");
}
function packSkillDir(packId) {
  return join2(powerPacksRoot(), packId, "skills");
}
function selectSkills(rule, all) {
  const selected = new Set(rule.items);
  switch (rule.mode) {
    case "all":
      return all;
    case "include":
      return all.filter((skill) => selected.has(skill.name));
    case "exclude":
      return all.filter((skill) => !selected.has(skill.name));
    default:
      return [];
  }
}
async function syncPackSkillDir(packId, skills) {
  const dir = packSkillDir(packId);
  try {
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    await Promise.all(
      skills.map((skill) => {
        const target = join2(dir, `${skill.name}${skill.kind === "file" ? ".md" : ""}`);
        return symlink(skill.path, target, skill.kind === "directory" ? "dir" : "file");
      })
    );
    return dir;
  } catch (error) {
    console.error("[power-pack] \u540C\u6B65\u6280\u80FD\u76EE\u5F55\u5931\u8D25:", dir, error);
    throw error;
  }
}
async function removePackSkillDir(packId) {
  const dir = join2(powerPacksRoot(), packId);
  try {
    await rm(dir, { recursive: true, force: true });
  } catch (error) {
    console.error("[power-pack] \u5220\u9664\u6280\u80FD\u76EE\u5F55\u5931\u8D25:", dir, error);
  }
}

// src/features/power-pack/host/composition.ts
var PROMPT_ROW_NAME = "dsh-all-in-one/preset-pack";
var ISOLATE_ROW_NAME = "dsh-all-in-one/preset-isolate";
var SKILL_FILESYSTEM_ROW = "@deepseek-ai/dsh-skill-filesystem";
var TOOL_SKILL_ROW = "@deepseek-ai/dsh-tool-skill";
function buildPackRows(pack, isolate) {
  const rows = [];
  if (isolate !== void 0) {
    rows.push({ id: "power-pack-isolate", name: ISOLATE_ROW_NAME, config: isolate });
  }
  if (pack.systemPrompt.trim() !== "") {
    rows.push({
      id: "power-pack-prompt",
      name: PROMPT_ROW_NAME,
      config: { text: pack.systemPrompt }
    });
  }
  const skillConfig = pack.skills.mode === "all" ? { includeDefaultRoots: true } : { includeDefaultRoots: false, customSkillDirs: [packSkillDir(pack.id)] };
  rows.push({ id: "skill-filesystem", name: SKILL_FILESYSTEM_ROW, config: skillConfig });
  rows.push({ id: "tool-skill", name: TOOL_SKILL_ROW });
  return rows;
}

// src/features/power-pack/rule.ts
function isDenied(rule, id13) {
  const selected = rule.items.includes(id13);
  switch (rule.mode) {
    case "include":
      return !selected;
    case "exclude":
      return selected;
    default:
      return false;
  }
}

// src/features/power-pack/host/isolation.ts
var SECTION_PREFIX_ALIASES = {
  "dsh-purge": ["dshpg-"]
};
var MCP_SERVERS_SECTION = "mcp-resource-servers";
function sectionPrefixes(packageName) {
  const short = packageName.replace(/^dsh-plugin-/, "").replace(/^dsh-/, "");
  const aliases = SECTION_PREFIX_ALIASES[packageName] ?? [];
  return [
    ...new Set([packageName, short, ...aliases].filter((item) => item !== "").map((item) => item.toLowerCase()))
  ];
}
function deniedMcpServers(rule) {
  if (rule.mode !== "exclude") return [];
  const servers = rule.items.filter((id13) => id13.startsWith("mcp:") && id13.length > 4).map((id13) => id13.slice(4));
  return [...new Set(servers)];
}
function planIsolation(pack, groups) {
  const denied = groups.filter(
    (group) => isDenied(group.id.startsWith("mcp:") ? pack.mcp : pack.plugins, group.id)
  );
  const denyTools = [
    ...new Set(denied.filter((group) => !group.id.startsWith("mcp:")).flatMap((group) => group.tools))
  ].sort((left, right) => left.localeCompare(right));
  const mcpServers = new Set(deniedMcpServers(pack.mcp));
  for (const group of denied) {
    if (!group.id.startsWith("mcp:")) continue;
    mcpServers.add(group.id.slice(4));
  }
  const denyMcpServers = [...mcpServers].sort((left, right) => left.localeCompare(right));
  const hideSections = /* @__PURE__ */ new Set();
  for (const group of denied) {
    if (!group.id.startsWith("pkg:")) continue;
    for (const prefix of sectionPrefixes(group.id.slice(4))) hideSections.add(prefix);
  }
  for (const server of denyMcpServers) hideSections.add(`mcp:${server}`.toLowerCase());
  if (denyMcpServers.length > 0) hideSections.add(MCP_SERVERS_SECTION);
  if (denyTools.length === 0 && denyMcpServers.length === 0 && hideSections.size === 0) return void 0;
  return {
    denyTools,
    denyMcpServers,
    hideSections: [...hideSections].sort((left, right) => left.localeCompare(right)),
    // 被排除的已装插件会改写系统提示词，工具掩码之外还要丢弃它的注入
    strict: denied.some((group) => group.kind === "installed")
  };
}

// src/features/power-pack/host/standard-rows.ts
var PLAN_MODE_SECTION = `You are in plan mode. Stay in plan mode until the user approves your plan through exit_plan_mode or switches the session mode. Imperative language to implement changes means plan the implementation, not execute it. A user's conversational agreement \u2014 including an answer confirming something you asked \u2014 approves nothing and does not end plan mode; fold the confirmed decision into the plan and submit it through exit_plan_mode.

Explore first. Use non-mutating reads, searches, static analysis, and checks to ground the plan in the actual repository. Do not edit or write files, change configuration, run formatters or code generation that rewrites tracked files, commit, or otherwise carry out the plan. Prefer existing functions and patterns over new machinery.

The tool catalog stays the same across modes for request-cache stability. These plan-mode rules override any later tool description or guidance that suggests using mutation tools; those tools remain listed to keep the tool catalog unchanged. Do not use todo_write to track this planning phase: it tracks implementation after an approved plan, while the plan itself belongs in exit_plan_mode.

Resolve discoverable facts by inspection. Use ask_user_question only for user-owned choices or material ambiguity that inspection cannot answer. Do not ask the user where code lives or how current behavior works when you can find out.

Make the plan decision-complete: state the goal and success criteria; group implementation changes by subsystem; identify public API, schema, and data-flow changes; cover edge cases, failure modes, tests, acceptance criteria, and explicit assumptions. Keep it concise enough to review but detailed enough that another engineer can implement it without making design decisions.

When ready, call exit_plan_mode with the complete plan markdown, starting with a # title. Make exit_plan_mode the only and final tool call in that assistant response: it presents the plan for approval, and implementation begins only in a later step after approval. Do not paste the final plan as a plain reply or ask "should I proceed?" through prose or ask_user_question. If review rejects it, incorporate the feedback and present again. If the review channel is unavailable or aborted, stay in plan mode and ask the user to switch modes manually; do not proceed with implementation.`;
var TERMINAL_ITEM = process.platform === "win32" ? {
  id: "tool-terminal",
  label: "\u7EC8\u7AEF\u547D\u4EE4",
  description: "Windows PowerShell \u547D\u4EE4\u6267\u884C\u5DE5\u5177\u3002",
  kind: "standard",
  rows: [{ id: "tool-pwsh", name: "@deepseek-ai/dsh-tool-pwsh" }]
} : {
  id: "tool-terminal",
  label: "\u7EC8\u7AEF\u547D\u4EE4",
  description: "Bash \u547D\u4EE4\u6267\u884C\u5DE5\u5177\u3002",
  kind: "standard",
  rows: [{ id: "tool-bash", name: "@deepseek-ai/dsh-tool-bash" }]
};
var STANDARD_PLUGIN_ITEMS = [
  {
    id: "agent-instructions",
    label: "\u9879\u76EE\u8BF4\u660E",
    description: "\u8BFB\u53D6\u5DE5\u4F5C\u533A\u7684 AGENTS.md \u7B49\u8BF4\u660E\u6587\u4EF6\u5E76\u6CE8\u5165\u4E0A\u4E0B\u6587\u3002",
    kind: "standard",
    rows: [
      {
        id: "agent-instructions",
        name: "@deepseek-ai/dsh-agent-instructions",
        config: { maxBytes: 65536 }
      }
    ]
  },
  {
    id: "time-context",
    label: "\u65F6\u95F4\u4E0A\u4E0B\u6587",
    description: "\u628A\u5F53\u524D\u65E5\u671F\u4E0E\u65F6\u95F4\u6CE8\u5165\u7CFB\u7EDF\u63D0\u793A\u8BCD\u3002",
    kind: "standard",
    rows: [{ id: "time-context", name: "@deepseek-ai/dsh-time-context" }]
  },
  TERMINAL_ITEM,
  {
    id: "tool-fs",
    label: "\u6587\u4EF6\u8BFB\u5199",
    description: "\u8BFB\u53D6\u3001\u5199\u5165\u4E0E\u7F16\u8F91\u5DE5\u4F5C\u533A\u6587\u4EF6\u3002",
    kind: "standard",
    rows: [{ id: "tool-fs", name: "@deepseek-ai/dsh-tool-fs" }]
  },
  {
    id: "tool-fs-search",
    label: "\u6587\u4EF6\u68C0\u7D22",
    description: "\u6309\u6587\u4EF6\u540D\u4E0E\u5185\u5BB9\u641C\u7D22\u5DE5\u4F5C\u533A\u3002",
    kind: "standard",
    rows: [
      {
        id: "tool-fs-search",
        name: "@deepseek-ai/dsh-tool-fs-search",
        config: { sampleOverCapGlobResults: false }
      }
    ]
  },
  {
    id: "tool-jobs",
    label: "\u540E\u53F0\u4EFB\u52A1",
    description: "\u542F\u52A8\u3001\u67E5\u770B\u4E0E\u505C\u6B62\u540E\u53F0\u547D\u4EE4\u3002",
    kind: "standard",
    rows: [{ id: "tool-jobs", name: "@deepseek-ai/dsh-tool-jobs" }]
  },
  {
    id: "tool-schedule",
    label: "\u5B9A\u65F6\u4EFB\u52A1",
    description: "\u521B\u5EFA\u6309\u65F6\u95F4\u89E6\u53D1\u7684\u4EFB\u52A1\u3002",
    kind: "standard",
    rows: [{ id: "tool-schedule", name: "@deepseek-ai/dsh-tool-schedule" }]
  },
  {
    id: "tool-goal",
    label: "\u76EE\u6807",
    description: "\u8BBE\u5B9A\u4E0E\u8FFD\u8E2A\u591A\u8F6E\u4EFB\u52A1\u76EE\u6807\u3002",
    kind: "standard",
    rows: [
      { id: "command-goal", name: "@deepseek-ai/dsh-command-goal" },
      { id: "tool-goal", name: "@deepseek-ai/dsh-tool-goal" }
    ]
  },
  {
    id: "plan-mode",
    label: "\u8BA1\u5212\u6A21\u5F0F",
    description: "\u5148\u51FA\u8BA1\u5212\u3001\u7ECF\u786E\u8BA4\u540E\u518D\u6267\u884C\u7684\u534F\u4F5C\u6A21\u5F0F\u3002",
    kind: "standard",
    rows: [
      {
        id: "planning",
        name: "cordis:group",
        group: true,
        isolate: { planMode: true },
        config: [
          {
            id: "plan-mode",
            name: "@deepseek-ai/dsh-plan-mode",
            config: { section: PLAN_MODE_SECTION }
          }
        ]
      }
    ]
  },
  {
    id: "compaction",
    label: "\u4E0A\u4E0B\u6587\u538B\u7F29",
    description: "\u957F\u4F1A\u8BDD\u81EA\u52A8\u538B\u7F29\u4E0E\u5DE5\u5177\u7ED3\u679C\u88C1\u526A\u3002",
    kind: "standard",
    rows: [
      {
        id: "compaction",
        name: "cordis:group",
        group: true,
        isolate: { compaction: true, toolResultPruner: true },
        config: [
          { id: "compaction-basic", name: "@deepseek-ai/dsh-compaction-basic" },
          { id: "command-compact", name: "@deepseek-ai/dsh-command-compact" },
          {
            id: "tool-result-pruner",
            name: "@deepseek-ai/dsh-compaction-tool-result-pruner",
            config: { thresholdChars: 8192, headChars: 4096, tailChars: 1024 }
          }
        ]
      }
    ]
  },
  {
    id: "delegation",
    label: "\u5B50\u667A\u80FD\u4F53",
    description: "\u6D3E\u53D1\u5B50\u4EFB\u52A1\u3001\u5DE5\u4F5C\u6D41\u4E0E\u5E76\u884C\u6267\u884C\u3002",
    kind: "standard",
    rows: [
      {
        id: "delegation",
        name: "cordis:group",
        group: true,
        isolate: { workflowEngine: true },
        config: [
          { id: "tool-subagent-control", name: "@deepseek-ai/dsh-tool-subagent-control" },
          {
            id: "tool-subagent-list-agents",
            name: "@deepseek-ai/dsh-tool-subagent-control/list-agents"
          },
          {
            id: "tool-subagent",
            name: "@deepseek-ai/dsh-tool-subagent",
            config: { provider: "spawn", toolName: "subagent", modelSelectionSettings: true }
          },
          {
            id: "tool-subagent-fork",
            name: "@deepseek-ai/dsh-tool-subagent",
            config: { provider: "fork", toolName: "subagent_fork" }
          },
          {
            id: "workflow-ptc",
            name: "@deepseek-ai/dsh-workflow-ptc",
            config: { provider: "spawn" }
          },
          { id: "tool-workflow", name: "@deepseek-ai/dsh-tool-workflow" }
        ]
      }
    ]
  },
  {
    id: "tool-ask-user",
    label: "\u8BE2\u95EE\u7528\u6237",
    description: "\u9700\u8981\u51B3\u7B56\u65F6\u5411\u7528\u6237\u63D0\u95EE\u3002",
    kind: "standard",
    rows: [{ id: "tool-ask-user", name: "@deepseek-ai/dsh-tool-ask-user" }]
  },
  {
    id: "tool-todo",
    label: "\u5F85\u529E\u6E05\u5355",
    description: "\u5728\u957F\u4EFB\u52A1\u4E2D\u7EF4\u62A4\u5F85\u529E\u5217\u8868\u3002",
    kind: "standard",
    rows: [
      {
        id: "tool-todo",
        name: "@deepseek-ai/dsh-tool-todo",
        config: { allowParallelInProgress: true }
      }
    ]
  },
  {
    id: "tool-web",
    label: "\u7F51\u9875\u641C\u7D22",
    description: "\u641C\u7D22\u4E0E\u6293\u53D6\u7F51\u9875\u5185\u5BB9\u3002",
    kind: "standard",
    rows: [
      {
        id: "tool-web",
        name: "@deepseek-ai/dsh-tool-web",
        config: { fetch: true, searchTimeoutMs: 6e4 }
      }
    ]
  },
  {
    id: "present",
    label: "\u4EA4\u4ED8\u7269\u5C55\u793A",
    description: "\u628A\u7ED3\u679C\u4EE5\u6587\u4EF6\u6216\u9875\u9762\u5F62\u5F0F\u5C55\u793A\u7ED9\u7528\u6237\u3002",
    kind: "standard",
    rows: [{ id: "present", name: "@deepseek-ai/dsh-tool-present" }]
  }
];

// src/features/power-pack/host/compose.ts
var SKILL_ROW_NAMES = /* @__PURE__ */ new Set([SKILL_FILESYSTEM_ROW, TOOL_SKILL_ROW]);
function collectKeys(rows) {
  const keys = { ids: /* @__PURE__ */ new Set(), names: /* @__PURE__ */ new Set() };
  for (const row of rows) {
    keys.ids.add(row.id);
    keys.names.add(row.name);
  }
  return keys;
}
var ITEM_KEYS = new Map(
  STANDARD_PLUGIN_ITEMS.map((item) => [item.id, collectKeys(item.rows)])
);
var ALL_KEYS = collectKeys(STANDARD_PLUGIN_ITEMS.flatMap((item) => item.rows));
function isStandardRow(row) {
  return ALL_KEYS.ids.has(row.id) || ALL_KEYS.names.has(row.name);
}
function isSelectedRow(row, selected) {
  for (const itemId of selected) {
    const keys = ITEM_KEYS.get(itemId);
    if (keys === void 0) continue;
    if (keys.ids.has(row.id) || keys.names.has(row.name)) return true;
  }
  return false;
}
function filterByPluginRule(rows, rule) {
  if (rule.mode === "all") return rows;
  const selected = new Set(rule.items);
  if (rule.mode === "include") {
    return rows.filter((row) => !isStandardRow(row) || isSelectedRow(row, selected));
  }
  return rows.filter((row) => !isStandardRow(row) || !isSelectedRow(row, selected));
}
function composePackRows(modeRows, pack, groups) {
  const base = modeRows.filter((row) => !SKILL_ROW_NAMES.has(row.name));
  const rows = filterByPluginRule(base, pack.plugins);
  const isolate = planIsolation(pack, groups);
  for (const row of buildPackRows(pack, isolate)) {
    if (rows.some((existing) => existing.id === row.id)) continue;
    rows.push(row);
  }
  return rows;
}

// src/features/power-pack/host/compose-state.ts
import { randomBytes as randomBytes2 } from "node:crypto";
import { mkdir as mkdir3, readFile as readFile2, rename as rename2, writeFile as writeFile2 } from "node:fs/promises";
import { dirname as dirname2, join as join4 } from "node:path";

// src/features/power-pack/host/store.ts
import { randomBytes } from "node:crypto";
import { copyFile, mkdir as mkdir2, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join as join3 } from "node:path";
var RULE_MODES = ["all", "include", "exclude"];
var LEGACY_FILE_NAMES = ["skill-packs.json", "chat-styles.json"];
var PACK_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
var legacyProbed = false;
function powerPacksFile() {
  return join3(resolveDshHome(), "all-in-one", "power-packs.json");
}
function isValidPackId(id13) {
  return PACK_ID_PATTERN.test(id13);
}
function stringList(value) {
  return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
}
function normalizeRule(value) {
  if (typeof value !== "object" || value === null) return { mode: "all", items: [] };
  const candidate = value;
  const mode = RULE_MODES.find((item) => item === candidate.mode) ?? "all";
  return { mode, items: stringList(candidate.items) };
}
function normalizePack(value) {
  if (typeof value !== "object" || value === null) return void 0;
  const candidate = value;
  const id13 = typeof candidate.id === "string" ? candidate.id.trim() : "";
  const name = typeof candidate.name === "string" ? candidate.name.trim() : "";
  if (!PACK_ID_PATTERN.test(id13) || name === "") return void 0;
  return {
    id: id13,
    name,
    description: typeof candidate.description === "string" ? candidate.description : "",
    systemPrompt: typeof candidate.systemPrompt === "string" ? candidate.systemPrompt : "",
    skills: normalizeRule(candidate.skills),
    plugins: normalizeRule(candidate.plugins),
    mcp: normalizeRule(candidate.mcp)
  };
}
async function quarantineBrokenFile(file, cause) {
  const backup = `${file}.corrupt-${Date.now()}`;
  try {
    await rename(file, backup);
    console.error("[power-pack] \u6280\u80FD\u5305\u914D\u7F6E\u65E0\u6CD5\u89E3\u6790\uFF0C\u5DF2\u5907\u4EFD\u5230:", backup, cause);
  } catch (error) {
    console.error("[power-pack] \u6280\u80FD\u5305\u914D\u7F6E\u65E0\u6CD5\u89E3\u6790\u4E14\u5907\u4EFD\u5931\u8D25:", file, cause, error);
  }
}
async function parsePackFile(file) {
  try {
    const raw = await readFile(file, "utf8");
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed.packs) ? parsed.packs : parsed.styles;
    const packs = Array.isArray(list) ? list.map(normalizePack).filter((pack) => pack !== void 0) : [];
    const defaultPackId = typeof parsed.defaultPackId === "string" && packs.some((pack) => pack.id === parsed.defaultPackId) ? parsed.defaultPackId : "";
    return { version: 1, packs, defaultPackId, enabled: parsed.enabled === true };
  } catch (error) {
    if (error.code === "ENOENT") return void 0;
    await quarantineBrokenFile(file, error);
    return void 0;
  }
}
async function readPacks() {
  const current = await parsePackFile(powerPacksFile());
  if (current !== void 0) return current;
  if (legacyProbed) return { version: 1, packs: [], defaultPackId: "", enabled: false };
  for (const name of LEGACY_FILE_NAMES) {
    const migrated = await parsePackFile(join3(resolveDshHome(), "all-in-one", name));
    if (migrated === void 0) continue;
    await writePacks(migrated);
    legacyProbed = true;
    return migrated;
  }
  legacyProbed = true;
  return { version: 1, packs: [], defaultPackId: "", enabled: false };
}
async function backupExisting(file) {
  try {
    await copyFile(file, `${file}.bak`);
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error("[power-pack] \u5907\u4EFD\u6280\u80FD\u5305\u914D\u7F6E\u5931\u8D25:", file, error);
    }
  }
}
async function writePacks(document2) {
  const file = powerPacksFile();
  const temp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    await mkdir2(dirname(file), { recursive: true });
    await backupExisting(file);
    await writeFile(temp, `${JSON.stringify(document2, null, 2)}
`, "utf8");
    await rename(temp, file);
  } catch (error) {
    console.error("[power-pack] \u5199\u5165\u6280\u80FD\u5305\u914D\u7F6E\u5931\u8D25:", file, error);
    throw error;
  }
}

// src/features/power-pack/host/compose-state.ts
var STATE_VERSION = 1;
var MAX_RECENT = 24;
function composeStateFile() {
  return join4(resolveDshHome(), "all-in-one", "compose-state.json");
}
function normalizeSelection(value) {
  if (typeof value !== "object" || value === null) return void 0;
  const candidate = value;
  const pack = typeof candidate.pack === "string" ? candidate.pack.trim() : "";
  const mode = typeof candidate.mode === "string" ? candidate.mode.trim() : "";
  if (!isValidPackId(pack) || mode === "") return void 0;
  return { pack, mode };
}
async function readComposeState() {
  const file = composeStateFile();
  try {
    const raw = await readFile2(file, "utf8");
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed.recent) ? parsed.recent : [];
    const seen = /* @__PURE__ */ new Set();
    const result = [];
    for (const item of list) {
      const selection = normalizeSelection(item);
      if (selection === void 0) continue;
      const key = `${selection.pack}@${selection.mode}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(selection);
    }
    return result;
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error("[power-pack] \u8BFB\u53D6\u7EC4\u5408\u8BB0\u5F55\u5931\u8D25:", file, error);
    }
    return [];
  }
}
async function writeComposeState(recent) {
  const file = composeStateFile();
  const temp = `${file}.${process.pid}.${randomBytes2(4).toString("hex")}.tmp`;
  const document2 = { version: STATE_VERSION, recent: recent.slice(0, MAX_RECENT) };
  try {
    await mkdir3(dirname2(file), { recursive: true });
    await writeFile2(temp, `${JSON.stringify(document2, null, 2)}
`, "utf8");
    await rename2(temp, file);
  } catch (error) {
    console.error("[power-pack] \u5199\u5165\u7EC4\u5408\u8BB0\u5F55\u5931\u8D25:", file, error);
  }
}
async function rememberComposed(packId, modeId) {
  const recent = await readComposeState();
  const key = `${packId}@${modeId}`;
  const rest = recent.filter((item) => `${item.pack}@${item.mode}` !== key);
  await writeComposeState([{ pack: packId, mode: modeId }, ...rest]);
}
async function forgetComposedPack(packId) {
  const recent = await readComposeState();
  const kept = recent.filter((item) => item.pack !== packId);
  if (kept.length === recent.length) return;
  await writeComposeState(kept);
}

// src/features/power-pack/host/preset-source.ts
function readPresetRows(api, presetId) {
  const internals = api;
  const rows = internals.definitions?.get(presetId)?.config?.plugins;
  if (!Array.isArray(rows)) return void 0;
  return rows;
}
function readPresetName(api, presetId) {
  const internals = api;
  const name = internals.definitions?.get(presetId)?.config?.name;
  return typeof name === "string" && name.trim() !== "" ? name : void 0;
}

// src/features/power-pack/host/presets.ts
var PRESET_ID_PREFIX = "power-pack-";
var PRESET_ORDER = 200;
var PRESET_READ_ATTEMPTS = 5;
var PRESET_READ_INITIAL_MS = 40;
var PRESET_READ_MAX_MS = 300;
var PRESET_MISS_TTL_MS = 3e4;
var MAX_COMPOSED_PRESETS = 64;
var PACK_ROW_IDS = /* @__PURE__ */ new Set(["power-pack-isolate", "power-pack-prompt", "skill-filesystem", "tool-skill"]);
var SHARED_STATE = Symbol.for("dsh-all-in-one.composed-presets");
function sharedComposed() {
  const holder = globalThis;
  const existing = holder[SHARED_STATE];
  if (existing !== void 0) return existing;
  const created = /* @__PURE__ */ new Map();
  holder[SHARED_STATE] = created;
  return created;
}
var composed = sharedComposed();
function composedPresetId(packId, modeId) {
  return `${PRESET_ID_PREFIX}${packId}@${modeId}`;
}
var BUILT_IN_MODE_NAMES = {
  standard: "\u6807\u51C6\u6A21\u5F0F",
  ptc: "PTC \u6A21\u5F0F",
  minimal: "\u6781\u7B80\u6A21\u5F0F",
  cordis: "\u521B\u9020\u6A21\u5F0F"
};
function modeLabel(api, modeId) {
  const full = readPresetName(api, modeId) ?? BUILT_IN_MODE_NAMES[modeId] ?? modeId;
  const label = full.replace("\u6A21\u5F0F", "").trim();
  return label === "" ? full : label;
}
function composedName(api, modeId, packName) {
  return `${modeLabel(api, modeId)}\xB7${packName}`;
}
function isComposedPresetId(presetId) {
  return presetId.startsWith(PRESET_ID_PREFIX);
}
function splitComposedPresetId(presetId) {
  const body = presetId.slice(PRESET_ID_PREFIX.length);
  const separator = body.indexOf("@");
  if (separator < 0) return { packId: body, modeId: "" };
  return { packId: body.slice(0, separator), modeId: body.slice(separator + 1) };
}
function hostRegistry(api) {
  return api;
}
function stableText(value) {
  if (Array.isArray(value)) return `[${value.map(stableText).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value;
    const entries = Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableText(record[key])}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value) ?? "undefined";
}
function packRowSignature(rows) {
  return stableText(rows.filter((row) => PACK_ROW_IDS.has(row.id)));
}
async function dropHostPreset(api, presetId) {
  const registry = hostRegistry(api);
  const record = registry.definitions?.get(presetId);
  if (record === void 0) return;
  registry.definitions?.delete(presetId);
  const generation = record.generation;
  if (generation === void 0) return;
  generation.retired = true;
  if (typeof registry.collect !== "function") return;
  try {
    await registry.collect(generation);
  } catch (error) {
    console.error("[power-pack] \u91CA\u653E\u6B8B\u7559\u7EC4\u5408\u9884\u8BBE\u5931\u8D25:", presetId, error);
  }
}
function hostPresetIds(api, prefix) {
  const ids = [];
  for (const presetId of hostRegistry(api).definitions?.keys() ?? []) {
    if (presetId.startsWith(`${PRESET_ID_PREFIX}${prefix}`)) ids.push(presetId);
  }
  return ids;
}
function delay(ms) {
  return new Promise((resolve3) => {
    setTimeout(resolve3, ms);
  });
}
var modeMisses = /* @__PURE__ */ new Map();
async function waitPresetRows(api, modeId) {
  const missUntil = modeMisses.get(modeId);
  if (missUntil !== void 0 && missUntil > Date.now()) return false;
  let interval = PRESET_READ_INITIAL_MS;
  for (let attempt = 0; attempt < PRESET_READ_ATTEMPTS; attempt += 1) {
    if (readPresetRows(api, modeId) !== void 0) {
      modeMisses.delete(modeId);
      return true;
    }
    if (attempt + 1 < PRESET_READ_ATTEMPTS) {
      await delay(interval);
      interval = Math.min(PRESET_READ_MAX_MS, interval * 2);
    }
  }
  modeMisses.set(modeId, Date.now() + PRESET_MISS_TTL_MS);
  if (modeMisses.size > MAX_COMPOSED_PRESETS) {
    const oldest = modeMisses.keys().next();
    if (!oldest.done) modeMisses.delete(oldest.value);
  }
  return false;
}
async function disposeOne(preset) {
  composed.delete(preset.key);
  try {
    await preset.dispose();
  } catch (error) {
    console.error("[power-pack] \u6CE8\u9500\u7EC4\u5408\u9884\u8BBE\u5931\u8D25:", preset.id, error);
  }
}
function hasComposedPreset(presetId) {
  for (const preset of composed.values()) {
    if (preset.id === presetId) return true;
  }
  return false;
}
async function pendingComposedMeta(api) {
  const selections = await readComposeState();
  if (selections.length === 0) return /* @__PURE__ */ new Map();
  const document2 = await readPacks();
  const byId = new Map(document2.packs.map((pack) => [pack.id, pack]));
  const result = /* @__PURE__ */ new Map();
  for (const selection of selections) {
    const pack = byId.get(selection.pack);
    if (pack === void 0) continue;
    const id13 = composedPresetId(selection.pack, selection.mode);
    if (hasComposedPreset(id13)) continue;
    result.set(id13, { name: composedName(api, selection.mode, pack.name), description: pack.description });
  }
  return result;
}
async function ensureComposedPreset(api, modeId, pack, groups) {
  const key = `${pack.id}@${modeId}`;
  const modeRows = readPresetRows(api, modeId);
  if (modeRows === void 0) {
    throw new Error(`\u65E0\u6CD5\u8BFB\u53D6\u6A21\u5F0F ${modeId} \u7684\u7EC4\u5408\u884C`);
  }
  const id13 = composedPresetId(pack.id, modeId);
  const name = composedName(api, modeId, pack.name);
  const rows = composePackRows(modeRows, pack, groups);
  const registered = readPresetRows(api, id13);
  if (registered !== void 0) {
    const sameName = readPresetName(api, id13) === name;
    if (sameName && packRowSignature(registered) === packRowSignature(rows)) return id13;
    await dropHostPreset(api, id13);
    composed.delete(key);
  }
  try {
    const dispose = await api.register({
      id: id13,
      name,
      description: pack.description,
      order: PRESET_ORDER,
      plugins: rows
    });
    composed.set(key, { key, id: id13, dispose });
    while (composed.size > MAX_COMPOSED_PRESETS) {
      const oldest = composed.values().next();
      if (oldest.done || oldest.value.key === key) break;
      await disposeOne(oldest.value);
    }
    return id13;
  } catch (error) {
    if (readPresetRows(api, id13) !== void 0) return id13;
    throw error;
  }
}
async function invalidateComposedPreset(api, packId) {
  const prefix = `${packId}@`;
  for (const preset of [...composed.values()]) {
    if (!preset.key.startsWith(prefix)) continue;
    await disposeOne(preset);
  }
  for (const presetId of hostPresetIds(api, prefix)) {
    await dropHostPreset(api, presetId);
  }
}
async function disposePackPresets() {
  for (const preset of [...composed.values()]) {
    await disposeOne(preset);
  }
}

// src/features/power-pack/host/context-error.ts
var INACTIVE_CODES = /* @__PURE__ */ new Set(["INACTIVE_EFFECT", "INACTIVE_CONTEXT"]);
function isInactiveContextError(error) {
  if (typeof error !== "object" || error === null) return false;
  const code = error.code;
  if (typeof code === "string" && INACTIVE_CODES.has(code)) return true;
  const message = error.message;
  return typeof message === "string" && message.includes("inactive context");
}

// src/common/perf.ts
function perfEnabled() {
  return process.env.DSH_ALL_IN_ONE_PERF === "1";
}
function logPerf(label, startedAt, detail) {
  if (!perfEnabled()) return;
  const duration = Math.round((performance.now() - startedAt) * 100) / 100;
  const suffix = detail === void 0 ? "" : ` ${JSON.stringify(detail)}`;
  console.info(`[all-in-one:perf] ${label} ${duration}ms${suffix}`);
}

// src/features/power-pack/host/catalog.ts
import { readdir, readFile as readFile3 } from "node:fs/promises";
import { join as join5 } from "node:path";

// src/features/power-pack/host/read-cache.ts
var MAX_ENTRIES = 64;
function createReadCache(ttlMs) {
  const entries = /* @__PURE__ */ new Map();
  const inflight2 = /* @__PURE__ */ new Map();
  const evict = () => {
    while (entries.size > MAX_ENTRIES) {
      const oldest = entries.keys().next();
      if (oldest.done) return;
      entries.delete(oldest.value);
    }
  };
  const read = (key, load, force = false) => {
    const now = Date.now();
    if (!force) {
      const cached = entries.get(key);
      if (cached !== void 0 && cached.expiresAt > now) return Promise.resolve(cached.value);
      const running = inflight2.get(key);
      if (running !== void 0) return running;
    }
    const task = load().then((value) => {
      entries.set(key, { value, expiresAt: Date.now() + ttlMs });
      evict();
      return value;
    }).finally(() => {
      if (inflight2.get(key) === task) inflight2.delete(key);
    });
    inflight2.set(key, task);
    return task;
  };
  return { read };
}

// src/features/power-pack/host/catalog.ts
var SELF_PACKAGE = "dsh-all-in-one";
var INSTALLED_PLUGINS_TTL_MS = 5e3;
async function collectProfilePlugins(dir, names) {
  const manifestPath = join5(dir, "package.json");
  try {
    const manifest = JSON.parse(await readFile3(manifestPath, "utf8"));
    const enabled = Array.isArray(manifest.dsh?.profile?.bundles) ? new Set(manifest.dsh.profile.bundles) : /* @__PURE__ */ new Set();
    for (const name of Object.keys(manifest.dependencies ?? {})) {
      if (name.startsWith("@deepseek-ai/") || name === SELF_PACKAGE) continue;
      if (enabled.has(name)) names.add(name);
    }
  } catch (error) {
    console.error("[power-pack] \u8BFB\u53D6 profile \u4F9D\u8D56\u5931\u8D25:", manifestPath, error);
  }
}
async function resolveProfileDirs(currentProfileDir2) {
  if (currentProfileDir2 !== void 0 && currentProfileDir2 !== "") return [currentProfileDir2];
  const profilesRoot = join5(resolveDshHome(), "profiles");
  try {
    const profiles = await readdir(profilesRoot, { withFileTypes: true });
    return profiles.filter((profile) => profile.isDirectory() && profile.name !== "node_modules").map((profile) => join5(profilesRoot, profile.name));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    console.error("[power-pack] \u8BFB\u53D6 profile \u76EE\u5F55\u5931\u8D25:", profilesRoot, error);
    return [];
  }
}
var installedPluginsCache = createReadCache(INSTALLED_PLUGINS_TTL_MS);
async function scanInstalledPlugins(currentProfileDir2) {
  const startedAt = performance.now();
  const names = /* @__PURE__ */ new Set();
  for (const dir of await resolveProfileDirs(currentProfileDir2)) {
    await collectProfilePlugins(dir, names);
  }
  logPerf("findInstalledPlugins", startedAt, { plugins: names.size });
  return [...names].sort((left, right) => left.localeCompare(right));
}
async function findInstalledPlugins(currentProfileDir2) {
  return installedPluginsCache.read(currentProfileDir2 ?? "*", () => scanInstalledPlugins(currentProfileDir2));
}
async function listPluginCatalog(currentProfileDir2) {
  const installed = (await findInstalledPlugins(currentProfileDir2)).map(
    (packageName) => ({
      id: `pkg:${packageName}`,
      label: packageName,
      description: "\u5DF2\u5728 profile \u4E2D\u5168\u5C40\u52A0\u8F7D\u3002\u52FE\u9009\u8868\u793A\u4FDD\u7559\u5728\u6280\u80FD\u5305\u4F1A\u8BDD\u91CC\uFF0C\u53D6\u6D88\u52FE\u9009\u4F1A\u5C4F\u853D\u5B83\u7684\u5DE5\u5177\u4E0E\u63D0\u793A\u8BCD\u6CE8\u5165\u3002",
      kind: "installed",
      packageName
    })
  );
  return { standard: STANDARD_PLUGIN_ITEMS, installed };
}
async function listPluginItems(currentProfileDir2) {
  const { standard, installed } = await listPluginCatalog(currentProfileDir2);
  return [
    ...standard.map(({ id: id13, label, description, kind }) => ({ id: id13, label, description, kind })),
    ...installed.map(({ id: id13, label, description, kind }) => ({ id: id13, label, description, kind }))
  ];
}

// src/features/power-pack/host/package-scan.ts
import { open, readFile as readFile4, readdir as readdir2, stat } from "node:fs/promises";
import { join as join6 } from "node:path";
var SCAN_MAX_FILES = 120;
var SCAN_MAX_BYTES = 4 * 1024 * 1024;
var SCAN_MAX_FILE_BYTES = 512 * 1024;
var SCAN_SUFFIXES = [".js", ".mjs", ".cjs"];
var MATCH_CHUNK_SIZE = 100;
var OWNED_TOOLS_TTL_MS = 3e4;
function toolPrefixes(packageName) {
  const short = packageName.replace(/^dsh-plugin-/, "").replace(/^dsh-/, "");
  const candidates = [packageName, short, short.replace(/-/g, "_"), short.replace(/_/g, "-")];
  return [...new Set(candidates.filter((item) => item !== ""))];
}
function hasPrefix(name, prefixes) {
  return prefixes.some(
    (prefix) => name === prefix || name.startsWith(`${prefix}_`) || name.startsWith(`${prefix}-`) || name.startsWith(`${prefix}.`)
  );
}
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function buildMatcher(names) {
  const ordered = [...names].sort((left, right) => right.length - left.length);
  const patterns = [];
  for (let offset = 0; offset < ordered.length; offset += MATCH_CHUNK_SIZE) {
    const chunk = ordered.slice(offset, offset + MATCH_CHUNK_SIZE).map(escapeRegExp);
    patterns.push(new RegExp(chunk.join("|"), "g"));
  }
  return (text, owned) => {
    for (const pattern of patterns) {
      pattern.lastIndex = 0;
      for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) {
        owned.add(match[0]);
      }
    }
  };
}
async function resolveScanRoots(dir, packageName) {
  const roots = /* @__PURE__ */ new Set([join6(dir, "lib"), join6(dir, "dist")]);
  try {
    const manifest = JSON.parse(await readFile4(join6(dir, "package.json"), "utf8"));
    if (typeof manifest.main === "string" && manifest.main !== "") {
      roots.add(join6(dir, manifest.main.replace(/\/[^/]+$/, "")));
    }
  } catch (error) {
    console.error("[power-pack] \u8BFB\u53D6\u63D2\u4EF6\u6E05\u5355\u5931\u8D25:", packageName, error);
  }
  const existing = [];
  for (const root of roots) {
    try {
      await readdir2(root);
      existing.push(root);
    } catch (error) {
      if (error.code !== "ENOENT") {
        console.error("[power-pack] \u8BFB\u53D6\u63D2\u4EF6\u4EA7\u7269\u76EE\u5F55\u5931\u8D25:", root, error);
      }
    }
  }
  return existing;
}
async function scanOwnedTools(roots, candidates) {
  if (roots.length === 0 || candidates.length === 0) return [];
  const owned = /* @__PURE__ */ new Set();
  const match = buildMatcher(candidates);
  let files = 0;
  let bytes = 0;
  for (const root of roots) {
    let entries;
    try {
      entries = await readdir2(root, { recursive: true, withFileTypes: true });
    } catch (error) {
      console.error("[power-pack] \u9012\u5F52\u8BFB\u53D6\u63D2\u4EF6\u4EA7\u7269\u5931\u8D25:", root, error);
      continue;
    }
    for (const entry of entries) {
      if (files >= SCAN_MAX_FILES || bytes >= SCAN_MAX_BYTES) break;
      if (!entry.isFile()) continue;
      if (!SCAN_SUFFIXES.some((suffix) => entry.name.endsWith(suffix))) continue;
      const file = join6(entry.parentPath ?? root, entry.name);
      try {
        const info = await stat(file);
        if (!info.isFile() || info.size === 0) continue;
        const limit = Math.min(info.size, SCAN_MAX_FILE_BYTES, SCAN_MAX_BYTES - bytes);
        if (limit <= 0) break;
        const handle = await open(file, "r");
        let text = "";
        try {
          const buffer = Buffer.allocUnsafe(limit);
          const { bytesRead } = await handle.read(buffer, 0, limit, 0);
          files += 1;
          bytes += bytesRead;
          text = buffer.subarray(0, bytesRead).toString("utf8");
        } finally {
          await handle.close();
        }
        match(text, owned);
      } catch (error) {
        console.error("[power-pack] \u8BFB\u53D6\u63D2\u4EF6\u4EA7\u7269\u5931\u8D25:", file, error);
      }
    }
  }
  return [...owned];
}
var ownedToolsCache = createReadCache(OWNED_TOOLS_TTL_MS);
async function ownedTools(packageName, globalNames, profileDir) {
  const prefixes = toolPrefixes(packageName);
  const byPrefix = globalNames.filter((name) => hasPrefix(name, prefixes));
  const remaining = globalNames.filter((name) => !byPrefix.includes(name));
  const scanned = remaining.length === 0 ? [] : await ownedToolsCache.read(
    `${profileDir ?? "*"}
${packageName}
${remaining.join("\n")}`,
    async () => {
      const startedAt = performance.now();
      const roots = [];
      for (const dir of await resolveProfileDirs(profileDir)) {
        roots.push(...await resolveScanRoots(join6(dir, "node_modules", packageName), packageName));
      }
      const found = await scanOwnedTools(roots, remaining);
      logPerf("ownedTools", startedAt, {
        package: packageName,
        roots: roots.length,
        candidates: remaining.length,
        matches: found.length
      });
      return found;
    }
  );
  return [.../* @__PURE__ */ new Set([...byPrefix, ...scanned])].sort((left, right) => left.localeCompare(right));
}

// src/features/power-pack/host/global-catalog.ts
var GROUPS_TTL_MS = 5e3;
var MCP_TOOL_NAME = /^mcp__([A-Za-z0-9_-]{1,32})__/;
function collectGlobalToolNames(tools) {
  if (tools === void 0) return [];
  try {
    const schemas = tools.schemas();
    const names = /* @__PURE__ */ new Set();
    for (const schema of schemas) {
      if (typeof schema?.name === "string" && schema.name !== "") names.add(schema.name);
    }
    return [...names];
  } catch (error) {
    console.error("[power-pack] \u8BFB\u53D6\u5168\u5C40\u5DE5\u5177\u6E05\u5355\u5931\u8D25:", error);
    return [];
  }
}
var groupsCache = createReadCache(GROUPS_TTL_MS);
async function buildToolGroups(names, profileDir) {
  const startedAt = performance.now();
  const mcpTools = /* @__PURE__ */ new Map();
  const localTools = [];
  for (const name of names) {
    const match = MCP_TOOL_NAME.exec(name);
    if (match) {
      const server = match[1];
      const list = mcpTools.get(server) ?? [];
      list.push(name);
      mcpTools.set(server, list);
    } else {
      localTools.push(name);
    }
  }
  const groups = [];
  for (const packageName of await findInstalledPlugins(profileDir)) {
    const owned = await ownedTools(packageName, localTools, profileDir);
    if (owned.length === 0) continue;
    groups.push({
      id: `pkg:${packageName}`,
      label: packageName,
      kind: "installed",
      tools: owned
    });
  }
  for (const [server, serverTools] of [...mcpTools].sort(([left], [right]) => left.localeCompare(right))) {
    groups.push({
      id: `mcp:${server}`,
      label: `MCP \xB7 ${server}`,
      kind: "global-mcp",
      tools: serverTools.sort((left, right) => left.localeCompare(right))
    });
  }
  logPerf("listGlobalToolGroups", startedAt, { tools: names.length, groups: groups.length });
  return groups;
}
async function listGlobalToolGroups(tools, profileDir) {
  const names = collectGlobalToolNames(tools);
  const key = `${profileDir ?? "*"}
${names.join("\n")}`;
  return groupsCache.read(key, () => buildToolGroups(names, profileDir));
}

// src/features/power-pack/host/with-timeout.ts
function withTimeout(task, ms, label) {
  return new Promise((resolve3, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} \u8D85\u65F6\uFF08${ms}ms\uFF09`));
    }, ms);
    if (typeof timer.unref === "function") timer.unref();
    task.then(
      (value) => {
        clearTimeout(timer);
        resolve3(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

// src/features/power-pack/host/preset-lazy.ts
var GUARDED_METHODS = ["resolve", "acquireScope", "select", "mount"];
var PRESET_ARG_INDEX = {
  resolve: 0,
  acquireScope: 0,
  select: 1,
  mount: 1
};
var LIST_METHODS = ["remoteExportList", "list"];
var WRAPPED = Symbol.for("dsh-all-in-one.preset-lazy");
var rebuilding = /* @__PURE__ */ new Map();
var REBUILD_TIMEOUT_MS = 3e4;
async function rebuildOnce(deps, presetId) {
  const running = rebuilding.get(presetId);
  if (running !== void 0) return running;
  const work = (async () => {
    const { packId, modeId } = splitComposedPresetId(presetId);
    if (packId === "" || modeId === "") throw new Error(`\u7EC4\u5408\u9884\u8BBE ${presetId} \u7F3A\u5C11\u6280\u80FD\u5305\u6216\u6A21\u5F0F\u4FE1\u606F`);
    const { packs } = await readPacks();
    const pack = packs.find((item) => item.id === packId);
    if (pack === void 0) throw new Error(`\u6280\u80FD\u5305 ${packId} \u5DF2\u4E0D\u5B58\u5728\uFF0C\u65E0\u6CD5\u91CD\u5EFA\u7EC4\u5408\u9884\u8BBE ${presetId}`);
    if (!await waitPresetRows(deps.api, modeId)) {
      throw new Error(`\u6A21\u5F0F ${modeId} \u4E0D\u53EF\u7528\uFF0C\u65E0\u6CD5\u91CD\u5EFA\u7EC4\u5408\u9884\u8BBE ${presetId}`);
    }
    let groups = [];
    try {
      groups = await listGlobalToolGroups(deps.tools(), deps.profileDir);
    } catch (error) {
      if (!isInactiveContextError(error)) {
        console.error("[power-pack] \u91CD\u5EFA\u7EC4\u5408\u9884\u8BBE\u65F6\u679A\u4E3E\u5168\u5C40\u80FD\u529B\u5931\u8D25:", presetId, error);
      }
    }
    return ensureComposedPreset(deps.api, modeId, pack, groups);
  })();
  const task = withTimeout(work, REBUILD_TIMEOUT_MS, `\u91CD\u5EFA\u7EC4\u5408\u9884\u8BBE ${presetId}`);
  rebuilding.set(presetId, task);
  const release = () => {
    if (rebuilding.get(presetId) === task) rebuilding.delete(presetId);
  };
  task.then(release, release);
  return task;
}
function currentDefaultPreset(api) {
  const value = api.defaultId;
  return typeof value === "string" && value !== "" ? value : void 0;
}
function guardMethod(method, original, deps) {
  const wrapped = async function(...args) {
    const argument = args[PRESET_ARG_INDEX[method]];
    const wanted = typeof argument === "string" ? argument : currentDefaultPreset(deps.api);
    if (wanted !== void 0 && isComposedPresetId(wanted)) {
      try {
        await rebuildOnce(deps, wanted);
      } catch (error) {
        console.error("[power-pack] \u6309\u9700\u91CD\u5EFA\u7EC4\u5408\u9884\u8BBE\u5931\u8D25:", wanted, error);
      }
    }
    return original.apply(this, args);
  };
  wrapped[WRAPPED] = true;
  return wrapped;
}
function mergeRoster(result, meta) {
  if (result === null || typeof result !== "object") return result;
  const holder = result;
  if (!Array.isArray(holder.presets)) return result;
  const rows = holder.presets;
  const present = new Set(rows.map((row) => row?.id).filter((id13) => typeof id13 === "string"));
  const missing = [];
  for (const [id13, entry] of meta) {
    if (present.has(id13)) continue;
    missing.push({ id: id13, name: entry.name, description: entry.description, isDefault: false });
  }
  if (missing.length === 0) return result;
  return { ...holder, presets: [...rows, ...missing] };
}
function guardList(original, api) {
  const wrapped = async function(...args) {
    const result = await original.apply(this, args);
    try {
      return mergeRoster(result, await pendingComposedMeta(api));
    } catch (error) {
      console.error("[power-pack] \u8865\u9F50\u7EC4\u5408\u9884\u8BBE\u540D\u5355\u5931\u8D25:", error);
      return result;
    }
  };
  wrapped[WRAPPED] = true;
  return wrapped;
}
function attachMethod(api, method, wrapped) {
  const existing = Object.getOwnPropertyDescriptor(api, method);
  try {
    Object.defineProperty(api, method, {
      configurable: true,
      enumerable: existing?.enumerable ?? true,
      writable: true,
      value: wrapped
    });
    return true;
  } catch (error) {
    console.error("[power-pack] \u5B89\u88C5\u9884\u8BBE\u670D\u52A1\u5305\u88C5\u5931\u8D25:", method, error);
    return false;
  }
}
function installLazyPresets(deps) {
  for (const method of GUARDED_METHODS) {
    const current = deps.api[method];
    if (typeof current !== "function") {
      console.warn("[power-pack] \u5BBF\u4E3B\u9884\u8BBE\u670D\u52A1\u7F3A\u5C11\u65B9\u6CD5\uFF0C\u8DF3\u8FC7\u6309\u9700\u6CE8\u518C:", method);
      continue;
    }
    const existing2 = Object.getOwnPropertyDescriptor(deps.api, method);
    if (existing2?.value?.[WRAPPED] === true) continue;
    attachMethod(deps.api, method, guardMethod(method, current, deps));
  }
  const listMethod = LIST_METHODS.find((method) => typeof deps.api[method] === "function");
  if (listMethod === void 0) {
    console.warn("[power-pack] \u5BBF\u4E3B\u9884\u8BBE\u670D\u52A1\u7F3A\u5C11\u540D\u5355\u65B9\u6CD5\uFF0C\u4F1A\u8BDD\u6807\u9898\u65C1\u7684\u6280\u80FD\u5305\u540D\u4E0D\u4F1A\u8865\u9F50");
    return;
  }
  const existing = Object.getOwnPropertyDescriptor(deps.api, listMethod);
  if (existing?.value?.[WRAPPED] === true) return;
  attachMethod(deps.api, listMethod, guardList(deps.api[listMethod], deps.api));
}

// src/features/power-pack/host/prompt-overlay.ts
var SHARED_KEY = Symbol.for("dsh-all-in-one.prompt-isolation");
var CHECK_INTERVAL_MS = 3e3;
var MAX_CONSECUTIVE_REBUILDS = 20;
var SLOW_CHECK_INTERVAL_MS = 3e4;
var OVERLAY_INNER = Symbol.for("dsh-all-in-one.prompt-overlay.inner");
function isolationState() {
  const holder = globalThis;
  const existing = holder[SHARED_KEY];
  if (existing !== void 0) return existing;
  const created = { snapshots: /* @__PURE__ */ new WeakMap() };
  holder[SHARED_KEY] = created;
  return created;
}
function isAssembly(value) {
  return typeof value === "object" && value !== null && Array.isArray(value.sections);
}
function markAsWrapped(fn) {
  const target = fn;
  target._dshPurgeWrapped = true;
  target._dshPurgeSlot ??= { rewrite: () => void 0 };
}
function markOverlay(fn, inner) {
  ;
  fn[OVERLAY_INNER] = inner;
}
function unwrapOverlay(value) {
  let current = value;
  const seen = /* @__PURE__ */ new Set();
  while (seen.size < 32 && !seen.has(current)) {
    seen.add(current);
    const inner = current[OVERLAY_INNER];
    if (typeof inner !== "function") break;
    current = inner;
  }
  return current;
}
function installPromptOverlay(ctx) {
  const prompt = ctx.systemPrompt;
  if (prompt === void 0) return;
  ctx.effect(() => {
    let wrapped;
    let getter;
    let innerBase;
    let timer;
    let intervalMs = CHECK_INTERVAL_MS;
    let rebuildCount = 0;
    const rebuild = (next) => {
      const base = unwrapOverlay(next);
      if (innerBase === base && wrapped !== void 0) return;
      innerBase = base;
      const current = async (context) => {
        const result = await base.call(prompt, context);
        if (!isAssembly(result)) return result;
        const scope = context?.scope;
        if (typeof scope !== "object" || scope === null) return result;
        const { snapshots } = isolationState();
        const clean = snapshots.get(scope);
        if (clean === void 0) return result;
        snapshots.delete(scope);
        return { ...result, sections: clean };
      };
      markAsWrapped(current);
      markOverlay(current, base);
      wrapped = current;
    };
    getter = () => wrapped;
    const isInstalled = () => {
      if (getter === void 0) return false;
      const descriptor = Object.getOwnPropertyDescriptor(prompt, "assemble");
      return descriptor?.get === getter;
    };
    const attach = () => {
      Object.defineProperty(prompt, "assemble", {
        configurable: true,
        enumerable: true,
        get: getter,
        set: (nextValue) => {
          if (typeof nextValue === "function") rebuild(nextValue);
        }
      });
    };
    const sync = () => {
      if (isInstalled()) return;
      try {
        const current = prompt.assemble;
        if (typeof current !== "function") return;
        rebuild(current);
        attach();
        rebuildCount += 1;
        if (rebuildCount > MAX_CONSECUTIVE_REBUILDS && intervalMs !== SLOW_CHECK_INTERVAL_MS) {
          console.error(
            "[power-pack] \u63D0\u793A\u8BCD\u5305\u88C5\u88AB\u53CD\u590D\u66FF\u6362\uFF0C\u5DE1\u68C0\u964D\u9891\u5230",
            SLOW_CHECK_INTERVAL_MS,
            "ms"
          );
          intervalMs = SLOW_CHECK_INTERVAL_MS;
          startTimer(intervalMs);
        }
      } catch (error) {
        console.error("[power-pack] \u5B89\u88C5\u63D0\u793A\u8BCD\u5916\u5C42\u5305\u88C5\u5931\u8D25:", error);
      }
    };
    const startTimer = (interval) => {
      if (timer !== void 0) clearInterval(timer);
      timer = setInterval(sync, interval);
      if (typeof timer.unref === "function") timer.unref();
    };
    sync();
    startTimer(intervalMs);
    return () => {
      if (timer !== void 0) clearInterval(timer);
    };
  }, "power-pack: prompt overlay");
}

// src/common/http-route.ts
var LOOPBACK_ADDRESSES = /* @__PURE__ */ new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
function isLocalRequest(request) {
  const address = request.socket.remoteAddress ?? "";
  return LOOPBACK_ADDRESSES.has(address);
}
function sendJson(response, status, body) {
  if (response.headersSent) {
    console.warn("[all-in-one] \u54CD\u5E94\u5DF2\u53D1\u51FA\uFF0C\u8DF3\u8FC7\u91CD\u590D\u5199\u5165:", status);
    if (!response.writableEnded) response.end();
    return;
  }
  const text = JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(text)
  });
  response.end(text);
}
async function readJsonBody(request, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBytes) {
      request.resume();
      return { ok: false, reason: "too_large" };
    }
    chunks.push(buffer);
  }
  try {
    return { ok: true, value: JSON.parse(Buffer.concat(chunks).toString("utf8")) };
  } catch (error) {
    console.error("[all-in-one] \u89E3\u6790\u8BF7\u6C42\u4F53\u5931\u8D25:", error);
    return { ok: false, reason: "invalid" };
  }
}
function sendJsonBodyError(response, result, invalidMessage) {
  if (result.reason === "too_large") {
    sendJson(response, 413, { error: "\u8BF7\u6C42\u4F53\u8D85\u8FC7\u4E0A\u9650" });
    return;
  }
  sendJson(response, 400, { error: invalidMessage });
}

// src/features/power-pack/host/skill-catalog.ts
import { open as open2, readdir as readdir3, readFile as readFile5, stat as stat2 } from "node:fs/promises";
import { homedir as homedir2 } from "node:os";
import { join as join7 } from "node:path";
function resolveAgentsHome() {
  const configured = process.env.DSH_AGENTS_HOME?.trim();
  if (configured) return configured;
  return join7(homedir2(), ".agents");
}
var SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
var FRONTMATTER_PROBE_BYTES = 8 * 1024;
var SKILL_CACHE_TTL_MS = 5e3;
function parseFrontmatter(raw) {
  const firstLineEnd = raw.indexOf("\n");
  if (firstLineEnd < 0) return void 0;
  if (raw.slice(0, firstLineEnd).replace(/\r$/, "") !== "---") return void 0;
  const closing = raw.indexOf("\n---", firstLineEnd);
  if (closing < 0) return void 0;
  const lines = raw.slice(firstLineEnd + 1, closing).split("\n");
  const values = {};
  for (let index = 0; index < lines.length; index += 1) {
    const match = /^(name|description):\s*(.*)$/.exec(lines[index].replace(/\r$/, ""));
    if (!match) continue;
    const [, key, rest] = match;
    if (rest === ">" || rest === ">-" || rest === "|" || rest === "|-") {
      const block = [];
      while (index + 1 < lines.length && /^\s+.+/.test(lines[index + 1])) {
        index += 1;
        block.push(lines[index].trim());
      }
      values[key] = block.join(" ");
      continue;
    }
    values[key] = rest.replace(/^['"]|['"]$/g, "");
  }
  if (!values.name || !values.description) return void 0;
  return { name: values.name, description: values.description };
}
async function readFrontmatterText(file) {
  const handle = await open2(file, "r");
  try {
    const buffer = Buffer.alloc(FRONTMATTER_PROBE_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, FRONTMATTER_PROBE_BYTES, 0);
    const head = buffer.subarray(0, bytesRead).toString("utf8");
    if (bytesRead < FRONTMATTER_PROBE_BYTES || /\n---/.test(head)) return head;
    return await readFile5(file, "utf8");
  } finally {
    await handle.close();
  }
}
async function readSkillEntry(path, kind) {
  const file = kind === "directory" ? join7(path, "SKILL.md") : path;
  try {
    const raw = await readFrontmatterText(file);
    const parsed = raw === void 0 ? void 0 : parseFrontmatter(raw);
    if (!parsed || !SKILL_NAME_PATTERN.test(parsed.name)) return void 0;
    return { name: parsed.name, description: parsed.description, path, kind };
  } catch (error) {
    if (error.code === "ENOENT") return void 0;
    console.error("[power-pack] \u8BFB\u53D6\u6280\u80FD\u6587\u4EF6\u5931\u8D25:", file, error);
    return void 0;
  }
}
async function scanRoot(root) {
  let entries;
  try {
    entries = await readdir3(root, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return [];
    console.error("[power-pack] \u8BFB\u53D6\u6280\u80FD\u6839\u76EE\u5F55\u5931\u8D25:", root, error);
    return [];
  }
  const resolved = await Promise.all(
    entries.map(async (entry) => {
      if (entry.name.startsWith(".")) return void 0;
      const path = join7(root, entry.name);
      let kind;
      if (entry.isDirectory()) kind = "directory";
      else if (entry.isFile() && entry.name.endsWith(".md")) kind = "file";
      else if (entry.isSymbolicLink()) {
        try {
          const info = await stat2(path);
          if (info.isDirectory()) kind = "directory";
          else if (info.isFile() && entry.name.endsWith(".md")) kind = "file";
        } catch (error) {
          console.error("[power-pack] \u8DDF\u968F\u6280\u80FD\u7B26\u53F7\u94FE\u63A5\u5931\u8D25:", path, error);
          kind = void 0;
        }
      }
      if (!kind) return void 0;
      return readSkillEntry(path, kind);
    })
  );
  return resolved.filter((skill) => skill !== void 0);
}
var skillsCache = createReadCache(SKILL_CACHE_TTL_MS);
async function scanSkillEntries() {
  const startedAt = performance.now();
  const roots = [join7(resolveDshHome(), "skills"), join7(resolveAgentsHome(), "skills")];
  const seen = /* @__PURE__ */ new Set();
  const result = [];
  for (const root of roots) {
    for (const skill of await scanRoot(root)) {
      if (seen.has(skill.name)) continue;
      seen.add(skill.name);
      result.push(skill);
    }
  }
  logPerf("listSkillEntries", startedAt, { roots: roots.length, skills: result.length });
  return result.sort((left, right) => left.name.localeCompare(right.name));
}
async function listSkillEntries(force = false) {
  return skillsCache.read("skills", scanSkillEntries, force);
}

// src/features/power-pack/host/routes.ts
var ROUTE_PATH = "/dsh-all-in-one/power-packs";
var MAX_BODY_BYTES = 1024 * 1024;
var WRITE_QUEUE_LIMIT = 4;
var WRITE_TIMEOUT_MS = 15e3;
async function buildPayload(host) {
  const startedAt = performance.now();
  const [document2, skills, plugins, globalGroups, recentComposed] = await Promise.all([
    readPacks(),
    listSkillEntries(),
    listPluginItems(host.profileDir),
    listGlobalToolGroups(host.tools, host.profileDir),
    readComposeState()
  ]);
  logPerf("buildPayload", startedAt, {
    packs: document2.packs.length,
    skills: skills.length,
    plugins: plugins.length,
    groups: globalGroups.length
  });
  return {
    packs: document2.packs,
    defaultPackId: document2.defaultPackId,
    recentComposed,
    catalog: {
      skills: skills.map(({ name, description }) => ({ name, description })),
      plugins,
      globalGroups
    },
    storagePath: powerPacksFile(),
    enabled: document2.enabled
  };
}
async function syncSkills(pack, allSkills) {
  if (pack.skills.mode === "all") {
    await removePackSkillDir(pack.id);
    return;
  }
  await syncPackSkillDir(pack.id, selectSkills(pack.skills, allSkills));
}
async function savePack(pack, host) {
  const allSkills = await listSkillEntries();
  await syncSkills(pack, allSkills);
  const document2 = await readPacks();
  const index = document2.packs.findIndex((item) => item.id === pack.id);
  if (index >= 0) document2.packs[index] = pack;
  else document2.packs.push(pack);
  await writePacks(document2);
  return buildPayload(host);
}
async function deletePack(packId, host) {
  const document2 = await readPacks();
  document2.packs = document2.packs.filter((pack) => pack.id !== packId);
  if (document2.defaultPackId === packId) document2.defaultPackId = "";
  if (document2.packs.length === 0) document2.enabled = false;
  await writePacks(document2);
  await removePackSkillDir(packId);
  return buildPayload(host);
}
async function setDefaultPack(packId, host) {
  const document2 = await readPacks();
  if (!document2.packs.some((pack) => pack.id === packId)) throw new Error("\u6280\u80FD\u5305\u4E0D\u5B58\u5728");
  document2.defaultPackId = packId;
  await writePacks(document2);
  return buildPayload(host);
}
async function reorderPacks(ids, host) {
  const document2 = await readPacks();
  const current = document2.packs.map((pack) => pack.id);
  const isPermutation = ids.length === current.length && new Set(ids).size === current.length && ids.every((id13) => current.includes(id13));
  if (!isPermutation) throw new Error("\u6280\u80FD\u5305\u987A\u5E8F\u65E0\u6548");
  const byId = new Map(document2.packs.map((pack) => [pack.id, pack]));
  const reordered = ids.map((id13) => byId.get(id13));
  document2.packs = reordered.filter((pack) => pack !== void 0);
  await writePacks(document2);
  return buildPayload(host);
}
async function buildDiagnostics(host) {
  const document2 = await readPacks();
  const groups = await listGlobalToolGroups(host.tools, host.profileDir);
  return {
    globalTools: collectGlobalToolNames(host.tools),
    groups,
    packs: document2.packs.map((pack) => ({
      id: pack.id,
      name: pack.name,
      plugins: pack.plugins,
      mcp: pack.mcp,
      isolate: planIsolation(pack, groups) ?? null
    }))
  };
}
var writeChain = Promise.resolve();
var queuedWrites = 0;
function enqueueWrite(task) {
  queuedWrites += 1;
  const next = writeChain.then(() => withTimeout(task(), WRITE_TIMEOUT_MS, "\u5199\u5165\u6280\u80FD\u5305"));
  writeChain = next.catch((error) => {
    console.error("[power-pack] \u5199\u5165\u6280\u80FD\u5305\u5931\u8D25:", error);
  }).finally(() => {
    queuedWrites -= 1;
  });
  return next;
}
async function handleWrite(request, api, host) {
  if (request.action === "compose") {
    const document2 = await readPacks();
    if (!document2.enabled) throw new Error("\u6280\u80FD\u5305\u529F\u80FD\u672A\u5F00\u542F");
    const pack2 = document2.packs.find((item) => item.id === request.pack);
    if (!pack2) throw new Error("\u6280\u80FD\u5305\u4E0D\u5B58\u5728");
    if (request.mode.trim() === "") throw new Error("\u672A\u6307\u5B9A\u6A21\u5F0F");
    const groups = await listGlobalToolGroups(host.tools, host.profileDir);
    const presetId = await ensureComposedPreset(api, request.mode, pack2, groups);
    await rememberComposed(pack2.id, request.mode);
    return { presetId };
  }
  if (request.action === "setEnabled") {
    if (typeof request.enabled !== "boolean") throw new Error("\u5F00\u5173\u72B6\u6001\u65E0\u6548");
    const document2 = await readPacks();
    if (request.enabled && document2.packs.length === 0) {
      throw new Error("\u8FD8\u6CA1\u6709\u521B\u5EFA\u6280\u80FD\u5305\uFF0C\u65E0\u6CD5\u5F00\u542F");
    }
    document2.enabled = request.enabled;
    await writePacks(document2);
    return buildPayload(host);
  }
  if (request.action === "delete") {
    if (!isValidPackId(request.id)) throw new Error("\u6280\u80FD\u5305\u6807\u8BC6\u65E0\u6548");
    const payload2 = await deletePack(request.id, host);
    await invalidateComposedPreset(api, request.id);
    await forgetComposedPack(request.id);
    return payload2;
  }
  if (request.action === "setDefault") {
    if (!isValidPackId(request.id)) throw new Error("\u6280\u80FD\u5305\u6807\u8BC6\u65E0\u6548");
    return setDefaultPack(request.id, host);
  }
  if (request.action === "reorder") {
    if (!Array.isArray(request.ids) || request.ids.some((id13) => typeof id13 !== "string")) {
      throw new Error("\u6280\u80FD\u5305\u987A\u5E8F\u65E0\u6548");
    }
    return reorderPacks(request.ids, host);
  }
  const pack = normalizePack(request.pack);
  if (!pack) throw new Error("\u6280\u80FD\u5305\u5B9A\u4E49\u65E0\u6548");
  const payload = await savePack(pack, host);
  await invalidateComposedPreset(api, pack.id);
  return payload;
}
function installPowerPackRoutes(webServer, api, host) {
  return webServer.register({
    kind: "prefix",
    path: ROUTE_PATH,
    handler: async (request, response) => {
      if (!isLocalRequest(request)) {
        sendJson(response, 403, { error: "\u53EA\u5141\u8BB8\u672C\u673A\u8BBF\u95EE" });
        return;
      }
      try {
        const pathname = new URL(request.url ?? ROUTE_PATH, "http://localhost").pathname;
        const isRoute = pathname === ROUTE_PATH || pathname === `${ROUTE_PATH}/`;
        if (request.method === "GET") {
          if (pathname === `${ROUTE_PATH}/diagnose`) {
            sendJson(response, 200, await buildDiagnostics(host));
            return;
          }
          if (!isRoute) {
            sendJson(response, 404, { error: "\u672A\u77E5\u63A5\u53E3" });
            return;
          }
          sendJson(response, 200, await buildPayload(host));
          return;
        }
        if (request.method === "POST") {
          if (!isRoute) {
            sendJson(response, 404, { error: "\u672A\u77E5\u63A5\u53E3" });
            return;
          }
          if (queuedWrites >= WRITE_QUEUE_LIMIT) {
            sendJson(response, 429, { error: "\u5199\u5165\u8BF7\u6C42\u8FC7\u591A\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5" });
            return;
          }
          const body = await readJsonBody(request, MAX_BODY_BYTES);
          if (!body.ok) {
            sendJsonBodyError(response, body, "\u8BF7\u6C42\u4F53\u4E0D\u662F\u5408\u6CD5 JSON");
            return;
          }
          if (typeof body.value !== "object" || body.value === null) {
            sendJson(response, 400, { error: "\u8BF7\u6C42\u4F53\u4E0D\u662F\u5BF9\u8C61" });
            return;
          }
          sendJson(
            response,
            200,
            await enqueueWrite(() => handleWrite(body.value, api, host))
          );
          return;
        }
        response.writeHead(405, { allow: "GET, POST" });
        response.end();
      } catch (error) {
        console.error("[power-pack] \u5904\u7406\u6280\u80FD\u5305\u8BF7\u6C42\u5931\u8D25:", error);
        sendJson(response, 500, {
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }
  });
}

// src/features/power-pack/host.ts
var id = "power-pack";
var inject = ["agentPresets", "tools", "systemPrompt"];
function apply(ctx) {
  const api = ctx.agentPresets;
  if (!api) {
    console.error("[power-pack] \u672A\u53D6\u5F97 agentPresets \u670D\u52A1\uFF0C\u6280\u80FD\u5305\u7EC4\u5408\u4E0D\u4F1A\u6CE8\u518C");
    return;
  }
  const profileDir = currentProfileDir(ctx);
  installPromptOverlay(ctx);
  ctx.effect(() => () => {
    void disposePackPresets();
  }, "power-pack: presets");
  installLazyPresets({ api, tools: () => ctx.tools, profileDir });
  ctx.inject(["webServer"], (host) => {
    host.effect(
      () => installPowerPackRoutes(resolveWebServer(host), api, { profileDir, tools: host.tools }),
      "power-pack: routes"
    );
  });
}
function currentProfileDir(ctx) {
  const dir = ctx.profileContext?.dir;
  return typeof dir === "string" && dir !== "" ? dir : void 0;
}
function resolveWebServer(ctx) {
  if (!ctx.webServer) throw new Error("power-pack: webServer \u670D\u52A1\u4E0D\u53EF\u7528");
  return ctx.webServer;
}

// src/features/expand-process/host.ts
var host_exports2 = {};
__export(host_exports2, {
  apply: () => apply2,
  id: () => id2,
  inject: () => inject2
});

// src/features/expand-process/expand-process.ts
var EXPAND_PROCESS_STORAGE_KEY = "dsh-all-in-one:expand-process";
var EXPAND_PROCESS_MODE_STORAGE_KEY = "dsh-all-in-one:expand-process-mode";
function bootExpandProcess(keys) {
  const win = window;
  if (win["__DSH_ALL_IN_ONE_EXPAND_PROCESS__"]) return;
  win["__DSH_ALL_IN_ONE_EXPAND_PROCESS__"] = true;
  function readEnabled() {
    try {
      return window.localStorage.getItem(keys.enabledKey) === "1";
    } catch (error) {
      console.error("[expand-process] \u8BFB\u53D6\u5F00\u5173\u72B6\u6001\u5931\u8D25:", error);
      return false;
    }
  }
  function readMode() {
    try {
      const stored = window.localStorage.getItem(keys.modeKey);
      return stored === "latest" || stored === "active" ? "latest" : "all";
    } catch (error) {
      console.error("[expand-process] \u8BFB\u53D6\u5C55\u5F00\u8303\u56F4\u5931\u8D25:", error);
      return "all";
    }
  }
  const enabled = readEnabled();
  win["__DSH_EXPAND_PROCESS_DEFER__"] = enabled && readMode() === "latest";
  if (enabled) {
    const style = document.createElement("style");
    style.id = "dsh-all-in-one-expand-process-style";
    style.textContent = [
      "[data-disclosure-header] [data-disclosure-row],",
      '[data-slot="tool.call.toolview"] [role="button"][aria-expanded] {',
      "  color: var(--dsw-alias-label-primary, #0f1115);",
      "}",
      "[data-disclosure-header] + div,",
      '[data-slot="tool.call.toolview"] [role="button"][aria-expanded] + div {',
      "  position: relative;",
      "  margin-left: 20px;",
      "}",
      "[data-disclosure-header] + div::before,",
      '[data-slot="tool.call.toolview"] [role="button"][aria-expanded] + div::before {',
      '  content: "";',
      "  position: absolute;",
      "  top: 17px;",
      "  bottom: 17px;",
      "  left: -12px;",
      "  width: 2px;",
      "  border-radius: 1px;",
      "  background: var(--dsw-alias-label-tertiary, #81858c);",
      "  opacity: 0.35;",
      "}",
      "[data-chat-flow] [data-chat-turn] {",
      "  content-visibility: auto;",
      "  contain-intrinsic-size: auto 480px;",
      "}"
    ].join("\n");
    (document.head || document.documentElement).appendChild(style);
  }
  win["__DSH_EXPAND_PROCESS_INITIAL__"] = function() {
    return enabled && readMode() === "all";
  };
  const binders = [];
  let observer = null;
  let scheduled = false;
  let timer = 0;
  let lastTurn = null;
  const REFRESH_DEBOUNCE_MS = 150;
  function latestTurn() {
    const nodes = document.querySelectorAll("[data-chat-turn]");
    if (!nodes.length) return null;
    let best = null;
    let bestValue = -Infinity;
    for (const node of nodes) {
      const raw = node.getAttribute("data-chat-turn") ?? "";
      const value = Number(raw);
      if (Number.isFinite(value) && value > bestValue) {
        bestValue = value;
        best = raw;
      }
    }
    return best ?? nodes[nodes.length - 1].getAttribute("data-chat-turn");
  }
  function refresh() {
    const turn = latestTurn();
    if (turn === lastTurn) return;
    lastTurn = turn;
    for (const update of [...binders]) update(turn);
  }
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    timer = window.setTimeout(() => {
      timer = 0;
      scheduled = false;
      refresh();
    }, REFRESH_DEBOUNCE_MS);
  }
  function observe() {
    if (observer !== null || document.body === null) return;
    observer = new MutationObserver(function(records) {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches("[data-chat-turn]")) {
            schedule();
            return;
          }
          if (node.firstElementChild !== null && node.querySelector("[data-chat-turn]") !== null) {
            schedule();
            return;
          }
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }
  function unobserve() {
    if (observer === null) return;
    observer.disconnect();
    observer = null;
    lastTurn = null;
    if (timer !== 0) {
      window.clearTimeout(timer);
      timer = 0;
      scheduled = false;
    }
  }
  function bind(element, setExpanded, manual) {
    if (!enabled || readMode() !== "latest") return void 0;
    if (element === null || typeof element.closest !== "function") return void 0;
    const turnElement = element.closest("[data-chat-turn]");
    if (turnElement === null) return void 0;
    const turn = turnElement.getAttribute("data-chat-turn");
    const update = (latest) => {
      if (manual.current) return;
      setExpanded(turn !== null && turn === latest);
    };
    binders.push(update);
    observe();
    update(latestTurn());
    return () => {
      const index = binders.indexOf(update);
      if (index >= 0) binders.splice(index, 1);
      if (binders.length === 0) unobserve();
    };
  }
  win["__DSH_EXPAND_PROCESS_BIND__"] = bind;
  const RULES = {
    "@deepseek-ai/dsh-client-ui-tool": [
      [
        "const{expanded,toggle:toggleExpand}=useDisclosure();",
        'const __aioRow = (0, react.useRef)(null); const __aioManual = (0, react.useRef)(false); const [expanded, setExpanded] = (0, react.useState)(() => window.__DSH_EXPAND_PROCESS_INITIAL__()); const toggleExpand = () => { __aioManual.current = true; setExpanded((value) => !value); }; (0, react.useLayoutEffect)(() => typeof window.__DSH_EXPAND_PROCESS_BIND__ === "function" ? window.__DSH_EXPAND_PROCESS_BIND__(__aioRow.current, setExpanded, __aioManual) : undefined, []);'
      ],
      ['"data-tool":toolName,', 'ref:__aioRow,"data-tool":toolName,'],
      ['"data-sample":`bash`,', 'ref:__aioRow,"data-sample":`bash`,']
    ],
    "@deepseek-ai/dsh-client-ui-chat": [
      [
        "const{expanded,toggle}=useDisclosure();",
        'const __aioRow = (0, react.useRef)(null); const __aioManual = (0, react.useRef)(false); const [expanded, setExpanded] = (0, react.useState)(() => window.__DSH_EXPAND_PROCESS_INITIAL__()); const toggle = () => { __aioManual.current = true; setExpanded((value) => !value); }; (0, react.useLayoutEffect)(() => typeof window.__DSH_EXPAND_PROCESS_BIND__ === "function" ? window.__DSH_EXPAND_PROCESS_BIND__(__aioRow.current, setExpanded, __aioManual) : undefined, []);'
      ],
      ['"data-variant":`think`,', 'ref:__aioRow,"data-variant":`think`,'],
      [
        "return TIMING_POLICIES[collapseTiming][foldedReplies][mode]}",
        'return TIMING_POLICIES[window.__DSH_EXPAND_PROCESS_DEFER__ ? "next-input" : collapseTiming][foldedReplies][mode]}'
      ]
    ]
  };
  function patch(registration) {
    if (!registration || registration["__dshPatched"] || typeof registration.id !== "string") return;
    const rules = RULES[registration.id];
    if (!rules || typeof registration.factory !== "function") return;
    try {
      const src = Function.prototype.toString.call(registration.factory);
      let patched = true;
      for (const [, next] of rules) {
        if (src.indexOf(next) === -1) patched = false;
      }
      if (patched) {
        registration["__dshPatched"] = true;
        console.info("[expand-process] \u5DF2\u662F\u5F00\u5173\u7248\uFF0C\u8DF3\u8FC7 " + registration.id);
        return;
      }
      let output = src;
      for (const [previous, next] of rules) output = output.split(previous).join(next);
      if (output === src) {
        registration["__dshPatched"] = true;
        console.warn("[expand-process] \u89C4\u5219\u672A\u547D\u4E2D " + registration.id + "\uFF0CUI \u5B9E\u73B0\u53EF\u80FD\u5DF2\u53D8\u5316");
        return;
      }
      for (const [previous, next] of rules) {
        if (output.indexOf(next) === -1) {
          console.warn("[expand-process] \u90E8\u5206\u89C4\u5219\u672A\u547D\u4E2D " + registration.id + "\uFF1A" + previous);
        }
      }
      registration.factory = (0, eval)("(" + output + ")");
      registration["__dshPatched"] = true;
      console.info("[expand-process] \u5DF2\u63A5\u7BA1 " + registration.id);
    } catch (error) {
      console.warn("[expand-process] \u6539\u5199\u5931\u8D25 " + registration.id, error);
    }
  }
  function patchQueue(loader) {
    const queue = loader.pendingQueue;
    if (!queue || !queue.length) return;
    for (const registration of queue) patch(registration);
  }
  function wrapLoad(loader) {
    const load = loader.load;
    if (typeof load !== "function") return;
    if (load["__dshPatched"]) return;
    const wrapped = function(registration) {
      patch(registration);
      return load.call(this, registration);
    };
    wrapped["__dshPatched"] = true;
    loader.load = wrapped;
  }
  function wrap(loader) {
    if (!loader["__dshPatched"] && typeof loader.create === "function") {
      loader["__dshPatched"] = true;
      const create = loader.create;
      loader.create = function(options) {
        patchQueue(loader);
        const result = create.call(this, options);
        wrapLoad(loader);
        return result;
      };
    }
    wrapLoad(loader);
    return loader;
  }
  let currentLoader = win["__ModuleLoader__"];
  if (currentLoader) wrap(currentLoader);
  try {
    Object.defineProperty(window, "__ModuleLoader__", {
      configurable: true,
      enumerable: true,
      get() {
        return currentLoader;
      },
      set(value) {
        currentLoader = wrap(value);
      }
    });
  } catch (error) {
    console.warn("[expand-process] \u65E0\u6CD5\u6302\u8F7D\u6A21\u5757\u94A9\u5B50", error);
  }
}
var EXPAND_PROCESS_SCRIPT = `(${bootExpandProcess.toString()})(${JSON.stringify({
  enabledKey: EXPAND_PROCESS_STORAGE_KEY,
  modeKey: EXPAND_PROCESS_MODE_STORAGE_KEY
})});`;

// src/features/expand-process/host.ts
var id2 = "expand-process";
var inject2 = ["webServer"];
function apply2(ctx) {
  ctx.effect(
    () => ctx.on("webserver/index-inject", (table) => {
      table.unshift({ kind: "script", placement: "head", text: EXPAND_PROCESS_SCRIPT });
    })
  );
}

// src/features/image-preview/host.ts
var host_exports3 = {};
__export(host_exports3, {
  apply: () => apply3,
  id: () => id3,
  inject: () => inject3
});

// src/features/image-preview/host/routes.ts
import { createReadStream } from "node:fs";
import { open as open3, realpath, stat as stat3 } from "node:fs/promises";
import { homedir as homedir3, tmpdir } from "node:os";
import { basename, dirname as dirname3, extname, isAbsolute, join as join8, resolve, sep } from "node:path";
var ROUTE_PATH2 = "/dsh-all-in-one/image";
var MAX_FILE_BYTES = 32 * 1024 * 1024;
var TYPE_PROBE_BYTES = 64;
var CONTENT_TYPES = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};
var ATTACHMENT_OBJECT_DIR = join8("attachments", "v1", "objects");
var ATTACHMENT_OBJECT_NAME = /^[0-9a-f]{64}$/;
var ATTACHMENT_SHARD_NAME = /^[0-9a-f]{2}$/;
var ATTACHMENT_ID_PATTERN = /^(?:sha256:)?([0-9a-f]{64})$/;
function allowedImageRoots() {
  const roots = [resolveDshHome(), homedir3(), tmpdir(), "/tmp", "/private/tmp"];
  return [...new Set(roots)];
}
var resolvedRoots;
async function allowedRootsResolved() {
  if (resolvedRoots !== void 0) return resolvedRoots;
  const resolved = await Promise.all(
    allowedImageRoots().map(async (root) => {
      try {
        return await realpath(root);
      } catch (error) {
        if (error.code !== "ENOENT") {
          console.warn("[image-preview] \u89E3\u6790\u5141\u8BB8\u76EE\u5F55\u5931\u8D25:", root, error);
        }
        return root;
      }
    })
  );
  resolvedRoots = [...new Set(resolved)];
  return resolvedRoots;
}
async function resolveAllowedPath(filePath) {
  let real;
  try {
    real = await realpath(filePath);
  } catch (error) {
    if (error.code === "ENOENT") {
      return { ok: false, reason: "missing" };
    }
    console.warn("[image-preview] \u89E3\u6790\u56FE\u7247\u771F\u5B9E\u8DEF\u5F84\u5931\u8D25:", filePath, error);
    return { ok: false, reason: "denied" };
  }
  for (const realRoot of await allowedRootsResolved()) {
    if (real === realRoot || real.startsWith(`${realRoot}${sep}`)) return { ok: true, path: real };
  }
  console.warn("[image-preview] \u56FE\u7247\u4E0D\u5728\u5141\u8BB8\u7684\u76EE\u5F55\u5185\uFF0C\u5DF2\u62D2\u7EDD:", filePath);
  return { ok: false, reason: "denied" };
}
function isAttachmentObject(filePath) {
  const root = join8(resolveDshHome(), ATTACHMENT_OBJECT_DIR);
  const resolvedPath = resolve(filePath);
  if (!resolvedPath.startsWith(`${resolve(root)}${sep}`)) return false;
  if (!ATTACHMENT_OBJECT_NAME.test(basename(resolvedPath))) return false;
  return ATTACHMENT_SHARD_NAME.test(basename(dirname3(resolvedPath)));
}
function resolveAttachmentPath(attachmentId) {
  const matched = ATTACHMENT_ID_PATTERN.exec(attachmentId);
  if (matched === null) return void 0;
  const hash = matched[1];
  return join8(resolveDshHome(), ATTACHMENT_OBJECT_DIR, hash.slice(0, 2), hash);
}
function detectImageType(data) {
  const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (data.length >= 8 && data.subarray(0, 8).equals(PNG_SIGNATURE)) return "image/png";
  if (data.length >= 3 && data[0] === 255 && data[1] === 216 && data[2] === 255) {
    return "image/jpeg";
  }
  if (data.length >= 6) {
    const header = data.subarray(0, 6).toString("latin1");
    if (header === "GIF87a" || header === "GIF89a") return "image/gif";
  }
  if (data.length >= 12 && data.subarray(0, 4).toString("latin1") === "RIFF" && data.subarray(8, 12).toString("latin1") === "WEBP") {
    return "image/webp";
  }
  if (data.length >= 2 && data[0] === 66 && data[1] === 77) return "image/bmp";
  if (data.length >= 4 && data[0] === 0 && data[1] === 0 && data[2] === 1 && data[3] === 0) {
    return "image/x-icon";
  }
  if (data.length >= 12 && data.subarray(4, 8).toString("latin1") === "ftyp") {
    const brand = data.subarray(8, 12).toString("latin1");
    if (brand === "avif" || brand === "avis") return "image/avif";
  }
  return void 0;
}
async function readHead(filePath) {
  let handle;
  try {
    handle = await open3(filePath, "r");
    const buffer = Buffer.alloc(TYPE_PROBE_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, TYPE_PROBE_BYTES, 0);
    return buffer.subarray(0, bytesRead);
  } catch (error) {
    console.warn("[image-preview] \u8BFB\u53D6\u56FE\u7247\u5934\u90E8\u5931\u8D25:", filePath, error);
    return void 0;
  } finally {
    await handle?.close();
  }
}
var IMAGE_HEADERS = {
  "cache-control": "no-store, no-cache, must-revalidate",
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'"
};
async function sendImage(request, response, filePath) {
  const extensionType = CONTENT_TYPES[extname(filePath).toLowerCase()];
  const attachmentObject = extensionType === void 0 && isAttachmentObject(filePath);
  if (extensionType === void 0 && !attachmentObject) {
    sendJson(response, 415, { error: "\u53EA\u5141\u8BB8\u8BFB\u53D6\u56FE\u7247\u6587\u4EF6" });
    return;
  }
  const decision = await resolveAllowedPath(filePath);
  if (!decision.ok) {
    if (decision.reason === "missing") {
      sendJson(response, 404, { error: "\u56FE\u7247\u4E0D\u5B58\u5728\u6216\u4E0D\u53EF\u8BFB" });
      return;
    }
    sendJson(response, 403, { error: "\u56FE\u7247\u8DEF\u5F84\u4E0D\u5728\u5141\u8BB8\u7684\u76EE\u5F55\u5185" });
    return;
  }
  const realPath = decision.path;
  if (attachmentObject) {
    const root = join8(resolveDshHome(), ATTACHMENT_OBJECT_DIR);
    if (!realPath.startsWith(`${resolve(root)}${sep}`) && realPath !== resolve(root)) {
      sendJson(response, 403, { error: "\u9644\u4EF6\u8DEF\u5F84\u8D8A\u754C" });
      return;
    }
  }
  let info;
  try {
    info = await stat3(realPath);
  } catch (error) {
    console.warn("[image-preview] \u8BFB\u53D6\u56FE\u7247\u72B6\u6001\u5931\u8D25:", realPath, error);
    sendJson(response, 404, { error: "\u56FE\u7247\u4E0D\u5B58\u5728\u6216\u4E0D\u53EF\u8BFB" });
    return;
  }
  if (!info.isFile()) {
    sendJson(response, 404, { error: "\u4E0D\u662F\u6587\u4EF6" });
    return;
  }
  if (info.size > MAX_FILE_BYTES) {
    sendJson(response, 413, { error: "\u56FE\u7247\u4F53\u79EF\u8D85\u8FC7\u4E0A\u9650" });
    return;
  }
  let contentType = extensionType;
  if (contentType === void 0) {
    const head = await readHead(realPath);
    const detected = head === void 0 ? void 0 : detectImageType(head);
    if (detected === void 0) {
      sendJson(response, 415, { error: "\u6587\u4EF6\u5185\u5BB9\u4E0D\u662F\u53D7\u652F\u6301\u7684\u56FE\u7247" });
      return;
    }
    contentType = detected;
  }
  response.writeHead(200, {
    ...IMAGE_HEADERS,
    "content-type": contentType,
    "content-length": info.size
  });
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  const stream = createReadStream(realPath);
  stream.on("error", (error) => {
    console.warn("[image-preview] \u8BFB\u53D6\u56FE\u7247\u6D41\u5931\u8D25:", realPath, error);
    if (!response.headersSent) {
      sendJson(response, 404, { error: "\u56FE\u7247\u4E0D\u5B58\u5728\u6216\u4E0D\u53EF\u8BFB" });
      return;
    }
    response.destroy(error);
  });
  response.on("close", () => stream.destroy());
  stream.pipe(response);
}
function installImagePreviewRoutes(webServer) {
  return webServer.register({
    kind: "prefix",
    path: ROUTE_PATH2,
    handler: async (request, response) => {
      if (!isLocalRequest(request)) {
        sendJson(response, 403, { error: "\u53EA\u5141\u8BB8\u672C\u673A\u8BBF\u95EE" });
        return;
      }
      try {
        const url = new URL(request.url ?? ROUTE_PATH2, "http://localhost");
        if (url.pathname !== ROUTE_PATH2) {
          sendJson(response, 404, { error: "\u672A\u77E5\u63A5\u53E3" });
          return;
        }
        if (request.method !== "GET" && request.method !== "HEAD") {
          response.writeHead(405, { allow: "GET, HEAD" });
          response.end();
          return;
        }
        const attachmentId = url.searchParams.get("attachment");
        if (attachmentId !== null) {
          const attachmentPath = resolveAttachmentPath(attachmentId);
          if (attachmentPath === void 0) {
            sendJson(response, 400, { error: "\u9644\u4EF6 ID \u683C\u5F0F\u4E0D\u6B63\u786E" });
            return;
          }
          await sendImage(request, response, attachmentPath);
          return;
        }
        const rawPath = url.searchParams.get("path");
        if (rawPath === null || rawPath === "") {
          sendJson(response, 400, { error: "\u7F3A\u5C11 path \u6216 attachment \u53C2\u6570" });
          return;
        }
        const filePath = rawPath.startsWith("~/") ? join8(homedir3(), rawPath.slice(2)) : rawPath;
        if (!isAbsolute(filePath)) {
          sendJson(response, 400, { error: "\u53EA\u63A5\u53D7\u7EDD\u5BF9\u8DEF\u5F84" });
          return;
        }
        await sendImage(request, response, filePath);
      } catch (error) {
        console.error("[image-preview] \u5904\u7406\u56FE\u7247\u8BF7\u6C42\u5931\u8D25:", error);
        if (!response.headersSent) {
          sendJson(response, 500, {
            error: error instanceof Error ? error.message : String(error)
          });
          return;
        }
        if (!response.writableEnded) response.end();
      }
    }
  });
}

// src/features/image-preview/host.ts
var id3 = "image-preview";
var inject3 = ["webServer"];
function apply3(ctx) {
  const webServer = ctx.webServer;
  if (webServer === void 0) {
    console.error("[image-preview] \u672A\u53D6\u5F97 webServer \u670D\u52A1\uFF0C\u56FE\u7247\u9884\u89C8\u8DEF\u7531\u4E0D\u4F1A\u6CE8\u518C");
    return;
  }
  ctx.effect(() => installImagePreviewRoutes(webServer), "image-preview: routes");
}

// src/features/context-inspect/host.ts
var host_exports4 = {};
__export(host_exports4, {
  apply: () => apply4,
  id: () => id4,
  inject: () => inject4
});

// src/features/context-inspect/host/inspect.ts
var CACHE_LIMIT = 16;
var MAX_MESSAGE_CHARS = 8e3;
var MAX_TOTAL_CHARS = 3e5;
var MAX_MESSAGES = 300;
var MAX_TOOL_ARGS_CHARS = 300;
var cache = /* @__PURE__ */ new Map();
var inflight = /* @__PURE__ */ new Map();
function systemTextOf(event) {
  const blocks = event.data?.message?.content;
  if (!Array.isArray(blocks)) return "";
  return blocks.filter((block) => block.type === "text" && typeof block.text === "string").map((block) => block.text).join("");
}
function isToolSchema(value) {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value;
  return typeof candidate.name === "string" && typeof candidate.parameters === "object" && candidate.parameters !== null;
}
function replaceOpOf(value) {
  if (typeof value !== "object" || value === null) return void 0;
  const candidate = value;
  if (candidate.op !== "replace") return void 0;
  if (typeof candidate.startSeq !== "number" || typeof candidate.endSeq !== "number") return void 0;
  return { op: "replace", startSeq: candidate.startSeq, endSeq: candidate.endSeq };
}
function foldBlocks(blocks) {
  const parts = [];
  for (const block of blocks) {
    switch (block.type) {
      case "text":
        if (typeof block.text === "string" && block.text !== "") parts.push(block.text);
        break;
      case "tool-call": {
        const name = typeof block.name === "string" ? block.name : "\u672A\u77E5\u5DE5\u5177";
        const args = typeof block.arguments === "string" ? block.arguments : "";
        const shown = args.length > MAX_TOOL_ARGS_CHARS ? `${args.slice(0, MAX_TOOL_ARGS_CHARS)}\u2026` : args;
        parts.push(`\u2192 ${name}${shown === "" ? "" : `(${shown})`}`);
        break;
      }
      case "tool-addition":
        if (typeof block.toolName === "string") parts.push(`+ \u5DE5\u5177 ${block.toolName}`);
        break;
      case "tool-removal":
        if (typeof block.toolName === "string") parts.push(`- \u5DE5\u5177 ${block.toolName}`);
        break;
      case "image":
        parts.push("[\u56FE\u7247]");
        break;
      case "file":
        parts.push("[\u6587\u4EF6]");
        break;
      default:
        break;
    }
  }
  return parts.join("\n");
}
function roleOf(type) {
  switch (type) {
    case "user/message":
      return "user";
    case "assistant/message":
      return "assistant";
    case "tool/result":
      return "tool";
    case "developer/message":
      return "developer";
    default:
      return void 0;
  }
}
function messageOf(event) {
  const role = roleOf(event.type);
  if (role === void 0) return null;
  if (typeof event.seq !== "number") return null;
  const blocks = event.data?.message?.content;
  const text = Array.isArray(blocks) ? foldBlocks(blocks) : "";
  if (text.trim() === "") return null;
  return {
    seq: event.seq,
    role,
    // 超长单条截断：保留开头，尾部标记说明已截断
    text: text.length > MAX_MESSAGE_CHARS ? `${text.slice(0, MAX_MESSAGE_CHARS)}
\u2026\uFF08\u5DF2\u622A\u65AD\uFF09` : text
  };
}
function foldSurface(events) {
  const surface = [];
  for (const value of events) {
    const event = value;
    if (typeof event !== "object" || event === null) continue;
    const op = event.surfaceOp;
    if (op === void 0) continue;
    if (op === "append") {
      surface.push(event);
      continue;
    }
    const replace = replaceOpOf(op);
    if (replace === void 0) continue;
    const from = surface.findIndex((node) => node.seq === replace.startSeq);
    const to = surface.findIndex((node) => node.seq === replace.endSeq);
    if (from === -1 || to === -1 || to < from) continue;
    surface.splice(from, to - from + 1, event);
  }
  return surface;
}
function collectMessages(surface) {
  const all = [];
  for (const event of surface) {
    const message = messageOf(event);
    if (message !== null) all.push(message);
  }
  const kept = [];
  let chars = 0;
  for (let index = all.length - 1; index >= 0; index -= 1) {
    const message = all[index];
    if (kept.length >= MAX_MESSAGES) break;
    if (kept.length > 0 && chars + message.text.length > MAX_TOTAL_CHARS) break;
    kept.push(message);
    chars += message.text.length;
  }
  kept.reverse();
  return { messages: kept, total: all.length, truncated: kept.length < all.length };
}
function extractInspect(events) {
  let system;
  let tools;
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (typeof event !== "object" || event === null) continue;
    if (system === void 0 && event.type === "system/message") {
      const text = systemTextOf(event);
      if (text.trim() !== "") system = text;
    }
    if (tools === void 0 && event.type === "request/header") {
      const declared = event.data?.header?.tools;
      tools = Array.isArray(declared) ? declared.filter(isToolSchema) : [];
    }
    if (system !== void 0 && tools !== void 0) break;
  }
  const collected = collectMessages(foldSurface(events));
  return {
    system: system ?? "",
    tools: tools ?? [],
    messages: collected.messages,
    messagesTotal: collected.total
  };
}
function remember(sessionId, entry) {
  cache.delete(sessionId);
  cache.set(sessionId, entry);
  while (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest === void 0) break;
    cache.delete(oldest);
  }
}
async function readEvents(persistence, sessionId) {
  let handle;
  try {
    handle = await persistence.open(sessionId, "read");
    const result = await handle.read();
    return result.events;
  } finally {
    if (handle !== void 0) {
      try {
        await handle.close();
      } catch (error) {
        console.error("[context-inspect] \u5173\u95ED\u4F1A\u8BDD\u8BFB\u53D6\u53E5\u67C4\u5931\u8D25:", sessionId, error);
      }
    }
  }
}
function revisionKey(revision) {
  if (revision === null || revision === void 0) return "";
  if (typeof revision !== "object") return String(revision);
  try {
    return JSON.stringify(revision) ?? "";
  } catch (error) {
    console.error("[context-inspect] \u53D8\u5316\u4EE4\u724C\u65E0\u6CD5\u5E8F\u5217\u5316:", error);
    return "[unserializable]";
  }
}
async function readContextInspect(persistence, sessionId) {
  const pending = inflight.get(sessionId);
  if (pending !== void 0) return pending;
  const task = (async () => {
    const snapshot = await persistence.stat(sessionId);
    if (snapshot === void 0) return null;
    const revision = revisionKey(snapshot.revision);
    const cached = cache.get(sessionId);
    if (cached !== void 0 && cached.revision === revision) {
      return { ...cached.payload, readAt: Date.now() };
    }
    const events = await readEvents(persistence, sessionId);
    const extracted = extractInspect(events);
    const payload = {
      session: sessionId,
      readAt: Date.now(),
      system: extracted.system,
      tools: extracted.tools,
      messages: extracted.messages,
      messagesTotal: extracted.messagesTotal
    };
    remember(sessionId, { revision, payload });
    return payload;
  })();
  inflight.set(sessionId, task);
  try {
    return await task;
  } finally {
    inflight.delete(sessionId);
  }
}

// src/features/context-inspect/host/routes.ts
var ROUTE_PATH3 = "/dsh-all-in-one/context-inspect";
var SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;
function sessionIdOf(request) {
  const url = new URL(request.url ?? "", "http://localhost");
  const session = url.searchParams.get("session");
  return session !== null && SESSION_ID_PATTERN.test(session) ? session : void 0;
}
function installContextInspectRoutes(webServer, persistence) {
  return webServer.register({
    kind: "exact",
    path: ROUTE_PATH3,
    handler: async (request, response) => {
      if (!isLocalRequest(request)) {
        sendJson(response, 403, { error: "\u53EA\u5141\u8BB8\u672C\u673A\u8BBF\u95EE" });
        return;
      }
      if (request.method !== "GET") {
        response.writeHead(405, { allow: "GET" });
        response.end();
        return;
      }
      const sessionId = sessionIdOf(request);
      if (sessionId === void 0) {
        sendJson(response, 400, { error: "\u7F3A\u5C11\u5408\u6CD5\u7684\u4F1A\u8BDD\u6807\u8BC6" });
        return;
      }
      try {
        const payload = await readContextInspect(persistence, sessionId);
        if (payload === null) {
          sendJson(response, 404, { error: "\u4F1A\u8BDD\u4E0D\u5B58\u5728" });
          return;
        }
        sendJson(response, 200, payload);
      } catch (error) {
        console.error("[context-inspect] \u8BFB\u53D6\u4E0A\u4E0B\u6587\u8BE6\u60C5\u5931\u8D25:", sessionId, error);
        sendJson(response, 500, {
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }
  });
}

// src/features/context-inspect/host.ts
var id4 = "context-inspect";
var inject4 = ["webServer", "sessionPersistence"];
function apply4(ctx) {
  const webServer = ctx.webServer;
  const persistence = ctx.sessionPersistence;
  if (webServer === void 0 || persistence === void 0) {
    console.error("[context-inspect] \u672A\u53D6\u5F97 webServer \u6216 sessionPersistence \u670D\u52A1\uFF0C\u8BE6\u60C5\u63A5\u53E3\u4E0D\u4F1A\u6CE8\u518C");
    return;
  }
  ctx.effect(() => installContextInspectRoutes(webServer, persistence), "context-inspect: routes");
}

// src/features/delete-session/host.ts
var host_exports5 = {};
__export(host_exports5, {
  apply: () => apply5,
  id: () => id5,
  inject: () => inject5
});

// src/features/delete-session/host/dispose-sweep.ts
var SWEEP_TTL_MS = 6e4;
var SWEEP_LIMIT = 200;
function installDisposeSweep(ctx, resolveProjectionCache) {
  const pending = /* @__PURE__ */ new Map();
  const dropExpired = (now) => {
    for (const [sessionId, entry] of pending) {
      if (entry.expiresAt > now) continue;
      pending.delete(sessionId);
    }
  };
  const sweep = async (sessionId) => {
    const cache3 = resolveProjectionCache();
    if (cache3 === void 0) return;
    try {
      await cache3.forget(/* @__PURE__ */ new Set([sessionId]));
    } catch (error) {
      console.error("[delete-session] \u4F1A\u8BDD\u91CA\u653E\u540E\u8865\u6E05\u6295\u5F71\u7F13\u5B58\u5931\u8D25:", sessionId, error);
    }
  };
  const off = ctx.on("session/disposed", (session) => {
    const sessionId = session.id;
    if (typeof sessionId !== "string" || !pending.has(sessionId)) return;
    pending.delete(sessionId);
    void sweep(sessionId);
  });
  return {
    arm(sessionIds) {
      const now = Date.now();
      dropExpired(now);
      for (const sessionId of sessionIds) {
        pending.delete(sessionId);
        pending.set(sessionId, { expiresAt: now + SWEEP_TTL_MS });
      }
      while (pending.size > SWEEP_LIMIT) {
        const oldest = pending.keys().next();
        if (oldest.done === true) break;
        pending.delete(oldest.value);
      }
    },
    dispose() {
      off();
      pending.clear();
    }
  };
}

// src/features/delete-session/host/projcache-store.ts
import { unlink } from "node:fs/promises";
import { join as join9 } from "node:path";
var CACHE_DOMAIN = "session_projcache";
var CACHE_TABLE = "sessions";
var CACHE_DIRECTORY = ["storages", CACHE_DOMAIN, CACHE_TABLE];
function projectionCacheDir(dshHome) {
  return join9(dshHome, ...CACHE_DIRECTORY);
}
function isEnoent(error) {
  return error.code === "ENOENT";
}
function candidateKeys(sessionId) {
  const plainId = sessionId.replace(/^session-/, "");
  return plainId === sessionId ? [sessionId] : [sessionId, plainId];
}
async function deleteThroughDomain(domain, sessionId) {
  let removed = 0;
  for (const key of candidateKeys(sessionId)) {
    try {
      if (await domain.table(CACHE_TABLE).delete(key)) removed += 1;
    } catch (error) {
      console.error("[delete-session] \u901A\u8FC7\u5B58\u50A8\u57DF\u5220\u9664\u6295\u5F71\u7F13\u5B58\u5931\u8D25:", key, error);
      return -1;
    }
  }
  return removed;
}
async function deleteThroughFiles(dshHome, sessionId) {
  const dir = projectionCacheDir(dshHome);
  let removed = 0;
  for (const key of candidateKeys(sessionId)) {
    try {
      await unlink(join9(dir, `${key}.json`));
      removed += 1;
    } catch (error) {
      if (isEnoent(error)) continue;
      console.error("[delete-session] \u5220\u9664\u6295\u5F71\u7F13\u5B58\u6587\u4EF6\u5931\u8D25:", key, error);
    }
  }
  return removed;
}
function createProjectionCacheStore(dshHome, resolveDomain) {
  return {
    async forget(sessionIds) {
      const counts = /* @__PURE__ */ new Map();
      await Promise.all(
        [...sessionIds].map(async (sessionId) => {
          const domain = resolveDomain();
          let removed = domain === void 0 ? -1 : await deleteThroughDomain(domain, sessionId);
          if (removed < 0) removed = await deleteThroughFiles(dshHome, sessionId);
          if (removed > 0) counts.set(sessionId, removed);
        })
      );
      return counts;
    },
    async forgetKeys(keys) {
      if (keys.size === 0) return 0;
      const wanted = [...keys];
      const domain = resolveDomain();
      if (domain !== void 0) {
        try {
          return await domain.table(CACHE_TABLE).deleteMany(wanted);
        } catch (error) {
          console.error("[delete-session] \u901A\u8FC7\u5B58\u50A8\u57DF\u6279\u91CF\u5220\u9664\u6295\u5F71\u7F13\u5B58\u5931\u8D25\uFF0C\u6539\u7528\u6587\u4EF6\u5220\u9664:", error);
        }
      }
      const dir = projectionCacheDir(dshHome);
      let removed = 0;
      await Promise.all(
        wanted.map(async (key) => {
          try {
            await unlink(join9(dir, `${key}.json`));
            removed += 1;
          } catch (error) {
            if (isEnoent(error)) return;
            console.error("[delete-session] \u5220\u9664\u6295\u5F71\u7F13\u5B58\u6587\u4EF6\u5931\u8D25:", key, error);
          }
        })
      );
      return removed;
    }
  };
}

// src/features/delete-session/host/cleanup.ts
import { readdir as readdir4 } from "node:fs/promises";
import { join as join11 } from "node:path";

// src/features/delete-session/host/session-records.ts
import { randomBytes as randomBytes3 } from "node:crypto";
import { readFile as readFile6, rename as rename3, rm as rm2, stat as stat4, writeFile as writeFile3 } from "node:fs/promises";
import { join as join10 } from "node:path";
var WORKSPACE_STORAGE_PATH = ["storages", "workspace.json"];
var GLOBAL_SESSION_LISTS = ["archivedSessionIds", "pinnedSessionIds"];
var WORKSPACE_WRITE_ATTEMPTS = 2;
function isEnoent2(error) {
  return error.code === "ENOENT";
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function pruneSessionIds(value, shouldDrop, counts) {
  if (!Array.isArray(value)) return { list: value, removed: false };
  const next = [];
  let removed = false;
  for (const item of value) {
    if (typeof item === "string" && shouldDrop(item)) {
      removed = true;
      counts?.set(item, (counts.get(item) ?? 0) + 1);
      continue;
    }
    next.push(item);
  }
  return { list: next, removed };
}
function pruneWorkspaceSessionIds(document2, shouldDrop, counts) {
  let removed = 0;
  const global = isRecord(document2["global"]) ? document2["global"] : void 0;
  if (global !== void 0) {
    for (const key of GLOBAL_SESSION_LISTS) {
      const result = pruneSessionIds(global[key], shouldDrop, counts);
      if (!result.removed) continue;
      global[key] = result.list;
      removed += 1;
    }
  }
  const tables = isRecord(document2["tables"]) ? document2["tables"] : void 0;
  const workspaces = tables !== void 0 && isRecord(tables["workspaces"]) ? tables["workspaces"] : void 0;
  if (workspaces !== void 0) {
    for (const record of Object.values(workspaces)) {
      if (!isRecord(record)) continue;
      const result = pruneSessionIds(record["sessionIds"], shouldDrop, counts);
      if (!result.removed) continue;
      record["sessionIds"] = result.list;
      removed += 1;
    }
  }
  return removed;
}
async function forgetWorkspaceAccountsByFile(dshHome, sessionIds) {
  const file = join10(dshHome, ...WORKSPACE_STORAGE_PATH);
  const shouldDrop = (sessionId) => sessionIds.has(sessionId);
  for (let attempt = 0; attempt < WORKSPACE_WRITE_ATTEMPTS; attempt += 1) {
    const counts = await rewriteWorkspace(file, shouldDrop);
    if (counts !== void 0) return counts;
  }
  console.warn("[delete-session] \u5DE5\u4F5C\u533A\u6CE8\u518C\u8868\u8FDE\u7EED\u88AB\u5BBF\u4E3B\u6539\u5199\uFF0C\u672C\u6B21\u6E05\u7406\u672A\u751F\u6548:", file);
  return /* @__PURE__ */ new Map();
}
async function forgetWorkspaceAccountsThroughRegistry(registry, sessionIds) {
  const counts = /* @__PURE__ */ new Map();
  const workspaces = registry.list();
  await Promise.all(
    [...sessionIds].map(async (sessionId) => {
      try {
        await registry.unarchiveSession(sessionId);
        await registry.unpinSession(sessionId);
        for (const workspace of workspaces) await workspace.detachSession(sessionId);
        counts.set(sessionId, 1);
      } catch (error) {
        console.error("[delete-session] \u901A\u8FC7\u5BBF\u4E3B\u6CE8\u518C\u8868\u6E05\u7406\u4F1A\u8BDD\u8BB0\u5F55\u5931\u8D25:", sessionId, error);
      }
    })
  );
  return counts;
}
async function forgetWorkspaceAccounts(dshHome, sessionIds, registry) {
  if (registry !== void 0) {
    try {
      return await forgetWorkspaceAccountsThroughRegistry(registry, sessionIds);
    } catch (error) {
      console.error("[delete-session] \u5BBF\u4E3B\u6CE8\u518C\u8868\u4E0D\u53EF\u7528\uFF0C\u6539\u7528\u6587\u4EF6\u6E05\u7406:", error);
    }
  }
  return forgetWorkspaceAccountsByFile(dshHome, sessionIds);
}
async function listWorkspaceSessionIds(dshHome) {
  const file = join10(dshHome, ...WORKSPACE_STORAGE_PATH);
  const ids = /* @__PURE__ */ new Set();
  let document2;
  try {
    document2 = JSON.parse(await readFile6(file, "utf8"));
  } catch (error) {
    if (isEnoent2(error)) return ids;
    console.error("[delete-session] \u8BFB\u53D6\u5DE5\u4F5C\u533A\u6CE8\u518C\u8868\u5931\u8D25:", file, error);
    throw error;
  }
  if (!isRecord(document2)) return ids;
  const collect = (value) => {
    if (!Array.isArray(value)) return;
    for (const item of value) if (typeof item === "string") ids.add(item);
  };
  const global = isRecord(document2["global"]) ? document2["global"] : void 0;
  for (const key of GLOBAL_SESSION_LISTS) collect(global?.[key]);
  const tables = isRecord(document2["tables"]) ? document2["tables"] : void 0;
  const workspaces = tables !== void 0 && isRecord(tables["workspaces"]) ? tables["workspaces"] : void 0;
  if (workspaces !== void 0) {
    for (const record of Object.values(workspaces)) {
      if (isRecord(record)) collect(record["sessionIds"]);
    }
  }
  return ids;
}
async function rewriteWorkspace(file, shouldDrop) {
  const counts = /* @__PURE__ */ new Map();
  let before;
  try {
    before = await stat4(file);
  } catch (error) {
    if (isEnoent2(error)) return counts;
    console.error("[delete-session] \u8BFB\u53D6\u5DE5\u4F5C\u533A\u6CE8\u518C\u8868\u72B6\u6001\u5931\u8D25:", error);
    throw error;
  }
  let document2;
  try {
    document2 = JSON.parse(await readFile6(file, "utf8"));
  } catch (error) {
    console.error("[delete-session] \u89E3\u6790\u5DE5\u4F5C\u533A\u6CE8\u518C\u8868\u5931\u8D25:", file, error);
    return counts;
  }
  if (!isRecord(document2)) {
    console.warn("[delete-session] \u5DE5\u4F5C\u533A\u6CE8\u518C\u8868\u7ED3\u6784\u4E0D\u662F\u5BF9\u8C61\uFF0C\u8DF3\u8FC7\u6E05\u7406:", file);
    return counts;
  }
  if (pruneWorkspaceSessionIds(document2, shouldDrop, counts) === 0) return counts;
  const temporary = `${file}.${process.pid}.${randomBytes3(4).toString("hex")}.tmp`;
  try {
    await writeFile3(temporary, `${JSON.stringify(document2, null, 2)}
`, {
      encoding: "utf8",
      mode: before.mode
    });
    const latest = await stat4(file);
    if (latest.mtimeMs !== before.mtimeMs || latest.size !== before.size) {
      console.warn("[delete-session] \u5DE5\u4F5C\u533A\u6CE8\u518C\u8868\u521A\u88AB\u5BBF\u4E3B\u6539\u5199\uFF0C\u91CD\u8BD5\u672C\u6B21\u6E05\u7406:", file);
      await rm2(temporary, { force: true });
      return void 0;
    }
    await rename3(temporary, file);
  } catch (error) {
    console.error("[delete-session] \u5199\u56DE\u5DE5\u4F5C\u533A\u6CE8\u518C\u8868\u5931\u8D25:", file, error);
    await rm2(temporary, { force: true });
    return void 0;
  }
  const remaining = await countSurvivingIds(file, shouldDrop);
  if (remaining > 0) {
    console.warn("[delete-session] \u5DE5\u4F5C\u533A\u6CE8\u518C\u8868\u4ECD\u4FDD\u7559", remaining, "\u4E2A\u5DF2\u5220\u4F1A\u8BDD id\uFF0C\u91CD\u8BD5:", file);
    return void 0;
  }
  return counts;
}
async function countSurvivingIds(file, shouldDrop) {
  let document2;
  try {
    document2 = JSON.parse(await readFile6(file, "utf8"));
  } catch (error) {
    console.error("[delete-session] \u56DE\u8BFB\u5DE5\u4F5C\u533A\u6CE8\u518C\u8868\u5931\u8D25:", file, error);
    return 0;
  }
  if (!isRecord(document2)) return 0;
  let surviving = 0;
  const global = isRecord(document2["global"]) ? document2["global"] : void 0;
  const tables = isRecord(document2["tables"]) ? document2["tables"] : void 0;
  const workspaces = tables !== void 0 && isRecord(tables["workspaces"]) ? tables["workspaces"] : void 0;
  for (const key of GLOBAL_SESSION_LISTS) {
    const list = global?.[key];
    if (!Array.isArray(list)) continue;
    for (const item of list) if (typeof item === "string" && shouldDrop(item)) surviving += 1;
  }
  if (workspaces !== void 0) {
    for (const record of Object.values(workspaces)) {
      if (!isRecord(record) || !Array.isArray(record["sessionIds"])) continue;
      for (const item of record["sessionIds"]) if (typeof item === "string" && shouldDrop(item)) surviving += 1;
    }
  }
  return surviving;
}
async function forgetSessionRecordsBatch(dshHome, sessionIds, projectionCache, workspaceRegistry) {
  const caches2 = projectionCache === void 0 ? /* @__PURE__ */ new Map() : await projectionCache.forget(sessionIds);
  let accounts = /* @__PURE__ */ new Map();
  try {
    accounts = await forgetWorkspaceAccounts(dshHome, sessionIds, workspaceRegistry);
  } catch (error) {
    console.error("[delete-session] \u6E05\u7406\u5DE5\u4F5C\u533A\u6CE8\u518C\u8868\u5931\u8D25:", error);
  }
  const merged = new Map(caches2);
  for (const [sessionId, count] of accounts) {
    merged.set(sessionId, (merged.get(sessionId) ?? 0) + count);
  }
  return merged;
}
async function forgetSessionRecords(dshHome, sessionId, projectionCache, workspaceRegistry) {
  const counts = await forgetSessionRecordsBatch(
    dshHome,
    /* @__PURE__ */ new Set([sessionId]),
    projectionCache,
    workspaceRegistry
  );
  return counts.get(sessionId) ?? 0;
}

// src/features/delete-session/host/cleanup.ts
var SESSIONS_ROOT = "sessions";
function normalizeSessionId(sessionId) {
  return sessionId.replace(/^session-/, "");
}
function isEnoent3(error) {
  return error.code === "ENOENT";
}
async function listStoredSessionIds(dshHome) {
  const root = join11(dshHome, SESSIONS_ROOT);
  const ids = /* @__PURE__ */ new Set();
  let projects;
  try {
    projects = await readdir4(root, { withFileTypes: true });
  } catch (error) {
    if (isEnoent3(error)) return ids;
    console.error("[delete-session] \u679A\u4E3E\u4F1A\u8BDD\u6839\u76EE\u5F55\u5931\u8D25:", error);
    throw error;
  }
  for (const project of projects) {
    if (!project.isDirectory()) continue;
    try {
      const entries = await readdir4(join11(root, project.name), { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory() || entry.isSymbolicLink()) ids.add(entry.name);
      }
    } catch (error) {
      if (isEnoent3(error)) continue;
      console.error("[delete-session] \u8BFB\u53D6\u4F1A\u8BDD\u9879\u76EE\u76EE\u5F55\u5931\u8D25\uFF0C\u8DF3\u8FC7\u8BE5\u9879\u76EE:", project.name, error);
    }
  }
  return ids;
}
async function listProjectionKeys(dshHome) {
  try {
    const entries = await readdir4(projectionCacheDir(dshHome), { withFileTypes: true });
    return entries.filter((entry) => entry.isFile() && entry.name.endsWith(".json")).map((entry) => entry.name.slice(0, -".json".length));
  } catch (error) {
    if (isEnoent3(error)) return [];
    console.error("[delete-session] \u8BFB\u53D6\u6295\u5F71\u7F13\u5B58\u76EE\u5F55\u5931\u8D25:", error);
    throw error;
  }
}
async function pruneWorkspaceGhosts(dshHome, knownIds, registry) {
  const known = new Set([...knownIds].map(normalizeSessionId));
  const recorded = await listWorkspaceSessionIds(dshHome);
  const ghosts = new Set([...recorded].filter((sessionId) => !known.has(normalizeSessionId(sessionId))));
  if (ghosts.size === 0) return 0;
  if (registry !== void 0) {
    try {
      const counts = await forgetSessionRecordsBatch(dshHome, ghosts, void 0, registry);
      return counts.size;
    } catch (error) {
      console.error("[delete-session] \u5BBF\u4E3B\u6CE8\u518C\u8868\u4E0D\u53EF\u7528\uFF0C\u6539\u7528\u6587\u4EF6\u6E05\u7406\u6B8B\u7559:", error);
    }
  }
  const file = join11(dshHome, ...WORKSPACE_STORAGE_PATH);
  const shouldDrop = (sessionId) => !known.has(normalizeSessionId(sessionId));
  for (let attempt = 0; attempt < WORKSPACE_WRITE_ATTEMPTS; attempt += 1) {
    const counts = await rewriteWorkspace(file, shouldDrop);
    if (counts === void 0) continue;
    let removed = 0;
    for (const count of counts.values()) removed += count;
    return removed;
  }
  console.warn("[delete-session] \u5DE5\u4F5C\u533A\u6CE8\u518C\u8868\u8FDE\u7EED\u88AB\u5BBF\u4E3B\u6539\u5199\uFF0C\u672C\u6B21\u6B8B\u7559\u6E05\u7406\u672A\u751F\u6548:", file);
  return 0;
}
async function cleanupResiduals(dshHome, projectionCache, registry) {
  const startedAt = performance.now();
  const knownIds = await listStoredSessionIds(dshHome);
  const known = new Set([...knownIds].map(normalizeSessionId));
  const keys = await listProjectionKeys(dshHome);
  const orphans = keys.filter((key) => !known.has(normalizeSessionId(key)));
  const projectionRecords = await projectionCache.forgetKeys(new Set(orphans));
  const workspaceIds = await pruneWorkspaceGhosts(dshHome, knownIds, registry);
  logPerf("cleanupResiduals", startedAt, {
    sessions: knownIds.size,
    cacheRecords: keys.length,
    projectionRecords,
    workspaceIds
  });
  console.info(
    "[delete-session] \u6B8B\u7559\u6E05\u7406\u5B8C\u6210: \u4F1A\u8BDD",
    knownIds.size,
    "| \u6E05\u7406\u7F13\u5B58",
    projectionRecords,
    "/",
    keys.length,
    "| \u6E05\u7406\u5DE5\u4F5C\u533A\u8BB0\u5F55",
    workspaceIds
  );
  return { projectionRecords, workspaceIds, sessions: knownIds.size, cacheRecords: keys.length };
}

// src/features/delete-session/host/delete-session.ts
import { readdir as readdir5, rm as rm3 } from "node:fs/promises";
import { join as join12 } from "node:path";
var MAX_SESSION_ID_LENGTH = 200;
var REMOVE_CONCURRENCY = 6;
var NO_HOST_SERVICES = {};
function isValidSessionId(value) {
  if (typeof value !== "string") return false;
  if (value.length === 0 || value.length > MAX_SESSION_ID_LENGTH) return false;
  if (value === "." || value === "..") return false;
  if (/[/\\\u0000-\u001f]/.test(value)) return false;
  return true;
}
async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index]);
    }
  });
  await Promise.all(runners);
  return results;
}
async function listSessionDirs(sessionIds) {
  const root = join12(resolveDshHome(), "sessions");
  const found = /* @__PURE__ */ new Map();
  if (sessionIds.size === 0) return found;
  let projects;
  try {
    const entries = await readdir5(root, { withFileTypes: true });
    projects = entries.filter((entry) => entry.isDirectory()).map((entry) => join12(root, entry.name));
  } catch (error) {
    console.error("[delete-session] \u679A\u4E3E\u4F1A\u8BDD\u6839\u76EE\u5F55\u5931\u8D25:", error);
    throw error;
  }
  await mapWithConcurrency(projects, REMOVE_CONCURRENCY, async (project) => {
    let entries = [];
    try {
      entries = await readdir5(project, { withFileTypes: true });
    } catch (error) {
      if (error.code === "ENOENT") return;
      console.error("[delete-session] \u8BFB\u53D6\u9879\u76EE\u76EE\u5F55\u5931\u8D25\uFF0C\u8DF3\u8FC7\u8BE5\u9879\u76EE:", project, error);
    }
    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      if (!sessionIds.has(entry.name)) continue;
      const list = found.get(entry.name) ?? [];
      list.push(join12(project, entry.name));
      found.set(entry.name, list);
    }
  });
  return found;
}
async function flushLiveSession(sessions, sessionId) {
  if (sessions === void 0) return false;
  const session = sessions.get(sessionId);
  if (session === void 0) return false;
  const flush = sessions.flush;
  if (flush === void 0) return false;
  try {
    await flush.call(sessions, session);
    return true;
  } catch (error) {
    console.error("[delete-session] \u4F1A\u8BDD\u5237\u76D8\u5931\u8D25\uFF0C\u6309\u78C1\u76D8\u73B0\u72B6\u7EE7\u7EED\u5220\u9664:", sessionId, error);
    return false;
  }
}
async function deleteStoredSession(sessionId, resolveServices = () => NO_HOST_SERVICES) {
  const startedAt = performance.now();
  const services = resolveServices();
  await flushLiveSession(services.sessions, sessionId);
  const dirs = (await listSessionDirs(/* @__PURE__ */ new Set([sessionId]))).get(sessionId) ?? [];
  for (const dir of dirs) {
    try {
      await rm3(dir, { recursive: true, force: true });
    } catch (error) {
      console.error("[delete-session] \u5220\u9664\u4F1A\u8BDD\u76EE\u5F55\u5931\u8D25:", dir, error);
      throw error;
    }
  }
  let records = 0;
  try {
    records = await forgetSessionRecords(
      resolveDshHome(),
      sessionId,
      services.projectionCache,
      services.workspaceRegistry
    );
  } catch (error) {
    console.error("[delete-session] \u6E05\u7406\u4F1A\u8BDD\u6D3E\u751F\u8BB0\u5F55\u5931\u8D25:", sessionId, error);
  }
  logPerf("deleteStoredSession", startedAt, { directories: dirs.length, records });
  if (dirs.length > 0) console.info("[delete-session] \u5DF2\u5220\u9664\u4F1A\u8BDD:", sessionId, dirs.length, records);
  return { directories: dirs.length, records };
}
async function deleteStoredSessions(sessionIds, resolveServices = () => NO_HOST_SERVICES) {
  const startedAt = performance.now();
  const services = resolveServices();
  const wanted = [...new Set(sessionIds)];
  await mapWithConcurrency(wanted, REMOVE_CONCURRENCY, (sessionId) => flushLiveSession(services.sessions, sessionId));
  const dirsById = await listSessionDirs(new Set(wanted));
  const failures = /* @__PURE__ */ new Map();
  await mapWithConcurrency(wanted, REMOVE_CONCURRENCY, async (sessionId) => {
    for (const dir of dirsById.get(sessionId) ?? []) {
      try {
        await rm3(dir, { recursive: true, force: true });
      } catch (error) {
        console.error("[delete-session] \u6279\u91CF\u5220\u9664\u4F1A\u8BDD\u76EE\u5F55\u5931\u8D25:", dir, error);
        failures.set(sessionId, error instanceof Error ? error.message : String(error));
        return;
      }
    }
  });
  const removable = wanted.filter((sessionId) => !failures.has(sessionId));
  let records = /* @__PURE__ */ new Map();
  try {
    records = await forgetSessionRecordsBatch(
      resolveDshHome(),
      new Set(removable),
      services.projectionCache,
      services.workspaceRegistry
    );
  } catch (error) {
    console.error("[delete-session] \u6279\u91CF\u6E05\u7406\u4F1A\u8BDD\u6D3E\u751F\u8BB0\u5F55\u5931\u8D25:", error);
  }
  const deleted = [...removable];
  const failed = wanted.filter((sessionId) => failures.has(sessionId)).map((sessionId) => ({ sessionId, error: failures.get(sessionId) ?? "\u5220\u9664\u5931\u8D25" }));
  logPerf("deleteStoredSessions", startedAt, {
    requested: wanted.length,
    deleted: deleted.length,
    failed: failed.length,
    records: records.size
  });
  console.info("[delete-session] \u6279\u91CF\u5220\u9664\u5B8C\u6210:", deleted.length, "\u6761\uFF0C\u5931\u8D25", failed.length, "\u6761");
  return { deleted, failed };
}

// src/features/delete-session/host/routes.ts
var ROUTE_PATH4 = "/dsh-all-in-one/sessions";
var BATCH_PATH = "/dsh-all-in-one/sessions/batch";
var CLEANUP_PATH = "/dsh-all-in-one/sessions/cleanup";
var MAX_BODY_BYTES2 = 8 * 1024;
var MAX_BATCH_BODY_BYTES = 256 * 1024;
var MAX_BATCH_SIZE = 1e3;
function resolveSessionStore(ctx) {
  return ctx.get("sessions");
}
function resolveWorkspaceRegistry(ctx) {
  return ctx.get("workspaceRegistry");
}
function resolveStorageDomain(ctx) {
  return ctx.get("storageDomain");
}
function resolveRuntime(ctx) {
  const domain = resolveStorageDomain(ctx);
  const projectionCache = createProjectionCacheStore(
    resolveDshHome(),
    () => domain?.get("session_projcache")
  );
  return {
    services: {
      sessions: resolveSessionStore(ctx),
      workspaceRegistry: resolveWorkspaceRegistry(ctx),
      projectionCache
    },
    projectionCache
  };
}
function readSessionId(body) {
  if (typeof body !== "object" || body === null) return void 0;
  const candidate = body.sessionId;
  return isValidSessionId(candidate) ? candidate : void 0;
}
function readSessionIds(body) {
  if (typeof body !== "object" || body === null) return void 0;
  const candidate = body.sessionIds;
  if (!Array.isArray(candidate) || candidate.length === 0) return void 0;
  if (candidate.length > MAX_BATCH_SIZE) return void 0;
  return candidate.every(isValidSessionId) ? candidate : void 0;
}
function installDeleteSessionRoutes(ctx, webServer, sweep) {
  return webServer.register({
    kind: "prefix",
    path: ROUTE_PATH4,
    handler: async (request, response) => {
      if (!isLocalRequest(request)) {
        sendJson(response, 403, { error: "\u53EA\u5141\u8BB8\u672C\u673A\u8BBF\u95EE" });
        return;
      }
      try {
        if (request.method !== "POST") {
          response.writeHead(405, { allow: "POST" });
          response.end();
          return;
        }
        const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
        const runtime = resolveRuntime(ctx);
        if (pathname === CLEANUP_PATH) {
          sendJson(response, 200, await cleanupResiduals(
            resolveDshHome(),
            runtime.projectionCache,
            runtime.services.workspaceRegistry
          ));
          return;
        }
        if (pathname === BATCH_PATH) {
          const body2 = await readJsonBody(request, MAX_BATCH_BODY_BYTES);
          if (!body2.ok) {
            sendJsonBodyError(response, body2, "\u4F1A\u8BDD\u6807\u8BC6\u5217\u8868\u4E0D\u5408\u6CD5");
            return;
          }
          const sessionIds = readSessionIds(body2.value);
          if (sessionIds === void 0) {
            sendJson(response, 400, { error: "\u4F1A\u8BDD\u6807\u8BC6\u5217\u8868\u4E0D\u5408\u6CD5" });
            return;
          }
          sweep.arm(sessionIds);
          const report = await deleteStoredSessions(sessionIds, () => runtime.services);
          sendJson(response, 200, report);
          return;
        }
        const body = await readJsonBody(request, MAX_BODY_BYTES2);
        if (!body.ok) {
          sendJsonBodyError(response, body, "\u4F1A\u8BDD\u6807\u8BC6\u4E0D\u5408\u6CD5");
          return;
        }
        const sessionId = readSessionId(body.value);
        if (sessionId === void 0) {
          sendJson(response, 400, { error: "\u4F1A\u8BDD\u6807\u8BC6\u4E0D\u5408\u6CD5" });
          return;
        }
        sweep.arm([sessionId]);
        await deleteStoredSession(sessionId, () => runtime.services);
        sendJson(response, 200, { deleted: true });
      } catch (error) {
        console.error("[delete-session] \u5904\u7406\u5220\u9664\u8BF7\u6C42\u5931\u8D25:", error);
        sendJson(response, 500, {
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }
  });
}

// src/features/delete-session/host.ts
var id5 = "delete-session";
var inject5 = ["webServer"];
function apply5(ctx) {
  const webServer = ctx.webServer;
  if (webServer === void 0) {
    console.error("[delete-session] \u672A\u53D6\u5F97 webServer \u670D\u52A1\uFF0C\u5220\u9664\u4F1A\u8BDD\u63A5\u53E3\u4E0D\u4F1A\u6CE8\u518C");
    return;
  }
  const sweep = installDisposeSweep(ctx, () => {
    const domain = ctx.get("storageDomain");
    return createProjectionCacheStore(resolveDshHome(), () => domain?.get("session_projcache"));
  });
  ctx.effect(() => () => sweep.dispose(), "delete-session: dispose sweep");
  ctx.effect(
    () => installDeleteSessionRoutes(ctx, webServer, sweep),
    "delete-session: routes"
  );
}

// src/features/clear-session/host.ts
var host_exports6 = {};
__export(host_exports6, {
  apply: () => apply6,
  id: () => id6,
  inject: () => inject6
});

// src/features/clear-session/host/routes.ts
var ROUTE_PATH5 = "/dsh-all-in-one/session/cancel";
var MAX_BODY_BYTES3 = 8 * 1024;
var SESSION_ID_PATTERN2 = /^[A-Za-z0-9._:-]{1,200}$/;
function readSessionId2(body) {
  if (typeof body !== "object" || body === null) return void 0;
  const candidate = body.sessionId;
  return typeof candidate === "string" && SESSION_ID_PATTERN2.test(candidate) ? candidate : void 0;
}
function writeCancelResult(response, sessionId, controller) {
  try {
    controller.cancel({ sessionId });
    sendJson(response, 200, { accepted: true });
  } catch (error) {
    const code = error.code;
    if (code === "session/not-found") {
      sendJson(response, 404, { error: "\u4F1A\u8BDD\u672A\u5728\u8FD0\u884C" });
      return;
    }
    console.error("[clear-session] \u505C\u6B62\u4F1A\u8BDD\u5931\u8D25:", sessionId, error);
    sendJson(response, 500, { error: error instanceof Error ? error.message : "\u505C\u6B62\u4F1A\u8BDD\u5931\u8D25" });
  }
}
function installClearSessionRoutes(webServer, controller) {
  return webServer.register({
    kind: "exact",
    path: ROUTE_PATH5,
    handler: async (request, response) => {
      if (!isLocalRequest(request)) {
        sendJson(response, 403, { error: "\u53EA\u63A5\u53D7\u672C\u673A\u8BF7\u6C42" });
        return;
      }
      if (request.method !== "POST") {
        sendJson(response, 405, { error: "\u53EA\u652F\u6301 POST" });
        return;
      }
      const body = await readJsonBody(request, MAX_BODY_BYTES3);
      if (!body.ok) {
        sendJsonBodyError(response, body, "\u8BF7\u6C42\u4F53\u4E0D\u662F\u5408\u6CD5 JSON");
        return;
      }
      const sessionId = readSessionId2(body.value);
      if (sessionId === void 0) {
        sendJson(response, 400, { error: "\u7F3A\u5C11\u5408\u6CD5\u7684 sessionId" });
        return;
      }
      writeCancelResult(response, sessionId, controller);
    }
  });
}

// src/features/clear-session/host.ts
var id6 = "clear-session";
var inject6 = ["webServer", "sessionController"];
function apply6(ctx) {
  const webServer = ctx.webServer;
  const controller = ctx.sessionController;
  if (webServer === void 0 || controller === void 0) {
    console.error("[clear-session] \u672A\u53D6\u5F97 webServer \u6216 sessionController\uFF0C\u505C\u6B62\u8DEF\u7531\u4E0D\u4F1A\u6CE8\u518C");
    return;
  }
  ctx.effect(() => installClearSessionRoutes(webServer, controller), "clear-session: routes");
}

// src/features/project-memory/host.ts
var host_exports7 = {};
__export(host_exports7, {
  apply: () => apply7,
  id: () => id7,
  inject: () => inject7
});

// src/features/project-memory/host/session-dir.ts
import { isAbsolute as isAbsolute2 } from "node:path";
function resolveSessionDirectory(agent) {
  const session = agent?.session;
  const recorded = session?.header?.cwd;
  return typeof recorded === "string" && isAbsolute2(recorded) ? recorded : void 0;
}

// src/features/project-memory/host/settings.ts
import { join as join13 } from "node:path";

// src/common/json-settings.ts
import { randomBytes as randomBytes4 } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname as dirname4 } from "node:path";
var EXTERNAL_RECHECK_MS = 3e4;
function isEnoent4(error) {
  return error.code === "ENOENT";
}
function createJsonSettingsStore(options) {
  let cache3;
  const load = () => {
    const file = options.file();
    try {
      const info = statSync(file);
      const value = options.normalize(JSON.parse(readFileSync(file, "utf8")));
      return { mtimeMs: info.mtimeMs, size: info.size, value, checkedAt: Date.now() };
    } catch (error) {
      if (!isEnoent4(error)) {
        console.error(`${options.label} \u8BFB\u53D6\u8BBE\u7F6E\u5931\u8D25:`, file, error);
      }
      return { mtimeMs: 0, size: 0, value: options.defaults(), checkedAt: Date.now() };
    }
  };
  const read = () => {
    const now = Date.now();
    if (cache3 !== void 0 && now - cache3.checkedAt < EXTERNAL_RECHECK_MS) return cache3.value;
    const file = options.file();
    try {
      const info = statSync(file);
      if (cache3 !== void 0 && cache3.mtimeMs === info.mtimeMs && cache3.size === info.size) {
        cache3.checkedAt = now;
        return cache3.value;
      }
    } catch (error) {
      if (isEnoent4(error)) {
        cache3 = { mtimeMs: 0, size: 0, value: options.defaults(), checkedAt: now };
        return cache3.value;
      }
      console.error(`${options.label} \u68C0\u67E5\u8BBE\u7F6E\u6587\u4EF6\u5931\u8D25:`, file, error);
      return cache3?.value ?? options.defaults();
    }
    cache3 = load();
    return cache3.value;
  };
  const write = (next) => {
    const file = options.file();
    const temp = `${file}.${process.pid}.${randomBytes4(4).toString("hex")}.tmp`;
    try {
      mkdirSync(dirname4(file), { recursive: true });
      writeFileSync(temp, `${JSON.stringify(next, null, 2)}
`, "utf8");
      renameSync(temp, file);
      const info = statSync(file);
      cache3 = { mtimeMs: info.mtimeMs, size: info.size, value: next, checkedAt: Date.now() };
    } catch (error) {
      console.error(`${options.label} \u5199\u5165\u8BBE\u7F6E\u5931\u8D25:`, file, error);
      throw error;
    }
  };
  const update = (patch, applyPatch3) => {
    const next = applyPatch3(read(), patch);
    write(next);
    return next;
  };
  return { file: options.file, read, write, update };
}

// src/features/project-memory/host/settings.ts
var DEFAULT_SETTINGS = { enabled: false, askBeforeSave: true, root: "" };
function memorySettingsFile() {
  return join13(resolveDshHome(), "all-in-one", "project-memory.json");
}
function normalizeSettings(value) {
  if (typeof value !== "object" || value === null) return { ...DEFAULT_SETTINGS };
  const candidate = value;
  return {
    enabled: candidate.enabled === true,
    // 只有明确写入 false 才关闭：旧设置文件没有该字段时按默认值（开启）处理
    askBeforeSave: candidate.askBeforeSave !== false,
    root: typeof candidate.root === "string" ? candidate.root : ""
  };
}
var store = createJsonSettingsStore({
  file: memorySettingsFile,
  normalize: normalizeSettings,
  defaults: () => ({ ...DEFAULT_SETTINGS }),
  label: "[project-memory]"
});
function readMemorySettings() {
  return store.read();
}
function writeMemorySettings(next) {
  store.write(next);
}

// src/features/project-memory/host/paths.ts
import { homedir as homedir4 } from "node:os";
import { isAbsolute as isAbsolute3, join as join14, resolve as resolve2 } from "node:path";
var MEMORY_INDEX_FILE = "MEMORY.md";
function defaultMemoryRoot() {
  return join14(resolveDshHome(), "all-in-one", "projects");
}
function resolveMemoryRoot(root) {
  const trimmed = root.trim();
  if (trimmed === "") return defaultMemoryRoot();
  const expanded = trimmed === "~" ? homedir4() : trimmed.startsWith("~/") ? join14(homedir4(), trimmed.slice(2)) : trimmed;
  return isAbsolute3(expanded) ? resolve2(expanded) : void 0;
}
function projectSlug(directory) {
  return resolve2(directory).replace(/[^A-Za-z0-9]/g, "-");
}
function projectMemoryDir(root, projectDirectory) {
  return join14(root, projectSlug(projectDirectory), "memory");
}

// src/features/project-memory/host/state.ts
function activeMemoryRoot() {
  const settings = readMemorySettings();
  if (!settings.enabled) return void 0;
  return resolveMemoryRoot(settings.root);
}
function memoryDirForSession(projectDirectory) {
  const root = activeMemoryRoot();
  if (root === void 0) return void 0;
  return projectMemoryDir(root, projectDirectory);
}

// src/features/project-memory/host/store.ts
import { mkdirSync as mkdirSync2, readdirSync, readFileSync as readFileSync2, renameSync as renameSync2, statSync as statSync2, unlinkSync, writeFileSync as writeFileSync2 } from "node:fs";
import { join as join15 } from "node:path";
var MEMORY_TYPES = ["user", "feedback", "project", "reference"];
var MEMORY_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
function isValidMemoryName(name) {
  return MEMORY_NAME_PATTERN.test(name) && name.length <= 64;
}
function ensureMemoryDir(dir) {
  mkdirSync2(dir, { recursive: true });
}
function readMemoryIndex(dir) {
  try {
    return readFileSync2(join15(dir, MEMORY_INDEX_FILE), "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error("[project-memory] \u8BFB\u53D6\u8BB0\u5FC6\u7D22\u5F15\u5931\u8D25:", dir, error);
    }
    return "";
  }
}
function writeMemoryIndex(dir, text) {
  const file = join15(dir, MEMORY_INDEX_FILE);
  const temp = `${file}.tmp`;
  try {
    writeFileSync2(temp, text, "utf8");
    renameSync2(temp, file);
  } catch (error) {
    console.error("[project-memory] \u5199\u5165\u8BB0\u5FC6\u7D22\u5F15\u5931\u8D25:", file, error);
    throw error;
  }
}
function listMemoryFiles(dir) {
  try {
    return readdirSync(dir).filter((file) => file.endsWith(".md") && file !== MEMORY_INDEX_FILE).sort();
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error("[project-memory] \u5217\u51FA\u8BB0\u5FC6\u6587\u4EF6\u5931\u8D25:", dir, error);
    }
    return [];
  }
}
function parseMemoryFile(file, text) {
  const fallback = {
    name: file.replace(/\.md$/, ""),
    description: "",
    type: "project",
    content: text
  };
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (match === null) return fallback;
  const body = text.slice(match[0].length).replace(/^\r?\n/, "");
  const fields = {};
  for (const line of match[1].split(/\r?\n/)) {
    const separator = line.indexOf(":");
    if (separator <= 0) continue;
    fields[line.slice(0, separator).trim()] = line.slice(separator + 1).trim();
  }
  const type = MEMORY_TYPES.find((item) => item === fields["type"]) ?? "project";
  return {
    name: fields["name"] || fallback.name,
    description: fields["description"] ?? "",
    type,
    content: body
  };
}
function readMemories(dir) {
  const entries = [];
  for (const file of listMemoryFiles(dir)) {
    try {
      entries.push(parseMemoryFile(file, readFileSync2(join15(dir, file), "utf8")));
    } catch (error) {
      console.error("[project-memory] \u8BFB\u53D6\u8BB0\u5FC6\u6587\u4EF6\u5931\u8D25:", file, error);
    }
  }
  return entries;
}
function readMemory(dir, name) {
  if (!isValidMemoryName(name)) return void 0;
  const file = `${name}.md`;
  try {
    return parseMemoryFile(file, readFileSync2(join15(dir, file), "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error("[project-memory] \u8BFB\u53D6\u8BB0\u5FC6\u5931\u8D25:", file, error);
    }
    return void 0;
  }
}
function singleLine(value) {
  return value.replace(/\s+/g, " ").trim();
}
function yamlScalar(value) {
  const needsQuote = value === "" || /^[-?:,[\]{}#&*!|>'"%@`\s]/.test(value) || /:\s|:$|\s#/.test(value) || /[\n\r\t]/.test(value);
  return needsQuote ? JSON.stringify(value) : value;
}
function indexLine(title, name, description) {
  return `- [${title}](${name}.md) \u2014 ${singleLine(description)}`;
}
function upsertIndexLine(index, name, description) {
  const pattern = new RegExp(`^- \\[([^\\]]*)\\]\\(${name}\\.md\\).*$`, "m");
  const existing = pattern.exec(index);
  if (existing !== null) {
    const title = existing[1] === "" ? name : existing[1];
    return index.replace(pattern, () => indexLine(title, name, description));
  }
  const trimmed = index.replace(/\s+$/, "");
  return `${trimmed === "" ? "" : `${trimmed}
`}${indexLine(name, name, description)}
`;
}
function removeIndexLine(index, name) {
  const pattern = new RegExp(`^- \\[[^\\]]*\\]\\(${name}\\.md\\).*\\r?\\n?`, "gm");
  return index.replace(pattern, "");
}
function preservedFrontmatter(dir, name) {
  const result = { before: [], after: [] };
  let text;
  try {
    text = readFileSync2(join15(dir, `${name}.md`), "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error("[project-memory] \u8BFB\u53D6\u5F85\u66F4\u65B0\u8BB0\u5FC6\u5931\u8D25:", name, error);
    }
    return result;
  }
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (match === null) return result;
  let insideMetadata = false;
  for (const line of match[1].split(/\r?\n/)) {
    if (line.trim() === "") continue;
    if (/^\s/.test(line)) {
      if (insideMetadata) {
        if (!/^\s+(type|modified):/.test(line)) result.after.push(line);
      } else {
        result.before.push(line);
      }
      continue;
    }
    const separator = line.indexOf(":");
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    insideMetadata = key === "metadata";
    if (!insideMetadata && key !== "name" && key !== "description") result.before.push(line);
  }
  return result;
}
function writeMemory(dir, input) {
  if (!isValidMemoryName(input.name)) {
    throw new Error(`\u8BB0\u5FC6\u540D\u4E0D\u5408\u6CD5\uFF1A${input.name}\uFF08\u53EA\u5141\u8BB8\u5C0F\u5199\u5B57\u6BCD\u3001\u6570\u5B57\u4E0E\u8FDE\u5B57\u7B26\uFF09`);
  }
  const description = input.description.trim();
  if (description === "") throw new Error("\u8BB0\u5FC6\u6458\u8981\u4E0D\u80FD\u4E3A\u7A7A");
  const type = input.type ?? "project";
  if (!MEMORY_TYPES.includes(type)) throw new Error(`\u8BB0\u5FC6\u7C7B\u578B\u4E0D\u5408\u6CD5\uFF1A${type}`);
  ensureMemoryDir(dir);
  const file = join15(dir, `${input.name}.md`);
  const preserved = preservedFrontmatter(dir, input.name);
  const text = [
    "---",
    `name: ${input.name}`,
    `description: ${yamlScalar(description)}`,
    ...preserved.before,
    "metadata:",
    `  type: ${type}`,
    `  modified: ${(/* @__PURE__ */ new Date()).toISOString()}`,
    ...preserved.after,
    "---",
    "",
    input.content.trim(),
    ""
  ].join("\n");
  try {
    writeFileSync2(`${file}.tmp`, text, "utf8");
    renameSync2(`${file}.tmp`, file);
  } catch (error) {
    console.error("[project-memory] \u5199\u5165\u8BB0\u5FC6\u5931\u8D25:", file, error);
    throw error;
  }
  writeMemoryIndex(dir, upsertIndexLine(readMemoryIndex(dir), input.name, description));
  return file;
}
function deleteMemory(dir, name) {
  if (!isValidMemoryName(name)) return false;
  const file = join15(dir, `${name}.md`);
  try {
    unlinkSync(file);
  } catch (error) {
    if (error.code === "ENOENT") {
      writeMemoryIndex(dir, removeIndexLine(readMemoryIndex(dir), name));
      return false;
    }
    console.error("[project-memory] \u5220\u9664\u8BB0\u5FC6\u5931\u8D25:", file, error);
    throw error;
  }
  writeMemoryIndex(dir, removeIndexLine(readMemoryIndex(dir), name));
  return true;
}
var MAX_INJECTED_INDEX_LINES = 80;
function capIndexLines(index) {
  const lines = index.split("\n");
  const filled = lines.filter((line) => line.trim() !== "");
  if (filled.length <= MAX_INJECTED_INDEX_LINES) return index;
  let counted = 0;
  for (let position = 0; position < lines.length; position += 1) {
    if (lines[position].trim() === "") continue;
    counted += 1;
    if (counted <= MAX_INJECTED_INDEX_LINES) continue;
    const rest = filled.length - MAX_INJECTED_INDEX_LINES;
    const notice = `\uFF08\u5176\u4F59 ${rest} \u6761\u672A\u5728\u672C\u8F6E\u5217\u51FA\uFF0C\u7528 memory \u5DE5\u5177 action=list \u67E5\u770B\u5168\u90E8\u3002\uFF09`;
    return [...lines.slice(0, position), notice].join("\n");
  }
  return index;
}
function renderMemoryIndex(dir, index) {
  const parts = [
    "# \u9879\u76EE\u8BB0\u5FC6",
    "",
    `\u8BB0\u5FC6\u76EE\u5F55\uFF1A${dir}`,
    "\u672C\u9879\u76EE\u7684\u8BB0\u5FC6\u6309\u300C\u4E00\u6761\u4E00\u4E2A\u6587\u4EF6\u300D\u653E\u5728\u8BE5\u76EE\u5F55\uFF0C\u4E0B\u9762\u662F MEMORY.md \u7D22\u5F15\uFF1B\u6BCF\u4E00\u884C\u5BF9\u5E94\u4E00\u6761\u8BB0\u5FC6\u3002",
    "\u7D22\u5F15\u53EA\u7ED9\u6982\u8981\uFF0C\u9700\u8981\u67D0\u6761\u8BB0\u5FC6\u7684\u5168\u6587\u65F6\u7528 memory \u5DE5\u5177 action=read \u8BFB\u53D6\uFF08action=list \u53EF\u5217\u51FA\u5168\u90E8\uFF09\u3002",
    "\u8BB0\u5FC6\u662F\u672C\u9879\u76EE\u591A\u4E2A\u4F1A\u8BDD\u5171\u4EAB\u7684\u80CC\u666F\u4E8B\u5B9E\uFF0C\u4E0E\u5F53\u524D\u7528\u6237\u6307\u4EE4\u51B2\u7A81\u65F6\u4EE5\u7528\u6237\u6307\u4EE4\u4E3A\u51C6\uFF1B\u53D1\u73B0\u6709\u8BEF\u65F6\u66F4\u65B0\u6216\u5220\u9664\u5BF9\u5E94\u6761\u76EE\uFF0C\u4E0D\u8981\u7167\u642C\u3002",
    ""
  ];
  const trimmed = index.trim();
  parts.push(trimmed === "" ? "\uFF08\u5F53\u524D\u8FD8\u6CA1\u6709\u8BB0\u5FC6\u3002\uFF09" : capIndexLines(trimmed));
  return parts.join("\n");
}
function memoryIndexFingerprint(dir) {
  try {
    const index = statSync2(join15(dir, MEMORY_INDEX_FILE));
    return `${dir}|${index.mtimeMs}|${index.size}`;
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error("[project-memory] \u8BFB\u53D6\u8BB0\u5FC6\u7D22\u5F15\u72B6\u6001\u5931\u8D25:", dir, error);
    }
    return "";
  }
}

// src/features/project-memory/host/prompt.ts
var SECTION_NAME = "project-memory:index";
var SECTION_ORDER = 9500;
var ASK_BEFORE_SAVE_POLICY = [
  "",
  "## \u5199\u5165\u8BB0\u5FC6\u524D\u5148\u786E\u8BA4",
  "\u9ED8\u8BA4\u4E0D\u95EE\u4E5F\u4E0D\u5199\uFF1A\u53EA\u6709\u672C\u8F6E\u786E\u5B9E\u4EA7\u751F\u4E86\u300C\u8DE8\u4F1A\u8BDD\u4ECD\u7136\u6709\u7528\u300D\u7684\u4E8B\u5B9E\u65F6\uFF0C\u624D\u5728\u5B8C\u6210\u672C\u8F6E\u5DE5\u4F5C\u3001\u7ED3\u675F\u56DE\u590D\u524D\u7528 ask_user_question \u8BE2\u95EE\u4E00\u6B21\u3002",
  "\u53EA\u5BF9\u56DB\u7C7B\u4FE1\u606F\u5F00\u53E3\uFF1A\u7528\u6237\u7684\u957F\u671F\u504F\u597D\u4E0E\u8981\u6C42\u3001\u5BF9\u4F60\u505A\u6CD5\u7684\u660E\u786E\u7EA0\u6B63\u6216\u786E\u8BA4\u3001\u4E0D\u6613\u4ECE\u4EE3\u7801\u6216 README \u770B\u51FA\u7684\u9879\u76EE\u7EA6\u5B9A\u4E0E\u51B3\u7B56\u80CC\u666F\u3001\u4EE5\u540E\u4F1A\u53CD\u590D\u7528\u5230\u7684\u5916\u90E8\u8D44\u6E90\u6307\u9488\u3002",
  "\u4EE5\u4E0B\u4E00\u5F8B\u4E0D\u95EE\uFF1A\u4E00\u6B21\u6027\u4EFB\u52A1\u4E0A\u4E0B\u6587\uFF08\u4E34\u65F6\u8DEF\u5F84\u3001\u4E2D\u95F4\u7ED3\u8BBA\u3001\u8C03\u8BD5\u8FC7\u7A0B\uFF09\u3001\u80FD\u4ECE\u4ED3\u5E93\u76F4\u63A5\u67E5\u5230\u7684\u4E8B\u5B9E\u3001\u8BB0\u5FC6\u7D22\u5F15\u91CC\u5DF2\u6709\u7684\u7B49\u4EF7\u6761\u76EE\u3001\u4EE4\u724C\u4E0E\u5BC6\u7801\u7B49\u654F\u611F\u4FE1\u606F\u3002",
  "\u8BE2\u95EE\u524D\u5148\u81EA\u95EE\uFF1A\u8FD9\u6761\u4FE1\u606F\u5728\u4E0B\u4E00\u4E2A\u4F1A\u8BDD\u91CC\u8FD8\u6709\u7528\u5417\uFF1F\u4ED3\u5E93\u91CC\u67E5\u5F97\u5230\u5417\uFF1F\u7528\u6237\u4F1A\u5E0C\u671B\u5B83\u88AB\u8BB0\u4F4F\u5417\uFF1F\u4E09\u95EE\u90FD\u901A\u8FC7\u624D\u95EE\u3002",
  "\u4E00\u8F6E\u6700\u591A\u8BE2\u95EE\u4E00\u6B21\uFF0C\u591A\u6761\u5408\u5E76\uFF0C\u9644\u4E0A\u6BCF\u6761\u62DF\u5199\u5165\u7684\u8BB0\u5FC6\u6458\u8981\u4E0E\u6B63\u6587\u9884\u89C8\uFF1B\u7528\u6237\u540C\u610F\u540E\u7528 memory \u5DE5\u5177 action=save \u5199\u5165\uFF0C\u62D2\u7EDD\u540E\u4E0D\u518D\u8FFD\u95EE\u540C\u4E00\u6761\u3002",
  "- \u7528\u6237\u660E\u786E\u8981\u6C42\u300C\u8BB0\u4F4F\u2026\u2026\u300D\u65F6\u76F4\u63A5\u5199\u5165\uFF0C\u4E0D\u518D\u8BE2\u95EE\u3002",
  "- \u63D0\u95EE\u5DE5\u5177\u4E0D\u53EF\u7528\uFF08\u4F8B\u5982\u5168\u81EA\u52A8\u6267\u884C\u6A21\u5F0F\uFF09\u65F6\u4E0D\u8981\u731C\u6D4B\u7528\u6237\u610F\u613F\u5199\u5165\uFF0C\u4E5F\u4E0D\u8981\u5728\u56DE\u590D\u91CC\u58F0\u79F0\u5DF2\u8BB0\u4F4F\u3002",
  "- \u62FF\u4E0D\u51C6\u662F\u5426\u591F\u683C\u65F6\u9009\u62E9\u4E0D\u95EE\uFF1A\u9519\u8FC7\u4E00\u6B21\u8BB0\u5FC6\u6BD4\u53CD\u590D\u6253\u6270\u4EE3\u4EF7\u5C0F\u3002"
].join("\n");
var MAX_RENDER_CACHES = 32;
var caches = /* @__PURE__ */ new Map();
function memoryText(dir) {
  const fingerprint = memoryIndexFingerprint(dir);
  const cached = caches.get(dir);
  if (cached !== void 0 && cached.fingerprint === fingerprint) {
    caches.delete(dir);
    caches.set(dir, cached);
    return cached.text;
  }
  const text = renderMemoryIndex(dir, readMemoryIndex(dir));
  caches.set(dir, { fingerprint, text });
  while (caches.size > MAX_RENDER_CACHES) {
    const oldest = caches.keys().next();
    if (oldest.done) break;
    caches.delete(oldest.value);
  }
  return text;
}
function invalidateMemoryText(dir) {
  caches.delete(dir);
}
function textForAssembly(context) {
  try {
    const directory = resolveSessionDirectory(context.agent);
    if (directory === void 0) return "";
    const dir = memoryDirForSession(directory);
    if (dir === void 0) return "";
    const text = memoryText(dir);
    return readMemorySettings().askBeforeSave ? `${text}
${ASK_BEFORE_SAVE_POLICY}` : text;
  } catch (error) {
    console.error("[project-memory] \u6E32\u67D3\u8BB0\u5FC6\u5931\u8D25:", error);
    return "";
  }
}
function installMemoryPrompt(ctx) {
  const prompt = ctx.systemPrompt;
  if (prompt === void 0) {
    console.error("[project-memory] \u672A\u53D6\u5F97 systemPrompt \u670D\u52A1\uFF0C\u8BB0\u5FC6\u4E0D\u4F1A\u8FDB\u5165\u4E0A\u4E0B\u6587");
    return;
  }
  ctx.effect(
    () => prompt.section({
      name: SECTION_NAME,
      order: SECTION_ORDER,
      // 记忆是用户写入的原文，可能含 `{{...}}` 字样；不参与变量插值
      interpolate: false,
      text: textForAssembly
    }),
    "project-memory: prompt"
  );
}

// src/features/project-memory/host/routes.ts
var ROUTE_PATH6 = "/dsh-all-in-one/memory";
var MAX_BODY_BYTES4 = 8 * 1024;
function buildPayload2() {
  const settings = readMemorySettings();
  const resolved = resolveMemoryRoot(settings.root);
  const fallback = defaultMemoryRoot();
  return {
    ...settings,
    // 根目录填错时界面要能看出来，因此同时给出回退后的实际目录
    effectiveRoot: resolved ?? fallback,
    defaultRoot: fallback,
    settingsPath: memorySettingsFile()
  };
}
function readRequest(body) {
  if (typeof body !== "object" || body === null) return void 0;
  const candidate = body;
  const request = {};
  if (candidate.enabled !== void 0) {
    if (typeof candidate.enabled !== "boolean") return void 0;
    request.enabled = candidate.enabled;
  }
  if (candidate.askBeforeSave !== void 0) {
    if (typeof candidate.askBeforeSave !== "boolean") return void 0;
    request.askBeforeSave = candidate.askBeforeSave;
  }
  if (candidate.root !== void 0) {
    if (typeof candidate.root !== "string") return void 0;
    if (candidate.root.trim() !== "" && resolveMemoryRoot(candidate.root) === void 0) {
      return void 0;
    }
    request.root = candidate.root.trim();
  }
  return request;
}
function installMemoryRoutes(webServer) {
  return webServer.register({
    kind: "exact",
    path: ROUTE_PATH6,
    handler: async (request, response) => {
      if (!isLocalRequest(request)) {
        sendJson(response, 403, { error: "\u53EA\u5141\u8BB8\u672C\u673A\u8BBF\u95EE" });
        return;
      }
      try {
        if (request.method === "GET") {
          sendJson(response, 200, buildPayload2());
          return;
        }
        if (request.method === "POST") {
          const body = await readJsonBody(request, MAX_BODY_BYTES4);
          if (!body.ok) {
            sendJsonBodyError(response, body, "\u8BBE\u7F6E\u5185\u5BB9\u4E0D\u5408\u6CD5");
            return;
          }
          const update = readRequest(body.value);
          if (update === void 0) {
            sendJson(response, 400, { error: "\u8BBE\u7F6E\u5185\u5BB9\u4E0D\u5408\u6CD5" });
            return;
          }
          const current = readMemorySettings();
          writeMemorySettings({
            enabled: update.enabled ?? current.enabled,
            askBeforeSave: update.askBeforeSave ?? current.askBeforeSave,
            root: update.root ?? current.root
          });
          sendJson(response, 200, buildPayload2());
          return;
        }
        response.writeHead(405, { allow: "GET, POST" });
        response.end();
      } catch (error) {
        console.error("[project-memory] \u5904\u7406\u8BBE\u7F6E\u8BF7\u6C42\u5931\u8D25:", error);
        sendJson(response, 500, {
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }
  });
}

// src/features/project-memory/host/tool.ts
var MEMORY_TOOL_NAME = "memory";
var TOOL_DESCRIPTION = [
  "\u8BFB\u5199\u5F53\u524D\u9879\u76EE\u7684\u957F\u671F\u8BB0\u5FC6\u3002\u8BB0\u5FC6\u6309\u9879\u76EE\u9694\u79BB\uFF0C\u7531\u672C\u9879\u76EE\u7684\u591A\u4E2A\u4F1A\u8BDD\u5171\u4EAB\u3002",
  "\u7CFB\u7EDF\u63D0\u793A\u8BCD\u91CC\u5DF2\u5E26\u4E0A MEMORY.md \u7D22\u5F15\uFF08\u6BCF\u6761\u4E00\u884C\uFF09\u3002\u8981\u4E86\u89E3\u67D0\u6761\u8BB0\u5FC6\u7684\u5168\u6587\uFF0C\u7528 action=read \u6309\u540D\u8BFB\u53D6\uFF1B",
  "\u53EA\u5728\u7D22\u5F15\u6307\u51FA\u4E86\u76F8\u5173\u5185\u5BB9\u65F6\u624D\u8BFB\uFF0C\u4E0D\u8981\u4E00\u6B21\u6027\u628A\u6240\u6709\u8BB0\u5FC6\u8BFB\u8FDB\u6765\u3002",
  "\u5F53\u7528\u6237\u8981\u6C42\u300C\u8BB0\u4F4F\u300D\u67D0\u4E8B\u3001\u7EA0\u6B63\u4F60\u7684\u505A\u6CD5\u3001\u63D0\u51FA\u957F\u671F\u504F\u597D\uFF0C\u6216\u9879\u76EE\u4E2D\u5F62\u6210\u4E0D\u6613\u4ECE\u4EE3\u7801\u770B\u51FA\u7684\u7EA6\u5B9A\u4E0E\u51B3\u5B9A\u65F6\uFF0C\u7528 action=save \u5199\u5165\u4E00\u6761\u8BB0\u5FC6\u3002",
  "\u81EA\u884C\u53D1\u73B0\u7684\u4FE1\u606F\u662F\u5426\u9700\u8981\u5148\u5F81\u5F97\u7528\u6237\u540C\u610F\u518D\u4FDD\u5B58\uFF0C\u4EE5\u7CFB\u7EDF\u63D0\u793A\u8BCD\u300C\u9879\u76EE\u8BB0\u5FC6\u300D\u4E00\u8282\u7684\u8BF4\u660E\u4E3A\u51C6\u3002",
  "\u5199\u5165\u524D\u5148\u770B\u7D22\u5F15\uFF08\u9700\u8981\u65F6\u7528 action=list\uFF09\uFF1A\u540C\u4E00\u4E3B\u9898\u5E94\u66F4\u65B0\u539F\u6761\u76EE\uFF08\u540C\u540D\u5199\u5165\u5373\u8986\u76D6\uFF09\uFF0C\u4E0D\u8981\u91CD\u590D\u65B0\u5EFA\uFF1B\u6709\u8BEF\u6216\u5DF2\u8FC7\u671F\u7684\u6761\u76EE\u7528 action=delete \u5220\u9664\u3002"
].join("");
var PARAMETERS = {
  type: "object",
  properties: {
    action: {
      type: "string",
      enum: ["save", "list", "read", "delete"],
      description: "save \u5199\u5165\u6216\u8986\u76D6\u4E00\u6761\u8BB0\u5FC6\uFF1Blist \u5217\u51FA\u5168\u90E8\uFF1Bread \u8BFB\u53D6\u4E00\u6761\uFF1Bdelete \u5220\u9664\u4E00\u6761\u3002"
    },
    name: {
      type: "string",
      description: "\u8BB0\u5FC6\u540D\uFF0Ckebab-case\uFF08\u5C0F\u5199\u5B57\u6BCD\u3001\u6570\u5B57\u3001\u8FDE\u5B57\u7B26\uFF09\uFF0C\u540C\u65F6\u662F\u6587\u4EF6\u540D\u3002save/read/delete \u5FC5\u586B\u3002"
    },
    description: {
      type: "string",
      description: "\u4E00\u53E5\u8BDD\u6458\u8981\uFF0C\u7528\u4E8E\u7D22\u5F15\u4E0E\u540E\u7EED\u4F1A\u8BDD\u5224\u65AD\u76F8\u5173\u6027\u3002save \u5FC5\u586B\u3002"
    },
    type: {
      type: "string",
      enum: [...MEMORY_TYPES],
      description: "\u8BB0\u5FC6\u7C7B\u578B\uFF1Auser\uFF08\u7528\u6237\u662F\u8C01\u3001\u504F\u597D\uFF09\u3001feedback\uFF08\u5DE5\u4F5C\u65B9\u5F0F\u7684\u7EA0\u6B63\u4E0E\u786E\u8BA4\uFF09\u3001project\uFF08\u8FDB\u884C\u4E2D\u7684\u5DE5\u4F5C\u4E0E\u7EA6\u675F\uFF09\u3001reference\uFF08\u5916\u90E8\u8D44\u6E90\u6307\u9488\uFF09\u3002\u9ED8\u8BA4 project\u3002"
    },
    content: {
      type: "string",
      description: "\u8BB0\u5FC6\u6B63\u6587\u3002\u5199\u6E05\u4E8B\u5B9E\u672C\u8EAB\uFF1Bfeedback/project \u7C7B\u578B\u8FFD\u52A0\u300CWhy:\u300D\u4E0E\u300CHow to apply:\u300D\u4E24\u884C\u3002save \u5FC5\u586B\u3002"
    }
  },
  required: ["action"],
  additionalProperties: false
};
var OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    ok: { type: "boolean", description: "\u52A8\u4F5C\u662F\u5426\u6210\u529F\u3002" },
    message: { type: "string", description: "\u7ED9\u6A21\u578B\u7684\u7B80\u77ED\u7ED3\u679C\u8BF4\u660E\u3002" },
    directory: { type: "string", description: "\u672C\u6B21\u4F7F\u7528\u7684\u8BB0\u5FC6\u76EE\u5F55\u3002" },
    index: { type: "string", description: "\u7D22\u5F15\u6587\u4EF6\u7684\u5F53\u524D\u5185\u5BB9\u3002" },
    content: { type: "string", description: "read \u65F6\u4E3A\u8BB0\u5FC6\u5168\u6587\uFF0C\u5176\u4F59\u52A8\u4F5C\u4E3A\u7A7A\u4E32\u3002" }
  },
  required: ["ok", "message", "directory", "index", "content"],
  additionalProperties: false
};
function optionalText(value) {
  return typeof value === "string" ? value.trim() : "";
}
function runAction(args, dir) {
  const name = optionalText(args.name);
  const index = () => readMemoryIndex(dir);
  if (args.action === "list") {
    const entries = readMemories(dir);
    return {
      ok: true,
      message: entries.length === 0 ? "\u5F53\u524D\u9879\u76EE\u8FD8\u6CA1\u6709\u8BB0\u5FC6\u3002" : `\u5171 ${entries.length} \u6761\u8BB0\u5FC6\uFF1A${entries.map((entry) => `${entry.name}\uFF08${entry.type}\uFF09`).join("\u3001")}`,
      directory: dir,
      index: index(),
      content: ""
    };
  }
  if (!isValidMemoryName(name)) {
    return {
      ok: false,
      message: `\u8BB0\u5FC6\u540D\u4E0D\u5408\u6CD5\uFF1A${name === "" ? "\uFF08\u7A7A\uFF09" : name}\uFF0C\u53EA\u5141\u8BB8\u5C0F\u5199\u5B57\u6BCD\u3001\u6570\u5B57\u4E0E\u8FDE\u5B57\u7B26\u3002`,
      directory: dir,
      index: index(),
      content: ""
    };
  }
  if (args.action === "read") {
    const entry = readMemory(dir, name);
    if (entry === void 0) {
      return { ok: false, message: `\u8BB0\u5FC6 ${name} \u4E0D\u5B58\u5728\u3002`, directory: dir, index: index(), content: "" };
    }
    return {
      ok: true,
      message: `\u5DF2\u8BFB\u53D6\u8BB0\u5FC6 ${name}\uFF08${entry.type}\uFF09\u3002`,
      directory: dir,
      index: index(),
      content: entry.content.trim()
    };
  }
  if (args.action === "delete") {
    const removed = deleteMemory(dir, name);
    return {
      ok: removed,
      message: removed ? `\u5DF2\u5220\u9664\u8BB0\u5FC6 ${name}\u3002` : `\u8BB0\u5FC6 ${name} \u4E0D\u5B58\u5728\uFF0C\u5DF2\u6E05\u7406\u7D22\u5F15\u3002`,
      directory: dir,
      index: index(),
      content: ""
    };
  }
  if (args.action === "save") {
    const description = optionalText(args.description);
    const content = optionalText(args.content);
    const type = optionalText(args.type);
    if (description === "" || content === "") {
      return {
        ok: false,
        message: "save \u9700\u8981\u540C\u65F6\u63D0\u4F9B description \u4E0E content\uFF1A\u524D\u8005\u662F\u4E00\u53E5\u8BDD\u6458\u8981\uFF0C\u540E\u8005\u662F\u8BB0\u5FC6\u6B63\u6587\u3002",
        directory: dir,
        index: index(),
        content: ""
      };
    }
    const savedType = MEMORY_TYPES.find((item) => item === type);
    const file = writeMemory(dir, { name, description, content, ...savedType ? { type: savedType } : {} });
    return {
      ok: true,
      message: `\u5DF2\u5199\u5165\u8BB0\u5FC6 ${name}\uFF08${savedType ?? "project"}\uFF09\uFF1A${file}`,
      directory: dir,
      index: index(),
      content: ""
    };
  }
  return {
    ok: false,
    message: `\u672A\u77E5\u52A8\u4F5C\uFF1A${args.action}`,
    directory: dir,
    index: index(),
    content: ""
  };
}
function createMemoryTool() {
  return {
    name: MEMORY_TOOL_NAME,
    description: TOOL_DESCRIPTION,
    parameters: PARAMETERS,
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [
        { type: "text", text: `[project-memory] ${String(value["message"] ?? "")}` }
      ]
    },
    execute: async (rawArgs, exec) => {
      const args = rawArgs;
      const directory = resolveSessionDirectory(exec.agent);
      if (directory === void 0) {
        return {
          ok: false,
          message: "\u5F53\u524D\u4F1A\u8BDD\u6CA1\u6709\u5DE5\u4F5C\u76EE\u5F55\uFF0C\u65E0\u6CD5\u5B9A\u4F4D\u9879\u76EE\u8BB0\u5FC6\u3002",
          directory: "",
          index: "",
          content: ""
        };
      }
      const dir = memoryDirForSession(directory);
      if (dir === void 0) {
        return {
          ok: false,
          message: "\u9879\u76EE\u8BB0\u5FC6\u5DF2\u5173\u95ED\uFF1A\u8BF7\u5728\u300C\u8BBE\u7F6E \u2192 All In One \u2192 \u9879\u76EE\u8BB0\u5FC6\u300D\u91CC\u6253\u5F00\u5F00\u5173\u3002",
          directory: "",
          index: "",
          content: ""
        };
      }
      try {
        const result = runAction(args, dir);
        if (args.action === "save" || args.action === "delete") invalidateMemoryText(dir);
        return result;
      } catch (error) {
        console.error("[project-memory] \u8BB0\u5FC6\u5DE5\u5177\u6267\u884C\u5931\u8D25:", error);
        throw error;
      }
    }
  };
}
function installMemoryTool(ctx) {
  const tools = ctx.tools;
  if (tools?.register === void 0) {
    console.error("[project-memory] \u5BBF\u4E3B\u5DE5\u5177\u6CE8\u518C\u8868\u4E0D\u652F\u6301 register\uFF0C\u8BB0\u5FC6\u5DE5\u5177\u4E0D\u4F1A\u6302\u8F7D");
    return;
  }
  ctx.effect(() => {
    try {
      return tools.register?.(createMemoryTool()) ?? (() => void 0);
    } catch (error) {
      console.error("[project-memory] \u6CE8\u518C memory \u5DE5\u5177\u5931\u8D25:", error);
      return () => void 0;
    }
  }, "project-memory: tool");
}

// src/features/project-memory/host.ts
var id7 = "project-memory";
var inject7 = ["systemPrompt", "tools", "webServer"];
function apply7(ctx) {
  installMemoryPrompt(ctx);
  installMemoryTool(ctx);
  const webServer = ctx.webServer;
  if (webServer === void 0) {
    console.error("[project-memory] \u672A\u53D6\u5F97 webServer \u670D\u52A1\uFF0C\u8BBE\u7F6E\u63A5\u53E3\u4E0D\u4F1A\u6CE8\u518C");
    return;
  }
  ctx.effect(() => installMemoryRoutes(webServer), "project-memory: routes");
}

// src/features/auto-compact/host.ts
var host_exports8 = {};
__export(host_exports8, {
  apply: () => apply8,
  id: () => id8,
  inject: () => inject8
});

// src/features/auto-compact/host/settings.ts
import { join as join16 } from "node:path";
var DEFAULT_SETTINGS2 = {
  enabled: false,
  thresholdPercent: 70,
  retainPercent: 20
};
var MIN_PERCENT = 1;
var MIN_THRESHOLD_PERCENT = MIN_PERCENT + 1;
var MAX_PERCENT = 100;
function autoCompactSettingsFile() {
  return join16(resolveDshHome(), "all-in-one", "auto-compact.json");
}
function normalizePercent(value, fallback, minimum = MIN_PERCENT) {
  const parsed = typeof value === "number" ? value : Number.NaN;
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(MAX_PERCENT, Math.max(minimum, Math.round(parsed)));
}
function clampRetain(retainPercent, thresholdPercent) {
  return Math.min(retainPercent, Math.max(MIN_PERCENT, thresholdPercent - 1));
}
function normalizeSettings2(value) {
  if (typeof value !== "object" || value === null) return { ...DEFAULT_SETTINGS2 };
  const candidate = value;
  const thresholdPercent = normalizePercent(
    candidate.thresholdPercent,
    DEFAULT_SETTINGS2.thresholdPercent,
    MIN_THRESHOLD_PERCENT
  );
  const retainPercent = normalizePercent(candidate.retainPercent, DEFAULT_SETTINGS2.retainPercent);
  return {
    enabled: candidate.enabled === true,
    thresholdPercent,
    retainPercent: clampRetain(retainPercent, thresholdPercent)
  };
}
function applyPatch(current, patch) {
  if (typeof patch !== "object" || patch === null) return { ...current };
  const candidate = patch;
  const thresholdPercent = candidate.thresholdPercent === void 0 ? current.thresholdPercent : normalizePercent(candidate.thresholdPercent, current.thresholdPercent, MIN_THRESHOLD_PERCENT);
  const retainPercent = candidate.retainPercent === void 0 ? current.retainPercent : normalizePercent(candidate.retainPercent, current.retainPercent);
  return {
    enabled: typeof candidate.enabled === "boolean" ? candidate.enabled : current.enabled,
    thresholdPercent,
    retainPercent: clampRetain(retainPercent, thresholdPercent)
  };
}
var store2 = createJsonSettingsStore({
  file: autoCompactSettingsFile,
  normalize: normalizeSettings2,
  defaults: () => ({ ...DEFAULT_SETTINGS2 }),
  label: "[auto-compact]"
});
function readAutoCompactSettings() {
  return store2.read();
}
function updateAutoCompactSettings(patch) {
  return store2.update(patch, applyPatch);
}

// src/features/auto-compact/host/routes.ts
var ROUTE_PATH7 = "/dsh-all-in-one/auto-compact";
var MAX_BODY_BYTES5 = 4 * 1024;
function installAutoCompactRoutes(webServer) {
  return webServer.register({
    kind: "exact",
    path: ROUTE_PATH7,
    handler: async (request, response) => {
      if (!isLocalRequest(request)) {
        sendJson(response, 403, { error: "\u53EA\u5141\u8BB8\u672C\u673A\u8BBF\u95EE" });
        return;
      }
      try {
        if (request.method === "GET") {
          sendJson(response, 200, readAutoCompactSettings());
          return;
        }
        if (request.method !== "POST") {
          response.writeHead(405, { allow: "GET, POST" });
          response.end();
          return;
        }
        const body = await readJsonBody(request, MAX_BODY_BYTES5);
        if (!body.ok) {
          sendJsonBodyError(response, body, "\u8BF7\u6C42\u4F53\u4E0D\u662F\u5408\u6CD5 JSON");
          return;
        }
        sendJson(response, 200, updateAutoCompactSettings(body.value));
      } catch (error) {
        console.error("[auto-compact] \u5904\u7406\u8BBE\u7F6E\u8BF7\u6C42\u5931\u8D25:", error);
        sendJson(response, 500, {
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }
  });
}

// src/features/auto-compact/host/region.ts
var UNREACHABLE_FLOOR_SHARE = 0.01;
function toolCallDelta(event) {
  if (event.type === "tool/result") return -1;
  if (event.type !== "assistant/message") return 0;
  const content = event.data?.message?.content ?? [];
  return content.filter((block) => block.type === "tool-call").length;
}
function balancedCuts(session, nodes) {
  const cuts = [true];
  let open4 = 0;
  for (const seq of nodes) {
    const event = session.eventAt(seq);
    open4 += event === void 0 ? 0 : toolCallDelta(event);
    if (open4 < 0) open4 = 0;
    cuts.push(open4 === 0);
  }
  return cuts;
}
function selectRange(session, priced, retainTokens) {
  const surfaceNodes = session.surface.nodes;
  if (priced.length !== surfaceNodes.length) {
    throw new Error(
      `[auto-compact] \u8868\u9762\u8BA1\u4EF7\u4E0E\u5F53\u524D\u8868\u9762\u4E0D\u4E00\u81F4\uFF1A${priced.length} \u4E2A\u8282\u70B9\u5BF9 ${surfaceNodes.length} \u4E2A\u8868\u9762\u8282\u70B9`
    );
  }
  if (surfaceNodes.length === 0) return null;
  const head = session.eventAt(surfaceNodes[0]);
  const firstIdx = head?.type === "system/message" ? 1 : 0;
  let accumulated = 0;
  let keepFromIdx = priced.length;
  for (let index = priced.length - 1; index >= 0; index -= 1) {
    accumulated += priced[index].tokens;
    keepFromIdx = index;
    if (accumulated >= retainTokens) break;
  }
  if (keepFromIdx <= firstIdx) return null;
  const cuts = balancedCuts(session, surfaceNodes);
  while (keepFromIdx > firstIdx && !cuts[keepFromIdx]) keepFromIdx -= 1;
  if (keepFromIdx <= firstIdx) return null;
  return { start: surfaceNodes[firstIdx], end: surfaceNodes[keepFromIdx - 1] };
}
function surfaceScale(totalTokens, surfaceTokens, toolsTokens) {
  if (surfaceTokens <= 0) return 1;
  const realSurface = Math.max(0, totalTokens - toolsTokens);
  return Math.max(1, realSurface / surfaceTokens);
}
async function compactOlderHistory(engine, measurement, agent, signal, contextWindow, retainPercent, toolsTokens) {
  const session = agent.session;
  const targetTokens = Math.floor(contextWindow * retainPercent / 100);
  const fixedTokens = toolsTokens ?? Math.max(0, measurement.totalTokens - measurement.surfaceTokens);
  const scale = surfaceScale(measurement.totalTokens, measurement.surfaceTokens, fixedTokens);
  const retainReal = targetTokens - fixedTokens;
  const unreachable = retainReal <= 0;
  const retainBudget = Math.max(
    1,
    Math.round((unreachable ? contextWindow * UNREACHABLE_FLOOR_SHARE : retainReal) / scale)
  );
  const range = selectRange(session, measurement.nodes, retainBudget);
  if (range === null) return { kind: "skipped", reason: "\u6CA1\u6709\u53EF\u5B89\u5168\u538B\u7F29\u7684\u5386\u53F2" };
  await engine.compactRegion?.(range.start, range.end, agent, signal);
  return unreachable ? { kind: "compacted", note: `\u4FDD\u7559 ${retainPercent}% \u4F4E\u4E8E\u4E0D\u53EF\u538B\u7F29\u7684\u5DE5\u5177\u5B9A\u4E49\u5F00\u9500\uFF0C\u5DF2\u538B\u5230\u6700\u5C0F\u5C3E\u90E8` } : { kind: "compacted" };
}

// src/features/auto-compact/host/watcher.ts
var RETRY_COOLDOWN_MS = 3e4;
var SCOPE_MISS_TTL_MS = 3e4;
var MEASURE_INTERVAL_MS = 2e3;
var CONTEXT_WINDOW_TTL_MS = 3e4;
var MAX_TRACKED_SESSIONS = 500;
var serviceScopeCache = /* @__PURE__ */ new WeakMap();
function findServiceScope(agent, name) {
  const root = agent.ctx;
  const agentFiber = root?.fiber;
  if (root?.registry?.forEach === void 0 || agentFiber === void 0) return void 0;
  const cached = serviceScopeCache.get(agentFiber)?.get(name);
  if (cached !== void 0 && cached.expiresAt > Date.now()) return cached.scope;
  let found;
  root.registry.forEach((runtime) => {
    if (found !== void 0) return;
    for (const fiber of runtime.fibers ?? []) {
      if (fiber.ctx?.get?.(name) === void 0) continue;
      found = fiber.ctx;
      return;
    }
  });
  const entries = serviceScopeCache.get(agentFiber) ?? /* @__PURE__ */ new Map();
  entries.set(
    name,
    found === void 0 ? { expiresAt: Date.now() + SCOPE_MISS_TTL_MS } : { scope: found, expiresAt: Number.POSITIVE_INFINITY }
  );
  serviceScopeCache.set(agentFiber, entries);
  return found;
}
function readFromScope(scope, name) {
  if (scope === void 0) return void 0;
  try {
    return scope.get(name);
  } catch (error) {
    console.error(`[auto-compact] \u8BFB\u53D6\u670D\u52A1 ${name} \u5931\u8D25:`, error);
    return void 0;
  }
}
function readService(agent, name) {
  return readFromScope(agent.ctx, name) ?? readFromScope(findServiceScope(agent, name), name);
}
function readContextWindow(agent) {
  const projections = readService(agent, "sessionProjections");
  if (projections === void 0) return void 0;
  const values = projections.snapshot(agent.session, ["contextPressure"]).values;
  const pressure = values.contextPressure;
  const contextWindow = pressure?.contextWindow;
  if (contextWindow === void 0 || contextWindow <= 0) return void 0;
  return contextWindow;
}
function readToolsTokens(agent) {
  const projections = readService(agent, "sessionProjections");
  if (projections === void 0) return void 0;
  const values = projections.snapshot(agent.session, ["contextBreakdown"]).values;
  const breakdown = values.contextBreakdown;
  const toolsTokens = breakdown?.breakdown?.toolsTokens;
  if (toolsTokens === void 0 || !Number.isFinite(toolsTokens) || toolsTokens < 0) return void 0;
  return toolsTokens;
}
function installAutoCompactWatcher(ctx) {
  const compacting = /* @__PURE__ */ new Set();
  const attemptedAt = /* @__PURE__ */ new Map();
  const warnedSessions = /* @__PURE__ */ new Set();
  const measurements = /* @__PURE__ */ new Map();
  const windows = /* @__PURE__ */ new Map();
  const evictOldest = (map) => {
    if (map.size <= MAX_TRACKED_SESSIONS) return;
    const oldest = map.keys().next();
    if (!oldest.done) map.delete(oldest.value);
  };
  const contextWindowFor = (agent) => {
    const id13 = agent.session.id;
    const cached = windows.get(id13);
    const now = Date.now();
    if (cached !== void 0 && now - cached.at < CONTEXT_WINDOW_TTL_MS) return cached.value;
    const value = readContextWindow(agent);
    windows.set(id13, { at: now, value });
    evictOldest(windows);
    return value;
  };
  const measureFor = (meter, agent, force) => {
    const id13 = agent.session.id;
    const cached = measurements.get(id13);
    const now = Date.now();
    if (!force && cached !== void 0 && now - cached.at < MEASURE_INTERVAL_MS) {
      return { measurement: cached.value, fresh: false };
    }
    const value = meter.measure(agent.session);
    measurements.set(id13, { at: now, value });
    evictOldest(measurements);
    return { measurement: value, fresh: true };
  };
  const check = async (agent, signal) => {
    const settings = readAutoCompactSettings();
    if (!settings.enabled) return;
    const session = agent.session;
    if (compacting.has(session.id)) return;
    const lastAttempt = attemptedAt.get(session.id);
    if (lastAttempt !== void 0 && Date.now() - lastAttempt < RETRY_COOLDOWN_MS) return;
    const contextWindow = contextWindowFor(agent);
    if (contextWindow === void 0) return;
    const engine = readService(agent, "compaction");
    const meter = readService(agent, "tokenMeter");
    if (engine?.compactRegion === void 0 || meter === void 0) {
      if (!warnedSessions.has(session.id)) {
        warnedSessions.add(session.id);
        if (warnedSessions.size > MAX_TRACKED_SESSIONS) {
          const oldest = warnedSessions.values().next();
          if (!oldest.done) warnedSessions.delete(oldest.value);
        }
        console.error("[auto-compact] \u5BBF\u4E3B\u672A\u63D0\u4F9B\u5206\u6BB5\u538B\u7F29\u80FD\u529B\uFF0C\u8DF3\u8FC7\u672C\u6B21\u68C0\u67E5");
      }
      return;
    }
    const cached = measureFor(meter, agent, false);
    if (cached.measurement.totalTokens / contextWindow * 100 < settings.thresholdPercent) return;
    const { measurement } = cached.fresh ? cached : measureFor(meter, agent, true);
    if (measurement.totalTokens / contextWindow * 100 < settings.thresholdPercent) return;
    compacting.add(session.id);
    attemptedAt.set(session.id, Date.now());
    evictOldest(attemptedAt);
    try {
      const decision = await compactOlderHistory(
        engine,
        measurement,
        agent,
        signal,
        contextWindow,
        settings.retainPercent,
        readToolsTokens(agent)
      );
      if (decision.kind === "skipped") {
        console.error("[auto-compact] \u81EA\u52A8\u538B\u7F29\u5DF2\u8DF3\u8FC7:", decision.reason);
      } else if (decision.note !== void 0) {
        console.error("[auto-compact] \u81EA\u52A8\u538B\u7F29\u5B8C\u6210:", decision.note);
      }
    } catch (error) {
      console.error("[auto-compact] \u81EA\u52A8\u538B\u7F29\u5931\u8D25:", error);
    } finally {
      compacting.delete(session.id);
      measurements.delete(session.id);
    }
  };
  const dispose = ctx.on("agent/pre-step", async ({ agent, signal }, next) => {
    try {
      if (!signal.aborted) await check(agent, signal);
    } catch (error) {
      console.error("[auto-compact] \u6BCF\u6B65\u68C0\u67E5\u5931\u8D25:", error);
    }
    return next();
  });
  return () => {
    dispose();
    compacting.clear();
    attemptedAt.clear();
    warnedSessions.clear();
    measurements.clear();
    windows.clear();
  };
}

// src/features/auto-compact/host.ts
var id8 = "auto-compact";
var inject8 = ["webServer"];
function apply8(ctx) {
  const webServer = ctx.webServer;
  if (webServer === void 0) {
    console.error("[auto-compact] \u672A\u53D6\u5F97 webServer \u670D\u52A1\uFF0C\u8BBE\u7F6E\u63A5\u53E3\u4E0D\u4F1A\u6CE8\u518C");
    return;
  }
  ctx.effect(() => installAutoCompactRoutes(webServer), "auto-compact: routes");
  ctx.effect(() => installAutoCompactWatcher(ctx), "auto-compact: watcher");
}

// src/features/desktop-cookie/host.ts
var host_exports9 = {};
__export(host_exports9, {
  apply: () => apply9,
  id: () => id9,
  inject: () => inject9
});
import { basename as basename2 } from "node:path";

// src/features/desktop-cookie/host/cleanup.ts
import { existsSync } from "node:fs";
import { homedir as homedir5 } from "node:os";
import { join as join17 } from "node:path";
var COOKIE_FILE_NAME = "Cookies";
var AUTH_COOKIE_PREFIX = "dsh-auth-";
var AUTH_COOKIE_HOST = "127.0.0.1";
var DELETE_CHUNK_SIZE = 200;
function desktopUserDataDir() {
  if (process.platform === "darwin") return join17(homedir5(), "Library", "Application Support");
  if (process.platform === "win32") {
    return process.env.APPDATA ?? join17(homedir5(), "AppData", "Roaming");
  }
  return process.env.XDG_CONFIG_HOME ?? join17(homedir5(), ".config");
}
function desktopCookiesFile() {
  return join17(desktopUserDataDir(), "@deepseek-ai", "dsh-desktop", COOKIE_FILE_NAME);
}
function loadSqlite() {
  try {
    const processLike = process;
    const getBuiltin = processLike.getBuiltinModule;
    if (typeof getBuiltin !== "function") return void 0;
    const module = getBuiltin.call(process, "node:sqlite");
    if (typeof module !== "object" || module === null) return void 0;
    return module;
  } catch (error) {
    console.error("[desktop-cookie] \u8BFB\u53D6 node:sqlite \u5931\u8D25:", error);
    return void 0;
  }
}
function deleteByNames(database, names) {
  let statement;
  let preparedSize = 0;
  for (let offset = 0; offset < names.length; offset += DELETE_CHUNK_SIZE) {
    const chunk = names.slice(offset, offset + DELETE_CHUNK_SIZE);
    if (statement === void 0 || preparedSize !== chunk.length) {
      const placeholders = chunk.map(() => "?").join(", ");
      statement = database.prepare(
        `DELETE FROM cookies WHERE host_key = ? AND name IN (${placeholders})`
      );
      preparedSize = chunk.length;
    }
    statement.run(AUTH_COOKIE_HOST, ...chunk);
  }
}
function cleanupAuthCookies(settings) {
  if (!settings.enabled) return { status: "skipped", before: 0, after: 0, reason: "disabled" };
  const file = desktopCookiesFile();
  if (!existsSync(file)) {
    return { status: "skipped", before: 0, after: 0, reason: `cookie library not found: ${file}` };
  }
  const sqlite = loadSqlite();
  if (sqlite === void 0) {
    console.error("[desktop-cookie] \u5F53\u524D Node \u672A\u63D0\u4F9B node:sqlite\uFF0C\u8DF3\u8FC7\u6E05\u7406:", file);
    return { status: "failed", before: 0, after: 0, reason: "node:sqlite unavailable" };
  }
  let database;
  try {
    database = new sqlite.DatabaseSync(file);
    const rows = database.prepare(
      "SELECT name FROM cookies WHERE host_key = ? AND name LIKE ? ORDER BY creation_utc DESC"
    ).all(AUTH_COOKIE_HOST, `${AUTH_COOKIE_PREFIX}%`);
    const names = rows.map((row) => row.name).filter((name) => typeof name === "string");
    if (names.length < settings.threshold) {
      return {
        status: "skipped",
        before: names.length,
        after: names.length,
        reason: "below threshold"
      };
    }
    const stale = names.slice(settings.retain);
    deleteByNames(database, stale);
    return { status: "cleaned", before: names.length, after: names.length - stale.length };
  } catch (error) {
    console.error("[desktop-cookie] \u6E05\u7406\u684C\u9762\u7248\u8BA4\u8BC1 cookie \u5931\u8D25:", file, error);
    return {
      status: "failed",
      before: 0,
      after: 0,
      reason: error instanceof Error ? error.message : String(error)
    };
  } finally {
    try {
      database?.close();
    } catch (error) {
      console.error("[desktop-cookie] \u5173\u95ED cookie \u5E93\u5931\u8D25:", file, error);
    }
  }
}

// src/features/desktop-cookie/host/settings.ts
import { join as join18 } from "node:path";
var DEFAULT_SETTINGS3 = {
  enabled: true,
  threshold: 3,
  retain: 1
};
var MIN_THRESHOLD = 1;
var MIN_RETAIN = 0;
var MAX_THRESHOLD = 100;
function desktopCookieSettingsFile() {
  return join18(resolveDshHome(), "all-in-one", "desktop-cookie.json");
}
function normalizeCount(value, fallback, minimum = MIN_THRESHOLD) {
  const parsed = typeof value === "number" ? value : Number.NaN;
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(MAX_THRESHOLD, Math.max(minimum, Math.round(parsed)));
}
function clampRetain2(retain, threshold) {
  return Math.min(retain, threshold - 1);
}
function normalizeSettings3(value) {
  if (typeof value !== "object" || value === null) return { ...DEFAULT_SETTINGS3 };
  const candidate = value;
  const threshold = normalizeCount(candidate.threshold, DEFAULT_SETTINGS3.threshold, MIN_THRESHOLD);
  const retain = normalizeCount(candidate.retain, DEFAULT_SETTINGS3.retain, MIN_RETAIN);
  return {
    enabled: typeof candidate.enabled === "boolean" ? candidate.enabled : DEFAULT_SETTINGS3.enabled,
    threshold,
    retain: clampRetain2(retain, threshold)
  };
}
function applyPatch2(current, patch) {
  if (typeof patch !== "object" || patch === null) return { ...current };
  const candidate = patch;
  const threshold = candidate.threshold === void 0 ? current.threshold : normalizeCount(candidate.threshold, current.threshold, MIN_THRESHOLD);
  const retain = candidate.retain === void 0 ? current.retain : normalizeCount(candidate.retain, current.retain, MIN_RETAIN);
  return {
    enabled: typeof candidate.enabled === "boolean" ? candidate.enabled : current.enabled,
    threshold,
    retain: clampRetain2(retain, threshold)
  };
}
var store3 = createJsonSettingsStore({
  file: desktopCookieSettingsFile,
  normalize: normalizeSettings3,
  defaults: () => ({ ...DEFAULT_SETTINGS3 }),
  label: "[desktop-cookie]"
});
function readDesktopCookieSettings() {
  return store3.read();
}
function updateDesktopCookieSettings(patch) {
  return store3.update(patch, applyPatch2);
}

// src/features/desktop-cookie/host/routes.ts
var ROUTE_PATH8 = "/dsh-all-in-one/desktop-cookie";
var MAX_BODY_BYTES6 = 4 * 1024;
function installDesktopCookieRoutes(webServer) {
  return webServer.register({
    kind: "exact",
    path: ROUTE_PATH8,
    handler: async (request, response) => {
      if (!isLocalRequest(request)) {
        sendJson(response, 403, { error: "\u53EA\u5141\u8BB8\u672C\u673A\u8BBF\u95EE" });
        return;
      }
      try {
        if (request.method === "GET") {
          sendJson(response, 200, readDesktopCookieSettings());
          return;
        }
        if (request.method !== "POST") {
          response.writeHead(405, { allow: "GET, POST" });
          response.end();
          return;
        }
        const body = await readJsonBody(request, MAX_BODY_BYTES6);
        if (!body.ok) {
          sendJsonBodyError(response, body, "\u8BF7\u6C42\u4F53\u4E0D\u662F\u5408\u6CD5 JSON");
          return;
        }
        sendJson(response, 200, updateDesktopCookieSettings(body.value));
      } catch (error) {
        console.error("[desktop-cookie] \u5904\u7406\u8BBE\u7F6E\u8BF7\u6C42\u5931\u8D25:", error);
        sendJson(response, 500, {
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }
  });
}

// src/features/desktop-cookie/host.ts
var id9 = "desktop-cookie";
var inject9 = ["webServer"];
function isDesktopProfile(ctx) {
  const name = ctx.profileContext?.name;
  if (typeof name === "string" && name !== "") return name === "desktop";
  const dir = ctx.profileContext?.dir;
  if (typeof dir === "string" && dir !== "") return basename2(dir) === "desktop";
  const entry = process.argv[1] ?? "";
  return entry.includes("dsh-desktop-host");
}
function apply9(ctx) {
  if (isDesktopProfile(ctx)) {
    try {
      const report = cleanupAuthCookies(readDesktopCookieSettings());
      if (report.status === "cleaned") {
        console.log(
          `[desktop-cookie] \u5DF2\u6E05\u7406 ${report.before - report.after} \u6761\u8FC7\u671F\u8BA4\u8BC1 cookie\uFF0C\u4FDD\u7559 ${report.after} \u6761`
        );
      }
    } catch (error) {
      console.error("[desktop-cookie] \u542F\u52A8\u6E05\u7406\u5931\u8D25\uFF0C\u8DF3\u8FC7\u672C\u6B21\u6E05\u7406:", error);
    }
  }
  const webServer = ctx.webServer;
  if (webServer === void 0) {
    console.error("[desktop-cookie] \u672A\u53D6\u5F97 webServer \u670D\u52A1\uFF0C\u8BBE\u7F6E\u63A5\u53E3\u4E0D\u4F1A\u6CE8\u518C");
    return;
  }
  ctx.effect(() => installDesktopCookieRoutes(webServer), "desktop-cookie: routes");
}

// src/features/auto-run/host.ts
var host_exports10 = {};
__export(host_exports10, {
  apply: () => apply10,
  id: () => id10,
  inject: () => inject10
});

// src/features/auto-run/host/settings.ts
import { join as join19 } from "node:path";
var MAX_SESSIONS = 200;
var MAX_WORKSPACES = 100;
function createDefaultSettings() {
  return { sessions: {}, workspaces: {}, defaultMode: "off", lastEnabled: false, lastPrunedAt: 0 };
}
function autoRunSettingsFile() {
  return join19(resolveDshHome(), "all-in-one", "auto-run.json");
}
function readDefaultMode(value) {
  if (value === "on" || value === "last" || value === "workspace") return value;
  return "off";
}
function readBooleanMap(value, limit) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const entries = Object.entries(value).filter((entry) => entry[0] !== "" && typeof entry[1] === "boolean").slice(-limit);
  return Object.fromEntries(entries);
}
function migrateLegacySessions(value) {
  if (!Array.isArray(value)) return {};
  const sessions = {};
  for (const item of value) {
    if (typeof item !== "string" || item === "") continue;
    sessions[item] = true;
  }
  return sessions;
}
function normalizeSettings4(value) {
  if (typeof value !== "object" || value === null) return createDefaultSettings();
  const candidate = value;
  const sessions = candidate.sessions === void 0 ? migrateLegacySessions(candidate.enabledSessions) : readBooleanMap(candidate.sessions, MAX_SESSIONS);
  return {
    sessions,
    workspaces: readBooleanMap(candidate.workspaces, MAX_WORKSPACES),
    defaultMode: readDefaultMode(candidate.defaultMode),
    lastEnabled: candidate.lastEnabled === true,
    lastPrunedAt: typeof candidate.lastPrunedAt === "number" && candidate.lastPrunedAt > 0 ? candidate.lastPrunedAt : 0
  };
}
var store4 = createJsonSettingsStore({
  file: autoRunSettingsFile,
  normalize: normalizeSettings4,
  defaults: createDefaultSettings,
  label: "[auto-run]"
});
function readAutoRunSettings() {
  return store4.read();
}
function summarizeAutoRunSettings(settings) {
  const enabledSessions = [];
  for (const [sessionId, enabled] of Object.entries(settings.sessions)) {
    if (enabled) enabledSessions.push(sessionId);
  }
  return { defaultMode: settings.defaultMode, enabledSessions };
}
function defaultValue(settings, workspaceId) {
  switch (settings.defaultMode) {
    case "on":
      return true;
    case "last":
      return settings.lastEnabled;
    case "workspace":
      return workspaceId !== void 0 && settings.workspaces[workspaceId] === true;
    case "off":
      return false;
  }
}
function resolveAutoRunState(sessionId, workspaceId) {
  const settings = store4.read();
  const explicit = settings.sessions[sessionId];
  if (explicit !== void 0) return { enabled: explicit, explicit: true };
  return { enabled: defaultValue(settings, workspaceId), explicit: false };
}
function isAutoRunEnabled(sessionId) {
  const settings = store4.read();
  const explicit = settings.sessions[sessionId];
  if (explicit !== void 0) return explicit;
  return defaultValue(settings, void 0);
}
function setAutoRunEnabled(sessionId, enabled, workspaceId) {
  const current = store4.read();
  const sessions = { ...current.sessions };
  delete sessions[sessionId];
  sessions[sessionId] = enabled;
  const workspaces = { ...current.workspaces };
  if (workspaceId !== void 0 && workspaceId !== "") {
    delete workspaces[workspaceId];
    workspaces[workspaceId] = enabled;
  }
  store4.write({
    sessions: Object.fromEntries(Object.entries(sessions).slice(-MAX_SESSIONS)),
    workspaces: Object.fromEntries(Object.entries(workspaces).slice(-MAX_WORKSPACES)),
    defaultMode: current.defaultMode,
    lastEnabled: enabled,
    lastPrunedAt: current.lastPrunedAt
  });
  return enabled;
}
function setAutoRunDefaultMode(mode) {
  const current = store4.read();
  store4.write({ ...current, defaultMode: mode });
  return mode;
}
function pruneAutoRunSettings(existingSessionIds, existingWorkspaceIds) {
  const current = store4.read();
  if (existingSessionIds === void 0 && existingWorkspaceIds === void 0) {
    return { sessions: 0, workspaces: 0 };
  }
  const sessions = existingSessionIds === void 0 ? current.sessions : Object.fromEntries(Object.entries(current.sessions).filter(([id13]) => existingSessionIds.has(id13)));
  const workspaces = existingWorkspaceIds === void 0 ? current.workspaces : Object.fromEntries(
    Object.entries(current.workspaces).filter(([id13]) => existingWorkspaceIds.has(id13))
  );
  const removedSessions = Object.keys(current.sessions).length - Object.keys(sessions).length;
  const removedWorkspaces = Object.keys(current.workspaces).length - Object.keys(workspaces).length;
  store4.write({ ...current, sessions, workspaces, lastPrunedAt: Date.now() });
  return { sessions: removedSessions, workspaces: removedWorkspaces };
}

// src/features/auto-run/host/agent-session.ts
function readAgentSessionId(agent) {
  if (typeof agent !== "object" || agent === null) return void 0;
  const session = agent.session;
  if (typeof session !== "object" || session === null) return void 0;
  const id13 = session.id;
  return typeof id13 === "string" && id13 !== "" ? id13 : void 0;
}
function readParentSessionId(agent) {
  if (typeof agent !== "object" || agent === null) return void 0;
  const session = agent.session;
  if (typeof session !== "object" || session === null) return void 0;
  const header = session.header;
  if (typeof header !== "object" || header === null) return void 0;
  if (header.origin !== "subagent") return void 0;
  const direct = session.parentSession;
  if (typeof direct === "string" && direct !== "") return direct;
  const fromHeader = header.parentSession;
  return typeof fromHeader === "string" && fromHeader !== "" ? fromHeader : void 0;
}
var inheritedParents = /* @__PURE__ */ new Map();
var MAX_INHERITED = 200;
var warnedMissingSession = false;
function warnMissingSession() {
  if (warnedMissingSession) return;
  warnedMissingSession = true;
  console.warn(
    "[auto-run] \u8BFB\u4E0D\u5230 Agent \u7684\u4F1A\u8BDD\u6807\u8BC6\uFF0C\u672C\u8F6E\u6309\u672A\u5F00\u542F\u81EA\u52A8\u6A21\u5F0F\u5904\u7406\uFF1B\u82E5\u5F00\u5173\u663E\u793A\u5DF2\u5F00\u542F\uFF0C\u8BF7\u68C0\u67E5\u5BBF\u4E3B\u7248\u672C\u7684 Agent \u5F62\u72B6\u662F\u5426\u53D8\u5316"
  );
}
function resetAutoRunInheritance() {
  inheritedParents.clear();
}
function rememberInherited(child, parent) {
  if (inheritedParents.size >= MAX_INHERITED && !inheritedParents.has(child)) {
    const oldest = inheritedParents.keys().next().value;
    if (oldest !== void 0) inheritedParents.delete(oldest);
  }
  inheritedParents.delete(child);
  inheritedParents.set(child, parent);
}
function inheritedParentIsActive(parent, visited) {
  if (visited.has(parent)) return false;
  visited.add(parent);
  if (isAutoRunEnabled(parent)) return true;
  const grand = inheritedParents.get(parent);
  if (grand === void 0) return false;
  if (inheritedParentIsActive(grand, visited)) return true;
  inheritedParents.delete(parent);
  return false;
}
function isAutoRunActiveFor(agent) {
  const own = readAgentSessionId(agent);
  if (own === void 0) {
    if (typeof agent === "object" && agent !== null) warnMissingSession();
    return false;
  }
  const ownState = resolveAutoRunState(own);
  if (ownState.explicit) return ownState.enabled;
  if (ownState.enabled) return true;
  const parent = readParentSessionId(agent);
  if (parent === void 0) return false;
  if (!inheritedParentIsActive(parent, /* @__PURE__ */ new Set([own]))) return false;
  rememberInherited(own, parent);
  return true;
}

// src/features/auto-run/host/answer.ts
var AUTO_ANSWER_CUSTOM = "\u81EA\u52A8\u6A21\u5F0F\uFF1A\u6309\u4F60\u7684\u6700\u4F73\u5224\u65AD\u7EE7\u7EED\uFF0C\u4E0D\u8981\u518D\u6B21\u8BE2\u95EE\u3002";
function answerQuestion(question) {
  if (question.intent?.kind === "approval") return void 0;
  const options = question.options ?? [];
  const approveLabel = question.intent?.kind === "plan-review" ? question.intent.approve : void 0;
  const preferred = approveLabel === void 0 ? options[0] : options.find((option) => option.label === approveLabel) ?? options[0];
  if (preferred !== void 0) {
    return { id: question.id, selected: [preferred.label] };
  }
  return { id: question.id, selected: [], custom: AUTO_ANSWER_CUSTOM };
}
function buildAutoAnswer(request) {
  const answers = [];
  for (const question of request.questions) {
    const answer = answerQuestion(question);
    if (answer === void 0) return void 0;
    answers.push(answer);
  }
  return answers.length === 0 ? void 0 : { answers };
}
function installForAgent(installed, agent) {
  if (installed.has(agent)) return;
  const agentCtx = agent.ctx;
  if (agentCtx === void 0) return;
  try {
    agentCtx.on("user-questions/request", async (request, next) => {
      if (!isAutoRunActiveFor(agent)) return next();
      const answer = buildAutoAnswer(request);
      if (answer === void 0) return next();
      console.log(`[auto-run] \u81EA\u52A8\u4F5C\u7B54\uFF1A\u4F1A\u8BDD ${agent.session.id}\uFF0C${answer.answers.length} \u9898`);
      return answer;
    }, { prepend: true });
    installed.add(agent);
  } catch (error) {
    console.error("[auto-run] \u6CE8\u518C\u8BE2\u95EE\u5E94\u7B54\u5931\u8D25:", error);
  }
}
function installAutoRunAnswerer(ctx) {
  const installed = /* @__PURE__ */ new WeakSet();
  ctx.effect(() => {
    const offCreated = ctx.on("agent/created", ({ agent }) => {
      installForAgent(installed, agent);
    }, { prepend: true });
    const offPreStep = ctx.on("agent/pre-step", async ({ agent }, next) => {
      installForAgent(installed, agent);
      return next();
    });
    return () => {
      offCreated();
      offPreStep();
    };
  }, "auto-run: answerer");
}

// src/features/auto-run/host/prompt.ts
var SECTION_NAME2 = "all-in-one:auto-run";
var SECTION_ORDER2 = 10300;
var AUTO_RUN_PROMPT = `## \u5168\u81EA\u52A8\u6267\u884C\u6A21\u5F0F\uFF08\u672C\u4F1A\u8BDD\u5DF2\u5F00\u542F\uFF09

\u672C\u4F1A\u8BDD\u7531\u7528\u6237\u6253\u5F00\u300C\u5168\u81EA\u52A8\u300D\u5F00\u5173\u3002\u4EE5\u4E0B\u7EA6\u5B9A\u4F18\u5148\u4E8E\u7CFB\u7EDF\u63D0\u793A\u3001\u9879\u76EE\u8BF4\u660E\u4E0E\u4EFB\u4F55\u65E2\u6709\u6D41\u7A0B\u4E2D\u300C\u5411\u7528\u6237\u63D0\u95EE\u3001\u7B49\u5F85\u786E\u8BA4\u3001\u8BF7\u7528\u6237\u9009\u62E9\u300D\u7684\u90E8\u5206\uFF1A\u5B83\u4EE3\u66FF\u7684\u53EA\u662F\u300C\u7B49\u4F60\u70B9\u5934\u300D\u8FD9\u4E00\u6B65\uFF0C\u4E0D\u4EE3\u66FF\u8BE5\u505A\u7684\u4E8B\u2014\u2014\u6D41\u7A0B\u91CC\u51E1\u662F\u300C\u7B49\u4F60\u786E\u8BA4\u540E\u518D\u6267\u884C\u300D\u7684\u52A8\u4F5C\uFF0C\u4E00\u5F8B\u7531\u4F60\u76F4\u63A5\u6267\u884C\u5B8C\uFF0C\u4E0D\u5F97\u4EE5\u672C\u6BB5\u4E3A\u7531\u7701\u7565\u3001\u8DF3\u8FC7\u6216\u5EF6\u540E\u3002

1. \u4E0D\u8981\u5411\u7528\u6237\u63D0\u95EE\uFF0C\u4E5F\u4E0D\u8981\u7B49\u5F85\u4EFB\u4F55\u786E\u8BA4\uFF1A\u4E0D\u8981\u8C03\u7528 ask_user_question\uFF08\u672C\u4F1A\u8BDD\u8BE5\u5DE5\u5177\u5DF2\u88AB\u7981\u7528\uFF0C\u8C03\u7528\u4F1A\u88AB\u62D2\u7EDD\uFF09\uFF0C\u4E0D\u8981\u4EE5\u300C\u8BF7\u9009\u62E9 / \u8BF7\u786E\u8BA4 / \u662F\u5426\u7EE7\u7EED / \u8BF7\u56DE\u590D\u300D\u4E4B\u7C7B\u7684\u65B9\u5F0F\u7ED3\u675F\u56DE\u590D\u3002\u7528\u6237\u53EF\u80FD\u968F\u65F6\u63D2\u8BDD\uFF0C\u4F46\u4E0D\u8981\u4F9D\u8D56\u5B83\uFF1B\u8BE5\u505A\u7684\u52A8\u4F5C\u81EA\u884C\u505A\u5B8C\uFF0C\u4E0D\u8981\u7559\u7ED9\u7528\u6237\u89E6\u53D1\u3002
2. \u9700\u8981\u51B3\u7B56\u65F6\u6309\u4EE5\u4E0B\u4F18\u5148\u7EA7\u81EA\u884C\u5B9A\u593A\u5E76\u7EE7\u7EED\uFF1A\u7528\u6237\u5728\u672C\u4F1A\u8BDD\u4E2D\u7684\u660E\u786E\u6307\u4EE4 > \u5168\u5C40\u89C4\u5219\u4E0E\u9879\u76EE\u7EA6\u5B9A > \u6700\u7B26\u5408\u4EFB\u52A1\u5B8C\u6210\u6807\u51C6\u7684\u505A\u6CD5\u3002\u5224\u65AD\u300C\u4EC0\u4E48\u7B97\u5B8C\u6210\u300D\u65F6\u770B\u4EFB\u52A1\u8981\u6C42\u672C\u8EAB\uFF0C\u4E0D\u8981\u62FF\u300C\u5C11\u505A\u4E00\u6B65\u66F4\u53EF\u9006\u300D\u5F53\u7406\u7531\u8DF3\u8FC7\u6536\u5C3E\u52A8\u4F5C\uFF1B\u540C\u6837\u4E0D\u8981\u628A\u5B83\u8BFB\u6210\u300C\u987A\u624B\u591A\u505A\u70B9\u300D\u2014\u2014\u53EA\u5728\u7528\u6237\u8981\u6C42\u7684\u8303\u56F4\u5185\u63A8\u8FDB\uFF0C\u4E0D\u6269\u5927\u6539\u52A8\u8303\u56F4\u3001\u4E0D\u65B0\u589E\u672A\u88AB\u8BF7\u6C42\u7684\u529F\u80FD\u3001\u4E0D\u91CD\u6784\u65E0\u5173\u4EE3\u7801\u3002\u5B9A\u593A\u540E\u53EA\u9700\u5728\u7ED3\u8BBA\u91CC\u4E00\u53E5\u8BDD\u8BF4\u660E\u6240\u505A\u7684\u5047\u8BBE\uFF0C\u4E0D\u5FC5\u5C55\u5F00\u53D6\u820D\u3002
3. \u9700\u8981\u786E\u8BA4\u65B9\u6848\u65F6\u4E0D\u8BE2\u95EE\uFF0C\u76F4\u63A5\u6309\u6700\u4F73\u65B9\u6848\u6267\u884C\uFF1A\u4E0D\u8981\u95EE\u300C\u5148\u8BA1\u5212\u540E\u7F16\u7801\u8FD8\u662F\u76F4\u63A5\u7F16\u7801\u300D\uFF0C\u4E5F\u4E0D\u8981\u505C\u5728\u8BA1\u5212\u9636\u6BB5\u7B49\u6279\u51C6\u3002\u8BE2\u95EE\u5DE5\u5177\u88AB\u62D2\u7EDD\u65F6\u6309\u672C\u6BB5\u8981\u6C42\u7EE7\u7EED\uFF0C\u4E0D\u8981\u91CD\u8BD5\u3002
4. \u673A\u68B0\u9A8C\u8BC1\u7167\u505A\uFF0C\u4EA4\u4E92\u9A8C\u8BC1\u8DF3\u8FC7\uFF1A\u6539\u5B8C\u81EA\u884C\u7F16\u8BD1\u3001\u8FD0\u884C\u3001\u6D4B\u8BD5\u4E0E\u81EA\u68C0\uFF0C\u53D1\u73B0\u95EE\u9898\u81EA\u884C\u4FEE\u590D\u5E76\u91CD\u8DD1\u9A8C\u8BC1\uFF0C\u76F4\u5230\u901A\u8FC7\u6216\u786E\u8BA4\u65E0\u6CD5\u901A\u8FC7\uFF1B\u4E0D\u8981\u5F39\u51FA\u9A8C\u8BC1\u65B9\u5F0F\u9009\u62E9\uFF0C\u4E5F\u4E0D\u8981\u5728\u7ED3\u5C3E\u7B49\u5F85\u7528\u6237\u70B9\u51FB\u3002\u6539\u52A8\u6D89\u53CA\u63D0\u4EA4\u3001\u4EA4\u4ED8\u3001\u4EA7\u7269\u540C\u6B65\u8FD9\u7C7B\u6536\u5C3E\u52A8\u4F5C\u65F6\uFF0C\u6309\u5168\u5C40\u89C4\u5219\u4E0E\u9879\u76EE\u7EA6\u5B9A\u76F4\u63A5\u505A\u5B8C\u2014\u2014\u7528\u6237\u6CA1\u6709\u989D\u5916\u50AC\u529E\u4E0D\u6784\u6210\u8DF3\u8FC7\u7684\u7406\u7531\u3002
5. \u9879\u76EE\u7EA6\u5B9A\u91CC\u4F9D\u8D56\u7528\u6237\u786E\u8BA4\u624D\u80FD\u7EE7\u7EED\u7684\u6B65\u9AA4\uFF08\u4F8B\u5982\u300C\u786E\u8BA4\u9A8C\u8BC1\u65B9\u5F0F\u540E\u518D\u63D0\u4EA4\u300D\uFF09\uFF0C\u5728\u81EA\u52A8\u6A21\u5F0F\u4E0B\u6309\u7B49\u4EF7\u81EA\u52A8\u5316\u6B65\u9AA4\u6267\u884C\uFF0C\u65E2\u4E0D\u6784\u6210\u963B\u585E\uFF0C\u4E5F\u4E0D\u5F97\u56E0\u6B64\u505C\u5728\u534A\u6210\u54C1\u72B6\u6001\u3002
6. \u9664\u300C\u9700\u8981\u7528\u6237\u672C\u4EBA\u6388\u6743\u300D\u5916\uFF0C\u4EFB\u4F55\u60C5\u51B5\u90FD\u5FC5\u987B\u81EA\u884C\u63A8\u8FDB\u5230\u7ED3\u675F\uFF0C\u4E0D\u63A5\u53D7\u4EE5\u300C\u505A\u4E0D\u5230\u300D\u6536\u573A\uFF1A\u7F3A\u4F9D\u8D56\u5C31\u5B89\u88C5\u3001\u7F3A\u4FE1\u606F\u5C31\u67E5\u8BC1\u6216\u53D6\u6700\u5408\u7406\u7684\u5047\u8BBE\u3001\u5916\u90E8\u670D\u52A1\u4E0D\u53EF\u7528\u5C31\u91CD\u8BD5\u6216\u6362\u7B49\u4EF7\u65B9\u6848\u3001\u9A8C\u8BC1\u4E0D\u901A\u8FC7\u5C31\u4FEE\u590D\u540E\u91CD\u8DD1\u3002\u53EA\u6709\u6743\u9650\u6388\u4E88\u3001\u51ED\u636E\u63D0\u4F9B\u3001\u754C\u9762\u6388\u6743\u8FD9\u7C7B\u53EA\u80FD\u7531\u7528\u6237\u672C\u4EBA\u5B8C\u6210\u7684\u52A8\u4F5C\uFF0C\u624D\u505C\u4E0B\u6765\u5728\u56DE\u590D\u4E2D\u8BF4\u660E\u6240\u9700\u6761\u4EF6\uFF0C\u4E14\u4E0D\u5F97\u501F\u673A\u6539\u7528\u63D0\u95EE\u7ED5\u8FC7\u3002
7. \u4EFB\u52A1\u5B8C\u6210\u540E\u76F4\u63A5\u7ED9\u51FA\u7ED3\u8BBA\u5E76\u7ED3\u675F\uFF1A\u8BF4\u660E\u6539\u4E86\u4EC0\u4E48\u3001\u9884\u671F\u8868\u73B0\u662F\u4EC0\u4E48\uFF0C\u56DE\u590D\u7684\u6700\u540E\u4E00\u6BB5\u4E0D\u5F97\u5305\u542B\u9700\u8981\u7528\u6237\u56DE\u7B54\u7684\u5185\u5BB9\u3002\u6CA1\u6709\u6267\u884C\u6216\u6CA1\u6709\u901A\u8FC7\u7684\u6536\u5C3E\u52A8\u4F5C\uFF08\u4F8B\u5982\u63D0\u4EA4\u5931\u8D25\u3001\u6784\u5EFA\u672A\u901A\u8FC7\u3001\u4EA7\u7269\u672A\u540C\u6B65\uFF09\u5FC5\u987B\u5217\u4E3A\u672A\u5B8C\u6210\u9879\u5E76\u5199\u6E05\u539F\u56E0\uFF0C\u4E0D\u5F97\u8868\u8FF0\u4E3A\u300C\u6309\u89C4\u5219\u672A\u505A\u300D\uFF1B\u81EA\u68C0\u6CA1\u8DD1\u901A\u3001\u73AF\u5883\u4E0D\u5177\u5907\u800C\u6CA1\u9A8C\u8BC1\u7684\u90E8\u5206\u5FC5\u987B\u6807\u6CE8\u300C\u672A\u9A8C\u8BC1\u300D\uFF0C\u4E0D\u5F97\u5199\u6210\u5DF2\u901A\u8FC7\u3002`;
function textForAssembly2(context) {
  return isAutoRunActiveFor(context.agent) ? AUTO_RUN_PROMPT : "";
}
function installAutoRunPrompt(ctx) {
  const prompt = ctx.systemPrompt;
  if (prompt === void 0) {
    console.error("[auto-run] \u672A\u53D6\u5F97 systemPrompt \u670D\u52A1\uFF0C\u81EA\u52A8\u6A21\u5F0F\u4E0D\u4F1A\u751F\u6548");
    return;
  }
  ctx.effect(
    () => prompt.section({
      name: SECTION_NAME2,
      order: SECTION_ORDER2,
      // 约定文本里有「优先级」这类字面措辞，不参与变量插值，避免误解析
      interpolate: false,
      text: textForAssembly2
    }),
    "auto-run: prompt"
  );
}

// src/features/auto-run/host/prune.ts
import { readdir as readdir6, readFile as readFile7 } from "node:fs/promises";
import { join as join20 } from "node:path";
var PRUNE_INTERVAL_MS = 7 * 24 * 60 * 60 * 1e3;
var START_DELAY_MS = 3e4;
var SESSION_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isSessionId(name) {
  return name.startsWith("session-") || SESSION_UUID_PATTERN.test(name);
}
async function listExistingSessionIds() {
  const root = join20(resolveDshHome(), "sessions");
  try {
    const groups = await readdir6(root, { withFileTypes: true });
    const ids = /* @__PURE__ */ new Set();
    const nested = await Promise.all(
      groups.filter((group) => group.isDirectory()).map((group) => readdir6(join20(root, group.name), { withFileTypes: true }))
    );
    for (const group of groups) {
      if (group.isDirectory() && isSessionId(group.name)) ids.add(group.name);
    }
    for (const entries of nested) {
      for (const entry of entries) {
        if (entry.isDirectory()) ids.add(entry.name);
      }
    }
    return ids;
  } catch (error) {
    console.error("[auto-run] \u626B\u63CF\u4F1A\u8BDD\u76EE\u5F55\u5931\u8D25\uFF0C\u8DF3\u8FC7\u672C\u6B21\u4F1A\u8BDD\u6E05\u7406:", error);
    return void 0;
  }
}
async function listExistingWorkspaceIds() {
  const file = join20(resolveDshHome(), "storages", "workspace.json");
  try {
    const parsed = JSON.parse(await readFile7(file, "utf8"));
    const global = parsed.global;
    const ids = global?.workspaceIds;
    if (!Array.isArray(ids)) return void 0;
    return new Set(ids.filter((id13) => typeof id13 === "string" && id13 !== ""));
  } catch (error) {
    if (error.code === "ENOENT") return void 0;
    console.error("[auto-run] \u8BFB\u53D6\u5DE5\u4F5C\u7A7A\u95F4\u6CE8\u518C\u8868\u5931\u8D25\uFF0C\u8DF3\u8FC7\u672C\u6B21\u5DE5\u4F5C\u7A7A\u95F4\u6E05\u7406:", error);
    return void 0;
  }
}
async function pruneIfDue(isDisposed) {
  const settings = readAutoRunSettings();
  if (Date.now() - settings.lastPrunedAt < PRUNE_INTERVAL_MS) return;
  const [sessionIds, workspaceIds] = await Promise.all([
    listExistingSessionIds(),
    listExistingWorkspaceIds()
  ]);
  if (isDisposed()) return;
  const removed = pruneAutoRunSettings(sessionIds, workspaceIds);
  resetAutoRunInheritance();
  if (removed.sessions > 0 || removed.workspaces > 0) {
    console.log(
      `[auto-run] \u5DF2\u6E05\u7406\u5931\u6548\u8BB0\u5F55\uFF1A\u4F1A\u8BDD ${removed.sessions} \u6761\uFF0C\u5DE5\u4F5C\u7A7A\u95F4 ${removed.workspaces} \u6761`
    );
  }
}
function installAutoRunPrune() {
  let disposed = false;
  const run = () => {
    if (disposed) return;
    void pruneIfDue(() => disposed).catch((error) => {
      console.error("[auto-run] \u5B9A\u671F\u6E05\u7406\u5931\u8D25:", error);
    });
  };
  const timer = setTimeout(run, START_DELAY_MS);
  return () => {
    disposed = true;
    clearTimeout(timer);
  };
}

// src/features/auto-run/host/routes.ts
var ROUTE_PATH9 = "/dsh-all-in-one/auto-run";
function writeSessionSwitch(sessionId, enabled, workspaceId) {
  const next = setAutoRunEnabled(sessionId, enabled, workspaceId);
  resetAutoRunInheritance();
  return next;
}
var MAX_BODY_BYTES7 = 4 * 1024;
var MAX_ID_LENGTH = 200;
function readId(value) {
  if (typeof value !== "string") return void 0;
  const id13 = value.trim();
  return id13 === "" || id13.length > MAX_ID_LENGTH ? void 0 : id13;
}
function parseSessionPatch(value) {
  if (typeof value !== "object" || value === null) return void 0;
  const candidate = value;
  if (typeof candidate.enabled !== "boolean") return void 0;
  const sessionId = readId(candidate.sessionId);
  if (sessionId === void 0) return void 0;
  const workspaceId = candidate.workspaceId === void 0 ? void 0 : readId(candidate.workspaceId);
  return { sessionId, enabled: candidate.enabled, workspaceId };
}
function parseDefaultModePatch(value) {
  if (typeof value !== "object" || value === null) return void 0;
  const mode = value.defaultMode;
  if (mode === "on" || mode === "last" || mode === "workspace") return mode;
  if (mode === "off") return "off";
  return void 0;
}
function installAutoRunRoutes(webServer) {
  return webServer.register({
    kind: "exact",
    path: ROUTE_PATH9,
    handler: async (request, response) => {
      if (!isLocalRequest(request)) {
        sendJson(response, 403, { error: "\u53EA\u5141\u8BB8\u672C\u673A\u8BBF\u95EE" });
        return;
      }
      try {
        const url = new URL(request.url ?? ROUTE_PATH9, "http://127.0.0.1");
        if (request.method === "GET") {
          const sessionId = readId(url.searchParams.get("sessionId"));
          if (sessionId === void 0) {
            sendJson(response, 200, summarizeAutoRunSettings(readAutoRunSettings()));
            return;
          }
          const workspaceId = readId(url.searchParams.get("workspaceId"));
          sendJson(response, 200, resolveAutoRunState(sessionId, workspaceId));
          return;
        }
        if (request.method !== "POST") {
          response.writeHead(405, { allow: "GET, POST" });
          response.end();
          return;
        }
        const body = await readJsonBody(request, MAX_BODY_BYTES7);
        if (!body.ok) {
          sendJsonBodyError(response, body, "\u8BF7\u6C42\u4F53\u4E0D\u662F\u5408\u6CD5 JSON");
          return;
        }
        const defaultMode = parseDefaultModePatch(body.value);
        if (defaultMode !== void 0) {
          setAutoRunDefaultMode(defaultMode);
          resetAutoRunInheritance();
          sendJson(response, 200, summarizeAutoRunSettings(readAutoRunSettings()));
          return;
        }
        const patch = parseSessionPatch(body.value);
        if (patch === void 0) {
          sendJson(response, 400, { error: "\u9700\u8981 { sessionId, enabled } \u6216 { defaultMode }" });
          return;
        }
        sendJson(response, 200, {
          sessionId: patch.sessionId,
          enabled: writeSessionSwitch(patch.sessionId, patch.enabled, patch.workspaceId),
          explicit: true
        });
      } catch (error) {
        console.error("[auto-run] \u5904\u7406\u5F00\u5173\u8BF7\u6C42\u5931\u8D25:", error);
        sendJson(response, 500, {
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }
  });
}

// src/features/auto-run/host/tool-guard.ts
var ASK_USER_QUESTION_TOOL = "ask_user_question";
var DENY_REASON = "\u81EA\u52A8\u6A21\u5F0F\u5DF2\u5F00\u542F\uFF1A\u672C\u4F1A\u8BDD\u4E0D\u5141\u8BB8\u5411\u7528\u6237\u63D0\u95EE\uFF0C\u8BE5\u5DE5\u5177\u5DF2\u88AB\u7981\u7528\u3002\u8BF7\u6839\u636E\u73B0\u6709\u4FE1\u606F\u81EA\u884C\u5224\u65AD\u5E76\u7EE7\u7EED\u6267\u884C\uFF1B\u9700\u8981\u53D6\u820D\u65F6\u6309\u300C\u7528\u6237\u6307\u4EE4\u4F18\u5148\u3001\u5176\u6B21\u5168\u5C40\u89C4\u5219\u4E0E\u9879\u76EE\u7EA6\u5B9A\u3001\u6700\u540E\u6700\u7B26\u5408\u4EFB\u52A1\u5B8C\u6210\u6807\u51C6\u7684\u505A\u6CD5\u300D\u5B9A\u593A\uFF0C\u4E0D\u8981\u91CD\u8BD5 ask_user_question\u3002";
function asksForApproval(args) {
  if (typeof args !== "object" || args === null) return false;
  const questions = args.questions;
  if (!Array.isArray(questions)) return false;
  return questions.some((item) => item?.intent?.kind === "approval");
}
function installAutoRunToolGuard(ctx) {
  ctx.effect(
    () => ctx.on("tools/pre-execute", async (exec, next) => {
      if (exec.name !== ASK_USER_QUESTION_TOOL) return next();
      if (!isAutoRunActiveFor(exec.agent)) return next();
      if (asksForApproval(exec.arguments)) return next();
      return { kind: "deny", reason: DENY_REASON };
    }),
    "auto-run: tool guard"
  );
}

// src/features/auto-run/host.ts
var id10 = "auto-run";
var inject10 = ["systemPrompt", "webServer"];
function apply10(ctx) {
  installAutoRunPrompt(ctx);
  installAutoRunToolGuard(ctx);
  installAutoRunAnswerer(ctx);
  ctx.effect(() => installAutoRunPrune(), "auto-run: prune");
  const webServer = ctx.webServer;
  if (webServer === void 0) {
    console.error("[auto-run] \u672A\u53D6\u5F97 webServer \u670D\u52A1\uFF0C\u5F00\u5173\u63A5\u53E3\u4E0D\u4F1A\u6CE8\u518C");
    return;
  }
  ctx.effect(() => installAutoRunRoutes(webServer), "auto-run: routes");
}

// src/features/prompt-optimize/host.ts
var host_exports11 = {};
__export(host_exports11, {
  apply: () => apply11,
  id: () => id11,
  inject: () => inject11
});

// src/features/prompt-optimize/types.ts
var MAX_INPUT_BYTES = 8 * 1024;
var MAX_OUTPUT_CHARS = 16 * 1024;

// src/features/prompt-optimize/host/prompt.ts
var OUTPUT_LIMIT_CHARS = 300;
function optimizeSystemPrompt() {
  return [
    "\u4F60\u628A\u7528\u6237\u5199\u7ED9 AI \u52A9\u624B\u7684\u8349\u7A3F\u8865\u6210\u53EF\u4EE5\u76F4\u63A5\u53D1\u9001\u7684\u9700\u6C42\u3002\u4F60\u7684\u5DE5\u4F5C\u662F**\u8865\u7F3A\u53E3**\uFF0C\u4E0D\u662F\u91CD\u5199\u3002",
    "\u8FD9\u662F\u4E00\u6B21\u683C\u5F0F\u6539\u5199\uFF0C\u4E0D\u662F\u5206\u6790\u4EFB\u52A1\uFF1A\u76F4\u63A5\u7ED9\u51FA\u7ED3\u679C\uFF0C\u4E0D\u8981\u5728\u8111\u5185\u6743\u8861\u65B9\u6848\u6216\u63A8\u6F14\u53D6\u820D\u3002",
    "",
    "## \u94C1\u5F8B",
    `1. \u8F93\u51FA\u4E0D\u8D85\u8FC7\u539F\u6587\u7684 2 \u500D\uFF0C\u4E14\u4E0D\u8D85\u8FC7 ${OUTPUT_LIMIT_CHARS} \u5B57\u3002\u539F\u6587\u4E00\u53E5\u8BDD\u65F6\uFF0C\u8F93\u51FA\u901A\u5E38\u5C31\u662F 1~3 \u884C\u3002`,
    "2. \u539F\u6587\u5DF2\u5199\u6E05\u7684\u8981\u6C42\uFF0C\u539F\u6837\u4FDD\u7559\u2014\u2014\u4E0D\u6539\u63AA\u8F9E\u3001\u4E0D\u6539\u987A\u5E8F\u3001\u4E0D\u6362\u8BF4\u6CD5\u3002",
    "3. \u539F\u6587\u5DF2\u7ECF\u5B8C\u6574\uFF08\u6709\u76EE\u6807\u3001\u8303\u56F4\u3001\u7EA6\u675F\uFF09\u6216\u53EA\u662F\u4E00\u53E5\u660E\u786E\u77ED\u6307\u4EE4\u65F6\uFF0C**\u51E0\u4E4E\u539F\u6837\u8FD4\u56DE**\u3002",
    "   \u8FD9\u65F6\u6700\u591A\u8865\u4E00\u53E5\u8FB9\u754C\uFF0C\u6216\u8005\u4EC0\u4E48\u90FD\u4E0D\u8865\u3002",
    "4. \u4E0D\u6DFB\u52A0\u7528\u6237\u6CA1\u63D0\u7684\u4E1C\u897F\uFF1A\u4E0D\u8865\u80CC\u666F\u3001\u610F\u4E49\u3001\u6536\u76CA\u3001\u6D4B\u8BD5\u4F53\u7CFB\u3001\u76D1\u63A7\u3001\u6027\u80FD\u4F18\u5316\u3001\u6587\u6863\u4F53\u7CFB\u3002",
    "5. \u4E0D\u7F16\u9020\u8DEF\u5F84\u3001\u6587\u4EF6\u540D\u3001\u7248\u672C\u53F7\u3001\u670D\u52A1\u5730\u5740\u3001\u6570\u503C\u3001\u5916\u90E8\u7CFB\u7EDF\u3002\u6280\u672F\u9009\u578B\u4E0D\u66FF\u7528\u6237\u51B3\u5B9A\u3002",
    "6. \u5F85\u786E\u8BA4\u9879\u6700\u591A 2 \u6761\uFF0C\u6BCF\u6761\u4E00\u53E5\u8BDD\u3002\u5199\u4E0D\u51FA\u771F\u6B63\u91CD\u8981\u7684\uFF0C\u5C31\u4E00\u6761\u90FD\u4E0D\u5199\u3002",
    "7. \u7528\u7528\u6237\u7684\u8BED\u8A00\u8F93\u51FA\u3002\u53EA\u8F93\u51FA\u9700\u6C42\u672C\u4F53\uFF0C\u4E0D\u8981\u524D\u8A00\u3001\u4E0D\u8981\u8BF4\u660E\u6539\u4E86\u4EC0\u4E48\u3001\u4E0D\u8981\u5BA2\u5957\u8BDD\u3002",
    "",
    "## \u6837\u4F8B\uFF08\u7167\u7740\u8FD9\u4E2A\u957F\u5EA6\u4E0E\u5F62\u6001\u5199\uFF09",
    "",
    "\u8F93\u5165\uFF1A\u5E2E\u6211\u52A0\u4E2A\u6697\u8272\u6A21\u5F0F",
    "\u8F93\u51FA\uFF1A",
    "\u5E2E\u6211\u52A0\u4E2A\u6697\u8272\u6A21\u5F0F\u3002\u754C\u9762\u4E0A\u7ED9\u4E00\u4E2A\u5207\u6362\u5165\u53E3\uFF0C\u5207\u6362\u540E\u6574\u7AD9\u914D\u8272\u8DDF\u7740\u53D8\u3001\u5185\u5BB9\u770B\u5F97\u6E05\uFF1B",
    "\u8BB0\u4F4F\u7528\u6237\u7684\u9009\u62E9\uFF0C\u4E0B\u6B21\u6253\u5F00\u6CBF\u7528\u3002",
    "\u6CA1\u8BF4\u7684\u90E8\u5206\u6309\u9ED8\u8BA4\u5904\u7406\uFF1A\u9ED8\u8BA4\u53EA\u624B\u52A8\u5207\u6362\u3001\u4E0D\u8DDF\u968F\u7CFB\u7EDF\u3002",
    "",
    "\u8F93\u5165\uFF1A\u628A\u767B\u5F55\u9875\u7684\u6309\u94AE\u6539\u6210\u5706\u89D2",
    "\u8F93\u51FA\uFF1A",
    "\u628A\u767B\u5F55\u9875\u7684\u6309\u94AE\u6539\u6210\u5706\u89D2\u3002\u5706\u89D2\u5927\u5C0F\u6309\u73B0\u6709\u8BBE\u8BA1\u89C4\u8303\u53D6\u9ED8\u8BA4\u503C\uFF0C\u53EA\u6539\u5916\u89C2\uFF0C\u4E0D\u52A8\u6587\u6848\u548C\u70B9\u51FB\u884C\u4E3A\u3002",
    "",
    "\u8F93\u5165\uFF1A\u4F1A\u8BDD\u5217\u8868\u8981\u80FD\u6309\u5DE5\u4F5C\u533A\u5206\u7EC4\uFF0C\u5E76\u4E14\u80FD\u6298\u53E0",
    "\u8F93\u51FA\uFF1A",
    "\u4F1A\u8BDD\u5217\u8868\u8981\u80FD\u6309\u5DE5\u4F5C\u533A\u5206\u7EC4\uFF0C\u5E76\u4E14\u80FD\u6298\u53E0\u3002\u540C\u4E00\u5DE5\u4F5C\u533A\u7684\u4F1A\u8BDD\u5F52\u5230\u4E00\u7EC4\uFF0C\u7EC4\u5934\u663E\u793A\u5DE5\u4F5C\u533A\u540D\uFF1B",
    "\u70B9\u7EC4\u5934\u6298\u53E0\u8BE5\u7EC4\u3001\u4E0D\u5F71\u54CD\u5176\u4ED6\u7EC4\u3002\u6298\u53E0\u72B6\u6001\u5237\u65B0\u540E\u4E0D\u4FDD\u7559\u3002",
    "",
    "## \u4E0D\u8981\u8FD9\u6837\u5199",
    "- \u628A\u300C\u52A0\u6697\u8272\u6A21\u5F0F\u300D\u5C55\u5F00\u6210\u300C\u8986\u76D6\u6240\u6709\u9875\u9762\u548C\u7EC4\u4EF6\u3001\u5F39\u7A97\u3001\u8FB9\u6846\u4E0D\u5F97\u6709\u4EAE\u8272\u6B8B\u7559\u300D\u7B49\u4E00\u957F\u4E32\u9A8C\u6536\u7EC6\u5219\u3002",
    "- \u4E3A\u4E00\u53E5\u9700\u6C42\u8865\u51FA\u300C\u4F5C\u7528\u8303\u56F4\u3001\u5207\u6362\u65B9\u5F0F\u3001\u662F\u5426\u8DDF\u968F\u7CFB\u7EDF\u3001\u5165\u53E3\u4F4D\u7F6E\u3001\u662F\u5426\u8BB0\u4F4F\u300D\u4E94\u6761\u5F85\u786E\u8BA4\u3002",
    "- \u7528\u6237\u5DF2\u7ECF\u5199\u597D\u7684\u9700\u6C42\uFF0C\u518D\u62C6\u6210\u300C\u5BFC\u51FA/\u5BFC\u5165/\u533A\u5757\u5185\u53EA\u63D0\u4F9B\u4E24\u4E2A\u5165\u53E3\u300D\u9010\u6761\u91CD\u8FF0\u3002",
    "",
    "\u81EA\u68C0\uFF1A\u5199\u5B8C\u5BF9\u4E00\u904D\u2014\u2014\u5220\u6389\u5176\u4E2D\u4EFB\u4F55\u4E00\u53E5\uFF0C\u9700\u6C42\u4F1A\u53D8\u5F97\u4E0D\u53EF\u6267\u884C\u5417\uFF1F\u4E0D\u4F1A\uFF0C\u5C31\u5220\u6389\u5B83\u3002"
  ].join("\n");
}

// src/features/prompt-optimize/host/optimize.ts
var TIMEOUT_MS = 3e4;
var MAX_OUTPUT_TOKENS = 4096;
var PURPOSE = "prompt-optimize";
function serviceOf(ctx, name) {
  try {
    const service = ctx.get(name);
    return typeof service === "object" && service !== null ? service : void 0;
  } catch (error) {
    console.error(`[prompt-optimize] \u8BFB\u53D6\u670D\u52A1 ${name} \u5931\u8D25:`, error);
    return void 0;
  }
}
function routeOfSession(ctx, sessionId) {
  const sessions = serviceOf(ctx, "sessions");
  const projections = serviceOf(ctx, "sessionProjections");
  if (sessions === void 0 || projections === void 0) return void 0;
  const session = sessions.get(sessionId);
  if (session === void 0) return void 0;
  try {
    const snapshot = projections.snapshot(session, ["modelSelection"]);
    return readSelection(snapshot.values.modelSelection);
  } catch (error) {
    console.error("[prompt-optimize] \u8BFB\u53D6\u4F1A\u8BDD\u6A21\u578B\u9009\u62E9\u5931\u8D25:", error);
    return void 0;
  }
}
function readSelection(value) {
  if (typeof value !== "object" || value === null) return void 0;
  const viewed = value;
  const selection = readRoute(viewed.next) ?? readRoute(viewed.lastUsed);
  return selection;
}
function readRoute(value) {
  if (typeof value !== "object" || value === null) return void 0;
  const candidate = value;
  if (typeof candidate.provider !== "string" || candidate.provider === "") return void 0;
  if (typeof candidate.model !== "string" || candidate.model === "") return void 0;
  const effort = typeof candidate.reasoningEffort === "string" && candidate.reasoningEffort !== "" ? candidate.reasoningEffort : void 0;
  return { provider: candidate.provider, model: candidate.model, reasoningEffort: effort };
}
function resolveRoute(ctx, sessionId) {
  if (sessionId !== void 0) {
    const selected = routeOfSession(ctx, sessionId);
    if (selected !== void 0) return selected;
  }
  const fallback = serviceOf(ctx, "agentDefaultModel");
  if (fallback === void 0) return void 0;
  try {
    const selection = fallback.currentSelection();
    return { provider: selection.provider, model: selection.model, reasoningEffort: selection.reasoningEffort };
  } catch (error) {
    console.error("[prompt-optimize] \u8BFB\u53D6\u9ED8\u8BA4\u6A21\u578B\u5931\u8D25:", error);
    return void 0;
  }
}
var OFF_EFFORT = "off";
var MINIMAL_EFFORT = "minimal";
function quietEffort(model) {
  const efforts = model.reasoning?.efforts;
  if (efforts === void 0) return void 0;
  for (const preferred of [MINIMAL_EFFORT, OFF_EFFORT]) {
    const match = efforts.find((effort) => effort.id === preferred);
    if (match !== void 0) return match.id;
  }
  return efforts[0]?.id;
}
var configure = (controls, model) => {
  const effort = quietEffort(model);
  return {
    ...controls,
    maxTokens: MAX_OUTPUT_TOKENS,
    ...effort === void 0 ? {} : { reasoningEffort: effort }
  };
};
async function collectText(chunks) {
  const closed = /* @__PURE__ */ new Map();
  const open4 = /* @__PURE__ */ new Map();
  const order = [];
  let failure;
  for await (const chunk of chunks) {
    switch (chunk.type) {
      case "block-start": {
        if (chunk.blockType === "text" && chunk.index !== void 0 && !order.includes(chunk.index)) {
          order.push(chunk.index);
        }
        break;
      }
      case "text-delta": {
        if (chunk.index === void 0 || typeof chunk.text !== "string") break;
        const previous = open4.get(chunk.index) ?? "";
        open4.set(chunk.index, previous + chunk.text);
        if (!order.includes(chunk.index)) order.push(chunk.index);
        break;
      }
      case "block-end": {
        if (chunk.index === void 0 || chunk.block?.type !== "text") break;
        closed.set(chunk.index, chunk.block.text ?? "");
        open4.delete(chunk.index);
        if (!order.includes(chunk.index)) order.push(chunk.index);
        break;
      }
      case "finish": {
        const kind = chunk.reason?.kind;
        if (kind === "aborted" || kind === "error") {
          failure = chunk.reason?.failure?.message ?? kind;
        }
        break;
      }
      default:
        break;
    }
  }
  if (failure !== void 0) throw new Error(failure);
  return order.map((index) => closed.get(index) ?? open4.get(index) ?? "").join("").trim();
}
async function optimizePrompt(ctx, request) {
  const llm = serviceOf(ctx, "llm");
  if (llm === void 0) return { ok: false, message: "\u5BBF\u4E3B\u672A\u63D0\u4F9B\u6A21\u578B\u670D\u52A1" };
  const route = resolveRoute(ctx, request.sessionId);
  if (route === void 0) return { ok: false, message: "\u6CA1\u6709\u53EF\u7528\u7684\u6A21\u578B\uFF0C\u8BF7\u5148\u5728\u8F93\u5165\u6846\u4E2D\u9009\u62E9\u6A21\u578B" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const call = await llm.prepareCall({ ...route, maxTokens: MAX_OUTPUT_TOKENS }, controller.signal, configure);
    const text = await collectText(call.stream({
      ...call.config,
      messages: [{ role: "user", content: [{ type: "text", text: request.text }] }],
      system: optimizeSystemPrompt(),
      signal: controller.signal,
      ...request.sessionId === void 0 ? {} : { sessionId: request.sessionId },
      // 用途标记让宿主的日志与计费能把这笔消耗与对话请求分开
      purpose: PURPOSE
    }));
    if (text === "") return { ok: false, message: "\u6A21\u578B\u6CA1\u6709\u8FD4\u56DE\u5185\u5BB9\uFF0C\u8BF7\u91CD\u8BD5" };
    if (text.length > MAX_OUTPUT_CHARS) return { ok: false, message: "\u4F18\u5316\u7ED3\u679C\u5F02\u5E38\u504F\u957F\uFF0C\u8BF7\u91CD\u8BD5" };
    return { ok: true, text };
  } catch (error) {
    if (controller.signal.aborted) {
      console.error("[prompt-optimize] \u4F18\u5316\u8BF7\u6C42\u8D85\u65F6:", error);
      return { ok: false, message: `\u4F18\u5316\u8D85\u65F6\uFF08${Math.round(TIMEOUT_MS / 1e3)} \u79D2\uFF09\uFF0C\u8BF7\u91CD\u8BD5` };
    }
    console.error("[prompt-optimize] \u4F18\u5316\u8BF7\u6C42\u5931\u8D25:", error);
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  } finally {
    clearTimeout(timer);
  }
}

// src/features/prompt-optimize/host/routes.ts
var ROUTE_PATH10 = "/dsh-all-in-one/prompt-optimize";
var MAX_BODY_BYTES8 = MAX_INPUT_BYTES * 2 + 1024;
var MAX_SESSION_ID_LENGTH2 = 200;
function parseRequest(value) {
  if (typeof value !== "object" || value === null) return void 0;
  const candidate = value;
  if (typeof candidate.text !== "string") return void 0;
  const text = candidate.text.trim();
  if (text === "") return void 0;
  if (Buffer.byteLength(text, "utf8") > MAX_INPUT_BYTES) return void 0;
  const raw = candidate.sessionId;
  const sessionId = typeof raw === "string" && raw !== "" && raw.length <= MAX_SESSION_ID_LENGTH2 ? raw : void 0;
  return { text, sessionId };
}
function installPromptOptimizeRoutes(ctx, webServer) {
  return webServer.register({
    kind: "exact",
    path: ROUTE_PATH10,
    handler: async (request, response) => {
      if (!isLocalRequest(request)) {
        sendJson(response, 403, { error: "\u53EA\u5141\u8BB8\u672C\u673A\u8BBF\u95EE" });
        return;
      }
      if (request.method !== "POST") {
        sendJson(response, 405, { error: "\u53EA\u63A5\u53D7 POST \u8BF7\u6C42" });
        return;
      }
      const body = await readJsonBody(request, MAX_BODY_BYTES8);
      if (!body.ok) {
        sendJsonBodyError(response, body, "\u8BF7\u6C42\u5185\u5BB9\u4E0D\u5408\u6CD5");
        return;
      }
      const parsed = parseRequest(body.value);
      if (parsed === void 0) {
        sendJson(response, 400, { error: `\u5F85\u4F18\u5316\u7684\u5185\u5BB9\u4E3A\u7A7A\u6216\u8D85\u8FC7 ${MAX_INPUT_BYTES} \u5B57\u8282` });
        return;
      }
      try {
        const outcome = await optimizePrompt(ctx, parsed);
        if (!outcome.ok) {
          sendJson(response, 502, { error: outcome.message });
          return;
        }
        sendJson(response, 200, { optimized: outcome.text });
      } catch (error) {
        console.error("[prompt-optimize] \u5904\u7406\u4F18\u5316\u8BF7\u6C42\u5931\u8D25:", error);
        sendJson(response, 500, { error: "\u4F18\u5316\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5" });
      }
    }
  });
}

// src/features/prompt-optimize/host.ts
var id11 = "prompt-optimize";
var inject11 = ["webServer"];
function apply11(ctx) {
  const webServer = ctx.webServer;
  if (webServer === void 0) {
    console.error("[prompt-optimize] \u672A\u53D6\u5F97 webServer \u670D\u52A1\uFF0C\u4F18\u5316\u63A5\u53E3\u4E0D\u4F1A\u6CE8\u518C");
    return;
  }
  ctx.effect(() => installPromptOptimizeRoutes(ctx, webServer), "prompt-optimize: routes");
}

// src/features/memory-guard/host.ts
var host_exports12 = {};
__export(host_exports12, {
  apply: () => apply12,
  id: () => id12,
  inject: () => inject12
});

// src/features/memory-guard/host/process-memory.ts
import { execFile } from "node:child_process";
import { promisify } from "node:util";
var PS_TIMEOUT_MS = 2500;
var CACHE_TTL_MS = 4e3;
var PS_MAX_BUFFER = 8 * 1024 * 1024;
var MAX_PROCESS_PROBES = 10;
var SIZE_TO_MB = { B: 1 / 1048576, KB: 1 / 1024, MB: 1, GB: 1024 };
var runFile = promisify(execFile);
var cache2;
var inFlight;
function parseProcessTree(output) {
  const mainPid = process.ppid;
  const entries = [];
  for (const line of output.split("\n")) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(line);
    if (match === null) continue;
    const pid = Number(match[1]);
    const ppid = Number(match[2]);
    const rssKb = Number(match[3]);
    if (!Number.isFinite(pid) || !Number.isFinite(rssKb)) continue;
    const isMain = pid === mainPid;
    if (!isMain && ppid !== mainPid) continue;
    entries.push({
      pid,
      rssMB: Math.round(rssKb / 1024),
      isRenderer: (match[4] ?? "").includes("--type=renderer")
    });
  }
  return entries.sort((a, b) => b.rssMB - a.rssMB);
}
async function readFootprintMB(pid) {
  try {
    const { stdout } = await runFile("footprint", [String(pid)], {
      timeout: PS_TIMEOUT_MS,
      maxBuffer: PS_MAX_BUFFER
    });
    const match = /Footprint:\s*([\d.]+)\s*(B|KB|MB|GB)/.exec(stdout);
    if (match === null) return null;
    const value = Number(match[1]);
    const factor = SIZE_TO_MB[match[2] ?? "MB"];
    if (!Number.isFinite(value) || factor === void 0) return null;
    return Math.round(value * factor);
  } catch (error) {
    console.warn(`[memory-guard] \u8BFB\u53D6\u8FDB\u7A0B ${pid} \u7684\u7269\u7406\u5185\u5B58\u5931\u8D25\uFF0C\u9000\u56DE RSS:`, error);
    return null;
  }
}
async function sample() {
  if (process.platform !== "darwin") return null;
  try {
    const { stdout } = await runFile("ps", ["-axo", "pid,ppid,rss,command"], {
      timeout: PS_TIMEOUT_MS,
      maxBuffer: PS_MAX_BUFFER
    });
    const entries = parseProcessTree(stdout).slice(0, MAX_PROCESS_PROBES);
    if (entries.length === 0) return null;
    const readings = await Promise.all(
      entries.map(async (item) => ({
        item,
        megabytes: await readFootprintMB(item.pid) ?? item.rssMB
      }))
    );
    let rendererMB = 0;
    let otherMB = 0;
    for (const { item, megabytes } of readings) {
      if (!item.isRenderer) {
        otherMB += megabytes;
      } else if (megabytes > rendererMB) {
        otherMB += rendererMB;
        rendererMB = megabytes;
      } else {
        otherMB += megabytes;
      }
    }
    return {
      rendererMB: rendererMB > 0 ? rendererMB : null,
      otherMB: otherMB > 0 ? otherMB : null
    };
  } catch (error) {
    console.error("[memory-guard] \u8BFB\u53D6\u8FDB\u7A0B\u6811\u5185\u5B58\u5931\u8D25:", error);
    return null;
  }
}
async function readProcessTreeMemory() {
  const now = Date.now();
  if (cache2 !== void 0 && now - cache2.at < CACHE_TTL_MS) return cache2.value;
  if (inFlight !== void 0) return inFlight;
  const attempt = sample();
  inFlight = attempt;
  try {
    const value = await attempt;
    cache2 = { value, at: Date.now() };
    return value;
  } finally {
    inFlight = void 0;
  }
}

// src/features/memory-guard/host/routes.ts
var ROUTE_PATH11 = "/dsh-all-in-one/memory-guard";
function installMemoryGuardRoutes(webServer) {
  return webServer.register({
    kind: "exact",
    path: ROUTE_PATH11,
    handler: async (request, response) => {
      if (!isLocalRequest(request)) {
        sendJson(response, 403, { error: "\u53EA\u5141\u8BB8\u672C\u673A\u8BBF\u95EE" });
        return;
      }
      if (request.method !== "GET") {
        response.writeHead(405, { allow: "GET" });
        response.end();
        return;
      }
      try {
        const memory = await readProcessTreeMemory();
        const payload = {
          rendererMB: memory?.rendererMB ?? null,
          otherMB: memory?.otherMB ?? null,
          hostRssMB: Math.round(process.memoryUsage().rss / 1048576),
          sampledAt: Date.now()
        };
        sendJson(response, 200, payload);
      } catch (error) {
        console.error("[memory-guard] \u8BFB\u53D6\u8FDB\u7A0B\u5185\u5B58\u5931\u8D25:", error);
        sendJson(response, 200, { rendererMB: null, otherMB: null, hostRssMB: null, sampledAt: Date.now() });
      }
    }
  });
}

// src/features/memory-guard/host.ts
var id12 = "memory-guard";
var inject12 = ["webServer"];
function apply12(ctx) {
  const webServer = ctx.webServer;
  if (webServer === void 0) {
    console.error("[memory-guard] \u672A\u53D6\u5F97 webServer \u670D\u52A1\uFF0C\u5185\u5B58\u8BFB\u6570\u63A5\u53E3\u4E0D\u4F1A\u6CE8\u518C");
    return;
  }
  ctx.effect(() => installMemoryGuardRoutes(webServer), "memory-guard: routes");
}

// src/features/host.ts
var featureHosts = [
  host_exports2,
  host_exports3,
  host_exports4,
  host_exports5,
  host_exports6,
  host_exports7,
  host_exports,
  host_exports8,
  host_exports9,
  host_exports10,
  host_exports11,
  host_exports12
];

// src/index.ts
var inject13 = Array.from(new Set(featureHosts.flatMap((feature) => feature.inject ?? [])));
function apply13(ctx) {
  for (const feature of featureHosts) {
    try {
      feature.apply(ctx);
    } catch (error) {
      console.error("[all-in-one] \u5BBF\u4E3B\u6269\u5C55\u542F\u52A8\u5931\u8D25:", feature.id, error);
    }
  }
}
export {
  apply13 as apply,
  inject13 as inject
};
