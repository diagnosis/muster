// src/api/notifications.ts

import {APIRequestContext} from "@playwright/test";
import {unwrap} from "@api/http";
import {NotificationsResponse, ResponseMessage} from "@api/types";

type ListNotificationsParams = {
    limit?: number
    offset?: number
}

export class NotificationsApi {
    constructor(private readonly request: APIRequestContext) {
    }
    // Newest first. unread_count covers every notification, not only the page returned.
    async list(params: ListNotificationsParams = {}): Promise<NotificationsResponse> {
        const resp = await this.request.get('/api/notifications', {params})
        return await unwrap<NotificationsResponse>(resp)
    }
    // Answers 200 even when the notification belongs to someone else; it just changes nothing.
    async markRead(notificationId: string): Promise<ResponseMessage> {
        const resp = await this.request.post(`/api/notifications/${notificationId}/read`)
        return await unwrap<ResponseMessage>(resp)
    }
    async markAllRead(): Promise<ResponseMessage> {
        const resp = await this.request.post('/api/notifications/read-all')
        return await unwrap<ResponseMessage>(resp)
    }
}
