import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

// Read and validate the entire roster before the first request to Alma.
export async function loadTeam(dir, names, prefix = '') {
    const bots = [], rooms = [];
    if (typeof prefix !== 'string' || prefix !== prefix.trim() || /[\r\n]/.test(prefix)) {
        throw new Error('Invalid botNamePrefix');
    }
    for (const [slug, role] of Object.entries(names)) {
        if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 32 || slug === 'alma') {
            throw new Error(`Invalid bot handle @${slug}`);
        }
        const name = prefix ? `${prefix} · ${role}` : role;
        if (typeof role !== 'string' || !role || role !== role.trim() || /[/\\:]/.test(role) ||
            Buffer.byteLength(name) > 64 || bots.some(b => b.name === name)) {
            throw new Error(`Invalid or duplicate bot name: ${name}`);
        }
        const soul = (await readFile(join(dir, 'bots', role + '.md'), 'utf8')).trim();
        const description = soul.split(/\r?\n/, 1)[0];
        if (!description || Buffer.byteLength(description) > 500) {
            throw new Error(`Check the first line of bots/${role}.md`);
        }
        bots.push({ slug, name, description, soul });
    }
    for (const file of (await readdir(join(dir, 'rooms'))).sort()) {
        if (!file.endsWith('.json')) continue;
        const title = file.slice(0, -5);
        const { members, reviewers = [], description = '', maxConsecutiveTurns = 8 } =
            JSON.parse(await readFile(join(dir, 'rooms', file), 'utf8'));
        if (!title || title.trim() !== title || Buffer.byteLength(title) > 120 ||
            typeof description !== 'string' || Buffer.byteLength(description) > 600 ||
            !Number.isInteger(maxConsecutiveTurns) || maxConsecutiveTurns < 1 || maxConsecutiveTurns > 20 ||
            !Array.isArray(members) || !members.length || new Set(members).size !== members.length ||
            !Array.isArray(reviewers) || new Set(reviewers).size !== reviewers.length) {
            throw new Error(`Invalid room settings in rooms/${file}`);
        }
        for (const slug of members) {
            if (!bots.some(b => b.slug === slug)) throw new Error(`${file}: unknown member @${slug}`);
        }
        for (const slug of reviewers) {
            if (!members.includes(slug)) throw new Error(`${file}: reviewer @${slug} must be a member`);
        }
        rooms.push({ title, description, members, reviewers, maxConsecutiveTurns });
    }
    return { bots, rooms };
}

// Room summaries omit workspaceId. Look up just the matching thread headers,
// without loading messages or inferring ownership from the room's members.
async function projectRooms(api, team, workspaceId) {
    const { rooms } = await api('/rooms');
    const matches = rooms.filter(r => team.rooms.some(spec => r.title === spec.title));
    const found = new Map();
    if (!matches.length) return found;
    const ids = matches.map(r => r.threadId).join(',');
    const threads = await api('/threads?ids=' + encodeURIComponent(ids));
    for (const room of matches) {
        const thread = threads.find(t => t.id === room.threadId);
        if (!thread?.workspaceId) throw new Error(`Cannot determine the workspace for ${room.title}`);
        if (thread.workspaceId !== workspaceId) continue;
        if (found.has(room.title)) throw new Error(`Multiple rooms named ${room.title} in this project`);
        found.set(room.title, room);
    }
    return found;
}

function checkRoster(room, spec, ids) {
    if (!room.threadId || room.title !== spec.title || room.members?.length !== spec.members.length ||
        !spec.members.every(slug => {
            const role = spec.reviewers.includes(slug) ? 'reviewer' : 'member';
            return ids.has(slug) && room.members.some(m => m.botId === ids.get(slug) && m.role === role);
        })) {
        throw new Error(`Check the members of ${spec.title}. Existing rooms are never overwritten.`);
    }
}

export async function setupTeam(api, team, workspaceId, model) {
    if (!workspaceId || !model) throw new Error('A workspace and model are required');
    const { bots } = await api('/bots?all=1');
    const ids = new Map();
    for (const { slug, name } of team.bots) {
        const bot = bots.find(b => b.slug.toLowerCase() === slug);
        if (!bot) continue;
        if (!bot.id || bot.workspaceId !== workspaceId || bot.name !== name || !bot.enabled) {
            throw new Error(`@${slug} is disabled or belongs to a different bot or workspace. Check Bots & Rooms before retrying.`);
        }
        ids.set(slug, bot.id);
    }
    const existing = await projectRooms(api, team, workspaceId);
    for (const spec of team.rooms) {
        const saved = existing.get(spec.title);
        if (saved) checkRoster(saved, spec, ids);
    }
    const created = { bots: 0, rooms: 0 };
    for (const spec of team.bots) {
        if (ids.has(spec.slug)) continue;
        const bot = await api('/bots', 'POST', { ...spec, workspaceId, model, createDm: false });
        if (!bot.id || bot.slug !== spec.slug || bot.workspaceId !== workspaceId || bot.soul !== spec.soul) {
            throw new Error(`Check the saved profile and SOUL.md for @${spec.slug}`);
        }
        ids.set(spec.slug, bot.id);
        created.bots++;
    }
    for (const spec of team.rooms) {
        if (existing.has(spec.title)) continue;
        const { members, reviewers, ...settings } = spec;
        const room = await api('/rooms', 'POST', {
            ...settings, workspaceId,
            memberBotIds: members.map(slug => ids.get(slug)),
            reviewerBotIds: reviewers.map(slug => ids.get(slug)),
        });
        checkRoster(room, spec, ids);
        created.rooms++;
    }
    return created;
}
