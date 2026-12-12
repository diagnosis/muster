import {test, expect} from "@fixtures/index";
import type {Actor} from "@fixtures/index";
import {uniqueOuting} from "@data/outings";

type CreateActor = () => Promise<Actor>

function nth<T>(items: T[], index: number): T {
    const item = items[index]
    if (item === undefined) throw new Error(`the list has no item at ${index}`)
    return item
}

// A host with two unread notifications: a hiker asked to join, then withdrew.
async function hostWithTwoNotifications(createActor: CreateActor) {
    const [host, hiker] = await Promise.all([createActor(), createActor()])
    const outing = await host.outings.create(uniqueOuting({max_size: 6}))
    await hiker.outings.joinRequest(outing.id)
    await hiker.outings.withdrawRequest(outing.id)
    return {host, hiker, outing}
}

test.describe("bell notifications", () => {

    test("the list is newest first and carries the unread count", async ({createActor}) => {
        const {host} = await hostWithTwoNotifications(createActor)

        const {notifications, unread_count} = await host.notifications.list()

        expect(notifications.map((n) => n.kind)).toEqual(["join_request_withdrawn", "join_request_created"])
        expect(unread_count).toBe(2)
    })

    test("marking one read lowers the unread count by one", async ({createActor}) => {
        const {host} = await hostWithTwoNotifications(createActor)
        const before = await host.notifications.list()
        const newest = nth(before.notifications, 0)
        const older = nth(before.notifications, 1)

        await host.notifications.markRead(newest.id)

        const after = await host.notifications.list()
        expect(after.unread_count).toBe(1)
        expect(after.notifications.find((n) => n.id === newest.id)?.read_at).not.toBeNull()
        expect(after.notifications.find((n) => n.id === older.id)?.read_at).toBeNull()
    })

    test("marking all read leaves nothing unread", async ({createActor}) => {
        const {host} = await hostWithTwoNotifications(createActor)

        await host.notifications.markAllRead()

        const {notifications, unread_count} = await host.notifications.list()
        expect(unread_count).toBe(0)
        expect(notifications.map((n) => n.read_at)).not.toContain(null)
    })

    test("marking someone else's notification read changes nothing", async ({createActor}) => {
        const {host} = await hostWithTwoNotifications(createActor)
        const other = await createActor()
        const {notifications} = await host.notifications.list()

        // The server answers 200 either way; the update is scoped to the caller's own rows.
        await other.notifications.markRead(nth(notifications, 0).id)

        const after = await host.notifications.list()
        expect(after.unread_count).toBe(2)
    })

    test("limit and offset page through the list", async ({createActor}) => {
        const {host} = await hostWithTwoNotifications(createActor)

        const first = await host.notifications.list({limit: 1, offset: 0})
        const second = await host.notifications.list({limit: 1, offset: 1})

        expect(first.notifications.map((n) => n.kind)).toEqual(["join_request_withdrawn"])
        expect(second.notifications.map((n) => n.kind)).toEqual(["join_request_created"])
        expect(first.unread_count).toBe(2)
    })
})
