// src/pages/MyOutingsPage.ts

import { expect, Locator, Page } from "@playwright/test";
import { OutingCard } from "@pages/components/OutingCard";

type TabName = "Upcoming" | "In progress" | "Past";

export class MyOutingsPage {
    private readonly main: Locator;
    readonly heading: Locator;
    readonly tabs: Locator;
    readonly cards: Locator;
    readonly emptyText: Locator;
    readonly createLink: Locator;

    constructor(private readonly page: Page) {
        this.main = page.getByRole("main");
        this.heading = this.main.getByRole("heading", { level: 1 });
        this.tabs = this.main.getByRole("tablist", { name: "Outings by time" });
        this.cards = this.main.getByRole("article");
        this.emptyText = this.main.getByTestId("outings-empty");
        this.createLink = this.main.getByRole("link", { name: "Create outing" });
    }

    async goto() {
        await this.page.goto("/me/outings");
        await expect(this.heading).toHaveText("My outings");
    }

    tab(name: TabName): Locator {
        return this.tabs.getByRole("tab", { name: new RegExp(`^${name}`) });
    }

    tabCount(name: TabName): Locator {
        return this.tab(name).getByTestId("tab-count");
    }

    cardByTitle(title: string): OutingCard {
        return new OutingCard(this.main.getByRole("article", { name: title, exact: true }));
    }
}