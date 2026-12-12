import {APIRequestContext} from "@playwright/test";
import {unwrap} from "@api/http";
import{OutingComment, ListCommentResponse, ResponseMessage} from "@api/types";


export class CommentsApi{
    constructor(private readonly request:APIRequestContext) {
    }

    async listComments(outingId:string){
        const resp = await this.request.get(`/api/outings/${outingId}/comments`)
        return unwrap<ListCommentResponse>(resp)
    }

    async addComment(outingId:string ,input:{body:string, parent_id:string|null}){
        const resp = await this.request.post(`/api/outings/${outingId}/comments`, {data:input})
        return unwrap<OutingComment>(resp)
    }

    async deleteComment(outingId:string, commentId:string){
        const resp = await this.request.delete(`/api/outings/${outingId}/comments/${commentId}`)
        return unwrap<ResponseMessage>(resp)
    }

    async likeComment(outingId:string, commentId: string){
        const resp = await this.request.post(`/api/outings/${outingId}/comments/${commentId}/like`)
        return unwrap(resp)
    }

    async unlikeComment(outingId:string, commentId:string){
        const resp = await this.request.delete(`/api/outings/${outingId}/comments/${commentId}/like`)
        return unwrap(resp)
    }
}