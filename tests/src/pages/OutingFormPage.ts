// src/pages/OutingFormPage.ts

import { expect, Locator, Page } from "@playwright/test";
import { CreateOutingInput, Difficulty, Pace } from "@api/types";
import { toLocalInput } from "@utils/date";

const DIFFICULTY_LABEL: Record<Difficulty, string> = { easy: "Easy", moderate: "Moderate", hard: "Hard" };
const PACE_LABEL: Record<Pace, string> = { relaxed: "Relaxed", moderate: "Moderate", fast: "Fast" };

/** The outing form, used by both /outings/new and /outings/{id}/edit. */
export class OutingFormPage {
    readonly form: Locator;
    readonly heading: Locator;

    // where & when
    readonly title: Locator;
    readonly destination: Locator;
    readonly meetLabel: Locator;
    readonly startsAt: Locator;
    readonly setEndTime: Locator;
    readonly endsAt: Locator;

    // seats & cost
    readonly maxSize: Locator;
    readonly hostSeats: Locator;
    readonly costPerSeat: Locator; // in dollars

    // what it's like
    readonly difficulty: Locator;
    readonly pace: Locator;
    readonly notes: Locator;

    readonly error: Locator;
    readonly submit: Locator; // "Create outing" or "Save changes"

    constructor(private readonly page: Page) {
        this.form = page.getByRole("form", { name: /Create outing|Edit outing/ });
        this.heading = this.form.getByRole("heading", { level: 1 });

        this.title = this.form.getByRole("textbox", { name: "Title" });
        this.destination = this.form.getByRole("textbox", { name: "Destination" });
        this.meetLabel = this.form.getByRole("textbox", { name: "Meet label" });
        this.startsAt = this.form.getByLabel("Starts at");
        this.setEndTime = this.form.getByRole("checkbox", { name: "Set an end time" });
        this.endsAt = this.form.getByLabel("Ends at");

        this.maxSize = this.form.getByRole("spinbutton", { name: "Max size" });
        this.hostSeats = this.form.getByRole("spinbutton", { name: "Host seats" });
        this.costPerSeat = this.form.getByRole("spinbutton", { name: "Cost per seat" });

        this.difficulty = this.form.getByRole("group", { name: "Difficulty" });
        this.pace = this.form.getByRole("group", { name: "Pace" });
        this.notes = this.form.getByRole("textbox", { name: "Notes" });

        this.error = this.form.getByRole("alert");
        this.submit = this.form.getByRole("button", { name: /Create outing|Save changes/ });
    }

    async gotoNew() {
        await this.page.goto("/outings/new");
        await expect(this.heading).toHaveText("Create outing");
    }

    async gotoEdit(outingId: string) {
        await this.page.goto(`/outings/${outingId}/edit`);
        await expect(this.heading).toHaveText("Edit outing");
    }

    /** The radio for one difficulty, e.g. to assert toBeChecked(). */
    difficultyOption(value: Difficulty): Locator {
        return this.difficulty.getByRole("radio", { name: DIFFICULTY_LABEL[value] });
    }

    paceOption(value: Pace): Locator {
        return this.pace.getByRole("radio", { name: PACE_LABEL[value] });
    }

    /** Fills the form from API-shaped input; does not submit. */
    async fill(input: CreateOutingInput) {
        await this.title.fill(input.title);
        await this.destination.fill(input.destination);
        await this.meetLabel.fill(input.meet_label);
        await this.startsAt.fill(toLocalInput(input.starts_at));
        if (input.ends_at) {
            await this.setEndTime.check();
            await this.endsAt.fill(toLocalInput(input.ends_at));
        }

        await this.maxSize.fill(String(input.max_size));
        if (input.host_seats !== undefined) await this.hostSeats.fill(String(input.host_seats));
        if (input.cost_per_seat_cents !== undefined) {
            await this.costPerSeat.fill(String(input.cost_per_seat_cents / 100));
        }

        // the radios are covered by their labels, so click the label text
        await this.pickDifficulty(input.difficulty);
        await this.pickPace(input.pace);
        if (input.notes) await this.notes.fill(input.notes);
    }
    async pickDifficulty(value: Difficulty) {
        await this.difficulty.getByText(DIFFICULTY_LABEL[value], { exact: true }).click()
    }
    async pickPace(value: Pace) {
        await this.pace.getByText(PACE_LABEL[value], { exact: true }).click()
    }
}