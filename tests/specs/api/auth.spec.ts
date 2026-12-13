import {test, expect} from "@fixtures/index";
import {AuthApi} from "@api/auth";
import {newPassword} from "@data/identity";
import {RESET_EMAIL_TEXT, VERIFY_EMAIL, WEAK_PASSWORDS} from "@data/copy";

// A six-digit code that is guaranteed not to be the given one.
function differentCode(code: string): string {
    return code === "123456" ? "654321" : "123456"
}

test.describe("auth: sign in and out", () => {

    test("me works, logout ends it, and logging in again restores it", async ({createActor}) => {
        const actor = await createActor()
        const me = await actor.auth.me()
        expect(me.email).toBe(actor.hiker.email)

        await actor.auth.logout()
        await expect(actor.auth.me()).rejects.toMatchObject({httpStatus: 401})

        await actor.auth.login({email: actor.hiker.email, password: actor.password})
        const again = await actor.auth.me()
        expect(again.id).toBe(actor.hiker.id)
    })

    test("an email that is already registered is refused", async ({createActor}) => {
        const actor = await createActor()

        await expect(actor.auth.signup({
            email: actor.hiker.email,
            password: actor.password,
            name: actor.hiker.name,
            experience: actor.hiker.experience,
        })).rejects.toMatchObject({httpStatus: 409})
    })

    test("a wrong password is refused", async ({createActor}) => {
        const actor = await createActor()

        await expect(actor.auth.login({email: actor.hiker.email, password: `${actor.password}-wrong`}))
            .rejects.toMatchObject({httpStatus: 401})
    })
})

test.describe("auth: sessions", () => {

    test("a session can be refreshed again and again", async ({createActor}) => {
        const actor = await createActor()

        await actor.auth.refresh()
        const me = await actor.auth.me()
        expect(me.email).toBe(actor.hiker.email)
        const refreshed = await actor.auth.refresh()
        expect(refreshed.id).toBe(actor.hiker.id)
    })

    test("after logout the session cannot be refreshed", async ({createActor}) => {
        const actor = await createActor()

        await actor.auth.logout()

        await expect(actor.auth.refresh()).rejects.toMatchObject({httpStatus: 401})
    })

    test("two sessions of one hiker work side by side", async ({createActor, newApiContext}) => {
        const actor = await createActor()
        const second = new AuthApi(await newApiContext())
        await second.login({email: actor.hiker.email, password: actor.password})

        const first = await actor.auth.refresh()
        const other = await second.refresh()

        expect(first.id).toBe(actor.hiker.id)
        expect(other.id).toBe(actor.hiker.id)
    })

    test("logging out one session leaves the other signed in", async ({createActor, newApiContext}) => {
        const actor = await createActor()
        const second = new AuthApi(await newApiContext())
        await second.login({email: actor.hiker.email, password: actor.password})

        await actor.auth.logout()

        await expect(actor.auth.refresh()).rejects.toMatchObject({httpStatus: 401})
        const other = await second.refresh()
        expect(other.id).toBe(actor.hiker.id)
    })
})

test.describe("auth: email verification", () => {

    test("an unverified hiker cannot log in until the email is verified", async ({createActor, db}) => {
        const actor = await createActor({}, {verified: false})
        const credentials = {email: actor.hiker.email, password: actor.password}

        await expect(actor.auth.login(credentials)).rejects.toMatchObject({
            httpStatus: 403,
            apiErrorDetails: {code: "email_not_verified", message: VERIFY_EMAIL},
        })

        await actor.auth.verifyEmail(await db.mintVerification(actor.hiker.id))
        await actor.auth.login(credentials)
        const me = await actor.auth.me()
        expect(me.verified_at).toBeTruthy()
    })

    test("an expired link is refused", async ({createActor, db}) => {
        const actor = await createActor({}, {verified: false})
        const token = await db.mintVerification(actor.hiker.id, {ttlHours: -1})

        await expect(actor.auth.verifyEmail(token)).rejects.toMatchObject({httpStatus: 409})
    })

    test("a link works once", async ({createActor, db}) => {
        const actor = await createActor({}, {verified: false})
        const token = await db.mintVerification(actor.hiker.id)
        await actor.auth.verifyEmail(token)

        await expect(actor.auth.verifyEmail(token)).rejects.toMatchObject({httpStatus: 409})
    })

    test("a link for a hiker who is already verified is not found", async ({createActor, db}) => {
        const actor = await createActor()
        const token = await db.mintVerification(actor.hiker.id)

        await expect(actor.auth.verifyEmail(token)).rejects.toMatchObject({httpStatus: 404})
    })

    test("a made-up token is not found", async ({createActor}) => {
        const actor = await createActor()

        await expect(actor.auth.verifyEmail("not-a-real-token")).rejects.toMatchObject({httpStatus: 404})
    })
})

