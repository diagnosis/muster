import { test, expect } from "@fixtures/index";
import { uniqueOuting } from "@data/outings";
import { COMMENT_EMPTY, COMMENT_REMOVED } from "@data/copy";
import { ApiErrorBody } from "@api/types";

// Every outing below pins its seats: accepting a rider needs a free seat,
// and the builder's defaults are not guaranteed to have one.
const ROOMY = { max_size: 6, host_seats: 4 };

test.describe("who sees it", () => {
    test("An empty discussion invites the first comment", async ({ createActor, detailsPage, loginAs }) => {
        const [host, member] = await Promise.all([createActor(), createActor()]);
        const outing = await host.outings.create(uniqueOuting(ROOMY));
        const jr = await member.outings.joinRequest(outing.id);
        await host.outings.acceptRequest(jr.id);

        await loginAs(member);
        await detailsPage.goto(outing.id);
        await expect(detailsPage.comments.emptyText).toHaveText(COMMENT_EMPTY);
        await expect(detailsPage.comments.input).toBeVisible();
    });

    test("An outsider has no discussion", async ({ createActor, loginAs, detailsPage }) => {
        const [host, outsider] = await Promise.all([createActor(), createActor()]);
        const outing = await host.outings.create(uniqueOuting(ROOMY));
        await host.comments.addComment(outing.id, { body: "secret plan", parent_id: null });

        await loginAs(outsider);
        await detailsPage.goto(outing.id);
        await expect(detailsPage.title).toHaveText(outing.title);
        await expect(detailsPage.comments.root).toBeHidden();
    });

    test("A guest has no discussion", async ({ createActor, detailsPage }) => {
        const host = await createActor();
        const outing = await host.outings.create(uniqueOuting(ROOMY));
        await host.comments.addComment(outing.id, { body: "secret plan", parent_id: null });

        await detailsPage.goto(outing.id);
        await expect(detailsPage.title).toHaveText(outing.title);
        await expect(detailsPage.comments.root).toBeHidden();
    });

    test("A pending requester can read and post", async ({ createActor, detailsPage, loginAs }) => {
        const [host, requester, m1, m2] = await Promise.all([
            createActor(), createActor(), createActor(), createActor(),
        ]);
        const outing = await host.outings.create(uniqueOuting(ROOMY));

        const jr1 = await m1.outings.joinRequest(outing.id);
        const jr2 = await m2.outings.joinRequest(outing.id);
        await host.outings.acceptRequest(jr1.id);
        await host.outings.acceptRequest(jr2.id);
        await requester.outings.joinRequest(outing.id);

        const hello = await m1.comments.addComment(outing.id, { body: "Hello", parent_id: null });
        await m2.comments.addComment(outing.id, { body: "Hi, there", parent_id: hello.id });
        await requester.comments.addComment(outing.id, { body: "Can I still join?", parent_id: null });

        await loginAs(requester);
        await detailsPage.goto(outing.id);

        await expect(detailsPage.comments.commentWithText("Hello").author).toHaveText(m1.hiker.name);
        await expect(detailsPage.comments.commentWithText("Hi, there").author).toHaveText(m2.hiker.name);
        await expect(detailsPage.comments.commentWithText("Can I still join?").author).toHaveText(requester.hiker.name);
        await expect(detailsPage.comments.input).toBeVisible();
    });

    test("A cancelled outing's discussion is read only", async ({ createActor, detailsPage, loginAs }) => {
        const [host, member] = await Promise.all([createActor(), createActor()]);
        const outing = await host.outings.create(uniqueOuting(ROOMY));
        const jr = await member.outings.joinRequest(outing.id);
        await host.outings.acceptRequest(jr.id);
        await member.comments.addComment(outing.id, { body: "area closed until further notice", parent_id: null });
        await host.outings.cancel(outing.id);

        await loginAs(member);
        await detailsPage.goto(outing.id);

        const comment = detailsPage.comments.commentWithText("area closed until further notice");
        await expect(comment.body).toHaveText("area closed until further notice");
        await expect(detailsPage.comments.input).toBeHidden();
        await expect(comment.reply).toBeHidden();
    });
});

