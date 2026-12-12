import { test, expect } from "@fixtures/index";
import { NOTIFICATIONS_EMPTY } from "@data/copy";

test.describe("notifications", () => {

    test("A new hiker has no notifications", async ({ createActor, loginAs, header, page, notifications }) => {
        const hiker = await createActor()
        await loginAs(hiker)
        const loaded = page.waitForResponse((r) => r.url().endsWith("/api/notifications") && r.ok())
        await page.goto("/")
        await loaded
        await header.notifications.click()
        await expect(notifications.emptyText).toHaveText(NOTIFICATIONS_EMPTY)
        await expect(header.unreadBadge).toBeHidden()
    })

    test("A join request notifies the host", async ({ createActor, notifications, header, loginAs, page }) => {
        const [host, hiker] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()
        await loginAs(host)
        const streamOpen = page.waitForResponse((r) => r.url().includes("/api/events"))
        await page.goto("/")
        await streamOpen
        await expect(header.unreadBadge).toBeHidden()
        await hiker.outings.joinRequest(outing.id)
        await expect(header.unreadBadge).toHaveText("1")
        await header.notifications.click()
        await expect(notifications.row(`New request to join ${outing.title}`)).toBeVisible()
    })

    test("Clicking a notification opens its outing and marks it read", async ({ createActor, notifications, header, loginAs, page }) => {
        const [host, hiker] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()
        await hiker.outings.joinRequest(outing.id)
        await loginAs(host)
        await page.goto("/")
        await expect(header.unreadBadge).toHaveText("1")
        await header.notifications.click()
        await notifications.row(`New request to join ${outing.title}`).click()
        await expect(page).toHaveURL(`/outings/${outing.id}`)
        await expect(header.unreadBadge).toBeHidden()
    })

    test("Mark all read clears the badge", async ({ createActor, notifications, header, loginAs, page }) => {
        const [host, hiker1, hiker2] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create()
        await Promise.all([hiker1.outings.joinRequest(outing.id), hiker2.outings.joinRequest(outing.id)])
        await loginAs(host)
        await page.goto("/")
        await expect(header.unreadBadge).toHaveText("2")
        await header.notifications.click()
        await notifications.markAllRead.click()
        await expect(header.unreadBadge).toBeHidden()
    })

    test("An accept notifies the hiker", async ({ createActor, notifications, header, loginAs, page }) => {
        const [host, hiker] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()
        const jr = await hiker.outings.joinRequest(outing.id)
        await loginAs(hiker)
        const streamOpen = page.waitForResponse((r) => r.url().includes("/api/events"))
        await page.goto("/")
        await streamOpen
        await expect(header.unreadBadge).toBeHidden()
        await host.outings.acceptRequest(jr.id)
        await expect(header.unreadBadge).toHaveText("1")
        await header.notifications.click()
        await expect(notifications.row(`Your request to join ${outing.title} was approved`)).toBeVisible()
    })
})