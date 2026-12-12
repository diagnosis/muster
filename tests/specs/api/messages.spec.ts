import {randomUUID} from "node:crypto";
import {test, expect} from "@fixtures/index";
import type {Actor} from "@fixtures/index";
import {uniqueOuting, chatIdOf} from "@data/outings";

type CreateActor = () => Promise<Actor>

// A host and one accepted member, with the outing's chat id.
async function outingWithMember(createActor: CreateActor) {
    const [host, member] = await Promise.all([createActor(), createActor()])
    const outing = await host.outings.create(uniqueOuting({max_size: 8, host_seats: 5}))
    const jr = await member.outings.joinRequest(outing.id)
    await host.outings.acceptRequest(jr.id)
    return {host, member, outing, chatId: chatIdOf(outing)}
}

test.describe("outing chat", () => {

    test("the host and members post in order; a stranger can do nothing", async ({createActor}) => {
        const {host, member, chatId} = await outingWithMember(createActor)
        const stranger = await createActor()

        const fromMember = await member.conversations.postMessage(chatId, {body: "hello"})
        expect(fromMember.body).toBe("hello")
        expect(fromMember.seq).toBeGreaterThan(0)
        const fromHost = await host.conversations.postMessage(chatId, {body: `hi, ${member.hiker.name}`})
        expect(fromHost.body).toBe(`hi, ${member.hiker.name}`)
        expect(fromHost.seq).toBeGreaterThan(fromMember.seq)

        const {messages} = await member.conversations.listMessages(chatId)
        expect(messages.map((m) => m.id)).toEqual([fromMember.id, fromHost.id])

        await expect(stranger.conversations.postMessage(chatId, {body: "yo"})).rejects.toMatchObject({httpStatus: 403})
        await expect(stranger.conversations.listMessages(chatId)).rejects.toMatchObject({httpStatus: 403})
        await expect(stranger.conversations.markRead(chatId, {seq: fromHost.seq})).rejects.toMatchObject({httpStatus: 403})
    })

    test("the host can delete a member's message; a member cannot delete the host's", async ({createActor}) => {
        const {host, member, chatId} = await outingWithMember(createActor)
        const fromMember = await member.conversations.postMessage(chatId, {body: "hello"})
        const fromHost = await host.conversations.postMessage(chatId, {body: "hi"})

        await expect(member.conversations.deleteMessage(fromHost.id)).rejects.toMatchObject({httpStatus: 403})
        await host.conversations.deleteMessage(fromMember.id)

        const {messages} = await member.conversations.listMessages(chatId)
        expect(messages.map((m) => m.id)).toEqual([fromHost.id])
    })

    test("a message body is 1 to 500 characters, and the conversation must exist", async ({createActor}) => {
        const {member, chatId} = await outingWithMember(createActor)

        await expect(member.conversations.postMessage(chatId, {body: ""})).rejects.toMatchObject({httpStatus: 400})
        await expect(member.conversations.postMessage(chatId, {body: "a".repeat(501)})).rejects.toMatchObject({httpStatus: 400})
        const longest = await member.conversations.postMessage(chatId, {body: "a".repeat(500)})
        expect(longest.body).toHaveLength(500)

        await expect(member.conversations.postMessage("random-conversation", {body: "hello"})).rejects.toMatchObject({httpStatus: 400})
        await expect(member.conversations.postMessage(randomUUID(), {body: "hello"})).rejects.toMatchObject({httpStatus: 404})
    })

    test("the chat closes 7 days after the outing ends: read and delete only", async ({createActor, db}) => {
        const {member, outing, chatId} = await outingWithMember(createActor)
        const first = await member.conversations.postMessage(chatId, {body: "hello"})
        const before = await member.conversations.get(chatId)
        expect(before.is_discussion_open).toBe(true)

        const day = 24 * 60 * 60 * 1000
        await db.setOutingTimes(outing.id, new Date(Date.now() - 9 * day), new Date(Date.now() - 8 * day))

        await expect(member.conversations.postMessage(chatId, {body: "hello"})).rejects.toMatchObject({httpStatus: 409})
        const after = await member.conversations.get(chatId)
        expect(after.is_discussion_open).toBe(false)
        const {messages} = await member.conversations.listMessages(chatId)
        expect(messages.map((m) => m.id)).toContain(first.id)
        await member.conversations.deleteMessage(first.id)
    })
})

test.describe("outing chat: unread counts", () => {

    test("messages from others count until marked read; your own never count", async ({createActor}) => {
        const {host, member, chatId} = await outingWithMember(createActor)
        const unreadFor = async (actor: Actor) =>
            (await actor.conversations.list()).conversations.find((c) => c.id === chatId)?.unread_count

        await member.conversations.postMessage(chatId, {body: "hello host"})
        await member.conversations.postMessage(chatId, {body: "are you there"})
        const last = await member.conversations.postMessage(chatId, {body: "how is it going?"})
        expect(await unreadFor(host)).toBe(3)

        await host.conversations.postMessage(chatId, {body: "hi there"})
        expect(await unreadFor(host)).toBe(3)

        await host.conversations.markRead(chatId, {seq: last.seq})
        expect(await unreadFor(host)).toBe(0)
        expect(await unreadFor(member)).toBe(1)
    })

    test("a newly accepted member starts with nothing unread", async ({createActor}) => {
        const {host, member, outing, chatId} = await outingWithMember(createActor)
        const late = await createActor()
        const lateRequest = await late.outings.joinRequest(outing.id)
        const unreadForLate = async () =>
            (await late.conversations.list()).conversations.find((c) => c.id === chatId)?.unread_count

        await member.conversations.postMessage(chatId, {body: "hello host"})
        await member.conversations.postMessage(chatId, {body: "are you there"})
        await host.conversations.postMessage(chatId, {body: "hi, there"})
        await host.outings.acceptRequest(lateRequest.id)
        expect(await unreadForLate()).toBe(0)

        await host.conversations.postMessage(chatId, {body: "welcome to the pack"})
        expect(await unreadForLate()).toBe(1)
    })
})
