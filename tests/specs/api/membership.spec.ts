import {test, expect} from "@fixtures/index";
import {defaultJoinRequest, uniqueOuting} from "@data/outings";
import {JoinRequest, JoinRequestView} from "@api/types";

const ids = (list: Array<JoinRequest | JoinRequestView>) => list.map((r) => r.id)
const time = (iso: string) => new Date(iso).getTime()

test.describe("membership: asking, withdrawing and the queue", () => {

    test("the host's list shows pending requests oldest first", async ({createActor, db}) => {
        const [host, hiker1, hiker2, hiker3] =
            await Promise.all([createActor(), createActor(), createActor(), createActor()])
        const outing = await host.outings.create()

        const jr1 = await hiker1.outings.joinRequest(outing.id)
        const hostNotifications = await db.notificationsFor(host.hiker.id)
        expect(hostNotifications.map((n) => n.kind)).toEqual(["join_request_created"])

        const jr2 = await hiker2.outings.joinRequest(outing.id)
        const jr3 = await hiker3.outings.joinRequest(outing.id)

        const pending = await host.outings.listRequests(outing.id, "requested")
        expect(pending.map((r) => r.hiker_id)).toEqual([jr1.hiker_id, jr2.hiker_id, jr3.hiker_id])
    })

    test("asking again after withdrawing applies the new details", async ({createActor, db}) => {
        const [host, hiker] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()

        await hiker.outings.joinRequest(outing.id, {role: "driver", seats_offered: 3})
        await hiker.outings.withdrawRequest(outing.id)

        const hostNotifications = await db.notificationsFor(host.hiker.id)
        expect(hostNotifications.map((n) => n.kind)).toEqual(["join_request_created", "join_request_withdrawn"])

        const again = await hiker.outings.joinRequest(outing.id, {role: "rider", seats_offered: 0, guests: 2})
        expect(again).toMatchObject({status: "requested", role: "rider", seats_offered: 0, guests: 2})
    })

    test("asking again after withdrawing goes to the back of the queue", async ({createActor}) => {
        const [host, first, second] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create()

        const jr1 = await first.outings.joinRequest(outing.id)
        const jr2 = await second.outings.joinRequest(outing.id)
        await first.outings.withdrawRequest(outing.id)
        const jr3 = await first.outings.joinRequest(outing.id)

        expect(time(jr3.requested_at)).toBeGreaterThan(time(jr1.requested_at))

        const pending = await host.outings.listRequests(outing.id)
        expect(ids(pending)).toEqual([jr2.id, jr1.id])

        const detail = await first.outings.detail(outing.id)
        expect(time(detail.my_request!.requested_at)).toBe(time(jr3.requested_at))
    })

    test("drivers lead the queue, and only the host can list it", async ({createActor}) => {
        const [host, rider1, rider2, driver] =
            await Promise.all([createActor(), createActor(), createActor(), createActor()])
        const outing = await host.outings.create()

        const j1 = await rider1.outings.joinRequest(outing.id)
        const j2 = await rider2.outings.joinRequest(outing.id)
        const j3 = await driver.outings.joinRequest(outing.id, {role: "driver", seats_offered: 2})

        const pending = await host.outings.listRequests(outing.id)
        expect(ids(pending)).toEqual([j3.id, j1.id, j2.id])

        await expect(rider2.outings.listRequests(outing.id)).rejects.toMatchObject({httpStatus: 403})

        const detail = await rider2.outings.detail(outing.id)
        expect(detail.waiting.map((w) => w.name))
            .toEqual([driver.hiker.name, rider1.hiker.name, rider2.hiker.name])
    })

    test("the host cannot ask to join their own outing", async ({createActor}) => {
        const host = await createActor()
        const outing = await host.outings.create()

        await expect(host.outings.joinRequest(outing.id)).rejects.toMatchObject({httpStatus: 400})
    })
})

