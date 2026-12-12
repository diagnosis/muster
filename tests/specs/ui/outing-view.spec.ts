
// tests/ui/outing-view.spec.ts

import {test, expect} from "@fixtures/index"
import {defaultJoinRequest, uniqueOuting} from "@data/outings";
import {SLOT_MESSAGE} from "@data/copy";
import {hoursFromNowISO} from "@utils/date";


test.describe("view outing as member, anonymous or registered user", ()=> {

    test("An accepted member sees they're going and can chat or withdraw", async ({
                                                                                      createActor,
                                                                                      loginAs,
                                                                                      detailsPage
                                                                                  }) => {
        const host = await createActor()
        const hiker = await createActor()
        const outing = await host.outings.create(uniqueOuting({host_seats: 4, max_size: 6}))
        const joinRequest = await hiker.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(joinRequest.id)

        await loginAs(hiker)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.slotMessage).toHaveText(SLOT_MESSAGE.accepted)
        await expect(detailsPage.chatLink).toBeVisible()
        await expect(detailsPage.withdraw).toBeVisible()
        await expect(detailsPage.editRequest).toBeHidden()
    })

    test("A declined hiker sees the decline notice and cannot ask again", async ({
                                                                                     createActor,
                                                                                     detailsPage,
                                                                                     loginAs
                                                                                 }) => {
        const host = await createActor()
        const hiker = await createActor()
        const outing = await host.outings.create(uniqueOuting({host_seats: 4, max_size: 6}))
        const joinRequest = await hiker.outings.joinRequest(outing.id)
        await host.outings.declineRequest(joinRequest.id)

        await loginAs(hiker)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.slotMessage).toHaveText(SLOT_MESSAGE.declined)
        await expect(detailsPage.requestToJoin).toBeHidden()
        await expect(detailsPage.withdraw).toBeHidden()
        await expect(detailsPage.editRequest).toBeHidden()
    })

    test("A removed hiker sees the removal notice and cannot ask again", async ({
                                                                                    createActor,
                                                                                    detailsPage,
                                                                                    loginAs
                                                                                }) => {
        const host = await createActor()
        const hiker = await createActor()
        const outing = await host.outings.create(uniqueOuting({host_seats: 4, max_size: 6}))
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

    test("A guest sees the host and a head count, not who is going", async ({createActor, detailsPage}) => {
        const [host, m1, m2] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({host_seats: 4, max_size: 6}))
        const jr1 = await m1.outings.joinRequest(outing.id)
        const jr2 = await m2.outings.joinRequest(outing.id, defaultJoinRequest({guests: 1}))
        await host.outings.acceptRequest(jr1.id)
        await host.outings.acceptRequest(jr2.id)

        await detailsPage.goto(outing.id)
        await expect(detailsPage.hostRow).toContainText(host.hiker.name)
        await expect(detailsPage.members).toHaveCount(0)
        await expect(detailsPage.loginToSeeMore).toContainText('3 more going')
        await expect(detailsPage.rosterSection).not.toContainText(m1.hiker.name)
        await expect(detailsPage.rosterSection).not.toContainText(m2.hiker.name)

    })

    test("A Logged in outsider sees member names but dont get profiles", async ({
                                                                                    createActor,
                                                                                    detailsPage,
                                                                                    loginAs
                                                                                }) => {
        const [host, m1, m2, outsider] = await Promise.all([createActor(), createActor(), createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({host_seats: 4, max_size: 6}))
        const jr1 = await m1.outings.joinRequest(outing.id)
        const jr2 = await m2.outings.joinRequest(outing.id, defaultJoinRequest({guests: 1}))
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

    test("An accepted member who withdraws leaves the roster and frees their seats", async ({
                                                                                                createActor,
                                                                                                detailsPage,
                                                                                                loginAs
                                                                                            }) => {
        const [host, m1, withdrawer] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({host_seats: 6, max_size: 6}))
        const jr1 = await m1.outings.joinRequest(outing.id)
        const jrW = await withdrawer.outings.joinRequest(outing.id, defaultJoinRequest({guests: 1}))
        await host.outings.acceptRequest(jr1.id)
        await host.outings.acceptRequest(jrW.id)

        await loginAs(withdrawer)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.capacity).toHaveText("4 going · 2 of 6 spots left")

        await detailsPage.withdrawRequest()
        await expect(detailsPage.capacity).toHaveText("2 going · 4 of 6 spots left")
        await expect(detailsPage.members.filter({hasText: withdrawer.hiker.name})).toHaveCount(0)
        await expect(detailsPage.members.filter({hasText: m1.hiker.name})).toBeVisible()
        await expect(detailsPage.requestToJoin).toBeVisible()
        await expect(detailsPage.withdrawn).toContainText(withdrawer.hiker.name)

    })

    test("A started outing locks a pending hiker", async ({createActor, loginAs, db, detailsPage}) => {
        const [host, pending] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting())
        await pending.outings.joinRequest(outing.id)
        await db.setOutingTimes(outing.id, new Date(hoursFromNowISO(-1)), null)
        await loginAs(pending)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.slotMessage).toHaveText(SLOT_MESSAGE.requested)
        await expect(detailsPage.editRequest).toBeHidden()
        await expect(detailsPage.withdraw).toBeHidden()
    })

    test("A started outing locks a member", async ({createActor, loginAs, db, detailsPage}) => {
        const [host, member] = await Promise.all(([createActor(), createActor()]))
        const outing = await host.outings.create(uniqueOuting())
        const jr = await member.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr.id)
        await db.setOutingTimes(outing.id, new Date(hoursFromNowISO(-1)), null)
        await loginAs(member)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.slotMessage).toHaveText(SLOT_MESSAGE.accepted)
        await expect(detailsPage.chatLink).toBeVisible()
        await expect(detailsPage.withdraw).toBeHidden()
    })

    test("A started outing is closed to newcomers", async ({createActor, db, loginAs, detailsPage}) => {
        const [host, newcomer] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting())
        await db.setOutingTimes(outing.id, new Date(hoursFromNowISO(-1)), null)
        await loginAs(newcomer)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.slotMessage).toHaveText(SLOT_MESSAGE.started)
        await expect(detailsPage.requestToJoin).toBeHidden()
    })

    test("The host sees the locked note", async ({createActor, db, detailsPage, loginAs}) => {
        const host = await createActor()
        const pending = await createActor()
        const outing = await host.outings.create(uniqueOuting())
        await pending.outings.joinRequest(outing.id)
        await db.setOutingTimes(outing.id, new Date(hoursFromNowISO(-1)), null)
        await loginAs(host)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.slotMessage).toHaveText(SLOT_MESSAGE.hosting)
        await expect(detailsPage.host.lockedNote).toHaveText("1 request was still waiting when this started")
        await expect(detailsPage.host.hostSection).toBeHidden()
        await expect(detailsPage.host.cancelOuting).toBeHidden()
        await expect(detailsPage.host.editOuting).toBeHidden()
    })

    test("The host cannot remove after the start", async ({createActor, db, detailsPage, loginAs}) => {
        const [host, member] = await Promise.all(([createActor(), createActor()]))
        const outing = await host.outings.create(uniqueOuting())
        const jr = await member.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr.id)
        await db.setOutingTimes(outing.id, new Date(hoursFromNowISO(-1)), null)
        await loginAs(host)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.member(member.hiker.name).root).toBeVisible()
        await expect(detailsPage.member(member.hiker.name).remove).toBeHidden()
    })

    test("A member messages the host from the roster", async ({createActor, loginAs, detailsPage, page}) => {
        const [host, member] = await Promise.all(([createActor(), createActor()]))
        const outing = await host.outings.create(uniqueOuting())
        const jr = await member.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr.id)
        await loginAs(member)
        await detailsPage.goto(outing.id)
        await detailsPage.hostRow.getByRole("button", { name: `Message ${host.hiker.name}` }).click()
        await expect(page).toHaveURL(/\/conversations\/[0-9a-f-]{36}$/)
    })

    test("No message button on your own row", async ({createActor, loginAs, detailsPage}) => {
        const [host, member] = await Promise.all(([createActor(), createActor()]))
        const outing = await host.outings.create(uniqueOuting())
        const jr = await member.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr.id)
        await loginAs(member)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.member(member.hiker.name).root).toBeVisible()
        await expect(detailsPage.member(member.hiker.name).message).toBeHidden()
    })

    test("An accept flips the hiker's slot", async ({createActor, loginAs, detailsPage}) => {
        const [host, member] = await Promise.all(([createActor(), createActor()]))
        const outing = await host.outings.create(uniqueOuting())
        const jr = await member.outings.joinRequest(outing.id)

        await loginAs(member)
        await detailsPage.gotoLive(outing.id)
        await expect(detailsPage.waitingNames).toContainText(member.hiker.name)
        await expect(detailsPage.slotMessage).toHaveText(SLOT_MESSAGE.requested)

        await host.outings.acceptRequest(jr.id)

        await expect(detailsPage.member(member.hiker.name).root).toBeVisible()
        await expect(detailsPage.slotMessage).toHaveText(SLOT_MESSAGE.accepted)
    })

})