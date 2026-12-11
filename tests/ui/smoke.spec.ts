
import {test, expect} from "@fixtures/index"
import {defaultJoinRequest, uniqueOuting} from "@data/outings";
import {OutingFormPage} from "@pages/OutingFormPage";
import {OutingDetailsPage} from "@pages/OutingDetailsPage";
import {OUTING_LABEL, SLOT_MESSAGE, VERIFY_SUCCESS} from "@data/copy";
import {Header} from "@pages/components/Header";
import {Notifications} from "@pages/components/Notifications";
import {ConversationPage} from "@pages/ConversationPage";
import {uniqueIdentity} from "@data/identity";
import {ApiEnvelope, Hiker} from "@api/types";

test.describe("smoke journeys", {tag: "@smoke"}, ()=>{

    test("a hiker joins an outing", async ({createActor, browsePage, loginAs, openAs, detailsPage, db, myOutings})=>{
        const [host, hiker] = await Promise.all([createActor(), createActor()])
        await loginAs(hiker)
        const hostPage = await openAs(host)

        const {title, outingId} = await test.step("host creates an outing", async()=>{
            const outingForm = new OutingFormPage(hostPage)
            await outingForm.gotoNew()
            const outingInput = uniqueOuting({max_size:6, host_seats:4})
            await outingForm.fill(outingInput)
            await outingForm.submit.click()
            await expect(hostPage).toHaveURL(/\/outings\/[0-9a-f-]{36}$/)
            const outingId = new URL(hostPage.url()).pathname.split("/").pop()!
            const title = outingInput.title
            return {title, outingId}
        })

        await db.moveToFront(outingId)

        await test.step("hiker finds it in browse", async ()=>{
            await browsePage.goto()
            const outingCard = await browsePage.showCard(title)
            await outingCard.open()
            await expect(detailsPage.title).toHaveText(title)
        })

        await test.step("hiker requests to join", async()=>{
            await detailsPage.requestJoin({role:"rider", guests:1})
            await expect(detailsPage.slotMessage).toHaveText(SLOT_MESSAGE.requested)
        })

        await test.step("host accepts the request", async()=>{
            const details = new OutingDetailsPage(hostPage)
            await details.acceptRequest(hiker.hiker.name)
            const member = details.member(hiker.hiker.name)
            await expect(member.profileLink).toBeVisible()
        })

        await test.step("hiker sees they're going", async()=>{
            await expect(detailsPage.slotMessage).toHaveText(SLOT_MESSAGE.accepted)
        })

        await test.step("hiker finds it under My outings", async ()=>{
            await myOutings.goto()
            await expect(myOutings.tabCount("Upcoming")).toHaveText("1")
            const card = myOutings.cardByTitle(title)
            await expect(card.outingLabel).toHaveText(OUTING_LABEL.going)
        })
    });

    test("two members start messaging", async({createActor, loginAs, openAs, conversations, detailsPage, isMobile})=>{
        const [host, memberVader, memberJoker] = await Promise.all([createActor(), createActor(), createActor()])

        const outingId = await test.step("setup", async()=>{
            const outing = await host.outings.create(uniqueOuting({max_size:6, host_seats:2}))
            const jrVader = await memberVader.outings.joinRequest(outing.id, {role:"driver", seats_offered:3})
            const jrJoker = await memberJoker.outings.joinRequest(outing.id, {role:"rider", guests:2})
            await host.outings.acceptRequest(jrVader.id)
            await host.outings.acceptRequest(jrJoker.id)
            return outing.id
        })

        await loginAs(memberJoker)
        const vaderPage = await openAs(memberVader)

        await test.step("sender messages from roster", async()=>{
            await detailsPage.goto(outingId)
            const vader = detailsPage.member(memberVader.hiker.name)
            await vader.message.click()
            await expect(conversations.title).toHaveText(memberVader.hiker.name)
            await expect(conversations.noticeTitle).toHaveText(`Waiting for ${memberVader.hiker.name} to accept`)
        })

        await test.step("sender writes first message", async()=>{
            await conversations.chat.sendText("Hello, Vader")
            const message = conversations.chat.message("Hello, Vader")
            await expect(message.root).toBeVisible()
        })

        const vaderHeader = new Header(vaderPage, isMobile)
        const vaderNotif = new Notifications(vaderPage)
        const vaderConversations = new ConversationPage(vaderPage)

        await test.step("receiver gets the notification", async()=>{
            await vaderPage.goto("/")
            await expect(vaderHeader.unreadBadge).toHaveText("2") // 2 = join request approved (setup) + this DM request
        })

        await test.step("receiver opens it from the bell", async()=>{
            await vaderHeader.notifications.click()
            const row =  vaderNotif.row(`${memberJoker.hiker.name} sent a dm request`)
            await row.click()
            await expect(vaderConversations.noticeTitle).toHaveText(`${memberJoker.hiker.name} wants to message you`)
        })

        await test.step("receiver accepts", async ()=>{
            await vaderConversations.accept.click()
            await expect(vaderConversations.chat.input).toBeEnabled()
        })

        await test.step("receiver replies", async ()=>{
            await vaderConversations.chat.sendText("Hi Joker, need a ride?")
            const reply = vaderConversations.chat.message("Hi Joker, need a ride?")
            await expect(reply.root).toBeVisible()
        })

        await test.step("sender sees the reply live", async()=>{
            const reply = conversations.chat.message("Hi Joker, need a ride?")
            await expect(reply.root).toBeVisible()
        })

    });

    test("a new user signs up and requests to join", async({createActor,signupPage, page, db, verifyEmailPage, loginPage, header, browsePage, detailsPage})=>{
        const outing = await test.step("setup", async()=>{
            const host = await createActor()
            return  await host.outings.create()
        })

        await db.moveToFront(outing.id)

        const {email, password, hikerId} = await test.step("signs up", async()=>{
            const input = uniqueIdentity()
            const {email, password} = input
            await signupPage.goto()
            const signedUp =
                page.waitForResponse((r)=> r.url().endsWith("/api/auth/signup") && r.request().method() === "POST")
            await signupPage.signup(input)
            const body = (await (await signedUp).json()) as ApiEnvelope<Hiker>
            const hikerId = body.data.id
            await expect(page).toHaveURL("/login")
            return {email, password, hikerId}
        })

        await test.step("verifies the email", async()=>{
            const tok = await db.mintVerification(hikerId)
            await verifyEmailPage.goto(tok)
            await expect(verifyEmailPage.message).toHaveText(VERIFY_SUCCESS)
            await verifyEmailPage.loginLink.click()
            await expect(page).toHaveURL("/login")
        })

        await test.step("logs in", async()=>{
            await loginPage.login(email, password)
            await expect(page).toHaveURL("/")
            await header.expectLoggedIn()
        })

        await test.step("opens an outing", async()=>{
            const card = await browsePage.showCard(outing.title)
            await card.open()
            await expect(page).toHaveURL(`/outings/${outing.id}`)
        })

        await test.step("requests to join", async ()=>{
            await detailsPage.requestJoin(defaultJoinRequest())
            await expect(detailsPage.slotMessage).toHaveText(SLOT_MESSAGE.requested)
        })
    });

    test("the host cancels an outing", async ({createActor, loginAs, openAs, detailsPage, header, notifications})=>{
        const [host, member] = await Promise.all([createActor(),createActor()])

        const outing = await test.step("setup", async ()=>{
            const outing = await host.outings.create(uniqueOuting({max_size:6, host_seats:4}))
            const jr = await member.outings.joinRequest(outing.id)
            await host.outings.acceptRequest(jr.id)
            return outing
        })

        await loginAs(member)
        const hostPage = await openAs(host)

        await test.step("member is on the outing page", async()=>{
            await detailsPage.goto(outing.id)
            await expect(detailsPage.slotMessage).toHaveText(SLOT_MESSAGE.accepted)
        })

        await test.step("host cancels the outing", async ()=>{
            const hostDetail = new OutingDetailsPage(hostPage)
            await hostDetail.goto(outing.id)
            await hostDetail.cancelOuting()
            await expect(hostDetail.cancelledBadge).toBeVisible()
        })

        await test.step("member sees it cancelled live", async()=>{
            await expect(detailsPage.slotMessage).toHaveText(SLOT_MESSAGE.cancelled)
        })

        await test.step("member is notified", async()=>{
            await expect(header.unreadBadge).toHaveText("2")
            await header.notifications.click()
            const row = notifications.row(`${outing.title} was cancelled`)
            await expect(row).toBeVisible()
        })
    })
})