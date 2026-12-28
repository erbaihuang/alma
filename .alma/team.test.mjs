import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { loadTeam, setupTeam } from './team.mjs';

const { bots: names, botNamePrefix } = JSON.parse(await readFile(new URL('project.json', import.meta.url)));
const team = await loadTeam(import.meta.dirname, names, botNamePrefix);

test('project prefixes distinguish display names without changing handles, templates or room members', async () => {
    const original = await loadTeam(import.meta.dirname, names);
    assert.deepEqual(team.rooms, original.rooms);
    assert.deepEqual(team.bots, original.bots.map(b => ({ ...b, name: 'Alma · ' + b.name })));
    await assert.rejects(loadTeam(import.meta.dirname, names, '项'.repeat(22)), /Invalid/);
});

// Mirror the local API. Room summaries carry the thread id, not the workspace.
function localAlma() {
    const bots = [], rooms = [], threads = [];
    const api = async (route, method = 'GET', body) => {
        if (route === '/bots?all=1') return { bots: [...bots] };
        if (route === '/rooms' && method === 'GET') return { rooms: [...rooms] };
        if (route.startsWith('/threads?ids=')) {
            const ids = new URLSearchParams(route.split('?')[1]).get('ids').split(',');
            return threads.filter(t => ids.includes(t.id));
        }
        assert.equal(method, 'POST');
        if (route === '/bots') {
            assert.equal(body.createDm, false);
            assert.equal(body.name, 'Alma · ' + names[body.slug]);
            assert.ok(body.soul.includes(names[body.slug]));
            const bot = { ...body, id: 'bot-' + bots.length, enabled: true };
            bots.push(bot);
            return bot;
        }
        assert.equal(route, '/rooms');
        const threadId = 'room-' + rooms.length;
        threads.push({ id: threadId, workspaceId: body.workspaceId });
        const room = {
            threadId, title: body.title, description: body.description,
            maxConsecutiveTurns: body.maxConsecutiveTurns,
            members: body.memberBotIds.map(botId => ({
                botId, role: body.reviewerBotIds.includes(botId) ? 'reviewer' : 'member',
            })),
        };
        rooms.push(room);
        return room;
    };
    return { bots, rooms, threads, api };
}

test('the checkout provisions five project bots and three rooms once, preserving personal edits', async () => {
    const { api, bots, rooms, threads } = localAlma();
    assert.deepEqual(await setupTeam(api, team, 'here', 'local:model'), { bots: 5, rooms: 3 });
    assert.equal(bots.length, 5);
    assert.ok(bots.every(b => b.workspaceId === 'here' && b.model === 'local:model'));
    assert.equal(rooms.length, 3);
    assert.ok(threads.every(t => t.workspaceId === 'here'));
    const dev = rooms.find(r => r.title === '研发协作');
    assert.equal(dev.members.length, 5);
    assert.equal(dev.members.find(m => m.role === 'reviewer').botId, bots.find(b => b.slug === 'alma-reviewer').id);
    bots[0].soul = 'personal text';
    const before = structuredClone({ bots, rooms, threads });
    assert.deepEqual(await setupTeam(api, team, 'here', 'local:model'), { bots: 0, rooms: 0 });
    assert.deepEqual({ bots, rooms, threads }, before);
});

test('an existing handle in another project or a disabled account blocks all writes', async () => {
    for (const [workspaceId, enabled] of [['there', true], ['here', false]]) {
        const { api, bots, rooms } = localAlma();
        bots.push({ ...team.bots.at(-1), id: 'personal', workspaceId, enabled });
        await assert.rejects(setupTeam(api, team, 'here', 'local:model'), /alma-reviewer/);
        assert.equal(bots.length, 1);
        assert.equal(rooms.length, 0);
    }
});

test('the same title elsewhere is independent, and a retry after a lost response resumes', async () => {
    const { api, bots, rooms, threads } = localAlma();
    rooms.push({ title: '研发协作', threadId: 'other' });
    threads.push({ id: 'other', workspaceId: 'there' });
    const interrupted = async (...args) => {
        const result = await api(...args);
        if (args[0] === '/rooms' && args[1] === 'POST') throw new Error('connection lost');
        return result;
    };
    await assert.rejects(setupTeam(interrupted, team, 'here', 'local:model'), /connection lost/);
    assert.equal(rooms.length, 2);
    await setupTeam(api, team, 'here', 'local:model');
    assert.equal(bots.length, 5);
    assert.equal(rooms.length, 4);
    assert.equal(rooms.filter(r => r.title === '研发协作').length, 2);
});

test('a conflicting room in this workspace stops setup before creating anything', async () => {
    const { api, bots, rooms, threads } = localAlma();
    rooms.push({ title: '需求讨论', threadId: 'personal', members: [{ botId: 'other', role: 'member' }] });
    threads.push({ id: 'personal', workspaceId: 'here' });
    await assert.rejects(setupTeam(api, team, 'here', 'local:model'), /需求讨论/);
    assert.equal(bots.length, 0);
    assert.equal(rooms.length, 1);
});

test('a missing thread header cannot be mistaken for a missing room', async () => {
    const { api, bots, rooms } = localAlma();
    rooms.push({ title: '测试验收', threadId: 'unavailable' });
    await assert.rejects(setupTeam(api, team, 'here', 'local:model'), /测试验收/);
    assert.equal(bots.length, 0);
    assert.equal(rooms.length, 1);
});

test('a missing member definition or unsafe bot filename is rejected before connecting', async () => {
    const { 'alma-qa': removed, ...rest } = names;
    await assert.rejects(loadTeam(import.meta.dirname, rest), /alma-qa/);
    await assert.rejects(loadTeam(import.meta.dirname, { bad: '../README' }), /README/);
});
