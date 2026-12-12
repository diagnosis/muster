import {test, expect} from "@fixtures/index";
import {OutingsApi} from "@api/outings";
import {AuthApi} from "@api/auth";

// The outing route is public, so a request with no access token would get the
// logged-out view. A caller that still holds a refresh cookie is told 401
// instead, so the client refreshes and retries.
test.describe("expired session on the public outing route", () => {

    test("a caller with only a refresh cookie gets 401, not the logged-out view", async ({createActor, newApiContext, request}) => {
        const [host, hiker] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()
        const jr = await hiker.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr.id)

        const asAnonymous = await new OutingsApi(request).detail(outing.id)
        expect(asAnonymous.my_request).toBeUndefined()
        const asHiker = await hiker.outings.detail(outing.id)
        expect(asHiker.my_request?.status).toBe("accepted")

        const {cookies} = await hiker.ctx.storageState()
        const refreshOnly = await newApiContext({cookies: cookies.filter((c) => c.name !== "access_token")})

        await expect(new OutingsApi(refreshOnly).detail(outing.id)).rejects.toMatchObject({httpStatus: 401})
    })

    test("after logout the refresh cookie is refused, and the outing is public again", async ({createActor, newApiContext}) => {
        const [host, hiker] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()
        const jr = await hiker.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr.id)

        const {cookies} = await hiker.ctx.storageState()
        const refreshOnly = await newApiContext({cookies: cookies.filter((c) => c.name !== "access_token")})
        const outings = new OutingsApi(refreshOnly)

        await hiker.auth.logout()

        await expect(outings.detail(outing.id)).rejects.toMatchObject({httpStatus: 401})
        // The refused refresh clears both cookies, so the next request is a plain anonymous one.
        await expect(new AuthApi(refreshOnly).refresh()).rejects.toMatchObject({httpStatus: 401})
        const detail = await outings.detail(outing.id)
        expect(detail.my_request).toBeUndefined()
    })
})
