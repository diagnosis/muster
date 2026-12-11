import { Locator, Page } from "@playwright/test";

export class Notifications {
    readonly region: Locator
    readonly rows: Locator
    readonly markAllRead: Locator
    readonly emptyText: Locator
    readonly error: Locator

    constructor(page: Page) {
        this.region = page.getByRole("region", { name: "Notifications" })
        this.rows = this.region.getByRole("listitem")
        this.markAllRead = this.region.getByRole("button", { name: "Mark all read" })
        this.emptyText = this.region.getByTestId("notification-empty")
        this.error = this.region.getByRole("alert")
    }

    row(text: string): Locator {
        return this.rows.filter({ hasText: text })
    }
}