test.describe("auth: forgot and reset password", () => {

    const askers: Array<{name: string, email: (registered: string) => string}> = [
        {name: "a registered", email: (registered) => registered},
        {name: "an unknown", email: (registered) => `nobody.${registered}`},
    ]
    for (const {name, email} of askers) {
        test(`asking for a reset with ${name} email gets the same answer`, async ({createActor}) => {
            const actor = await createActor()

            const answer = await actor.auth.forgotPassword(email(actor.hiker.email))

            expect(answer.message).toBe(RESET_EMAIL_TEXT)
        })
    }

    test("a reset changes the password: the new one logs in, the old one does not", async ({createActor, db}) => {
        const actor = await createActor()
        const token = await db.mintVerification(actor.hiker.id, {purpose: "forgot_password"})
        const fresh = newPassword()
        await actor.auth.checkResetToken(token)

        await actor.auth.resetPassword(token, fresh)

        const hiker = await actor.auth.login({email: actor.hiker.email, password: fresh})
        expect(hiker.id).toBe(actor.hiker.id)
        await expect(actor.auth.login({email: actor.hiker.email, password: actor.password}))
            .rejects.toMatchObject({httpStatus: 401})
    })

    test("a reset link works once", async ({createActor, db}) => {
        const actor = await createActor()
        const token = await db.mintVerification(actor.hiker.id, {purpose: "forgot_password"})
        await actor.auth.resetPassword(token, newPassword())

        await expect(actor.auth.checkResetToken(token)).rejects.toMatchObject({httpStatus: 409})
        await expect(actor.auth.resetPassword(token, newPassword())).rejects.toMatchObject({httpStatus: 409})
    })

    test("a made-up reset token is not found", async ({createActor}) => {
        const actor = await createActor()
        const token = "not-a-real-token"

        await expect(actor.auth.checkResetToken(token)).rejects.toMatchObject({httpStatus: 404})
        await expect(actor.auth.resetPassword(token, newPassword())).rejects.toMatchObject({httpStatus: 404})
    })

    for (const {name, password} of WEAK_PASSWORDS) {
        test(`a ${name} new password is refused`, async ({createActor, db}) => {
            const actor = await createActor()
            const token = await db.mintVerification(actor.hiker.id, {purpose: "forgot_password"})

            await expect(actor.auth.resetPassword(token, password)).rejects.toMatchObject({httpStatus: 400})
        })
    }

    test("a reset ends that hiker's sessions and nobody else's", async ({createActor, db}) => {
        const [actor, bystander] = await Promise.all([createActor(), createActor()])
        await actor.auth.refresh()
        await bystander.auth.refresh()
        const token = await db.mintVerification(actor.hiker.id, {purpose: "forgot_password"})
        const fresh = newPassword()

        await actor.auth.resetPassword(token, fresh)

        await expect(actor.auth.refresh()).rejects.toMatchObject({httpStatus: 401})
        const other = await bystander.auth.refresh()
        expect(other.id).toBe(bystander.hiker.id)
        const back = await actor.auth.login({email: actor.hiker.email, password: fresh})
        expect(back.id).toBe(actor.hiker.id)
    })
})