test.describe("membership: the host's decisions", () => {

    test("an accepted hiker is on the roster and is notified", async ({createActor, db}) => {
        const [host, hiker] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()
        const jr = await hiker.outings.joinRequest(outing.id)

        await host.outings.acceptRequest(jr.id)

        const notifications = await db.notificationsFor(hiker.hiker.id)
        expect(notifications.map((n) => n.kind)).toEqual(["join_request_approved"])

        const detail = await hiker.outings.detail(outing.id)
        expect(detail.roster.map((m) => m.hiker_id)).toEqual([jr.hiker_id])
        expect(detail.my_request?.status).toBe("accepted")
    })

    test("a declined hiker is notified, emailed, and cannot ask again", async ({createActor, db}) => {
        const [host, hiker] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()
        const jr = await hiker.outings.joinRequest(outing.id)

        await host.outings.declineRequest(jr.id)

        const notifications = await db.notificationsFor(hiker.hiker.id)
        expect(notifications.map((n) => n.kind)).toEqual(["join_request_declined"])

        // The dispatcher sends the email on its own schedule.
        await expect.poll(async () => {
            const [first] = await db.notificationsFor(hiker.hiker.id)
            return first?.emailed_at ?? null
        }, {timeout: 10_000}).not.toBeNull()

        const detail = await hiker.outings.detail(outing.id)
        expect(detail.my_request?.status).toBe("declined")

        await expect(hiker.outings.joinRequest(outing.id)).rejects.toMatchObject({httpStatus: 409})
    })

    test("a removed member leaves the roster and cannot ask again", async ({createActor, db}) => {
        const [host, hiker] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()
        const jr = await hiker.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr.id)

        const before = await hiker.outings.detail(outing.id)
        expect(before.roster).toHaveLength(1)
        expect(before.my_request?.status).toBe("accepted")

        await host.outings.removeMember(jr.id)

        const notifications = await db.notificationsFor(hiker.hiker.id)
        expect(notifications.map((n) => n.kind)).toEqual(["join_request_approved", "member_removed"])

        const after = await hiker.outings.detail(outing.id)
        expect(after.roster).toHaveLength(0)
        expect(after.people_count).toBe(1)

        await expect(hiker.outings.joinRequest(outing.id)).rejects.toMatchObject({httpStatus: 409})

        const final = await hiker.outings.detail(outing.id)
        expect(final.my_request?.status).toBe("removed")
    })

    test("the list filters by status and history stays out of the default view", async ({createActor}) => {
        const host = await createActor()
        const members = await Promise.all(Array.from({length: 6}, () => createActor()))
        const outing = await host.outings.create(uniqueOuting({max_size: 10, host_seats: 4}))

        const jrs: JoinRequest[] = []
        for (const member of members) {
            jrs.push(await member.outings.joinRequest(outing.id))
        }
        const [declined1, declined2, removed1, removed2, pending1, pending2] = ids(jrs) as [string, string, string, string, string, string]

        expect(ids(await host.outings.listRequests(outing.id))).toEqual(ids(jrs))

        await host.outings.declineRequest(declined1)
        await host.outings.declineRequest(declined2)
        expect(ids(await host.outings.listRequests(outing.id, "declined"))).toEqual([declined1, declined2])

        await host.outings.acceptRequest(removed1)
        await host.outings.acceptRequest(removed2)
        await host.outings.removeMember(removed1)
        await host.outings.removeMember(removed2)
        expect(ids(await host.outings.listRequests(outing.id, "removed"))).toEqual([removed1, removed2])

        expect(ids(await host.outings.listRequests(outing.id))).toEqual([pending1, pending2])

        await expect(host.outings.listRequests(outing.id, "banana")).rejects.toMatchObject({httpStatus: 400})
    })
})

test.describe("membership: restoring a request", () => {

    test("restoring a declined request returns it to its original place", async ({createActor}) => {
        const [host, hiker, other] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create()
        const jr = await hiker.outings.joinRequest(outing.id)
        const jr2 = await other.outings.joinRequest(outing.id)

        const before = await host.outings.listRequests(outing.id)
        expect(ids(before)).toEqual([jr.id, jr2.id])
        const requestedAt = before.map((r) => r.requested_at)[0]

        await host.outings.declineRequest(jr.id)
        await expect(host.outings.acceptRequest(jr.id)).rejects.toMatchObject({httpStatus: 409})
        expect(ids(await host.outings.listRequests(outing.id))).toEqual([jr2.id])

        const restored = await host.outings.restoreRequest(jr.id)
        expect(restored.id).toBe(jr.id)

        const after = await host.outings.listRequests(outing.id)
        expect(ids(after)).toEqual([jr.id, jr2.id])
        expect(after.map((r) => r.status)).toEqual(["requested", "requested"])
        expect(after.map((r) => r.requested_at)[0]).toBe(requestedAt)
    })

    test("restoring a removed member returns them to the queue, not the roster", async ({createActor}) => {
        const [host, hiker, other] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create()
        const jr = await hiker.outings.joinRequest(outing.id)
        const jr2 = await other.outings.joinRequest(outing.id)

        const before = await host.outings.listRequests(outing.id, "requested")
        expect(ids(before)).toEqual([jr.id, jr2.id])
        const requestedAt = before.map((r) => r.requested_at)[0]

        await host.outings.acceptRequest(jr.id)
        await host.outings.removeMember(jr.id)

        const restored = await host.outings.restoreRequest(jr.id)
        expect(restored.id).toBe(jr.id)

        const after = await host.outings.listRequests(outing.id, "requested")
        expect(ids(after)).toEqual([jr.id, jr2.id])
        expect(after.map((r) => r.status)).toEqual(["requested", "requested"])
        expect(after.map((r) => r.requested_at)[0]).toBe(requestedAt)

        const detail = await host.outings.detail(outing.id)
        expect(detail.roster).toHaveLength(0)
    })

    test("only the host can restore, and a pending request cannot be removed", async ({createActor}) => {
        const [host, hiker, stranger] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create()
        const jr = await hiker.outings.joinRequest(outing.id)

        await expect(host.outings.removeMember(jr.id)).rejects.toMatchObject({httpStatus: 409})

        await host.outings.acceptRequest(jr.id)
        await host.outings.removeMember(jr.id)

        await expect(hiker.outings.restoreRequest(jr.id)).rejects.toMatchObject({httpStatus: 403})
        await expect(stranger.outings.restoreRequest(jr.id)).rejects.toMatchObject({httpStatus: 403})
    })
})

