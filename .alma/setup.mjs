// Apply this checkout's settings to the running local Alma instance.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { access, mkdir, readFile } from 'node:fs/promises';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { loadTeam, setupTeam } from './team.mjs';

const dir = import.meta.dirname;
const root = resolve(dir, '..');
const project = JSON.parse(await readFile(join(dir, 'project.json'), 'utf8'));
const localFile = join(dir, 'project.local.json');
if (existsSync(localFile)) {
    const local = JSON.parse(await readFile(localFile, 'utf8'));
    project.providerBaseURL = local.providerBaseURL ?? project.providerBaseURL;
    project.model = local.model ?? project.model;
}
const team = await loadTeam(dir, project.bots, project.botNamePrefix);
const api = async (route, method = 'GET', body) => {
    const r = await fetch('http://127.0.0.1:23001/api' + route, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new Error(`${method} ${route} failed (HTTP ${r.status})`);
    return r.json();
};

// Provider IDs belong to the local database. Never persist or copy API keys.
const providers = (await api('/providers')).filter(p =>
    p.enabled && p.baseURL?.replace(/\/$/, '') === project.providerBaseURL.replace(/\/$/, '') && p.models?.includes(project.model)
);
if (providers.length !== 1) {
    throw new Error(`Expected one enabled Alma provider for ${project.model}. Found ${providers.length}. Check providerBaseURL and model in .alma/project.local.json.`);
}
const defaultModel = providers[0].id + ':' + project.model;
const { skills } = await api('/skills/refresh', 'POST', { workspacePath: root });
for (const name of project.preferredSkills) {
    if (!skills.some(s => s.name === name && s.source === 'project' && s.enabled)) {
        throw new Error(`Project skill ${name} is missing, disabled or shadowed by another installation.`);
    }
}

const registered = await api('/mcp-servers');
const mcpDir = join(dir, 'mcp');
if (!existsSync(join(mcpDir, 'node_modules'))) {
    execSync('npm ci --ignore-scripts --no-audit --no-fund', { cwd: mcpDir, stdio: 'inherit' });
}
const changes = [];
for (const [name, spec] of Object.entries(project.mcpServers)) {
    const entry = join(dir, 'mcp', 'node_modules', spec.entry);
    await access(entry);
    const config = { command: process.execPath, args: [entry, ...spec.args] };
    if (spec.outputDir) {
        const output = join(dir, 'mcp', spec.outputDir);
        await mkdir(output, { recursive: true });
        config.args.push('--output-dir', output);
    }
    const existing = registered.find(s => s.name === name);
    // Re-running from another shell can select a different Node installation.
    const node = existing?.config.command;
    if (node && isAbsolute(node) && /^node(\.exe)?$/i.test(basename(node)) &&
        isDeepStrictEqual(existing.config.args, config.args) && !process.argv.includes('--replace-mcp')) {
        await access(node);
        continue;
    }
    if (existing && isDeepStrictEqual(existing.config, config)) continue;
    if (existing && !process.argv.includes('--replace-mcp')) {
        throw new Error(`Alma already has a different ${name} registration. Review it before using --replace-mcp.`);
    }
    changes.push({ name, config, existing });
}

const workspaces = await api('/workspaces');
const localPath = p => process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p);
const workspace = workspaces.find(w => !w.remoteHostId && localPath(w.path) === localPath(root))
    ?? await api('/workspaces', 'POST', { name: basename(root), path: root });
const route = '/workspaces/' + encodeURIComponent(workspace.id);
const mcpServers = Object.keys(project.mcpServers);

// Each registration triggers an asynchronous restart of all servers in Alma.
for (const { name, config, existing } of changes) {
    if (existing) await api('/mcp-servers/' + encodeURIComponent(name), 'PUT', { config });
    else await api('/mcp-servers', 'POST', { name, config });
    await waitForServers([name]);
}
await waitForServers(mcpServers);

async function waitForServers(names) {
    for (let i = 0; i < 60; i++) {
        await sleep(500);
        const { servers } = await api('/mcp-client/status');
        if (names.every(name => servers.some(s => s.name === name && s.initialized && s.toolCount > 0))) return;
    }
    throw new Error('MCP startup timed out for ' + names.join(', '));
}

const { config: previous } = await api(route + '/project-card');
const next = {
    ...previous,
    defaultModel,
    preferredSkills: project.preferredSkills,
    restricted: { ...previous?.restricted, mcpServers },
};
if (!isDeepStrictEqual(previous, next)) await api(route + '/project-config', 'PUT', next);
const created = await setupTeam(api, team, workspace.id, defaultModel);
console.log(`Alma project ${root} · ${project.model} · ${project.preferredSkills.length} skills · ${mcpServers.join(', ')}`);
console.log(`项目团队共 ${team.bots.length} 个角色、${team.rooms.length} 个聊天室。本次新建 ${created.bots} 个角色、${created.rooms} 个聊天室。`);