test.describe("post", () => {
    test("A member posts a comment", async ({ createActor, loginAs, detailsPage }) => {
        const [host, member] = await Promise.all([createActor(), createActor()]);
        const outing = await host.outings.create(uniqueOuting(ROOMY));
        const jr = await member.outings.joinRequest(outing.id);
        await host.outings.acceptRequest(jr.id);

        await loginAs(member);
        await detailsPage.goto(outing.id);
        await detailsPage.comments.input.fill("Do I need to bring some water?");
        await detailsPage.comments.post.click();

        const comment = detailsPage.comments.commentWithText("Do I need to bring some water?");
        await expect(comment.author).toHaveText(member.hiker.name);
        await expect(detailsPage.comments.input).toHaveValue("");
        await expect(detailsPage.comments.emptyText).toBeHidden();
    });

    test("Post is disabled until there is text", async ({ createActor, loginAs, detailsPage }) => {
        const [host, member] = await Promise.all([createActor(), createActor()]);
        const outing = await host.outings.create(uniqueOuting(ROOMY));
        const jr = await member.outings.joinRequest(outing.id);
        await host.outings.acceptRequest(jr.id);

        await loginAs(member);
        await detailsPage.goto(outing.id);

        await expect(detailsPage.comments.post).toBeDisabled();
        await detailsPage.comments.input.fill("   ");
        await expect(detailsPage.comments.post).toBeDisabled();
        await detailsPage.comments.input.fill("i am a bird");
        await expect(detailsPage.comments.post).toBeEnabled();
    });

    test("A failed post keeps the text", async ({ createActor, loginAs, detailsPage, page }) => {
        const [host, member] = await Promise.all([createActor(), createActor()]);
        const outing = await host.outings.create(uniqueOuting(ROOMY));
        const jr = await member.outings.joinRequest(outing.id);
        await host.outings.acceptRequest(jr.id);

        await loginAs(member);
        await detailsPage.goto(outing.id);
        await detailsPage.comments.input.fill("Is it there?");

        const errBody: ApiErrorBody = {
            error: {
                status: 500,
                code: "internal_error",
                message: "interrupted post request",
                correlation_id: "mocked",
                timestamp: new Date().toISOString(),
            },
        };
        await page.route(`**/api/outings/${outing.id}/comments`, async (route) => {
            if (route.request().method() !== "POST") return route.fallback();
            await route.fulfill({
                status: 500,
                contentType: "application/json",
                body: JSON.stringify(errBody),
            });
        });

        await detailsPage.comments.post.click();

        await expect(detailsPage.comments.error).toHaveText("interrupted post request");
        await expect(detailsPage.comments.input).toHaveValue("Is it there?");
        await expect(detailsPage.comments.emptyText).toBeVisible();
    });
});

test.describe("reply", () => {
    test("A reply lands under its comment", async ({ createActor, loginAs, detailsPage }) => {
        const [host, h1, h2] = await Promise.all([createActor(), createActor(), createActor()]);
        const outing = await host.outings.create(uniqueOuting(ROOMY));
        const jr1 = await h1.outings.joinRequest(outing.id);
        const jr2 = await h2.outings.joinRequest(outing.id);
        await Promise.all([host.outings.acceptRequest(jr1.id), host.outings.acceptRequest(jr2.id)]);

        await h1.comments.addComment(outing.id, { body: "It is hot", parent_id: null });
        await h2.comments.addComment(outing.id, { body: "bring water", parent_id: null });

        await loginAs(host);
        await detailsPage.goto(outing.id);

        await detailsPage.comments.commentWithText("bring water").reply.click();
        await detailsPage.comments.replyInput.fill("yeah");
        await detailsPage.comments.postReply.click();

        await expect(detailsPage.comments.repliesTo("bring water").getByTestId("comment-body")).toHaveText(["yeah"]);
        await expect(detailsPage.comments.repliesTo("It is hot")).toHaveCount(0);
        await expect(detailsPage.comments.commentWithText("yeah").author).toHaveText(host.hiker.name);
    });

    test("Replies go one level deep", async ({ createActor, loginAs, detailsPage }) => {
        const [host, h1] = await Promise.all([createActor(), createActor()]);
        const outing = await host.outings.create(uniqueOuting(ROOMY));
        const jr = await h1.outings.joinRequest(outing.id);
        await host.outings.acceptRequest(jr.id);

        const parent = await host.comments.addComment(outing.id, { body: "any driver?", parent_id: null });
        await h1.comments.addComment(outing.id, { body: "i can call a friend", parent_id: parent.id });

        await loginAs(host);
        await detailsPage.goto(outing.id);

        const parentRow = detailsPage.comments.commentWithText("any driver?");
        const replies = detailsPage.comments.repliesTo("any driver?");

        await expect(replies.getByTestId("comment-body")).toHaveText(["i can call a friend"]);
        await expect(parentRow.reply).toBeVisible();
        await expect(replies.getByRole("button", { name: "Reply" })).toBeHidden();
    });
});

