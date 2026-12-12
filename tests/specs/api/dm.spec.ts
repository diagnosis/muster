import {test, expect} from "@fixtures/index";
import type {Actor} from "@fixtures/index";
import {uniqueOuting, chatIdOf} from "@data/outings";

type CreateActor = () => Promise<Actor>

// One outing with a host, two accepted members, one pending requester, and a stranger.
// Who may message whom depends on these standings.
async function cast(createActor: CreateActor) {
    const [host, member1, member2, pending, stranger] =
        await Promise.all([createActor(), createActor(), createActor(), createActor(), createActor()])
    const outing = await host.outings.create(uniqueOuting({max_size: 4, host_seats: 4}))
    const jr1 = await member1.outings.joinRequest(outing.id)
    const jr2 = await member2.outings.joinRequest(outing.id)
    await pending.outings.joinRequest(outing.id)
    await host.outings.acceptRequest(jr1.id)
    await host.outings.acceptRequest(jr2.id)
    return {host, member1, member2, pending, stranger, outing}
}
type Cast = Awaited<ReturnType<typeof cast>>
type Person = Exclude<keyof Cast, "outing">

test.describe("direct messages: who can start one", () => {

    test("the host and members can message each other, and the host can message a pending requester", async ({createActor}) => {
        const {host, member1, member2, pending} = await cast(createActor)

        expect(await host.conversations.startDM(member1.hiker.id))
            .toMatchObject({dm_initiator: host.hiker.id, dm_status: "pending"})
        expect(await host.conversations.startDM(pending.hiker.id))
            .toMatchObject({dm_initiator: host.hiker.id, dm_status: "pending"})
        expect(await member1.conversations.startDM(member2.hiker.id))
            .toMatchObject({dm_initiator: member1.hiker.id, dm_status: "pending"})
        expect(await member2.conversations.startDM(host.hiker.id))
            .toMatchObject({dm_initiator: member2.hiker.id, dm_status: "pending"})
    })

    test("strangers and pending requesters are refused, and nobody can message themselves", async ({createActor}) => {
        const {host, member1, pending, stranger} = await cast(createActor)

        await expect(host.conversations.startDM(stranger.hiker.id)).rejects.toMatchObject({httpStatus: 403})
        await expect(member1.conversations.startDM(pending.hiker.id)).rejects.toMatchObject({httpStatus: 403})
        await expect(pending.conversations.startDM(member1.hiker.id)).rejects.toMatchObject({httpStatus: 403})
        await expect(stranger.conversations.startDM(member1.hiker.id)).rejects.toMatchObject({httpStatus: 403})
        await expect(pending.conversations.startDM(host.hiker.id)).rejects.toMatchObject({httpStatus: 403})
        await expect(member1.conversations.startDM(member1.hiker.id)).rejects.toMatchObject({httpStatus: 400})
    })

    test("two people share one conversation, whoever starts it", async ({createActor}) => {
        const {member1, member2} = await cast(createActor)

        const fromMember1 = await member1.conversations.startDM(member2.hiker.id)
        const fromMember2 = await member2.conversations.startDM(member1.hiker.id)

        expect(fromMember2.id).toBe(fromMember1.id)
    })

    const canDmCases: Array<{viewer: Person, target: Person, expected: boolean}> = [
        {viewer: "member1", target: "member2", expected: true},
        {viewer: "host", target: "member2", expected: true},
        {viewer: "host", target: "pending", expected: true},
        {viewer: "stranger", target: "member2", expected: false},
        {viewer: "pending", target: "member2", expected: false},
        {viewer: "member1", target: "member1", expected: false},
    ]
    for (const {viewer, target, expected} of canDmCases) {
        test(`the hiker card says can_dm ${expected} for ${viewer} looking at ${target}`, async ({createActor}) => {
            const people = await cast(createActor)

            const card = await people[viewer].hikers.card(people[target].hiker.id)

            expect(card.can_dm).toBe(expected)
        })
    }
})

test.describe("direct messages: accept, decline and reopen", () => {

    test("the sender gets one message before acceptance; after it both can write", async ({createActor}) => {
        const {member1, member2} = await cast(createActor)
        const dm = await member1.conversations.startDM(member2.hiker.id)

        const first = await member1.conversations.postMessage(dm.id, {body: "hello"})
        expect(first.body).toBe("hello")
        await expect(member1.conversations.postMessage(dm.id, {body: "hello again"})).rejects.toMatchObject({httpStatus: 403})
        await expect(member1.conversations.acceptDM(dm.id)).rejects.toMatchObject({httpStatus: 403})
        await expect(member2.conversations.postMessage(dm.id, {body: "hello"})).rejects.toMatchObject({httpStatus: 403})

        await member2.conversations.acceptDM(dm.id)

        const message = await member1.conversations.postMessage(dm.id, {body: "hello"})
        expect(message.body).toBe("hello")
        const reply = await member2.conversations.postMessage(dm.id, {body: "hi there"})
        expect(reply.body).toBe("hi there")
    })

    test("only the person who closed a conversation can reopen it", async ({createActor}) => {
        const {member1, member2} = await cast(createActor)
        const dm = await member1.conversations.startDM(member2.hiker.id)

        await member2.conversations.declineDM(dm.id)
        await expect(member2.conversations.declineDM(dm.id)).rejects.toMatchObject({httpStatus: 409})
        await expect(member1.conversations.postMessage(dm.id, {body: "hello"})).rejects.toMatchObject({httpStatus: 403})
        await expect(member1.conversations.reopenDM(dm.id)).rejects.toMatchObject({httpStatus: 403})

        await member2.conversations.reopenDM(dm.id)

        const reply = await member2.conversations.postMessage(dm.id, {body: "hi there"})
        expect(reply.body).toBe("hi there")
        await expect(member1.conversations.reopenDM(dm.id)).rejects.toMatchObject({httpStatus: 409})
        // An open conversation can be closed by either side.
        await member1.conversations.declineDM(dm.id)
    })
})

test.describe("direct messages: the conversation list", () => {

    test("lists the DM with its last message and the outing chat; a stranger's list is empty", async ({createActor}) => {
        const {member1, member2, stranger, outing} = await cast(createActor)
        const dm = await member1.conversations.startDM(member2.hiker.id)
        await member2.conversations.acceptDM(dm.id)
        await member1.conversations.postMessage(dm.id, {body: `hi ${member2.hiker.name}`})
        await member2.conversations.postMessage(dm.id, {body: `hi ${member1.hiker.name}`})
        await member1.conversations.postMessage(dm.id, {body: "can you pick me up on the way?"})
        await member2.conversations.postMessage(dm.id, {body: "sure."})

        const {conversations} = await member1.conversations.list()

        expect(conversations.find((c) => c.id === dm.id))
            .toMatchObject({kind: "dm", last_preview: "sure.", title: member2.hiker.name})
        expect(conversations.find((c) => c.id === chatIdOf(outing)))
            .toMatchObject({kind: "outing", title: outing.title})

        const strangers = await stranger.conversations.list()
        expect(strangers.conversations).toEqual([])
    })
})
