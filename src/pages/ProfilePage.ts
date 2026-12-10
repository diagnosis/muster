
// src/pages/ProfilePage.ts
import {expect, type Locator, type Page} from "@playwright/test"
import {Experience} from "@api/types";

const EXPERIENCE_LEVEL: Record<Experience, string> = {
    beginner: "Beginner",
    intermediate: "Intermediate",
    experienced: "Experienced",
}

export class ProfilePage{
    readonly heading: Locator
    readonly email: Locator
    readonly name: Locator
    readonly homeArea: Locator
    readonly bio: Locator
    readonly bioCount: Locator
    readonly experience: Locator;
    readonly saveChanges:Locator;
    readonly error: Locator
    readonly cleanHint: Locator
    readonly resetLink: Locator
    readonly resetStatus: Locator
    readonly resetError: Locator

    constructor(private readonly page: Page) {
        const form = page.getByRole("form", {name:"Profile"})
        this.heading = form.getByRole("heading", {level:1})
        this.email = form.getByTestId("profile-email")
        this.name = form.getByRole("textbox", {name:"Name"})
        this.homeArea = form.getByRole("textbox", {name:"Home area"})
        this.bio = form.getByRole("textbox", {name:"About you"})
        this.bioCount = form.getByTestId("profile-bio-count")
        this.experience = form.getByRole("group", {name:"Experience"})
        this.saveChanges = form.getByRole("button", {name:"Save changes"})
        this.error = form.getByRole("alert")
        this.cleanHint = form.getByTestId("profile-clean")
        const passwordSection = page.getByRole("region", {name:"Password"})
        this.resetLink = passwordSection.getByRole("button", {name:"Send reset link"})
        this.resetError = passwordSection.getByRole("alert")
        this.resetStatus = passwordSection.getByRole("status")
    }
    async pickExperience(value: Experience) {
        await this.experience.getByText(EXPERIENCE_LEVEL[value], { exact: true }).click()
    }
    experienceOption(value: Experience): Locator {
        return this.experience.getByRole("radio", { name: EXPERIENCE_LEVEL[value], exact: true })
    }
    async goto(){
        await this.page.goto("/me/profile")
        await expect(this.heading).toHaveText("Profile")
    }

}