test.describe("like", () => {
    test("Like and unlike", async ({ createActor, loginAs, detailsPage }) => {
        const [host, h1, h2] = await Promise.all([createActor(), createActor(), createActor()]);
        const outing = await host.outings.create(uniqueOuting(ROOMY));
        const j1 = await h1.outings.joinRequest(outing.id);
        const j2 = await h2.outings.joinRequest(outing.id);
        await host.outings.acceptRequest(j1.id);
        await host.outings.acceptRequest(j2.id);
        await h1.comments.addComment(outing.id, { body: "Watch for ice!", parent_id: null });

        await loginAs(h2);
        await detailsPage.goto(outing.id);

        const comment = detailsPage.comments.commentWithText("Watch for ice!");
        await expect(comment.like).toHaveText("0");
        await expect(comment.like).toHaveAttribute("aria-pressed", "false");

        await comment.like.click();
        await expect(comment.like).toHaveText("1");
        await expect(comment.like).toHaveAttribute("aria-pressed", "true");

        await comment.like.click();
        await expect(comment.like).toHaveText("0");
        await expect(comment.like).toHaveAttribute("aria-pressed", "false");
    });

    test("Someone else's like shows in the count only", async ({ createActor, loginAs, detailsPage }) => {
        const [host, h1, h2] = await Promise.all([createActor(), createActor(), createActor()]);
        const outing = await host.outings.create(uniqueOuting(ROOMY));
        const j1 = await h1.outings.joinRequest(outing.id);
        const j2 = await h2.outings.joinRequest(outing.id);
        await host.outings.acceptRequest(j1.id);
        await host.outings.acceptRequest(j2.id);

        const comment = await h1.comments.addComment(outing.id, {
            body: "Better cancel this outing, Mahmut is on the loose",
            parent_id: null,
        });
        await h2.comments.likeComment(outing.id, comment.id);

        await loginAs(host);
        await detailsPage.goto(outing.id);

        const row = detailsPage.comments.commentWithText("Better cancel this outing, Mahmut is on the loose");
        await expect(row.like).toHaveText("1");
        await expect(row.like).toHaveAttribute("aria-pressed", "false");
    });
});

