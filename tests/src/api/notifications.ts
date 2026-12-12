// src/api/notifications.ts

import {APIRequestContext} from "@playwright/test";
import {unwrap} from "@api/http";
import {NotificationsResponse} from "@api/types";

export class NotificationsApi {
    constructor(private readonly request: APIRequestContext) {
    }
    async list(): Promise<NotificationsResponse> {
        const resp = await this.request.get('/api/notifications')
        return await unwrap<NotificationsResponse>(resp)
    }
}