test.describe("membership: editing a pending request", () => {

    test("asking for more moves the request back and notifies the host", async ({createActor}) => {
        const [host, hiker] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()
        const jr = await hiker.outings.joinRequest(outing.id)

        const updated = await hiker.outings.editJoining(outing.id, {guests: 2})

        expect(time(updated.requested_at)).toBeGreaterThan(time(jr.requested_at))
        const inbox = await host.notifications.list()
        expect(inbox.unread_count).toBe(2)
        expect(inbox.notifications.filter((n) => n.kind === "join_request_updated")).toHaveLength(1)
    })

    test("asking for less keeps the request's place", async ({createActor}) => {
        const [host, hiker] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()
        const jr = await hiker.outings.joinRequest(outing.id, {role: "rider", guests: 2})

        const updated = await hiker.outings.editJoining(outing.id, {guests: 1})

        expect(time(updated.requested_at)).toBe(time(jr.requested_at))
    })

    test("switching to driver moves the request to the front", async ({createActor}) => {
        const [host, rider1, rider2, futureDriver] =
            await Promise.all([createActor(), createActor(), createActor(), createActor()])
        const outing = await host.outings.create()
        const j1 = await rider1.outings.joinRequest(outing.id)
        const j2 = await rider2.outings.joinRequest(outing.id)
        const j3 = await futureDriver.outings.joinRequest(outing.id)
        expect(ids(await host.outings.listRequests(outing.id))).toEqual([j1.id, j2.id, j3.id])

        await futureDriver.outings.editJoining(outing.id, {role: "driver", seats_offered: 2})

        expect(ids(await host.outings.listRequests(outing.id))).toEqual([j3.id, j1.id, j2.id])
    })

    test("an accepted request cannot be edited", async ({createActor}) => {
        const [host, hiker] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({max_size: 10, host_seats: 4}))
        const jr = await hiker.outings.joinRequest(outing.id, {role: "rider", guests: 2})
        await host.outings.acceptRequest(jr.id)

        await expect(hiker.outings.editJoining(outing.id, {note: "i can be driver"}))
            .rejects.toMatchObject({httpStatus: 409})
    })

    test("a hiker with no request has nothing to edit", async ({createActor}) => {
        const [host, hiker, stranger] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({max_size: 10, host_seats: 4}))
        await hiker.outings.joinRequest(outing.id, {role: "rider", guests: 2})

        await expect(stranger.outings.editJoining(outing.id, {note: "i can be driver"}))
            .rejects.toMatchObject({httpStatus: 404})
    })
})

test.describe("joining as a driver: seats must cover the party plus one", ()=>{
    const tooFewSeats= [
        {seats_offered:1, guests:0},
        {seats_offered:4, guests:3},
    ]

    for (const {seats_offered, guests} of tooFewSeats){
        test(`a driver offering ${seats_offered} seats with ${guests} guests is refused`, async({createActor})=>{
            const [host, driver] = await Promise.all([createActor(), createActor()])
            const outing = await host.outings.create()
            const req = driver.outings.joinRequest(outing.id, defaultJoinRequest({role:"driver",seats_offered, guests}))
            await expect(req).rejects.toMatchObject({httpStatus:400})
        })
    }
    const enoughSeats = [
        {seats_offered: 2, guests: 0},
        {seats_offered: 5, guests: 3},
    ]
    for (const {seats_offered, guests} of enoughSeats) {
        test(`a driver offering ${seats_offered} seats with ${guests} guests can ask to join`, async ({createActor}) => {
            const [host, driver] = await Promise.all([createActor(), createActor()])
            const outing = await host.outings.create()

            const jr = await driver.outings.joinRequest(outing.id, defaultJoinRequest({role: "driver", seats_offered, guests}))

            expect(jr).toMatchObject({role: "driver", seats_offered, guests, status: "requested"})
        })
    }
})
