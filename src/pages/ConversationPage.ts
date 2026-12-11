import {expect, Locator, Page} from "@playwright/test";
import {Chat} from "@pages/components/Chat";


export class ConversationPage{
    readonly title: Locator
    readonly profileLink: Locator
    readonly subtitle: Locator
    readonly notice: Locator
    readonly noticeTitle: Locator
    readonly accept: Locator
    readonly decline: Locator
    readonly reopen: Locator
    readonly close: Locator
    readonly error: Locator
    readonly backToInbox: Locator
    readonly chat: Chat

    constructor(private readonly page: Page) {
        const main = this.page.getByRole("main")
        this.title = main.getByRole("heading", {level:1})
        this.profileLink = this.title.getByRole("link")
        this.subtitle = main.getByTestId('conversation-subtitle')
        this.notice = main.getByTestId("conversation-notice")
        this.noticeTitle = this.notice.getByRole("heading", {level:2})
        this.accept = main.getByRole("button", {name:"Accept"})
        this.decline = main.getByRole("button", {name: "Decline"})
        this.reopen = main.getByRole("button", {name:"Reopen"})
        this.close = main.getByRole("button", {name:"Close Conversation"})
        this.error = main.getByTestId("conversation-error")
        this.backToInbox = main.getByRole('link', { name: 'Inbox' , exact:true})
        this.chat = new Chat(main.getByTestId("chat"))
    }
    async goto(convId: string){
        await this.page.goto(`/conversations/${convId}`)
        await expect(this.backToInbox).toBeVisible()
    }
}