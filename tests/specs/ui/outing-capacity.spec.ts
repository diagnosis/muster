
import {test, expect} from "@fixtures/index";
import {defaultJoinRequest, uniqueOuting} from "@data/outings";
import {CAPACITY_NOTE} from "@data/copy";

test.describe("capacity notes", ()=>{
    test("room available", async({createActor, detailsPage})=>{
        const host = await createActor()
        const outing = await host.outings.create(uniqueOuting({host_seats:4, max_size:6}))
        await detailsPage.goto(outing.id)
        await expect(detailsPage.capacity).toHaveText("1 going · 3 of 4 spots left")
        await expect(detailsPage.capacityNote).toBeHidden()
    })

    test("Full", async({createActor, detailsPage})=>{
        const [host, member] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({host_seats:2, max_size:2}))
        const jr = await member.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr.id)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.capacity).toHaveText("2 going · 0 of 2 spots left")
        await expect(detailsPage.capacityNote).toHaveText(CAPACITY_NOTE.full)
    })

    test("No seats left", async({createActor, detailsPage}) => {
        const [host, member] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({host_seats:2, max_size:6}))
        const jr = await member.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr.id)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.capacity).toHaveText("2 going · 0 of 2 spots left")
        await expect(detailsPage.capacityNote).toHaveText(CAPACITY_NOTE.no_seats_left)
    })

    test("Seats short after a driver drops", async ({createActor, detailsPage})=>{
        const [host, m1, m2, m3, driver] = await Promise.all([createActor(), createActor(), createActor(), createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({max_size:8, host_seats:2}))
        const jrDriver = await driver.outings.joinRequest(outing.id, defaultJoinRequest({role:"driver", seats_offered:4}))
        const [jr1, jr2, jr3] = await Promise.all([m1.outings.joinRequest(outing.id), m2.outings.joinRequest(outing.id), m3.outings.joinRequest(outing.id)])
        await host.outings.acceptRequest(jrDriver.id)
        await Promise.all([
            host.outings.acceptRequest(jr1.id),
            host.outings.acceptRequest(jr2.id),
            host.outings.acceptRequest(jr3.id),
        ])
        await driver.outings.withdrawRequest(outing.id)

        await detailsPage.goto(outing.id)
        await expect(detailsPage.capacity).toHaveText("4 going · 0 of 2 spots left")
        await expect(detailsPage.capacityNote).toHaveText(CAPACITY_NOTE.seats_short_2)
    })

    test("Short by exactly one", async({createActor, detailsPage})=>{
        const host = await createActor()
        const outing = await host.outings.create(uniqueOuting({max_size:2, host_seats:0}))

        await detailsPage.goto(outing.id)
        await expect(detailsPage.capacity).toHaveText("1 going · 0 of 0 spots left")
        await expect(detailsPage.capacityNote).toHaveText(CAPACITY_NOTE.seats_short_1)
    })

    test("Full and Short", async({createActor, detailsPage})=>{
        const [host, driver1, rider, driver2] = await Promise.all([createActor(), createActor(), createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({max_size:3, host_seats:0}))
        // driver1 and a rider join: 3 people, 3 seats
        const jr1 = await driver1.outings.joinRequest(outing.id, defaultJoinRequest({role:"driver", seats_offered:3}))
        await host.outings.acceptRequest(jr1.id)
        const jr2 = await rider.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr2.id)
        // driver1 leaves and takes the seats; driver2 brings only 2: 3 people, 2 seats
        await driver1.outings.withdrawRequest(outing.id)
        const jr3 = await driver2.outings.joinRequest(outing.id, defaultJoinRequest({role:"driver", seats_offered:2}))
        await host.outings.acceptRequest(jr3.id)

        await detailsPage.goto(outing.id)
        await expect(detailsPage.capacity).toHaveText("3 going · 0 of 2 spots left")
        await expect(detailsPage.capacityNote).toHaveText(CAPACITY_NOTE.full)
    })

    test("Shortage resolved", async({createActor, detailsPage, page})=>{
        const [host, m1, m2, m3, driver] = await Promise.all([createActor(), createActor(), createActor(), createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({max_size:8, host_seats:2}))
        const jrDriver = await driver.outings.joinRequest(outing.id, defaultJoinRequest({role:"driver", seats_offered:4}))
        const [jr1, jr2, jr3] = await Promise.all([m1.outings.joinRequest(outing.id), m2.outings.joinRequest(outing.id), m3.outings.joinRequest(outing.id)])
        await host.outings.acceptRequest(jrDriver.id)
        await Promise.all([
            host.outings.acceptRequest(jr1.id),
            host.outings.acceptRequest(jr2.id),
            host.outings.acceptRequest(jr3.id),
        ])
        await driver.outings.withdrawRequest(outing.id)

        await detailsPage.goto(outing.id)
        await expect(detailsPage.capacity).toHaveText("4 going · 0 of 2 spots left")
        await expect(detailsPage.capacityNote).toHaveText(CAPACITY_NOTE.seats_short_2)

        const newDriver = await createActor()
        const jrNewDriver = await newDriver.outings.joinRequest(outing.id, defaultJoinRequest({role:"driver", seats_offered:4}))
        await host.outings.acceptRequest(jrNewDriver.id)
        await page.reload({waitUntil:"domcontentloaded"})
        await expect(detailsPage.capacity).toHaveText("5 going · 1 of 6 spots left")
        await expect(detailsPage.capacityNote).toBeHidden()
    })
})

