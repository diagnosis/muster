// src/api/hikers.ts

import {APIRequestContext} from "@playwright/test";
import {unwrap} from "@api/http";
import {HikerCard} from "@api/types";

export class HikersApi {
    constructor(private readonly request: APIRequestContext) {
    }
    async card(hikerId: string): Promise<HikerCard> {
        const resp = await this.request.get(`/api/hikers/${hikerId}`)
        return unwrap<HikerCard>(resp)
    }
}
