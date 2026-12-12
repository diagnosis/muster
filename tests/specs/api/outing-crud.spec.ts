import {test, expect} from "@fixtures/index";
import {uniqueOuting} from "@data/outings";
import {CreateOutingInput, Difficulty, UpdateOutingInput} from "@api/types";
import {at, hoursFromNowISO, ms, plusHours} from "@utils/date";

test.describe("creating an outing", () => {

    const refused: Array<{name: string, input: () => Partial<CreateOutingInput>, message?: string}> = [
        {
            name: "a start less than 24 hours away",
            input: () => ({starts_at: hoursFromNowISO(1)}),
            message: "outing has to be at least 24 hours in advance",
        },
        {name: "a group of 1", input: () => ({max_size: 1}), message: "group size has to be between 2 and 50"},
        {name: "a group of 51", input: () => ({max_size: 51}), message: "group size has to be between 2 and 50"},
        {
            name: "an unknown difficulty",
            input: () => ({difficulty: "extreme" as Difficulty}),
            message: "invalid difficulty input",
        },
        {name: "an end before the start", input: () => ({starts_at: at(3, 6), ends_at: at(2, 18)})},
        {name: "an end equal to the start", input: () => ({starts_at: at(3, 6), ends_at: at(3, 6)})},
        {name: "an outing longer than 14 days", input: () => ({starts_at: at(3, 6), ends_at: at(17, 8)})},
        {
            name: "clear_ends_at, which only exists on update",
            input: () => ({clear_ends_at: true} as Partial<CreateOutingInput>),
        },
    ]
    for (const {name, input, message} of refused) {
        test(`${name} is refused`, async ({createActor}) => {
            const host = await createActor()

            await expect(host.outings.create(uniqueOuting(input()))).rejects.toMatchObject({
                httpStatus: 400,
                ...(message ? {apiErrorDetails: {message}} : {}),
            })
        })
    }

    test("a group of 50 is allowed", async ({createActor}) => {
        const host = await createActor()

        const outing = await host.outings.create(uniqueOuting({max_size: 50}))

        expect(outing.max_size).toBe(50)
    })

    test("with no end time, ends_at is null", async ({createActor}) => {
        const host = await createActor()

        const outing = await host.outings.create(uniqueOuting({starts_at: at(3, 6)}))

        expect(outing.ends_at).toBeNull()
    })

    test("with an end time, ends_at comes back as sent", async ({createActor}) => {
        const host = await createActor()
        const end = at(3, 18)

        const outing = await host.outings.create(uniqueOuting({starts_at: at(3, 6), ends_at: end}))

        expect(ms(outing.ends_at)).toBe(ms(end))
    })
})

