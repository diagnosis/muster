// tests/ui/outing-form.spec.ts

import { test, expect } from "@fixtures/index";
import { uniqueOuting } from "@data/outings";
import { hoursFromNowISO, toLocalInput } from "@utils/date";
import { CAPACITY_NOTE, SLOT_MESSAGE } from "@data/copy";

const OUTING_URL = /\/outings\/[0-9a-f-]{36}$/;

test.describe("create", () => {
    test("Submit is disabled until all required fields are set", async ({ createActor, outingForm, loginAs }) => {
        const host = await createActor();
        await loginAs(host);
        await outingForm.gotoNew();
        const outing = uniqueOuting();

        await expect(outingForm.submit).toBeDisabled();
        await outingForm.title.fill(outing.title);
        await expect(outingForm.submit).toBeDisabled();
        await outingForm.destination.fill(outing.destination);
        await expect(outingForm.submit).toBeDisabled();
        await outingForm.meetLabel.fill(outing.meet_label);
        await expect(outingForm.submit).toBeDisabled();
        await outingForm.startsAt.fill(toLocalInput(outing.starts_at));
        await expect(outingForm.submit).toBeDisabled();
        await outingForm.pickDifficulty(outing.difficulty);
        await expect(outingForm.submit).toBeDisabled();
        await outingForm.pickPace(outing.pace);
        await expect(outingForm.submit).toBeEnabled();
    });

    test("A host creates an outing", async ({ loginAs, createActor, detailsPage, outingForm, page }) => {
        const host = await createActor();
        await loginAs(host);
        await outingForm.gotoNew();

        const input = uniqueOuting();
        await outingForm.fill(input);
        await outingForm.submit.click();

        await expect(page).toHaveURL(OUTING_URL);
        await expect(detailsPage.title).toHaveText(input.title);
        await expect(detailsPage.destination).toHaveText(input.destination);
        await expect(detailsPage.meetingPoint).toHaveText(input.meet_label);
        await expect(detailsPage.hostRow).toContainText(host.hiker.name);
        await expect(detailsPage.slotMessage).toHaveText(SLOT_MESSAGE.hosting);
    });

    test("Cost is entered in dollars", async ({ loginAs, createActor, detailsPage, outingForm }) => {
        const host = await createActor();
        await loginAs(host);
        await outingForm.gotoNew();

        await outingForm.fill(uniqueOuting({ cost_per_seat_cents: 1250 }));
        await expect(outingForm.costPerSeat).toHaveValue("12.5");
        await outingForm.submit.click();

        await expect(detailsPage.cost).toHaveText("$12.50/seat");
    });

    test("A blank cost and blank host seats mean zero", async ({ detailsPage, createActor, loginAs, outingForm, page }) => {
        const host = await createActor();
        await loginAs(host);
        await outingForm.gotoNew();

        await outingForm.fill(uniqueOuting());
        await outingForm.hostSeats.clear();
        await outingForm.costPerSeat.clear();
        await outingForm.submit.click();

        await expect(page).toHaveURL(OUTING_URL);
        await expect(detailsPage.capacity).toContainText("0 of 0 spots left");
        await expect(detailsPage.capacityNote).toHaveText(CAPACITY_NOTE.seats_short_1);
        await expect(detailsPage.cost).toBeHidden();
    });

    test("An end before the start is refused in the form", async ({ page, createActor, loginAs, outingForm }) => {
        const host = await createActor();
        await loginAs(host);
        await outingForm.gotoNew();

        await outingForm.fill(uniqueOuting({ starts_at: hoursFromNowISO(50), ends_at: hoursFromNowISO(49) }));
        await outingForm.submit.click();

        await expect(outingForm.error).toHaveText("The end time must be after the start time.");
        await expect(page).toHaveURL("/outings/new");
    });

    test("A start inside 24 hours is refused by the server", async ({ page, createActor, loginAs, outingForm }) => {
        const host = await createActor();
        await loginAs(host);
        await outingForm.gotoNew();

        const input = uniqueOuting({ starts_at: hoursFromNowISO(22), ends_at: hoursFromNowISO(25) });
        await outingForm.fill(input);
        await outingForm.submit.click();

        await expect(outingForm.error).toHaveText("outing has to be at least 24 hours in advance");
        await expect(page).toHaveURL("/outings/new");
        await expect(outingForm.title).toHaveValue(input.title);
    });

    test('Unticking "Set an end time" disables and empties the end field', async ({ loginAs, createActor, outingForm }) => {
        const host = await createActor();
        await loginAs(host);
        await outingForm.gotoNew();

        await outingForm.endsAt.fill(toLocalInput(hoursFromNowISO(75)));
        await outingForm.setEndTime.uncheck();

        await expect(outingForm.endsAt).toBeDisabled();
        await expect(outingForm.endsAt).toHaveValue("");
    });

    test("A guest is sent to login", async ({ page }) => {
        await page.goto("/outings/new");
        await expect(page).toHaveURL("/login");
    });
});

