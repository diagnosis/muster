
// src/pages/components/HostControls.ts

import {Locator} from "@playwright/test";

export class HostControls {
    readonly hostSection: Locator
    readonly tabs: Locator;
    readonly requests: Locator;
    readonly empty: Locator;
    readonly error: Locator;
    readonly lockedNote: Locator;
    readonly editOuting: Locator;
    readonly cancelOuting: Locator;

    constructor(scope: Locator) {
        this.hostSection = scope.getByRole("region", {name:"Requests"})
        this.tabs = this.hostSection.getByRole('tablist', { name: 'Filter requests by status' });
        this.requests = this.hostSection.getByTestId("request-item")
        this.empty = this.hostSection.getByTestId("requests-empty")
        this.error = this.hostSection.getByRole("alert")
        this.lockedNote = scope.getByTestId("requests-locked")
        this.editOuting = scope.getByRole('link', { name: 'Edit outing' });
        this.cancelOuting = scope.getByRole('button', { name: 'Cancel outing' });
    }

    tab(name: 'Waiting' | 'Declined' | 'Removed'): Locator {
        return this.tabs.getByRole('tab', { name: new RegExp(`^${name}`) });
    }

    request(hikerName: string): Locator {
        return this.requests.filter({ hasText: hikerName });
    }

    requestButton(hikerName: string): Locator {
        return this.hostSection.getByRole('button', { name: `${hikerName} requests` });
    }

    restoreButton(hikerName:string) :Locator{
        return this.hostSection.getByRole('button', {name: `Restore ${hikerName}`})
    }
}