test.describe("updating an outing", () => {

    test("a patch changes the fields sent and leaves the rest", async ({createActor}) => {
        const host = await createActor()
        const outing = await host.outings.create()

        const updated = await host.outings.update(outing.id, {title: "Mt. Townsend", max_size: 4})

        expect(updated).toMatchObject({
            id: outing.id,
            title: "Mt. Townsend",
            max_size: 4,
            host_seats: outing.host_seats,
            destination: outing.destination,
        })
    })

    test("someone who is not the host is refused", async ({createActor}) => {
        const [host, outsider] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()

        await expect(outsider.outings.update(outing.id, {title: "recep in the house"}))
            .rejects.toMatchObject({httpStatus: 403})
    })

    test("a cancelled outing cannot be updated", async ({createActor}) => {
        const host = await createActor()
        const outing = await host.outings.create()
        await host.outings.cancel(outing.id)

        await expect(host.outings.update(outing.id, {title: "Mt. Townsend", max_size: 4}))
            .rejects.toMatchObject({httpStatus: 409})
    })

    test("the start cannot be moved to less than 12 hours away", async ({createActor}) => {
        const host = await createActor()
        const outing = await host.outings.create()

        await expect(host.outings.update(outing.id, {starts_at: hoursFromNowISO(1)}))
            .rejects.toMatchObject({httpStatus: 400})
    })

    test("members and pending requesters are told about the update; the host is not", async ({createActor, db}) => {
        const [host, driver, rider, pending1, pending2, late] = await Promise.all(
            [createActor(), createActor(), createActor(), createActor(), createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({max_size: 8, host_seats: 3}))
        const jr1 = await driver.outings.joinRequest(outing.id, {role: "driver", seats_offered: 4, guests: 0})
        const jr2 = await rider.outings.joinRequest(outing.id, {role: "rider", seats_offered: 0, guests: 2})
        const jr3 = await pending1.outings.joinRequest(outing.id, {role: "rider", seats_offered: 0, guests: 1})
        const jr4 = await pending2.outings.joinRequest(outing.id, {role: "rider", seats_offered: 0, guests: 0})
        await host.outings.acceptRequest(jr1.id)
        await host.outings.acceptRequest(jr2.id)

        const updated = await host.outings.update(outing.id, {title: "updated title", host_seats: 4, difficulty: "hard"})

        // The host has the four join requests, all carrying the old title, and no update notice.
        const hostBefore = await db.notificationsFor(host.hiker.id)
        expect(hostBefore.map((n) => n.kind)).toEqual(Array(4).fill("join_request_created"))
        expect(hostBefore.map((n) => n.payload["outing_title"])).toEqual(Array(4).fill(outing.title))

        // A request made after the update carries the new title.
        await late.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr3.id)
        await host.outings.acceptRequest(jr4.id)
        const hostAfter = await db.notificationsFor(host.hiker.id)
        expect(hostAfter).toHaveLength(5)
        expect(hostAfter[4]?.payload["outing_title"]).toBe(updated.title)

        // Members were accepted first, then told. Pending requesters were told first, then accepted.
        for (const member of [driver, rider]) {
            const rows = await db.notificationsFor(member.hiker.id)
            expect(rows.map((n) => n.kind)).toEqual(["join_request_approved", "outing_updated"])
            expect(rows[1]?.payload["outing_title"]).toBe(updated.title)
        }
        for (const requester of [pending1, pending2]) {
            const rows = await db.notificationsFor(requester.hiker.id)
            expect(rows.map((n) => n.kind)).toEqual(["outing_updated", "join_request_approved"])
            expect(rows[0]?.payload["outing_title"]).toBe(updated.title)
        }
    })
})

