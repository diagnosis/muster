import {APIRequestContext,BrowserContext, Page, request, test as base} from '@playwright/test'
import {OutingsApi} from "@api/outings";
import {Hiker, RegisterInput} from "@api/types";
import {AuthApi} from "@api/auth";
import {uniqueIdentity} from "@data/identity";
import {DBClient} from "@data/db";
import {Header} from "@pages/components/Header";
import {LoginPage} from "@pages/LoginPage";
import {SignupPage} from "@pages/SingupPage";
import {VerifyEmailPage} from "@pages/VerifyEmailPage";
import {ResetPasswordPage} from "@pages/ResetPasswordPage";
import {BrowseOutingsPage} from "@pages/BrowseOutingPage";
import {OutingDetailsPage} from "@pages/OutingDetailsPage";
import {CommentsApi} from "@api/comments";
import {OutingFormPage} from "@pages/OutingFormPage";
import {MyOutingsPage} from "@pages/MyOutingsPage";
import {ProfilePage} from "@pages/ProfilePage";
import {HikerCardPage} from "@pages/HikerCardPage";
import {Notifications} from "@pages/components/Notifications";
import {ConversationsApi} from "@api/conversations";
import {NotificationsApi} from "@api/notifications";
import {HikersApi} from "@api/hikers";
import {InboxPage} from "@pages/InboxPage";
import {ConversationPage} from "@pages/ConversationPage";

export interface Actor{
    hiker: Hiker
    ctx: APIRequestContext
    password: string
    dispose: () => Promise<void>
    auth: AuthApi
    outings: OutingsApi
    comments: CommentsApi
    conversations: ConversationsApi
    notifications: NotificationsApi
    hikers: HikersApi
}

type Cookies = Awaited<ReturnType<APIRequestContext['storageState']>>['cookies']

type Fixtures = {
    createActor: (overrides?: Partial<RegisterInput>, options?:{verified?:boolean}) => Promise<Actor>
    header: Header
    loginAs: (actor:Actor) => Promise<void>
    openAs: (actor:Actor) => Promise<Page>
    newApiContext: (options?: { cookies?: Cookies }) => Promise<APIRequestContext>
    openResetPage: (options?: { expired?: boolean }) => Promise<{ actor: Actor; raw: string }>
    loginPage: LoginPage
    signupPage: SignupPage
    verifyEmailPage: VerifyEmailPage
    resetPasswordPage: ResetPasswordPage
    browsePage: BrowseOutingsPage
    detailsPage: OutingDetailsPage
    outingForm: OutingFormPage
    myOutings: MyOutingsPage
    profile: ProfilePage
    hikerCard: HikerCardPage
    notifications: Notifications
    inbox: InboxPage
    conversations: ConversationPage
}

type WorkerFixtures = {
    db: DBClient
}

export const test = base.extend<Fixtures, WorkerFixtures>({
    db: [async ({}, use)=>{
        const db = new DBClient()
        await use(db)
        await db.close()
    }, {scope:'worker'}],
    createActor: async({db}, use) => {
        const created: Actor[] = []

         await use( async (overrides = {}, {verified = true} = {}) => {
            const input :RegisterInput = {
                ...uniqueIdentity(),
                ...overrides
            }
            const ctx = await request.newContext({})
             const auth = new AuthApi(ctx)
             const outings = new OutingsApi(ctx)
             const comments = new CommentsApi(ctx)
             const conversations = new ConversationsApi(ctx)
             const notifications = new NotificationsApi(ctx)
             const hikers = new HikersApi(ctx)
             let hiker = await auth.signup(input)
             if (verified) {
                 const token = await db.mintVerification(hiker.id)
                 await auth.verifyEmail(token)
                 hiker = await auth.login({ email: input.email, password: input.password })
             }
             const actor: Actor = { hiker, ctx, password: input.password, dispose: () => ctx.dispose(), auth, outings, comments, conversations, notifications, hikers }
             created.push(actor)
             return actor
        } )
        await Promise.all(created.map(actor => actor.dispose()))
    },
    // A bare request context, optionally seeded with cookies, for tests about sessions:
    // an anonymous caller, or one holding only some of an actor's cookies. Disposed after the test.
    newApiContext: async ({}, use) => {
        const contexts: APIRequestContext[] = []
        await use(async ({ cookies = [] } = {}) => {
            const ctx = await request.newContext({ storageState: { cookies, origins: [] } })
            contexts.push(ctx)
            return ctx
        })
        await Promise.all(contexts.map((ctx) => ctx.dispose()))
    },
    openResetPage: async({createActor, resetPasswordPage, db}, use) => {
        await use(async (options = {}) => {
            const actor = await createActor()
            const raw = await db.mintVerification(actor.hiker.id, {purpose: "forgot_password",  ttlHours: options.expired ? -1 : undefined,})
            await resetPasswordPage.goto(raw)
            return {actor, raw}
        })
    },

    header: async ({page, isMobile}, use)=>{
        const header = new Header(page, isMobile)
        await use (header)
    },
    loginAs: async({ context }, use) => {
        await use(async (actor:Actor)=>{
            const state = await actor.ctx.storageState()
            await context.addCookies(state.cookies)
        })
    },
    openAs: async({browser}, use) => {
        const contexts : BrowserContext[] = []
        await use(async (actor:Actor)=>{
            const context = await browser.newContext()
            contexts.push(context)
            const state = await actor.ctx.storageState()
            await context.addCookies(state.cookies)
            return context.newPage()
        })
        await Promise.all(contexts.map((c)=>c.close()))
    },
    loginPage: async ({page}, use) =>{
        const login = new LoginPage(page)
        await use(login)
    },
    signupPage: async ({page}, use) =>{
        const signup = new SignupPage(page)
        await use(signup)
    },
    verifyEmailPage: async ({page}, use) =>{
        const verifyEmail = new VerifyEmailPage(page)
        await use(verifyEmail)
    },
    resetPasswordPage: async({page}, use)=>{
        const resetPassword = new ResetPasswordPage(page)
        await use(resetPassword)
    },
    browsePage: async({page}, use)=>{
        const browse = new BrowseOutingsPage(page)
        await use(browse)
    },
    detailsPage: async ({page}, use)=>{
        const details = new OutingDetailsPage(page)
        await use(details)
    },
    outingForm: async({page}, use)=>{
        const outingForm = new OutingFormPage(page)
        await use(outingForm)
    },
    myOutings: async({page}, use)=>{
        const myOutings = new MyOutingsPage(page)
        await use(myOutings)
    },
    profile: async({page}, use)=>{
        const profile = new ProfilePage(page)
        await use(profile)
    },
    hikerCard: async ({page}, use)=>{
        const card = new HikerCardPage(page)
        await use(card)
    },
    notifications: async({page}, use)=>{
        const notif = new Notifications(page)
        await use(notif)
    },
    inbox: async({page}, use)=>{
        const inbox = new InboxPage(page)
        await use(inbox)
    },
    conversations: async({page}, use)=>{
        const conversations = new ConversationPage(page)
        await use(conversations)
    }



})

export {expect} from '@playwright/test'