test.describe("waiting list", ()=>{

    test("Nobody is waiting", async({createActor, detailsPage, loginAs})=>{
        const host = await createActor();
        const viewer = await createActor()
        const outing = await host.outings.create(uniqueOuting())

        await loginAs(viewer)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.waitingNames).toBeHidden()
        await expect(detailsPage.waitingHeading).toBeHidden()
    })

    test("Guest sees no waiting list", async({createActor, detailsPage})=>{
        const [host, h1, h2] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({max_size:6}))
        await Promise.all([h1.outings.joinRequest(outing.id), h2.outings.joinRequest(outing.id)])

        await detailsPage.goto(outing.id)
        await expect(detailsPage.waitingNames).toBeHidden()
        await expect(detailsPage.waitingHeading).toBeHidden()
    })

    test("Up to 3 waiting are all named", async({createActor, detailsPage, loginAs})=>{
        const [host, h1, h2, h3] = await Promise.all([createActor(), createActor(), createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting())
        await h1.outings.joinRequest(outing.id)
        await h2.outings.joinRequest(outing.id)
        await h3.outings.joinRequest(outing.id)

        await loginAs(h1)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.waitingHeading).toHaveText("Waiting (3)")
        await expect(detailsPage.waitingNames.getByRole('link')).toHaveText([h1.hiker.name, h2.hiker.name, h3.hiker.name])
        await expect(detailsPage.seeAllWaiting).toBeHidden()
    })

    test("More than 3 are summarised", async({createActor, loginAs, detailsPage})=>{
        const [host, h1, h2, h3, h4] = await Promise.all([createActor(), createActor(), createActor(), createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting())
        await h1.outings.joinRequest(outing.id)
        await h2.outings.joinRequest(outing.id)
        await h3.outings.joinRequest(outing.id)
        await h4.outings.joinRequest(outing.id)

        await loginAs(h1)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.waitingHeading).toHaveText("Waiting (4)")
        await expect(detailsPage.waitingNames.getByRole('link')).toHaveText([h1.hiker.name, h2.hiker.name, h3.hiker.name])
        await expect(detailsPage.waitingNames).toContainText("and 1 more")
        await expect(detailsPage.seeAllWaiting).toBeVisible()
    })


    test("The modal lists everyone in order", async({createActor, loginAs, detailsPage})=>{
        const [host, h1, h2, h3, d1] = await Promise.all([createActor(), createActor(), createActor(), createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting())
        await h1.outings.joinRequest(outing.id)
        await h2.outings.joinRequest(outing.id, defaultJoinRequest({guests:1}))
        await h3.outings.joinRequest(outing.id)
        await d1.outings.joinRequest(outing.id, defaultJoinRequest({role:"driver", seats_offered:3}))
        await loginAs(h1)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.waitingHeading).toHaveText("Waiting (4)")
        await expect(detailsPage.waitingNames.getByRole('link')).toHaveText([d1.hiker.name, h1.hiker.name, h2.hiker.name])
        await expect(detailsPage.waitingPosition).toHaveText("You're 2nd of 4 — drivers go first, then in the order people asked.")
        await detailsPage.seeAllWaiting.click()
        await expect(detailsPage.modal.waitingRows.getByRole("link")).toHaveText([d1.hiker.name, h1.hiker.name, h2.hiker.name, h3.hiker.name])
        await expect(detailsPage.modal.myWaitingRow).toHaveCount(1)
        await expect(detailsPage.modal.myWaitingRow).toContainText("(you)")
        await expect(detailsPage.modal.myWaitingRow).toContainText(h1.hiker.name)
        await expect(detailsPage.modal.waitingRows.filter({ hasText: d1.hiker.name })).toContainText("Driver · 3 seats")
        await expect(detailsPage.modal.waitingRows.filter({ hasText: h2.hiker.name })).toContainText("+1 guest")
    })

    test("No position for someone not waiting", async({createActor, loginAs, detailsPage})=>{
        const [host, h1, outsider] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting())
        await h1.outings.joinRequest(outing.id)

        await loginAs(outsider)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.waitingHeading).toHaveText("Waiting (1)")
        await expect(detailsPage.waitingPosition).toBeHidden()
    })





})