test.describe("edit", () => {
    test('"Edit outing" on the detail page opens the form', async ({ createActor, loginAs, detailsPage, outingForm }) => {
        const host = await createActor();
        const outing = await host.outings.create(uniqueOuting());

        await loginAs(host);
        await detailsPage.goto(outing.id);
        await detailsPage.editOuting();

        await expect(outingForm.heading).toHaveText("Edit outing");
    });

    test("The form opens with the outing's values", async ({ createActor, loginAs, outingForm }) => {
        const host = await createActor();
        const input = uniqueOuting({
            starts_at: hoursFromNowISO(72),
            ends_at: hoursFromNowISO(75),
            cost_per_seat_cents: 1250,
            notes: "Hello, Party!",
        });
        const outing = await host.outings.create(input);

        await loginAs(host);
        await outingForm.gotoEdit(outing.id);

        await expect(outingForm.submit).toHaveText("Save changes");
        await expect(outingForm.title).toHaveValue(input.title);
        await expect(outingForm.destination).toHaveValue(input.destination);
        await expect(outingForm.meetLabel).toHaveValue(input.meet_label);
        await expect(outingForm.startsAt).toHaveValue(toLocalInput(input.starts_at));
        await expect(outingForm.setEndTime).toBeChecked();
        await expect(outingForm.endsAt).toHaveValue(toLocalInput(input.ends_at!));
        await expect(outingForm.maxSize).toHaveValue(String(input.max_size));
        await expect(outingForm.hostSeats).toHaveValue(String(input.host_seats));
        await expect(outingForm.costPerSeat).toHaveValue("12.5");
        await expect(outingForm.difficultyOption(input.difficulty)).toBeChecked();
        await expect(outingForm.paceOption(input.pace)).toBeChecked();
        await expect(outingForm.notes).toHaveValue("Hello, Party!");
    });

    test("An outing with no end time opens with the end field off", async ({ createActor, loginAs, outingForm }) => {
        const host = await createActor();
        const outing = await host.outings.create(uniqueOuting({ ends_at: undefined }));

        await loginAs(host);
        await outingForm.gotoEdit(outing.id);

        await expect(outingForm.title).toHaveValue(outing.title);
        await expect(outingForm.setEndTime).not.toBeChecked();
        await expect(outingForm.endsAt).toBeDisabled();
    });

    test("A host changes the title", async ({ createActor, loginAs, outingForm, detailsPage, page }) => {
        const host = await createActor();
        const outing = await host.outings.create(uniqueOuting());

        await loginAs(host);
        await outingForm.gotoEdit(outing.id);
        const { title: newTitle } = uniqueOuting();
        await outingForm.title.fill(newTitle);
        await outingForm.submit.click();

        await expect(page).toHaveURL(`/outings/${outing.id}`);
        await expect(detailsPage.title).toHaveText(newTitle);
    });

    test("A non-host is bounced to the detail page", async ({ createActor, loginAs, page, detailsPage }) => {
        const [host, member] = await Promise.all([createActor(), createActor()]);
        const outing = await host.outings.create(uniqueOuting());
        const jr = await member.outings.joinRequest(outing.id);
        await host.outings.acceptRequest(jr.id);

        await loginAs(member);
        await page.goto(`/outings/${outing.id}/edit`);

        await expect(page).toHaveURL(`/outings/${outing.id}`);
        await expect(detailsPage.title).toHaveText(outing.title);
    });

    test("Removing the end time shows the start only", async ({ createActor, loginAs, outingForm, detailsPage, page }) => {
        const host = await createActor();
        const outing = await host.outings.create(
            uniqueOuting({ starts_at: hoursFromNowISO(72), ends_at: hoursFromNowISO(75) }),
        );

        await loginAs(host);
        await detailsPage.goto(outing.id);
        await expect(detailsPage.date).toContainText("–");

        await outingForm.gotoEdit(outing.id);
        await expect(outingForm.setEndTime).toBeChecked();
        await outingForm.setEndTime.uncheck();
        await expect(outingForm.endsAt).toBeDisabled();
        await outingForm.submit.click();

        await expect(page).toHaveURL(`/outings/${outing.id}`);
        await expect(detailsPage.date).toContainText("·");
        await expect(detailsPage.date).not.toContainText("–");
    });
});