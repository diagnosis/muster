
// src/pages/components/Modal.ts

import {Locator, Page} from "@playwright/test";

/** All four dialogs on this page share one Modal component; only one is open at a time. */
export class Modal {
    readonly root: Locator;
    readonly title: Locator;
    readonly close: Locator;
    readonly error: Locator;
    readonly cancel: Locator;
    readonly confirm: Locator;
    readonly accept: Locator;
    readonly decline: Locator;
    readonly facts: Locator;
    readonly capacityWarning: Locator;
    readonly waitingRows: Locator;
    readonly myWaitingRow: Locator;

    constructor(page: Page) {
        this.root = page.getByRole('dialog');
        this.title = this.root.getByRole('heading', { level: 3 });
        this.close = this.root.getByRole('button', { name: 'Close' });
        this.error = this.root.getByRole("alert")
        this.cancel = this.root.getByRole('button', { name: 'Never mind' });
        this.confirm = this.root.getByRole('button', { name: /^Yes/ });
        this.accept = this.root.getByRole('button', { name: 'Accept' });
        this.decline = this.root.getByRole('button', { name: 'Decline' });
        this.facts = this.root.getByRole('definition');
        this.capacityWarning = this.root.getByRole("status")
        this.waitingRows = this.root.getByRole('listitem');
        this.myWaitingRow = this.root.locator('li[aria-current]');
    }
}