test.describe("updating an outing's times", () => {

    const refused: Array<{name: string, patch: () => UpdateOutingInput}> = [
        {name: "a start moved past the existing end", patch: () => ({starts_at: at(4, 8)})},
        {name: "an end moved before the existing start", patch: () => ({ends_at: at(2, 18)})},
        {name: "an end pushed past 14 days", patch: () => ({ends_at: at(17, 8)})},
    ]
    for (const {name, patch} of refused) {
        test(`${name} is refused`, async ({createActor}) => {
            const host = await createActor()
            const outing = await host.outings.create(uniqueOuting({starts_at: at(3, 6), ends_at: at(3, 18)}))

            await expect(host.outings.update(outing.id, patch())).rejects.toMatchObject({httpStatus: 400})
        })
    }

    test("a new end is saved, and a later patch that does not mention it leaves it alone", async ({createActor}) => {
        const host = await createActor()
        const outing = await host.outings.create(uniqueOuting({starts_at: at(3, 6), ends_at: at(3, 18)}))
        const newEnd = at(10, 9)

        const moved = await host.outings.update(outing.id, {ends_at: newEnd})
        expect(ms(moved.ends_at)).toBe(ms(newEnd))

        const retitled = await host.outings.update(outing.id, {title: "updated"})
        expect(retitled.title).toBe("updated")
        expect(ms(retitled.ends_at)).toBe(ms(newEnd))
    })

    const shifts = [
        {name: "a few hours later", start: () => at(3, 10), end: () => at(3, 20)},
        {name: "three weeks later", start: () => at(25, 8), end: () => at(25, 20)},
    ]
    for (const {name, start, end} of shifts) {
        test(`start and end can move together, ${name}`, async ({createActor}) => {
            const host = await createActor()
            const outing = await host.outings.create(uniqueOuting({starts_at: at(3, 6), ends_at: at(3, 18)}))
            const newStart = start()
            const newEnd = end()

            const updated = await host.outings.update(outing.id, {starts_at: newStart, ends_at: newEnd})

            expect(ms(updated.starts_at)).toBe(ms(newStart))
            expect(ms(updated.ends_at)).toBe(ms(newEnd))
        })
    }

    test("a refused patch with the start after the end changes nothing", async ({createActor}) => {
        const host = await createActor()
        const originalStart = at(3, 6)
        const originalEnd = at(4, 4)
        const outing = await host.outings.create(uniqueOuting({starts_at: originalStart, ends_at: originalEnd}))

        await expect(host.outings.update(outing.id, {starts_at: at(24, 6), ends_at: at(23, 20)}))
            .rejects.toMatchObject({httpStatus: 400})

        const detail = await host.outings.detail(outing.id)
        expect(ms(detail.outing.starts_at)).toBe(ms(originalStart))
        expect(ms(detail.outing.ends_at)).toBe(ms(originalEnd))
    })

    test("exactly 14 days is allowed; one hour more is refused", async ({createActor}) => {
        const host = await createActor()
        const outing = await host.outings.create(uniqueOuting({starts_at: at(3, 6), ends_at: at(3, 18)}))
        const start = at(5, 6)

        const updated = await host.outings.update(outing.id, {starts_at: start, ends_at: plusHours(start, 14 * 24)})
        expect(ms(updated.ends_at)).toBe(ms(plusHours(start, 14 * 24)))

        await expect(host.outings.update(outing.id, {starts_at: start, ends_at: plusHours(start, 14 * 24 + 1)}))
            .rejects.toMatchObject({httpStatus: 400})
    })

    test("an end time can be added to an outing that had none", async ({createActor}) => {
        const host = await createActor()
        const outing = await host.outings.create(uniqueOuting({starts_at: at(3, 6)}))
        const before = await host.outings.detail(outing.id)
        expect(before.outing).toMatchObject({ends_at: null, phase: "upcoming"})
        const end = at(3, 18)

        const updated = await host.outings.update(outing.id, {ends_at: end, clear_ends_at: false})

        expect(ms(updated.ends_at)).toBe(ms(end))
        expect(updated.phase).toBe("upcoming")
    })

    test("clear_ends_at wins when an end time is sent with it", async ({createActor}) => {
        const host = await createActor()
        const outing = await host.outings.create(uniqueOuting({starts_at: at(3, 6), ends_at: at(3, 22)}))

        await host.outings.update(outing.id, {clear_ends_at: true, ends_at: at(3, 20)})

        const detail = await host.outings.detail(outing.id)
        expect(detail.outing.ends_at).toBeNull()
    })
})

test.describe("cancelling an outing", () => {

    test("an outing cannot be cancelled twice", async ({createActor}) => {
        const host = await createActor()
        const outing = await host.outings.create()
        await host.outings.cancel(outing.id)

        await expect(host.outings.cancel(outing.id)).rejects.toMatchObject({httpStatus: 409})
    })

    test("members and pending requesters are told; the host is not", async ({createActor, db}) => {
        const [host, driver, rider, pending] =
            await Promise.all([createActor(), createActor(), createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({max_size: 6, host_seats: 3}))
        const jr1 = await driver.outings.joinRequest(outing.id, {role: "driver", seats_offered: 3, guests: 0})
        const jr2 = await rider.outings.joinRequest(outing.id, {role: "rider", seats_offered: 0, guests: 1})
        await pending.outings.joinRequest(outing.id, {role: "rider", seats_offered: 0, guests: 1})
        await host.outings.acceptRequest(jr1.id)
        await host.outings.acceptRequest(jr2.id)

        await host.outings.cancel(outing.id)

        const kindsFor = async (hikerId: string) => (await db.notificationsFor(hikerId)).map((n) => n.kind)
        expect(await kindsFor(driver.hiker.id)).toEqual(["join_request_approved", "outing_cancelled"])
        expect(await kindsFor(rider.hiker.id)).toEqual(["join_request_approved", "outing_cancelled"])
        expect(await kindsFor(pending.hiker.id)).toEqual(["outing_cancelled"])
        expect(await kindsFor(host.hiker.id)).toEqual(Array(3).fill("join_request_created"))
    })
})
