import {expect, Locator} from "@playwright/test";


export class Chat{
    readonly log: Locator
    readonly messages: Locator
    readonly emptyText: Locator
    readonly form: Locator
    readonly input: Locator
    readonly send: Locator
    readonly error: Locator
    constructor(private readonly root:Locator) {
        this.log = root.getByRole("log")
        this.messages = root.getByTestId("chat-message")
        this.emptyText = root.getByTestId("chat-empty")
        this.form = root.getByRole("form")
        this.input = this.form.getByRole("textbox")
        this.send = this.form.getByRole("button", {name:"Send"})
        this.error = this.root.getByRole("alert")
    }

    async sendText(text:string){
        await this.input.fill(text)
        await this.send.click()
        await expect(this.input).toHaveValue("")
    }
    message(text:string):ChatMessage{
        return new ChatMessage(this.messages.filter({hasText:text}))
    }
}

export class ChatMessage{
    readonly author: Locator
    readonly body: Locator
    readonly deleteBtn: Locator
    constructor(readonly root: Locator) {
        this.author = root.getByTestId("chat-author")
        this.body = root.getByTestId("chat-body")
        this.deleteBtn = root.getByRole("button", {name:"Delete message"})
    }
    async delete(){
        await this.body.click()
        await this.deleteBtn.click()
        await expect(this.body).toBeHidden()
    }
}