import {test, expect} from "@fixtures/index"
import {uniqueOuting} from "@data/outings";

test.describe("Hiker card", ()=>{

    test("A roster name opens that hiker's card", async({createActor, loginAs, page, hikerCard, detailsPage})=>{
        const [host, member1, member2] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({host_seats:4, max_size:6}))
        const [j1, j2] = await Promise.all([member1.outings.joinRequest(outing.id), member2.outings.joinRequest(outing.id)])
        await host.outings.acceptRequest(j1.id)
        await host.outings.acceptRequest(j2.id)

        await loginAs(member1)
        await detailsPage.goto(outing.id)
        await detailsPage.member(member2.hiker.name).profileLink.click()
        await expect(page).toHaveURL(`/hikers/${member2.hiker.id}`)
        await expect(hikerCard.name).toHaveText(member2.hiker.name)
    })

    test("My profile shown on my own card", async({createActor, loginAs, hikerCard, profile})=>{
        const me = await createActor()
        await loginAs(me)
        await profile.goto()
        await profile.homeArea.fill("Renton, WA")
        await profile.bio.fill("Lonely Warrior")
        await profile.saveChanges.click()
        await expect(profile.cleanHint).toBeVisible()
        await hikerCard.goto(me.hiker.id)
        await expect(hikerCard.bio).toHaveText("Lonely Warrior")
        await expect(hikerCard.subtitle).toHaveText(`${me.hiker.experience} · Renton, WA`)
        await expect(hikerCard.editProfile).toBeVisible()
        await expect(hikerCard.message).toBeHidden()
    })

    test("A fellow member can be messaged", async({createActor, loginAs, detailsPage, hikerCard, page})=>{
        const [host, member1, member2] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create(uniqueOuting({host_seats:4, max_size:6}))
        const [j1, j2] = await Promise.all([member1.outings.joinRequest(outing.id), member2.outings.joinRequest(outing.id)])
        await host.outings.acceptRequest(j1.id)
        await host.outings.acceptRequest(j2.id)

        await loginAs(member1)
        await detailsPage.goto(outing.id)
        await detailsPage.member(member2.hiker.name).profileLink.click()
        await expect(page).toHaveURL(`/hikers/${member2.hiker.id}`)
        await expect(hikerCard.name).toHaveText(member2.hiker.name)
        await hikerCard.message.click()
        await expect(page).toHaveURL(/\/conversations\/[0-9a-f-]{36}$/)
    })

    test("A stranger cannot be messaged", async({createActor, loginAs, hikerCard})=>{
        const [stranger1, stranger2] = await Promise.all([createActor(), createActor()])
        await loginAs(stranger1)
        await hikerCard.goto(stranger2.hiker.id)
        await expect(hikerCard.message).toBeHidden()
    })

    test("A guest is sent to login", async({createActor, page})=>{
        const hiker = await createActor()
        await page.goto(`/hikers/${hiker.hiker.id}`)
        await expect(page).toHaveURL("/login")
    })
})