import {test, expect} from "@fixtures/index";
import {uniqueOuting} from "@data/outings";
import {OutingsApi} from "@api/outings";
import {Outing} from "@api/types";

// The browse list is paginated and other tests park outings at the front too,
// so follow next_cursor until the outing turns up.
async function findOnBrowse(outings: OutingsApi, outingId: string): Promise<Outing | undefined> {
    let after: string | undefined
    for (let page = 0; page < 20; page++) {
        const result = await outings.list(after ? {limit: 50, after} : {limit: 50})
        const found = result.items.find((o) => o.id === outingId)
        if (found || !result.next_cursor) return found
        after = result.next_cursor
    }
    return undefined
}

test.describe("capacity at accept", () => {

    test("a rider with a guest is refused when the group would pass the maximum", async ({createActor}) => {
        const [host, hiker] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({max_size: 2, host_seats: 4}))

        const jr = await hiker.outings.joinRequest(outing.id, {role: "rider", guests: 1})
        expect(jr.status).toBe("requested")

        await expect(host.outings.acceptRequest(jr.id)).rejects.toMatchObject({httpStatus: 409})
    })

    test("a single rider takes the last spot", async ({createActor}) => {
        const [host, hiker] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({max_size: 2, host_seats: 4}))
        const jr = await hiker.outings.joinRequest(outing.id)

        await host.outings.acceptRequest(jr.id)

        const detail = await hiker.outings.detail(outing.id)
        expect(detail.my_request?.status).toBe("accepted")
        expect(detail).toMatchObject({people_count: 2, spots_left: 0})
    })

    test("a driver is refused at a full outing, whatever seats they bring", async ({createActor}) => {
        const [host, rider, driver] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({max_size: 2, host_seats: 4}))
        const riderRequest = await rider.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(riderRequest.id)

        const driverRequest = await driver.outings.joinRequest(outing.id, {role: "driver", seats_offered: 4})

        await expect(host.outings.acceptRequest(driverRequest.id)).rejects.toMatchObject({httpStatus: 409})
    })

    test("a driver is accepted while there is room, and their seats are added", async ({createActor}) => {
        const [host, driver] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({max_size: 2, host_seats: 4}))
        const jr = await driver.outings.joinRequest(outing.id, {role: "driver", seats_offered: 4})

        await host.outings.acceptRequest(jr.id)

        const detail = await driver.outings.detail(outing.id)
        expect(detail.my_request?.status).toBe("accepted")
        // host's 4 seats + the driver's 4
        expect(detail).toMatchObject({people_count: 2, seat_capacity: 8})
    })

    test("guests take spots: a rider with two guests fills an outing of four", async ({createActor}) => {
        const [host, rider] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({max_size: 4, host_seats: 4}))
        const jr = await rider.outings.joinRequest(outing.id, {role: "rider", guests: 2})

        await host.outings.acceptRequest(jr.id)

        const detail = await rider.outings.detail(outing.id)
        expect(detail.my_request?.status).toBe("accepted")
        expect(detail).toMatchObject({people_count: 4, spots_left: 0})
    })

    test("a rider is refused when the host offers no seats", async ({createActor}) => {
        const [host, rider] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({max_size: 4, host_seats: 0}))
        const jr = await rider.outings.joinRequest(outing.id)

        await expect(host.outings.acceptRequest(jr.id)).rejects.toMatchObject({httpStatus: 409})
    })

    test("two accepts racing for the last spot: one wins, the other gets 409", async ({createActor})=>{
        const [host, hiker1, hiker2] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({max_size:2, host_seats:2}))
        const j1 = await hiker1.outings.joinRequest(outing.id)
        const j2 = await hiker2.outings.joinRequest(outing.id)
        const res = await Promise.allSettled([host.outings.acceptRequest(j1.id), host.outings.acceptRequest(j2.id)])

        const accepted = res.filter(r => r.status === "fulfilled")
        const refused = res.filter((r => r.status === "rejected"))

        expect(accepted).toHaveLength(1)
        expect(refused).toHaveLength(1)
        expect(refused[0]).toMatchObject({reason: {httpStatus: 409}})
    })
})

test.describe("capacity on the browse list", () => {

    test("each outing carries its capacity, for a logged-out viewer", async ({createActor, db, request}) => {
        const [host, rider, driver, waiter] =
            await Promise.all([createActor(), createActor(), createActor(), createActor()])

        // Outing 1: max 6, host seats 4. An accepted rider with a guest,
        // an accepted driver with 2 seats, and one request still waiting.
        const o1 = await host.outings.create(uniqueOuting({max_size: 6, host_seats: 4}))
        const riderRequest = await rider.outings.joinRequest(o1.id, {role: "rider", guests: 1})
        const driverRequest = await driver.outings.joinRequest(o1.id, {role: "driver", seats_offered: 2})
        await waiter.outings.joinRequest(o1.id)
        await host.outings.acceptRequest(riderRequest.id)
        await host.outings.acceptRequest(driverRequest.id)

        // Outing 2: max 6, host seats 2. Nobody asked.
        const o2 = await host.outings.create(uniqueOuting({max_size: 6, host_seats: 2}))

        await db.moveToFront(o1.id, o2.id)
        const anonymous = new OutingsApi(request)

        // host + rider + guest + driver = 4 people; 4 + 2 = 6 seats; min(6, 6) - 4 = 2 spots
        const listed1 = await findOnBrowse(anonymous, o1.id)
        expect(listed1?.capacity).toEqual({
            people_count: 4, seat_capacity: 6, seats_short: 0, spots_left: 2, waiting_count: 1,
        })

        // the host alone: 2 seats, 1 spot
        const listed2 = await findOnBrowse(anonymous, o2.id)
        expect(listed2?.capacity).toEqual({
            people_count: 1, seat_capacity: 2, seats_short: 0, spots_left: 1, waiting_count: 0,
        })
    })
})
