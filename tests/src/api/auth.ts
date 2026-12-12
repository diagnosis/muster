import {APIRequestContext} from "@playwright/test";
import {assertOk, unwrap} from "@api/http";
import {Hiker, LoginInput, RegisterInput, ResponseMessage, UpdateProfileInput} from "@api/types";


export class AuthApi{
    constructor(private readonly request:APIRequestContext) {
    }
    async signup(data:RegisterInput){
        const resp = await this.request.post('/api/auth/signup', {data})
        return unwrap<Hiker>(resp)
    }
    async verifyEmail(token:string){
        const resp = await this.request.post('/api/auth/verify-email', {data:{token}})
        return unwrap<ResponseMessage>(resp)
    }
    async login(data:LoginInput){
        const resp = await this.request.post('/api/auth/login', {data})
        return unwrap<Hiker>(resp)
    }
    // Rotates the refresh cookie and sets a new access cookie. Refused with 401 once the session is gone.
    async refresh(): Promise<Hiker> {
        const resp = await this.request.post('/api/auth/refresh')
        return unwrap<Hiker>(resp)
    }
    // Ends this session only. The response carries no data.
    async logout(): Promise<void> {
        const resp = await this.request.post('/api/auth/logout')
        await assertOk(resp)
    }
    async me(){
        const resp = await this.request.get('/api/auth/me')
        return unwrap<Hiker>(resp)
    }
    // A missing field is left as it is.
    async updateProfile(input: UpdateProfileInput): Promise<Hiker> {
        const resp = await this.request.patch('/api/me/profile', {data: input})
        return unwrap<Hiker>(resp)
    }
}
