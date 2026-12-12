import { test, expect } from "@fixtures/index";
import { ConversationPage } from "@pages/ConversationPage";
import { CONVERSATION } from "@data/copy";

test.describe("conversations", () => {

    test("A member posts in the outing chat", async ({ createActor, loginAs, conversations }) => {
        const [host, member] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()
        const jr = await member.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr.id)

        await loginAs(member)
        await conversations.goto(outing.conversation_id!)
        await expect(conversations.chat.emptyText).toBeVisible()
        await conversations.chat.sendText("hello")
        await expect(conversations.chat.message("hello").body).toHaveText("hello")
        await expect(conversations.chat.emptyText).toBeHidden()
    })

    test("Enter sends and Shift+Enter adds a line", async ({ createActor, loginAs, conversations }) => {
        const [host, member] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()
        const jr = await member.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr.id)

        await loginAs(member)
        await conversations.goto(outing.conversation_id!)
        const { chat } = conversations
        await chat.input.fill("enter")
        await chat.input.press("Enter")
        await expect(chat.input).toHaveValue("")
        await expect(chat.messages).toHaveCount(1)

        await chat.input.fill("shift+enter")
        await chat.input.press("Shift+Enter")
        await expect(chat.input).toHaveValue("shift+enter\n")
        await expect(chat.messages).toHaveCount(1)
    })

    test("Another member's message arrives live", async ({ createActor, loginAs, conversations, openAs }) => {
        const [host, member] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()
        const jr = await member.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr.id)

        const hostConversation = new ConversationPage(await openAs(host))
        await hostConversation.goto(outing.conversation_id!)
        await expect(hostConversation.chat.emptyText).toBeVisible()

        await loginAs(member)
        await conversations.goto(outing.conversation_id!)
        await conversations.chat.sendText("did you get it?")

        const row = hostConversation.chat.message("did you get it?")
        await expect(row.body).toBeVisible()
        await expect(row.author).toHaveText(member.hiker.name)
    })

    test("An author deletes their own message", async ({ createActor, conversations, loginAs }) => {
        const [host, member] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()
        const jr = await member.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr.id)
        await member.conversations.postMessage(outing.conversation_id!, { body: "hello" })

        await loginAs(member)
        await conversations.goto(outing.conversation_id!)
        const row = conversations.chat.message("hello")
        await expect(row.root).toBeVisible()
        await row.delete()
        await expect(row.root).toBeHidden()
        await expect(conversations.chat.emptyText).toBeVisible()
    })

    test("The host can delete anyone's message", async ({ createActor, conversations, loginAs }) => {
        const [host, member] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()
        const jr = await member.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr.id)
        await member.conversations.postMessage(outing.conversation_id!, { body: "Hello, Host" })

        await loginAs(host)
        await conversations.goto(outing.conversation_id!)
        const row = conversations.chat.message("Hello, Host")
        await expect(row.author).toHaveText(member.hiker.name)
        await row.delete()
        await expect(row.root).toBeHidden()
        await expect(conversations.chat.emptyText).toBeVisible()
    })

    test("Accepting a request opens the composer", async ({ createActor, conversations, loginAs, openAs }) => {
        const [host, member1, member2] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create()
        const jr1 = await member1.outings.joinRequest(outing.id)
        const jr2 = await member2.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr1.id)
        await host.outings.acceptRequest(jr2.id)
        const dm = await member1.conversations.startDM(member2.hiker.id)

        await loginAs(member1)
        await conversations.goto(dm.id)
        await expect(conversations.noticeTitle).toHaveText(`Waiting for ${member2.hiker.name} to accept`)

        const receiver = new ConversationPage(await openAs(member2))
        await receiver.goto(dm.id)
        await expect(receiver.noticeTitle).toHaveText(`${member1.hiker.name} wants to message you`)
        await expect(receiver.subtitle).toHaveText(CONVERSATION.subtitleRequest)
        await expect(receiver.chat.input).toBeDisabled()
        await expect(receiver.chat.input).toHaveAttribute("placeholder", CONVERSATION.hintAccept)

        await receiver.accept.click()

        await expect(receiver.chat.input).toBeEnabled()
        await expect(receiver.subtitle).toHaveText(CONVERSATION.subtitleDM)
        await expect(receiver.notice).toBeHidden()
        // the sender's page updates without a reload
        await expect(conversations.close).toBeVisible()
        await expect(conversations.notice).toBeHidden()
    })

    test("Declining closes it for both", async ({ createActor, conversations, loginAs, openAs }) => {
        const [host, member1, member2] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create()
        const jr1 = await member1.outings.joinRequest(outing.id)
        const jr2 = await member2.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr1.id)
        await host.outings.acceptRequest(jr2.id)
        const dm = await member1.conversations.startDM(member2.hiker.id)

        await loginAs(member1)
        await conversations.goto(dm.id)
        await expect(conversations.chat.input).toBeEnabled()

        const receiver = new ConversationPage(await openAs(member2))
        await receiver.goto(dm.id)
        await expect(receiver.noticeTitle).toHaveText(`${member1.hiker.name} wants to message you`)

        await receiver.decline.click()

        await expect(receiver.noticeTitle).toHaveText(CONVERSATION.youClosed)
        await expect(receiver.reopen).toBeVisible()
        await expect(receiver.chat.input).toHaveAttribute("placeholder", CONVERSATION.hintClosed)
        // the sender's page updates without a reload
        await expect(conversations.noticeTitle).toHaveText(`${member2.hiker.name} closed this conversation`)
        await expect(conversations.chat.input).toBeDisabled()
    })

    test("An outsider cannot open a conversation", async ({ createActor, loginAs, page }) => {
        const [host, outsider] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()

        await loginAs(outsider)
        await page.goto(`/conversations/${outing.conversation_id!}`)
        await expect(page.getByRole("alert")).toHaveText(CONVERSATION.notMember)
    })

    test("Closing an accepted conversation locks it", async ({ createActor, conversations, loginAs }) => {
        const [host, member1, member2] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create()
        const jr1 = await member1.outings.joinRequest(outing.id)
        const jr2 = await member2.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr1.id)
        await host.outings.acceptRequest(jr2.id)
        const dm = await member1.conversations.startDM(member2.hiker.id)
        await member2.conversations.acceptDM(dm.id)

        await loginAs(member1)
        await conversations.goto(dm.id)
        await expect(conversations.chat.input).toBeEnabled()

        await conversations.close.click()

        await expect(conversations.noticeTitle).toHaveText(CONVERSATION.youClosed)
        await expect(conversations.reopen).toBeVisible()
        await expect(conversations.close).toBeHidden()
        await expect(conversations.chat.input).toBeDisabled()
        await expect(conversations.chat.input).toHaveAttribute("placeholder", CONVERSATION.hintClosed)
    })

    test("The other person sees who closed it and cannot reopen", async ({ createActor, conversations, loginAs }) => {
        const [host, member1, member2] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create()
        const jr1 = await member1.outings.joinRequest(outing.id)
        const jr2 = await member2.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr1.id)
        await host.outings.acceptRequest(jr2.id)
        const dm = await member1.conversations.startDM(member2.hiker.id)
        await member2.conversations.acceptDM(dm.id)
        await member2.conversations.declineDM(dm.id)

        await loginAs(member1)
        await conversations.goto(dm.id)

        await expect(conversations.noticeTitle).toHaveText(`${member2.hiker.name} closed this conversation`)
        await expect(conversations.reopen).toBeHidden()
        await expect(conversations.chat.input).toBeDisabled()
    })

    test("Reopening restores the conversation", async ({ createActor, conversations, loginAs }) => {
        const [host, member1, member2] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create()
        const jr1 = await member1.outings.joinRequest(outing.id)
        const jr2 = await member2.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr1.id)
        await host.outings.acceptRequest(jr2.id)
        const dm = await member1.conversations.startDM(member2.hiker.id)
        await member2.conversations.acceptDM(dm.id)
        await member2.conversations.declineDM(dm.id)

        await loginAs(member2)
        await conversations.goto(dm.id)
        await expect(conversations.noticeTitle).toHaveText(CONVERSATION.youClosed)

        await conversations.reopen.click()

        await expect(conversations.close).toBeVisible()
        await expect(conversations.notice).toBeHidden()
        await expect(conversations.subtitle).toHaveText(CONVERSATION.subtitleDM)
        await expect(conversations.chat.input).toBeEnabled()
    })

    test("An outing chat is read-only after the discussion window", async ({ createActor, conversations, loginAs, db }) => {
        const host = await createActor()
        const outing = await host.outings.create()
        await host.conversations.postMessage(outing.conversation_id!, { body: "Great hike, everyone" })
        const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000)
        await db.setOutingTimes(outing.id, daysAgo(9), daysAgo(8))

        await loginAs(host)
        await conversations.goto(outing.conversation_id!)

        await expect(conversations.noticeTitle).toHaveText(CONVERSATION.chatClosed)
        await expect(conversations.chat.message("Great hike, everyone").body).toBeVisible()
        await expect(conversations.chat.input).toBeDisabled()
        await expect(conversations.chat.input).toHaveAttribute("placeholder", CONVERSATION.chatClosed)
    })
})