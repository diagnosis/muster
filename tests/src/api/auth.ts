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
    // Always answers 200 with the same sentence, whether or not the email is registered.
    async forgotPassword(email: string): Promise<ResponseMessage> {
        const resp = await this.request.post('/api/auth/forgot-password', {data: {email}})
        return unwrap<ResponseMessage>(resp)
    }
    // Says whether a reset token is still usable, without using it.
    async checkResetToken(token: string): Promise<ResponseMessage> {
        const resp = await this.request.post('/api/auth/reset-password/check', {data: {token}})
        return unwrap<ResponseMessage>(resp)
    }
    // Uses the token and ends every session the hiker has.
    async resetPassword(token: string, newPassword: string): Promise<ResponseMessage> {
        const resp = await this.request.post('/api/auth/reset-password', {data: {token, new_password: newPassword}})
        return unwrap<ResponseMessage>(resp)
    }
    // Always answers 200, whether or not the email is registered.
    async requestLoginCode(email: string): Promise<ResponseMessage> {
        const resp = await this.request.post('/api/auth/login-code', {data: {email}})
        return unwrap<ResponseMessage>(resp)
    }
    // Signs the caller in, and verifies the email if it was not verified yet.
    async verifyLoginCode(email: string, code: string): Promise<Hiker> {
        const resp = await this.request.post('/api/auth/login-code/verify', {data: {email, code}})
        return unwrap<Hiker>(resp)
    }
}