test.describe("delete", () => {
    test("An author deletes their own comment", async ({ createActor, loginAs, detailsPage }) => {
        const [host, h1] = await Promise.all([createActor(), createActor()]);
        const outing = await host.outings.create(uniqueOuting(ROOMY));
        const j1 = await h1.outings.joinRequest(outing.id);
        await host.outings.acceptRequest(j1.id);
        await h1.comments.addComment(outing.id, { body: "I need to get something", parent_id: null });

        await loginAs(h1);
        await detailsPage.goto(outing.id);

        const comment = detailsPage.comments.commentWithText("I need to get something");
        await comment.delete.click();
        await detailsPage.modal.confirm.click();

        const deleted = detailsPage.comments.commentWithText(COMMENT_REMOVED);
        await expect(deleted.body).toHaveText(COMMENT_REMOVED);
        await expect(comment.root).toHaveCount(0);
        await expect(deleted.like).toBeHidden();
        await expect(deleted.delete).toBeHidden();
    });

    test('"Never mind" keeps the comment', async ({ createActor, loginAs, detailsPage }) => {
        const [host, h1] = await Promise.all([createActor(), createActor()]);
        const outing = await host.outings.create(uniqueOuting(ROOMY));
        const j1 = await h1.outings.joinRequest(outing.id);
        await host.outings.acceptRequest(j1.id);
        await h1.comments.addComment(outing.id, { body: "I need to get something", parent_id: null });

        await loginAs(h1);
        await detailsPage.goto(outing.id);

        const comment = detailsPage.comments.commentWithText("I need to get something");
        await comment.delete.click();
        await detailsPage.modal.cancel.click();
        await expect(detailsPage.modal.root).toBeHidden();

        // load the page again so the check reflects the server, not the page as it was
        await detailsPage.goto(outing.id);
        await expect(comment.body).toHaveText("I need to get something");
        await expect(detailsPage.comments.commentWithText(COMMENT_REMOVED).root).toHaveCount(0);
    });

    test("The host can delete anyone's comment", async ({ createActor, loginAs, detailsPage }) => {
        const [host, h1] = await Promise.all([createActor(), createActor()]);
        const outing = await host.outings.create(uniqueOuting(ROOMY));
        const j1 = await h1.outings.joinRequest(outing.id);
        await host.outings.acceptRequest(j1.id);
        await h1.comments.addComment(outing.id, { body: "I need to get something", parent_id: null });

        await loginAs(host);
        await detailsPage.goto(outing.id);

        const comment = detailsPage.comments.commentWithText("I need to get something");
        await comment.delete.click();
        await detailsPage.modal.confirm.click();

        const deleted = detailsPage.comments.commentWithText(COMMENT_REMOVED);
        await expect(deleted.body).toHaveText(COMMENT_REMOVED);
        await expect(comment.root).toHaveCount(0);
    });

    test("A member cannot delete someone else's comment", async ({ createActor, loginAs, detailsPage }) => {
        const [host, h1, h2] = await Promise.all([createActor(), createActor(), createActor()]);
        const outing = await host.outings.create(uniqueOuting(ROOMY));
        const j1 = await h1.outings.joinRequest(outing.id);
        const j2 = await h2.outings.joinRequest(outing.id);
        await host.outings.acceptRequest(j1.id);
        await host.outings.acceptRequest(j2.id);
        await h1.comments.addComment(outing.id, { body: "I need to get something", parent_id: null });

        await loginAs(h2);
        await detailsPage.goto(outing.id);

        const comment = detailsPage.comments.commentWithText("I need to get something");
        await expect(comment.body).toHaveText("I need to get something");
        await expect(comment.like).toBeVisible();
        await expect(comment.delete).toBeHidden();
    });

    test("Deleting a comment keeps its replies", async ({ createActor, loginAs, detailsPage }) => {
        const [host, h1, h2] = await Promise.all([createActor(), createActor(), createActor()]);
        const outing = await host.outings.create(uniqueOuting(ROOMY));
        const j1 = await h1.outings.joinRequest(outing.id);
        const j2 = await h2.outings.joinRequest(outing.id);
        await host.outings.acceptRequest(j1.id);
        await host.outings.acceptRequest(j2.id);

        const parentComment = await h1.comments.addComment(outing.id, { body: "I need to get something", parent_id: null });
        await h2.comments.addComment(outing.id, { body: "me too", parent_id: parentComment.id });
        await host.comments.addComment(outing.id, { body: "I concur", parent_id: parentComment.id });
        await h1.comments.deleteComment(outing.id, parentComment.id);

        await loginAs(host);
        await detailsPage.goto(outing.id);

        const parent = detailsPage.comments.commentWithText(COMMENT_REMOVED);
        const replies = detailsPage.comments.repliesTo(COMMENT_REMOVED).getByTestId("comment-body");
        await expect(parent.body).toHaveText(COMMENT_REMOVED);
        await expect(parent.reply).toBeHidden();
        await expect(replies).toHaveText(["me too", "I concur"]);
    });
});