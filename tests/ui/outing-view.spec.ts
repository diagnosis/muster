
// tests/ui/outing-view.spec.ts

import {test, expect} from "@fixtures/index"
import {defaultJoinRequest, uniqueOuting} from "@data/outings";
import {SLOT_MESSAGE} from "@data/copy";

test.describe("view outing as member, anonymous or registered user", ()=>{

    test("An accepted member sees they're going and can chat or withdraw", async({createActor, loginAs, detailsPage})=>{
        const host = await createActor()
        const hiker = await createActor()
        const outing = await host.outings.create(uniqueOuting({host_seats:4, max_size:6}))
        const joinRequest = await hiker.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(joinRequest.id)

        await loginAs(hiker)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.slotMessage).toHaveText(SLOT_MESSAGE.accepted)
        await expect(detailsPage.chatLink).toBeVisible()
        await expect(detailsPage.withdraw).toBeVisible()
        await expect(detailsPage.editRequest).toBeHidden()
    })

    test("A declined hiker sees the decline notice and cannot ask again", async({createActor, detailsPage, loginAs})=>{
        const host = await createActor()
        const hiker = await createActor()
        const outing = await host.outings.create(uniqueOuting({host_seats:4, max_size:6}))
        const joinRequest = await hiker.outings.joinRequest(outing.id)
        await host.outings.declineRequest(joinRequest.id)

        await loginAs(hiker)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.slotMessage).toHaveText(SLOT_MESSAGE.declined)
        await expect(detailsPage.requestToJoin).toBeHidden()
        await expect(detailsPage.withdraw).toBeHidden()
        await expect(detailsPage.editRequest).toBeHidden()
    })

    test("A removed hiker sees the removal notice and cannot ask again", async({createActor, detailsPage, loginAs})=>{
        const host = await createActor()
        const hiker = await createActor()
        const outing = await host.outings.create(uniqueOuting({host_seats:4, max_size:6}))
        const joinRequest = await hiker.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(joinRequest.id)
        await host.outings.removeMember(joinRequest.id)

        await loginAs(hiker)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.slotMessage).toHaveText(SLOT_MESSAGE.removed)
        await expect(detailsPage.requestToJoin).toBeHidden()
        await expect(detailsPage.withdraw).toBeHidden()
        await expect(detailsPage.editRequest).toBeHidden()
    })

    test ("A guest sees the host and a head count, not who is going", async({createActor, detailsPage})=>{
        const [host, m1, m2] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({host_seats:4, max_size:6}))
        const jr1 = await m1.outings.joinRequest(outing.id)
        const jr2 = await m2.outings.joinRequest(outing.id, defaultJoinRequest({ guests: 1 }))
        await host.outings.acceptRequest(jr1.id)
        await host.outings.acceptRequest(jr2.id)

        await detailsPage.goto(outing.id)
        await expect(detailsPage.hostRow).toContainText(host.hiker.name)
        await expect(detailsPage.members).toHaveCount(0)
        await expect(detailsPage.loginToSeeMore).toContainText('3 more going')
        await expect(detailsPage.rosterSection).not.toContainText(m1.hiker.name)
        await expect(detailsPage.rosterSection).not.toContainText(m2.hiker.name)

    })

    test("A Logged in outsider sees member names but dont get profiles", async ({createActor, detailsPage, loginAs})=>{
        const [host, m1, m2, outsider] = await Promise.all([createActor(), createActor(), createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({host_seats:4, max_size:6}))
        const jr1 = await m1.outings.joinRequest(outing.id)
        const jr2 = await m2.outings.joinRequest(outing.id, defaultJoinRequest({ guests: 1 }))
        await host.outings.acceptRequest(jr1.id)
        await host.outings.acceptRequest(jr2.id)

        await loginAs(outsider)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.hostRow).toContainText(host.hiker.name)
        await expect(detailsPage.members).toHaveCount(2)
        await expect(detailsPage.rosterSection).toContainText(m1.hiker.name)
        await expect(detailsPage.rosterSection).toContainText(m2.hiker.name)
        await expect(detailsPage.members.getByRole('link')).toHaveCount(0)
        await expect(detailsPage.loginToSeeMore).toBeHidden()
        await expect(detailsPage.rosterHeading).toHaveText("Who's going (3)")
    })

    test("An accepted member who withdraws leaves the roster and frees their seats", async ({createActor, detailsPage, loginAs})=>{
        const [host, m1, withdrawer] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({host_seats:6, max_size:6}))
        const jr1 = await m1.outings.joinRequest(outing.id)
        const jrW = await withdrawer.outings.joinRequest(outing.id, defaultJoinRequest({guests:1}))
        await host.outings.acceptRequest(jr1.id)
        await host.outings.acceptRequest(jrW.id)

        await loginAs(withdrawer)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.capacity).toHaveText("4 going · 2 of 6 spots left")

        await detailsPage.withdrawRequest()
        await expect(detailsPage.capacity).toHaveText("2 going · 4 of 6 spots left")
        await expect(detailsPage.members.filter({ hasText: withdrawer.hiker.name })).toHaveCount(0)
        await expect(detailsPage.members.filter({ hasText: m1.hiker.name })).toBeVisible()
        await expect(detailsPage.requestToJoin).toBeVisible()
        await expect(detailsPage.withdrawn).toContainText(withdrawer.hiker.name)

    })
})