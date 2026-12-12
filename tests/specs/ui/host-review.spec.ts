import {test, expect} from "@fixtures/index";
import {uniqueOuting} from "@data/outings";
import {MODAL_FULL_ERROR, MODAL_FULL_WARNING, SLOT_MESSAGE} from "@data/copy";

test.describe("host reviews requests", ()=>{
    test("accepted hiker will be moved to member", async ({createActor, loginAs, detailsPage})=>{
        const host = await createActor()
        const hiker = await createActor()
        const member = await createActor()

        const outing = await host.outings.create(uniqueOuting({max_size:4, host_seats:4}))
        await hiker.outings.joinRequest(outing.id)
        const memberRequest = await member.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(memberRequest.id)

        await loginAs(host)
        await detailsPage.goto(outing.id)
        await expect( detailsPage.host.tab("Waiting")).toHaveText("Waiting (1)")
        await expect(detailsPage.waitingNames).toContainText(hiker.hiker.name)
        await detailsPage.acceptRequest(hiker.hiker.name)
        await expect(detailsPage.member(hiker.hiker.name).profileLink).toBeVisible()
        await expect(detailsPage.host.tab("Waiting")).toHaveText("Waiting (0)")
    })

    test("declined hiker will be moved to declined", async({createActor, loginAs, detailsPage})=>{
        const [host, hiker, member] = await Promise.all([createActor(), createActor(), createActor()])

        const outing = await host.outings.create(uniqueOuting({max_size:2, host_seats:2}))
        const memberRequest = await member.outings.joinRequest(outing.id)
        await host.outings.declineRequest(memberRequest.id)
        await hiker.outings.joinRequest(outing.id)

        await loginAs(host)
        await detailsPage.goto(outing.id)
        await expect( detailsPage.host.tab("Waiting")).toHaveText("Waiting (1)")
        await expect(detailsPage.host.tab("Declined")).toHaveText("Declined (1)")
        await detailsPage.declineRequest(hiker.hiker.name)
        await expect(detailsPage.host.tab("Declined")).toHaveText("Declined (2)")
        await detailsPage.host.tab("Declined").click()
        await expect(detailsPage.host.request(hiker.hiker.name)).toBeVisible()
        await expect(detailsPage.host.restoreButton(hiker.hiker.name)).toBeVisible()
        await expect(detailsPage.host.tab("Waiting")).toHaveText("Waiting (0)")
    })

    test("restored hiker will be moved to waiting (from declined)", async({createActor, loginAs, detailsPage})=>{
        const [host, hiker, declined] = await Promise.all([createActor(), createActor(), createActor()])

        const outing = await host.outings.create(uniqueOuting({max_size:4, host_seats:2}))

        const hikerReq = await hiker.outings.joinRequest(outing.id)
        const declinedReq = await declined.outings.joinRequest(outing.id)
        await host.outings.declineRequest(hikerReq.id)
        await host.outings.declineRequest(declinedReq.id)

        await loginAs(host)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.host.tab("Declined")).toHaveText("Declined (2)")
        await expect(detailsPage.host.tab("Waiting")).toHaveText("Waiting (0)")
        await detailsPage.restoreRequest(hiker.hiker.name, "Declined")
        await expect( detailsPage.host.tab("Waiting")).toHaveText("Waiting (1)")
        await expect(detailsPage.host.tab("Declined")).toHaveText("Declined (1)")
        await expect(detailsPage.waitingNames).toContainText(hiker.hiker.name)
    })

    test("Removing a member moves them from the roster to Removed", async ({ createActor, loginAs, detailsPage }) => {
        const [host, member, other] = await Promise.all([createActor(), createActor(), createActor()])

        const outing = await host.outings.create(uniqueOuting({ max_size: 4, host_seats: 3 }))
        const memberReq = await member.outings.joinRequest(outing.id)
        const otherReq = await other.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(memberReq.id)
        await host.outings.acceptRequest(otherReq.id)

        await loginAs(host)
        await detailsPage.goto(outing.id)
        const memberRow = detailsPage.member(member.hiker.name).root
        await expect(memberRow).toBeVisible()
        await expect(detailsPage.host.tab("Removed")).toHaveText("Removed (0)")

        await detailsPage.removeMember(member.hiker.name)

        await expect(memberRow).toHaveCount(0)
        await expect(detailsPage.members.filter({ hasText: other.hiker.name })).toBeVisible()
        await expect(detailsPage.host.tab("Removed")).toHaveText("Removed (1)")
        await detailsPage.host.tab("Removed").click()
        await expect(detailsPage.host.request(member.hiker.name)).toBeVisible()
    })

    test("Restoring a removed hiker puts them back in the waiting list", async ({ createActor, loginAs, detailsPage }) => {
        const [host, hiker] = await Promise.all([createActor(), createActor()])

        const outing = await host.outings.create(uniqueOuting({ max_size: 4, host_seats: 2 }))
        const hikerReq = await hiker.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(hikerReq.id)
        await host.outings.removeMember(hikerReq.id)

        await loginAs(host)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.host.tab("Removed")).toHaveText("Removed (1)")
        await expect(detailsPage.host.tab("Waiting")).toHaveText("Waiting (0)")

        await detailsPage.restoreRequest(hiker.hiker.name, "Removed")

        await expect(detailsPage.host.tab("Removed")).toHaveText("Removed (0)")
        await expect(detailsPage.host.tab("Waiting")).toHaveText("Waiting (1)")
        await expect(detailsPage.waitingNames).toContainText(hiker.hiker.name)
        await expect(detailsPage.member(hiker.hiker.name).root).toHaveCount(0)
    })

    test('A rider is rejected when seats are short, then accepted as a driver, which opens more seats', async ({ createActor, loginAs, detailsPage }) => {
        const [host, hiker, member] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({ host_seats: 2, max_size: 8 }))
        await hiker.outings.joinRequest(outing.id)
        const memberReq = await member.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(memberReq.id)

        await loginAs(host)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.capacity).toHaveText('2 going · 0 of 2 spots left')

        // as a rider: no seat, so the accept is refused
        await detailsPage.openRequest(hiker.hiker.name)
        await expect(detailsPage.modal.capacityWarning).toHaveText(MODAL_FULL_WARNING)
        await detailsPage.modal.accept.click()
        await expect(detailsPage.modal.error).toHaveText(MODAL_FULL_ERROR)
        await detailsPage.modal.close.click()

        // the hiker switches to driver; wait for the live update before reopening
        await hiker.outings.editJoining(outing.id, { role: 'driver', guests: 1, seats_offered: 4 })
        await expect(detailsPage.host.request(hiker.hiker.name)).toContainText('requests as driver')

        // as a driver: accepted, and their seats raise the capacity
        await detailsPage.openRequest(hiker.hiker.name)
        await expect(detailsPage.modal.capacityWarning).toBeHidden()
        await detailsPage.modal.accept.click()
        await expect(detailsPage.modal.root).toBeHidden()

        await expect(detailsPage.member(hiker.hiker.name).profileLink).toBeVisible()
        await expect(detailsPage.host.tab('Waiting')).toHaveText('Waiting (0)')
        await expect(detailsPage.capacity).toHaveText('4 going · 2 of 6 spots left')
    })

    test("A failed accept does not leave its error in the next request's modal", async ({ createActor, loginAs, detailsPage }) => {
        const [host, member, first, second] = await Promise.all([createActor(), createActor(), createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({ host_seats: 2, max_size: 8 }))
        const memberReq = await member.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(memberReq.id)
        await first.outings.joinRequest(outing.id)
        await second.outings.joinRequest(outing.id)

        await loginAs(host)
        await detailsPage.goto(outing.id)

        await detailsPage.openRequest(first.hiker.name)
        await detailsPage.modal.accept.click()
        await expect(detailsPage.modal.error).toHaveText(MODAL_FULL_ERROR)

        // the host declines instead; the modal closes through the success path
        await detailsPage.modal.decline.click()
        await expect(detailsPage.modal.root).toBeHidden()

        await detailsPage.openRequest(second.hiker.name)
        await expect(detailsPage.modal.error).toBeHidden()
    })

    test("accepted member sees cancelled notice and cannot withdraw", async ({ createActor, loginAs, detailsPage, page }) => {
        const [host, member] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({ host_seats: 4, max_size: 8 }))
        const memberReq = await member.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(memberReq.id)

        await loginAs(member)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.withdraw).toBeVisible() // proves the locator

        await host.outings.cancel(outing.id)
        await page.reload({ waitUntil: 'domcontentloaded' })

        await expect(detailsPage.slotMessage).toHaveText("This outing was cancelled")
        await expect(detailsPage.withdraw).toBeHidden()
    })

    test("open detail page updates live when host cancels", async ({ createActor, loginAs, detailsPage }) => {
        const [host, member] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({ host_seats: 4, max_size: 8 }))
        const memberReq = await member.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(memberReq.id)

        await loginAs(member)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.withdraw).toBeVisible()

        await host.outings.cancel(outing.id) // no reload: page must update by itself

        await expect(detailsPage.slotMessage).toHaveText("This outing was cancelled", { timeout: 15_000 })
        await expect(detailsPage.withdraw).toBeHidden()
    })

    test("Confirming the dialog cancels the outing and removes the host controls", async ({ createActor, loginAs, detailsPage }) => {
        const host = await createActor()
        const outing = await host.outings.create(uniqueOuting({ host_seats: 4, max_size: 6 }))

        await loginAs(host)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.host.cancelOuting).toBeVisible()

        await detailsPage.cancelOuting()

        await expect(detailsPage.slotMessage).toHaveText(SLOT_MESSAGE.cancelled)
        await expect(detailsPage.cancelledBadge).toBeVisible()
        await expect(detailsPage.host.hostSection).toBeHidden()
    })

    test("Dismissing the dialog leaves the outing open", async ({ createActor, loginAs, detailsPage }) => {
        const host = await createActor()
        const outing = await host.outings.create(uniqueOuting({ host_seats: 4, max_size: 6 }))

        await loginAs(host)
        await detailsPage.goto(outing.id)
        await expect(detailsPage.host.cancelOuting).toBeVisible()

        await detailsPage.cancelOuting("dismiss")

        // load the page again so the check reflects the server, not the page as it was
        await detailsPage.goto(outing.id)
        await expect(detailsPage.host.cancelOuting).toBeVisible()
        await expect(detailsPage.host.hostSection).toBeVisible()
        await expect(detailsPage.cancelledBadge).toBeHidden()
    })

})