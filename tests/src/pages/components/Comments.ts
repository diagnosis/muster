// src/pages/components/Comments.ts

import { Locator, Page } from "@playwright/test";

export class Comments {
    readonly root: Locator;
    readonly all: Locator;       // every comment and reply
    readonly threads: Locator;   // one per top-level comment, holding it and its replies
    readonly emptyText: Locator;

    // main form
    readonly input: Locator;
    readonly post: Locator;
    readonly error: Locator;

    // reply form, rendered after clicking Reply on a comment
    readonly replyInput: Locator;
    readonly postReply: Locator;
    readonly replyError: Locator;

    constructor(private readonly page: Page, scope: Locator) {
        this.root = scope.getByRole("region", { name: "Discussion" });
        this.all = this.root.getByRole("article");
        this.threads = this.root.getByTestId("comment-thread");
        this.emptyText = this.root.getByTestId("comment-empty");

        const form = this.root.getByRole("form", { name: "Add Comment" });
        this.input = form.getByRole("textbox");
        this.post = form.getByRole("button", { name: "Post" });
        this.error = form.getByRole("alert");

        const replyForm = this.root.getByRole("form", { name: "Reply" });
        this.replyInput = replyForm.getByRole("textbox");
        this.postReply = replyForm.getByRole("button", { name: "Post reply" });
        this.replyError = replyForm.getByRole("alert");
    }

    /** The comment or reply with exactly this text. */
    commentWithText(text: string): CommentRow {
        return new CommentRow(this.all.filter({ has: this.exactText(text) }));
    }

    /** The replies under the top-level comment with this text. */
    repliesTo(text: string): Locator {
        return this.threads
            .filter({ has: this.exactText(text) })
            .getByTestId("comment-replies")
            .getByRole("article");
    }

    private exactText(text: string): Locator {
        return this.page.getByText(text, { exact: true });
    }
}

export class CommentRow {
    readonly author: Locator;
    readonly body: Locator;
    readonly like: Locator;   // aria-pressed is the liked state; its text is the like count
    readonly reply: Locator;  // top-level comments only, while discussion is open
    readonly delete: Locator; // the comment's author or the host

    constructor(readonly root: Locator) {
        this.author = root.getByRole("link");
        this.body = root.getByTestId("comment-body");
        this.like = root.getByRole("button", { name: "Like" });
        this.reply = root.getByRole("button", { name: "Reply" });
        this.delete = root.getByRole("button", { name: "Delete" });
    }
}