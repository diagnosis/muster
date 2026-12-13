import {randomUUID} from "node:crypto";
import {test, expect} from "@fixtures/index";
import {HikersApi} from "@api/hikers";

const HOUR = 60 * 60 * 1000

test.describe("hiker card", () => {

    test("a new hiker's card shows the public fields and nothing private", async ({createActor}) => {
        const hiker = await createActor({experience: "intermediate", bio: "cold brew", home_area: "serik"})
        const viewer = await createActor()

        const card = await viewer.hikers.card(hiker.hiker.id)

        expect(card).toEqual({
            id: hiker.hiker.id,
            name: hiker.hiker.name,
            experience: "intermediate",
            home_area: "serik",
            bio: "cold brew",
            hosted_count: 0,
            went_count: 0,
            member_since: expect.any(String),
            can_dm: false,
        })
        for (const secret of ["email", "gender", "verified_at", "password_hash", "created_at"]) {
            expect(card).not.toHaveProperty(secret)
        }
    })

    test("a signed-out caller gets 401", async ({createActor, newApiContext}) => {
        const hiker = await createActor()
        const anonymous = await newApiContext()

        await expect(new HikersApi(anonymous).card(hiker.hiker.id)).rejects.toMatchObject({httpStatus: 401})
    })

    test("an unknown hiker is 404", async ({createActor}) => {
        const viewer = await createActor()

        await expect(viewer.hikers.card(randomUUID())).rejects.toMatchObject({httpStatus: 404})
    })

    test("the counts cover past outings only, and never cancelled ones", async ({createActor, db}) => {
        const [host, hiker, viewer] = await Promise.all([createActor(), createActor(), createActor()])
        const twoDaysAgo = new Date(Date.now() - 48 * HOUR)
        const dayAgo = new Date(Date.now() - 24 * HOUR)

        // past and attended: counts for both
        const past = await host.outings.create()
        const jr = await hiker.outings.joinRequest(past.id)
        await host.outings.acceptRequest(jr.id)
        await db.setOutingTimes(past.id, twoDaysAgo, dayAgo)

        // upcoming and attended: counts for nobody yet
        const upcoming = await host.outings.create()
        const jr2 = await hiker.outings.joinRequest(upcoming.id)
        await host.outings.acceptRequest(jr2.id)

        // past but cancelled: counts for nobody
        const cancelled = await host.outings.create()
        await host.outings.cancel(cancelled.id)
        await db.setOutingTimes(cancelled.id, twoDaysAgo, dayAgo)

        expect(await viewer.hikers.card(host.hiker.id)).toMatchObject({hosted_count: 1, went_count: 0})
        expect(await viewer.hikers.card(hiker.hiker.id)).toMatchObject({hosted_count: 0, went_count: 1})
    })
})
