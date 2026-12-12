
import {Page, Locator, expect} from "@playwright/test";

export class InboxPage{

    readonly main: Locator
    readonly heading: Locator
    readonly requestsSection: Locator
    readonly dmSection: Locator
    readonly outingChatsSection: Locator
    readonly requestCount: Locator
    readonly dmEmpty: Locator
    readonly outingEmpty: Locator
    readonly requestList: Locator
    readonly dmList: Locator
    readonly outingChatsList: Locator

    constructor(private readonly page : Page) {
        this.main = page.getByRole("main")
        this.heading = this.main.getByRole("heading", {level:1, name:"Inbox"})
        this.requestsSection = this.main.getByRole("region", {name:"Requests"})
        this.dmSection = this.main.getByRole("region", {name:"Direct messages"})
        this.outingChatsSection = this.main.getByRole("region", {name:"Outing chats"})
        this.requestCount = this.requestsSection.getByTestId("inbox-requests-count")
        this.dmEmpty = this.dmSection.getByTestId("inbox-dm-empty")
        this.outingEmpty = this.outingChatsSection.getByTestId("inbox-outing-empty")
        this.requestList =this.requestsSection.getByRole("link")
        this.dmList = this.dmSection.getByRole("link")
        this.outingChatsList = this.outingChatsSection.getByRole("link")
    }
    row(list: Locator, title: string):InBoxRow{
        return new InBoxRow(list.filter({hasText:title}))
    }
    async goto(){
        await this.page.goto("/inbox")
        await expect(this.heading).toBeVisible()
    }
}

export class InBoxRow{
    readonly unread: Locator;
    readonly preview: Locator;
    readonly status: Locator;
    constructor(readonly root: Locator) {
        this.unread = this.root.getByTestId("inbox-unread")
        this.preview = this.root.getByTestId("inbox-preview")
        this.status = this.root.getByTestId("inbox-status")
    }
}