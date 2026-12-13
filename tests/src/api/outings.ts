// src/api/outings.ts


import {APIRequestContext} from "@playwright/test";
import {
    CreateOutingInput,
    JoinRequest,
    JoinRequestInput,
    JoinRequestView,
    MyOutings,
    Outing,
    OutingDetail,
    Page,
    ResponseMessage,
    RestoreResponse,
    UpdateOutingInput,
} from "@api/types";
import {unwrap} from "@api/http";
import {defaultJoinRequest, uniqueOuting} from "@data/outings";
type ListOutingsParams =  {
    limit?: number
    after?:string
}

export class OutingsApi {
    constructor(private readonly request:APIRequestContext) {
    }
    async list(params:ListOutingsParams={}){
        const resp =
            await this.request.get('/api/outings', {params})
        return await unwrap<Page<Outing>>(resp)
    }
    // The caller's outings by relationship: hosting, joined (accepted), requested (pending).
    async mine(): Promise<MyOutings> {
        const resp = await this.request.get('/api/me/outings')
        return await unwrap<MyOutings>(resp)
    }
    async create(input: CreateOutingInput = uniqueOuting()) {
        const resp = await this.request.post('/api/outings', { data: input })
        return await unwrap<Outing>(resp)
    }
    async update(outingId: string, input: UpdateOutingInput): Promise<Outing> {
        const resp = await this.request.patch(`/api/outings/${outingId}`, { data: input })
        return await unwrap<Outing>(resp)
    }
    async detail(outingId: string): Promise<OutingDetail> {
        const resp = await this.request.get(`/api/outings/${outingId}`)
        return await unwrap<OutingDetail>(resp)
    }
    // Host only. With no status the server returns the pending queue.
    async listRequests(outingId: string, status?: string): Promise<JoinRequestView[]> {
        const resp = await this.request.get(`/api/outings/${outingId}/requests`, {
            params: status ? { status } : {},
        })
        return await unwrap<JoinRequestView[]>(resp)
    }
    async restoreRequest(requestId: string): Promise<RestoreResponse> {
        const resp = await this.request.post(`/api/requests/${requestId}/restore`)
        return await unwrap<RestoreResponse>(resp)
    }
    async cancel(outingId: string){
        const resp = await this.request.post(`/api/outings/${outingId}/cancel`)
        return await unwrap<ResponseMessage>(resp)
    }
    async joinRequest(outingId:string, input: JoinRequestInput = defaultJoinRequest()): Promise<JoinRequest>{
        const resp = await this.request.post(`/api/outings/${outingId}/requests`, {data:input} )
        return await unwrap<JoinRequest>(resp)
    }
    async acceptRequest(requestId: string){
        const resp = await  this.request.post(`/api/requests/${requestId}/accept`)
        return await unwrap<ResponseMessage>(resp)
    }
    async declineRequest(requestId:string){
        const resp = await this.request.post(`/api/requests/${requestId}/decline`)
        return await unwrap<ResponseMessage>(resp)
    }
    async removeMember(requestId:string){
        const resp = await this.request.delete(`/api/requests/${requestId}/member`)
        return await unwrap<ResponseMessage>(resp)
    }
    async editJoining(outingId: string, input:Partial<JoinRequestInput>){
        const resp = await this.request.patch(`/api/outings/${outingId}/requests/me`, {data:input})
        return await unwrap<JoinRequest>(resp)
    }
    async withdrawRequest(outingId:string){
        const resp = await this.request.delete(`/api/outings/${outingId}/requests/me`)
        return await unwrap<ResponseMessage>(resp)
    }
}

