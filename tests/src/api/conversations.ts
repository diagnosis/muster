// src.api/conversations.ts

import {APIRequestContext} from "@playwright/test";
import {assertOk, unwrap} from "@api/http";
import {
    ConversationResponse,
    ConversationView,
    ListConversationsResponse,
    ListMessagesResponse,
    Message,
} from "@api/types";

export class ConversationsApi{
    constructor(private readonly request:APIRequestContext) {
    }
    async startDM(hikerId:string):Promise<ConversationResponse>{
        const resp = await this.request.post('/api/dms', {data: {hiker_id:hikerId}})
        return unwrap<ConversationResponse>(resp)
    }
    async acceptDM(conversationId:string){
        const resp = await this.request.post(`/api/conversations/${conversationId}/accept`)
        await assertOk(resp)
    }
    async declineDM(conversationId:string){
        const resp = await this.request.post(`/api/conversations/${conversationId}/decline`)
        await assertOk(resp)
    }
    async reopenDM(conversationId:string){
        const resp = await this.request.post(`/api/conversations/${conversationId}/reopen`)
        await assertOk(resp)
    }
    async list():Promise<ListConversationsResponse>{
        const resp = await this.request.get('/api/conversations')
        return unwrap<ListConversationsResponse>(resp)
    }
    async get(conversationId: string): Promise<ConversationView> {
        const resp = await this.request.get(`/api/conversations/${conversationId}`)
        return unwrap<ConversationView>(resp)
    }
    async listMessages(conversationId: string): Promise<ListMessagesResponse> {
        const resp = await this.request.get(`/api/conversations/${conversationId}/messages`)
        return unwrap<ListMessagesResponse>(resp)
    }
    async postMessage(conversationId:string, input:{body:string}):Promise<Message>{
        const resp = await this.request.post(`/api/conversations/${conversationId}/messages`, {data:input})
        return unwrap<Message>(resp)
    }
    async deleteMessage(messageId:string){
        const resp = await this.request.delete(`/api/messages/${messageId}`)
        await assertOk(resp)
    }
    async markRead(conversationId:string, input:{seq:number}){
        const resp = await this.request.post(`/api/conversations/${conversationId}/read`, {data:input})
        await assertOk(resp)
    }
}