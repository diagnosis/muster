import {test, expect} from "@fixtures/index"
import {MY_OUTINGS_EMPTY, OUTING_LABEL} from "@data/copy";
import {uniqueOuting} from "@data/outings";
import {hoursFromNowISO} from "@utils/date";


test.describe("My outings", ()=>{

    test("An empty list offers to create", async({createActor, loginAs, myOutings})=>{
        const hiker = await createActor()
        await loginAs(hiker)
        await myOutings.goto()
        await expect(myOutings.createLink).toBeVisible()
        await expect(myOutings.emptyText).toHaveText(MY_OUTINGS_EMPTY)
        await expect(myOutings.tabCount("Upcoming")).toHaveText("0")
    })

    test("A host's outing is labelled as hosting", async({createActor, loginAs, myOutings})=>{
        const host = await createActor()
        const outing = await host.outings.create()
        await loginAs(host)
        await myOutings.goto()
        await expect(myOutings.tabCount("Upcoming")).toHaveText("1")
        await expect(myOutings.cardByTitle(outing.title).outingLabel).toHaveText(OUTING_LABEL.hosting)
    })

    test("Going and asked are labelled apart", async({createActor, loginAs, myOutings})=>{
        const [host, hiker] = await Promise.all([createActor(), createActor()])
        const accepted = await host.outings.create(uniqueOuting({host_seats:2, max_size:6}))
        const jr = await hiker.outings.joinRequest(accepted.id)
        await host.outings.acceptRequest(jr.id)
        const pending = await host.outings.create()
        await hiker.outings.joinRequest(pending.id)

        await loginAs(hiker)
        await myOutings.goto()
        await expect(myOutings.cardByTitle(accepted.title).outingLabel).toHaveText(OUTING_LABEL.going)
        await expect(myOutings.cardByTitle(pending.title).outingLabel).toHaveText(OUTING_LABEL.asked)
    })

    test("Declined and withdrawn outings are not listed", async({createActor, loginAs, myOutings})=>{
        const [host, hiker] = await Promise.all([createActor(), createActor()])
        const declined = await host.outings.create()
        await host.outings.declineRequest((await hiker.outings.joinRequest(declined.id)).id)
        const withdrawn = await host.outings.create()
        const jr = await hiker.outings.joinRequest(withdrawn.id)
        await hiker.outings.withdrawRequest(withdrawn.id)

        await loginAs(hiker)
        await myOutings.goto()
        await expect(myOutings.createLink).toBeVisible()
        await expect(myOutings.emptyText).toHaveText(MY_OUTINGS_EMPTY)
        await expect(myOutings.tabCount("Upcoming")).toHaveText("0")
    })

    test("Past outings move to past", async({createActor,db ,loginAs, myOutings})=>{
        const [host, hiker] = await Promise.all([createActor(), createActor()])
        const accepted = await host.outings.create(uniqueOuting({max_size:6, host_seats:4}))
        await host.outings.acceptRequest((await hiker.outings.joinRequest(accepted.id)).id)
        const pending = await host.outings.create(uniqueOuting())
        await hiker.outings.joinRequest(pending.id)

        await Promise.all([
            db.setOutingTimes(accepted.id, new Date(hoursFromNowISO(-30)), null),
            db.setOutingTimes(pending.id, new Date(hoursFromNowISO(-30)), null)
        ])

        await loginAs(hiker)
        await myOutings.goto()
        await expect(myOutings.tabCount("Upcoming")).toHaveText("0")
        await expect(myOutings.tabCount("Past")).toHaveText("2")
        await myOutings.tab("Past").click()
        await expect(myOutings.cardByTitle(pending.title).outingLabel).toHaveText(OUTING_LABEL.asked)
        await expect(myOutings.cardByTitle(accepted.title).outingLabel).toHaveText(OUTING_LABEL.went)

    });
    test("In progress outings move to in progress", async({createActor,db ,loginAs, myOutings})=>{
        const [host, hiker] = await Promise.all([createActor(), createActor()])
        const accepted = await host.outings.create(uniqueOuting({max_size:6, host_seats:4}))
        await host.outings.acceptRequest((await hiker.outings.joinRequest(accepted.id)).id)
        const pending = await host.outings.create(uniqueOuting())
        await hiker.outings.joinRequest(pending.id)

        await Promise.all([
            db.setOutingTimes(accepted.id, new Date(hoursFromNowISO(-1)), null),
            db.setOutingTimes(pending.id, new Date(hoursFromNowISO(-1)), null)
        ])

        await loginAs(hiker)
        await myOutings.goto()

        await expect(myOutings.tabCount("Upcoming")).toHaveText("0")
        await expect(myOutings.tabCount("In progress")).toHaveText("2")
        await myOutings.tab("In progress").click()
        await expect(myOutings.cardByTitle(pending.title).liveBadge).toHaveText("Happening now")
        await expect(myOutings.cardByTitle(pending.title).outingLabel).toHaveText(OUTING_LABEL.asked)
        await expect(myOutings.cardByTitle(accepted.title).liveBadge).toHaveText("Happening now")
        await expect(myOutings.cardByTitle(accepted.title).outingLabel).toHaveText(OUTING_LABEL.going)
    })

})