import { test, expect } from "@fixtures/index";
import { DM_EMPTY, OUTING_EMPTY, INBOX_STATUS, INBOX_PREVIEW } from "@data/copy";

test.describe("inbox", () => {

    test("An empty inbox explains both lists", async ({ createActor, loginAs, inbox }) => {
        const hiker = await createActor()
        await loginAs(hiker)
        await inbox.goto()
        await expect(inbox.dmEmpty).toHaveText(DM_EMPTY)
        await expect(inbox.outingEmpty).toHaveText(OUTING_EMPTY)
        await expect(inbox.requestsSection).toBeHidden()
    })

    test("An accepted member gets the outing's chat", async ({ createActor, loginAs, inbox }) => {
        const [host, hiker] = await Promise.all([createActor(), createActor()])
        const { id: outingId, title } = await host.outings.create()
        const { id: jrId } = await hiker.outings.joinRequest(outingId)
        await host.outings.acceptRequest(jrId)

        await loginAs(hiker)
        await inbox.goto()
        await expect(inbox.row(inbox.outingChatsList, title).root).toBeVisible()
    })

    test("A message request shows under Requests", async ({ createActor, loginAs, inbox }) => {
        const [host, hiker] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()
        await hiker.outings.joinRequest(outing.id)
        await host.conversations.startDM(hiker.hiker.id)

        await loginAs(hiker)
        await inbox.goto()
        await expect(inbox.requestCount).toHaveText("1")
        const reqRow = inbox.row(inbox.requestList, host.hiker.name)
        await expect(reqRow.preview).toHaveText(INBOX_PREVIEW.received)
        await expect(reqRow.status).toHaveText(INBOX_STATUS.request)
    })

    test("The sender sees it as waiting", async ({ createActor, loginAs, inbox }) => {
        const [host, hiker] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()
        await hiker.outings.joinRequest(outing.id)
        await host.conversations.startDM(hiker.hiker.id)

        await loginAs(host)
        await inbox.goto()
        const dmRow = inbox.row(inbox.dmList, hiker.hiker.name)
        await expect(dmRow.preview).toHaveText(INBOX_PREVIEW.sent)
        await expect(dmRow.status).toHaveText(INBOX_STATUS.waiting)
        await expect(inbox.requestsSection).toBeHidden()
    })
})