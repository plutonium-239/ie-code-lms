import { readdirSync, writeFileSync } from "fs";
import { resolve } from "path";
import { fileURLToPath } from "url";

import type { RouteConfig } from "@hono/zod-openapi";
import type { Plugin, ViteDevServer } from "vite";

import pkg from "../package.json" with { type: "json" };

type SpecGroup = { prefix: string; routes: readonly RouteConfig[] };
type LoadedGroup = { group: SpecGroup; module: Record<string, unknown>; modulePath: string };

function camelCase(s: string): string {
    return s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

// Collects query keys whose spec-declared type is an array, unwrapping
// optional/nullable/default/pipe wrappers around the field schema
function arrayQueryKeys(querySchema: unknown): string[] {
    const shape = (querySchema as any)?.shape ?? (querySchema as any)?.def?.shape;
    if (!shape) return [];
    const keys: string[] = [];
    for (const [key, field] of Object.entries<any>(shape)) {
        let s: any = field;
        while (s?.def?.innerType || (s?.def?.in && s?.def?.out)) {
            s = s.def.innerType ?? s.def.out;
        }
        if (s?.def?.type === "array") keys.push(key);
    }
    return keys;
}

function findSpecExportName(module: Record<string, unknown>, route: RouteConfig): string | null {
    for (const [key, value] of Object.entries(module)) {
        if (value === route && key.endsWith("Spec")) {
            return key;
        }
    }
    return null;
}

type RouteEntry = { specName: string; route: RouteConfig; prefix: string };

type TreeNode = {
    routes: Map<string, RouteEntry>; // key: "$method" for param-only, or route name for leaf
    children: Map<string, TreeNode>;
};

function getPathSegments(path: string): string[] {
    return path.split("/").filter(s => s && !s.startsWith("{"));
}

function buildTree(routes: RouteEntry[]): TreeNode {
    const root: TreeNode = { routes: new Map(), children: new Map() };

    for (const entry of routes) {
        const segments = getPathSegments(entry.route.path);
        let node = root;

        if (segments.length === 0) {
            node.routes.set(`$${entry.route.method.toLowerCase()}`, entry);
            continue;
        }

        for (let i = 0; i < segments.length; i++) {
            const seg = camelCase(segments[i]);
            if (i === segments.length - 1) {
                node.routes.set(seg, entry);
            } else {
                if (!node.children.has(seg)) {
                    node.children.set(seg, { routes: new Map(), children: new Map() });
                }
                node = node.children.get(seg)!;
            }
        }
    }

    return root;
}

function generateRouteFn(specName: string, route: RouteConfig, prefix: string, indent: string): string {
    const method = route.method.toLowerCase();

    const inputParts: string[] = [];
    if ((route.request as any)?.params) {
        inputParts.push(`param: z.input<(typeof ${specName})["request"]["params"]>`);
    }
    if ((route.request as any)?.query) {
        inputParts.push(`query: z.input<(typeof ${specName})["request"]["query"]>`);
    }
    if ((route.request as any)?.body?.content?.["application/json"]?.schema) {
        inputParts.push(
            `json: z.input<(typeof ${specName})["request"]["body"]["content"]["application/json"]["schema"]>`,
        );
    }
    const inputType = inputParts.length > 0 ? `{ ${inputParts.join("; ")} }` : `{}`;

    const responseParts: string[] = [];
    for (const [status, resConfig] of Object.entries(route.responses as Record<string, any>)) {
        if (resConfig?.content?.["application/json"]?.schema) {
            responseParts.push(
                `{ status: ${status}; data: z.infer<(typeof ${specName})["responses"]["${status}"]["content"]["application/json"]["schema"]> }`,
            );
        } else {
            responseParts.push(`{ status: ${status}; data: null }`);
        }
    }
    const responseType = responseParts.join(" | ") || "{ status: number; data: null }";

    const arrayKeys = arrayQueryKeys((route.request as any)?.query);
    const call = `callImpl<${responseType}>("${prefix}", "${route.path}", "${route.method.toUpperCase()}", input${
        arrayKeys.length ? `, ${JSON.stringify(arrayKeys)}` : ""
    })`;

    return `${indent}$${method}: (input: ${inputType}): Promise<${responseType}> => ${call},`;
}

function generateNode(node: TreeNode, indent: string): string[] {
    const lines: string[] = [];
    const keys = [...new Set([...node.routes.keys(), ...node.children.keys()])];

    for (const key of keys) {
        if (node.routes.has(key) && !node.children.has(key)) {
            const entry = node.routes.get(key)!;
            const isParamOnly = key.startsWith("$");
            if (isParamOnly) {
                lines.push(generateRouteFn(entry.specName, entry.route, entry.prefix, indent));
            } else {
                lines.push(`${indent}${key}: {`);
                lines.push(generateRouteFn(entry.specName, entry.route, entry.prefix, indent + "    "));
                lines.push(`${indent}},`);
            }
        } else if (node.children.has(key) && !node.routes.has(key)) {
            lines.push(`${indent}${key}: {`);
            lines.push(...generateNode(node.children.get(key)!, indent + "    "));
            lines.push(`${indent}},`);
        } else if (node.routes.has(key) && node.children.has(key)) {
            const entry = node.routes.get(key)!;
            const childNode = node.children.get(key)!;
            lines.push(`${indent}${key}: {`);
            lines.push(generateRouteFn(entry.specName, entry.route, entry.prefix, indent + "    "));
            lines.push(...generateNode(childNode, indent + "    "));
            lines.push(`${indent}},`);
        }
    }

    return lines;
}

function generateClient(groups: LoadedGroup[]): string {
    const lines: string[] = [];
    lines.push(`// GENERATED FILE — do not edit. Regenerated by Vite plugin on dev run.`);
    lines.push(`import type { z } from "zod";`);

    const specImports = new Map<string, Set<string>>();
    for (const { group, module, modulePath } of groups) {
        for (const route of group.routes) {
            const specName = findSpecExportName(module, route);
            if (!specName) continue;
            if (!specImports.has(modulePath)) {
                specImports.set(modulePath, new Set());
            }
            specImports.get(modulePath)!.add(specName);
        }
    }

    for (const [modulePath, names] of specImports) {
        lines.push(`import type { ${[...names].join(", ")} } from "${modulePath}";`);
    }

    lines.push(`import { callImpl } from "./call";`);
    lines.push("");
    lines.push(`export const client = {`);

    for (const { group, module } of groups) {
        const groupName = camelCase(group.prefix.replace(/^\//, ""));

        const routeEntries: RouteEntry[] = [];
        for (const route of group.routes) {
            const specName = findSpecExportName(module, route);
            if (!specName) continue;
            routeEntries.push({ specName, route, prefix: group.prefix });
        }

        const tree = buildTree(routeEntries);
        lines.push(`    ${groupName}: {`);
        lines.push(...generateNode(tree, "        "));
        lines.push(`    },`);
    }

    lines.push(`};`);
    return lines.join("\n") + "\n";
}

// Specs live next to the plugin inside this package, and the generated imports must use the
// installed package name — which differs between this workspace (@lms/shared) and the published
// package (@ienergizer-ai/lms-shared, renamed by CI before packing). Both are derived at runtime.
const specDir = fileURLToPath(new URL("../spec", import.meta.url));
const packageName = pkg.name;

export function apiClientPlugin(opts: { output: string }): Plugin {
    let server: ViteDevServer;

    async function loadSpecGroups(): Promise<LoadedGroup[]> {
        const files = readdirSync(specDir).filter(f => f.endsWith(".spec.ts"));

        const groups: LoadedGroup[] = [];

        for (const file of files) {
            const filePath = resolve(specDir, file);
            const mod = (await server.ssrLoadModule(filePath)) as Record<string, unknown>;

            for (const [key, value] of Object.entries(mod)) {
                if (
                    key.endsWith("Specs") &&
                    typeof value === "object" &&
                    value !== null &&
                    "prefix" in value &&
                    "routes" in value
                ) {
                    groups.push({
                        group: value as SpecGroup,
                        module: mod,
                        modulePath: `${packageName}/spec/${file.replace(".ts", "")}`,
                    });
                }
            }
        }

        return groups;
    }

    async function regenerate() {
        let tempServer: ViteDevServer | null = null;

        if (!server) {
            const { createServer } = await import("vite");
            tempServer = await createServer({ server: { middlewareMode: true }, logLevel: "silent" });
            server = tempServer;
        }

        try {
            const groups = await loadSpecGroups();
            const generated = generateClient(groups);
            writeFileSync(opts.output, generated);
            server.config.logger.info(`[api-client] Generated ${opts.output}`);
        } finally {
            if (tempServer) {
                await tempServer.close();
                server = undefined as any;
            }
        }
    }

    return {
        name: "lms-api-client-codegen",
        enforce: "pre",

        configureServer(_server) {
            server = _server;
            regenerate().catch(e => server.config.logger.error(`[api-client] Generation failed: ${e}`));
        },

        buildStart() {
            if (!server) {
                return regenerate().catch(e => console.error(`[api-client] Generation failed: ${e}`));
            }
        },

        handleHotUpdate({ file }) {
            if (file.includes("shared/spec/") && file.endsWith(".spec.ts")) {
                regenerate().catch(e => server.config.logger.error(`[api-client] Regeneration failed: ${e}`));
            }
        },
    };
}