test.describe("auth: login codes", () => {

    test("a valid code signs the hiker in", async ({createActor, newApiContext, db}) => {
        const actor = await createActor()
        const fresh = new AuthApi(await newApiContext())
        const code = await db.mintLoginCode(actor.hiker.id)

        await fresh.verifyLoginCode(actor.hiker.email, code)

        const me = await fresh.me()
        expect(me.id).toBe(actor.hiker.id)
    })

    test("asking for a code with an unknown email still answers 200", async ({createActor}) => {
        const actor = await createActor()

        const answer = await actor.auth.requestLoginCode(`nobody.${actor.hiker.email}`)

        expect(answer.message).toBeTruthy()
    })

    test("a wrong guess is counted, and the right code still works after it", async ({createActor, newApiContext, db}) => {
        const actor = await createActor()
        const fresh = new AuthApi(await newApiContext())
        const code = await db.mintLoginCode(actor.hiker.id)
        const wrong = differentCode(code)

        await expect(fresh.verifyLoginCode(actor.hiker.email, wrong)).rejects.toMatchObject({httpStatus: 401})
        expect(await db.loginCodeAttempts(actor.hiker.id)).toBe(1)

        await fresh.verifyLoginCode(actor.hiker.email, code)
        const me = await fresh.me()
        expect(me.id).toBe(actor.hiker.id)
    })

    test("a code verifies an unverified account, and the password works afterwards", async ({createActor, db}) => {
        const actor = await createActor({}, {verified: false})
        const code = await db.mintLoginCode(actor.hiker.id)

        await actor.auth.verifyLoginCode(actor.hiker.email, code)

        const me = await actor.auth.me()
        expect(me.verified_at).toBeTruthy()
        await actor.auth.logout()
        const hiker = await actor.auth.login({email: actor.hiker.email, password: actor.password})
        expect(hiker.id).toBe(actor.hiker.id)
    })

    test("only the newest code counts, and it works once", async ({createActor, db}) => {
        const actor = await createActor({}, {verified: false})
        const older = await db.mintLoginCode(actor.hiker.id)
        const newer = await db.mintLoginCode(actor.hiker.id)

        await expect(actor.auth.verifyLoginCode(actor.hiker.email, older)).rejects.toMatchObject({httpStatus: 401})
        expect(await db.loginCodeAttempts(actor.hiker.id)).toBe(1)

        await actor.auth.verifyLoginCode(actor.hiker.email, newer)
        await expect(actor.auth.verifyLoginCode(actor.hiker.email, newer)).rejects.toMatchObject({httpStatus: 401})
    })

    test("a garbage access token is refused, and refresh still works", async ({createActor, newApiContext}) => {
        const actor = await createActor()
        const {cookies} = await actor.ctx.storageState()
        const tampered = cookies.map((c) => c.name === "access_token" ? {...c, value: "garbage"} : c)
        const auth = new AuthApi(await newApiContext({cookies: tampered}))

        await expect(auth.me()).rejects.toMatchObject({httpStatus: 401})

        const hiker = await auth.refresh()
        expect(hiker.id).toBe(actor.hiker.id)
    })

    test("a garbage refresh token will return 401", async ({createActor, newApiContext})=>{
        const actor = await createActor()
        const {cookies} = await actor.ctx.storageState()
        const tampered = cookies.map(c=> c.name === "refresh_token"?{...c, value:"garbage"}:c)
        const auth = new AuthApi(await newApiContext({cookies:tampered}))

        await expect(auth.refresh()).rejects.toMatchObject({httpStatus: 401})
    })

    test("two refreshes at once", async({createActor, newApiContext})=>{
        const actor = await createActor()
        const {cookies} = await actor.ctx.storageState()
        const auth = new AuthApi(await newApiContext({cookies}))
        const [first, second] = await Promise.all([auth.refresh(), actor.auth.refresh()])

        expect(first.id).toBe(actor.hiker.id)
        expect(second.id).toBe(actor.hiker.id)
    })
})
