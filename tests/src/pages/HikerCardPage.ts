import {expect, Locator, Page} from "@playwright/test";

export class HikerCardPage{

    readonly name: Locator
    readonly subtitle: Locator
    readonly bio: Locator
    readonly message: Locator
    readonly editProfile: Locator
    readonly error: Locator
    constructor(private readonly page: Page) {
        const main = this.page.getByRole("main")
        const card = main.getByRole("article")
        this.name = card.getByRole("heading", {level:1})
        this.subtitle = card.getByTestId("card-subtitle")
        this.bio = card.getByTestId("card-bio")
        this.message = card.getByRole("button", {name:"Message"})
        this.editProfile = card.getByRole("link", {name:"Edit profile"})
        this.error = card.getByRole("alert")
    }

    async goto(hikerId: string){
        await this.page.goto(`/hikers/${hikerId}`)
        await expect(this.name).toBeVisible()
    }
}