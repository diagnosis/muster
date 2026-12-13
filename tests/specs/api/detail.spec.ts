import {test, expect} from "@fixtures/index";
import {uniqueOuting} from "@data/outings";
import {OutingsApi} from "@api/outings";

test.describe("outing detail", () => {

    test("an anonymous viewer gets the host and the numbers, and no other names", async ({createActor, request}) => {
        const [host, rider] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({host_seats: 2}))
        const jr = await rider.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr.id)

        const detail = await new OutingsApi(request).detail(outing.id)

        expect(JSON.stringify(detail)).not.toContain(rider.hiker.name)
        expect(detail.host.name).toBe(host.hiker.name)
        expect(detail.roster).toEqual([])
        expect(detail.waiting).toEqual([])
        expect(detail.withdrawn).toEqual([])
        expect(detail.my_request).toBeUndefined()
        expect(detail).toMatchObject({seat_capacity: 2, people_count: 2, seats_short: 0, spots_left: 0})
    })

    test("an outing nobody joined has an empty roster, not a missing one", async ({createActor}) => {
        const host = await createActor()
        const outing = await host.outings.create()

        const detail = await host.outings.detail(outing.id)

        expect(detail.roster).toEqual([])
    })

    test("taking the host's seats away shows up as a shortage", async ({createActor}) => {
        const host = await createActor()
        const outing = await host.outings.create()

        await host.outings.update(outing.id, {host_seats: 0})

        const detail = await host.outings.detail(outing.id)
        expect(detail).toMatchObject({seats_short: 1, spots_left: 0})
    })

    test("the waiting and withdrawn lists depend on who is looking", async ({createActor, request}) => {
        const [host, waiting1, waiting2, withdrew, stranger] =
            await Promise.all([createActor(), createActor(), createActor(), createActor(), createActor()])
        const outing = await host.outings.create()
        await waiting1.outings.joinRequest(outing.id)
        await waiting2.outings.joinRequest(outing.id)
        await withdrew.outings.joinRequest(outing.id)
        await withdrew.outings.withdrawRequest(outing.id)

        const asStranger = await stranger.outings.detail(outing.id)
        expect(asStranger.waiting).toMatchObject([
            {name: waiting1.hiker.name, role: "rider"},
            {name: waiting2.hiker.name},
        ])
        expect(asStranger.withdrawn).toMatchObject([{name: withdrew.hiker.name}])

        const asAnonymous = await new OutingsApi(request).detail(outing.id)
        expect(asAnonymous.waiting).toEqual([])
        expect(asAnonymous.withdrawn).toEqual([])

        const asWaiting1 = await waiting1.outings.detail(outing.id)
        expect(asWaiting1.waiting.map((w) => w.is_me)).toEqual([true, false])
    })

    test("waiting rows carry role, seats, guests and is_me, drivers first", async ({createActor}) => {
        const [host, driver, rider] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create()
        // The rider asks first; the driver still leads the queue.
        await rider.outings.joinRequest(outing.id, {role: "rider", guests: 2})
        await driver.outings.joinRequest(outing.id, {role: "driver", seats_offered: 3})

        const asRider = await rider.outings.detail(outing.id)
        expect(asRider.waiting).toEqual([
            {hiker_id: driver.hiker.id, name: driver.hiker.name, role: "driver", seats_offered: 3, guests: 0, is_me: false},
            {hiker_id: rider.hiker.id, name: rider.hiker.name, role: "rider", seats_offered: 0, guests: 2, is_me: true},
        ])

        const asHost = await host.outings.detail(outing.id)
        expect(asHost.waiting.map((w) => w.is_me)).toEqual([false, false])
    })
})
