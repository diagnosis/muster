import {test, expect} from "@fixtures/index";
import {CommentView} from "@api/types";

function byId(comments: CommentView[], id: string): CommentView {
    const found = comments.find((c) => c.id === id)
    if (!found) throw new Error(`comment ${id} is not in the list`)
    return found
}

test.describe("comments", () => {

    test("a pending requester, a member and the host can all comment, one level of replies", async ({createActor}) => {
        const [host, requested, accepted] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create()
        await requested.outings.joinRequest(outing.id)
        const jr = await accepted.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr.id)

        const first = await requested.comments.addComment(outing.id, {body: "hello", parent_id: null})
        const reply = await accepted.comments.addComment(outing.id, {body: "hi there", parent_id: first.id})
        const hostComment = await host.comments.addComment(outing.id, {body: "I will cancel if the weather stays bad", parent_id: null})

        expect(first).toMatchObject({body: "hello", parent_id: null})
        expect(reply).toMatchObject({body: "hi there", parent_id: first.id})
        expect(hostComment.parent_id).toBeNull()
    })

    test("a reply to a reply is refused", async ({createActor}) => {
        const [host, requested, accepted] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create()
        await requested.outings.joinRequest(outing.id)
        const jr = await accepted.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr.id)
        const top = await host.comments.addComment(outing.id, {body: "please bring bear spray", parent_id: null})
        const reply = await accepted.comments.addComment(outing.id, {body: "do you want me to buy one?", parent_id: top.id})

        await expect(requested.comments.addComment(outing.id, {body: "I have one", parent_id: reply.id}))
            .rejects.toMatchObject({httpStatus: 409})
    })

    test("a stranger can neither read nor comment", async ({createActor}) => {
        const [host, stranger] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()
        await host.comments.addComment(outing.id, {body: "So cold tomorrow", parent_id: null})

        await expect(stranger.comments.listComments(outing.id)).rejects.toMatchObject({httpStatus: 403})
        await expect(stranger.comments.addComment(outing.id, {body: "call us for web development", parent_id: null}))
            .rejects.toMatchObject({httpStatus: 403})
    })

    test("a cancelled outing's discussion is read-only", async ({createActor}) => {
        const [host, member] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()
        const jr = await member.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr.id)

        await host.outings.cancel(outing.id)

        await expect(member.comments.addComment(outing.id, {body: "Why cancelled?", parent_id: null}))
            .rejects.toMatchObject({httpStatus: 409})
    })
})

test.describe("comments: deleting", () => {

    test("an author deletes their own comment: the body is emptied and replies survive", async ({createActor}) => {
        const [host, author, other] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create()
        const jr1 = await author.outings.joinRequest(outing.id)
        const jr2 = await other.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr1.id)
        await host.outings.acceptRequest(jr2.id)
        const parent = await author.comments.addComment(outing.id, {body: "So cold tomorrow", parent_id: null})
        const reply1 = await author.comments.addComment(outing.id, {body: "bring thicker clothes", parent_id: parent.id})
        const reply2 = await other.comments.addComment(outing.id, {body: "carry emergency clothing", parent_id: parent.id})

        await author.comments.deleteComment(outing.id, parent.id)

        const {comments} = await host.comments.listComments(outing.id)
        expect(byId(comments, parent.id)).toMatchObject({deleted: true, body: ""})
        expect(byId(comments, reply1.id)).toMatchObject({deleted: false, body: reply1.body})
        expect(byId(comments, reply2.id)).toMatchObject({deleted: false, body: reply2.body})
    })

    test("the host deletes someone else's comment: the body is emptied and replies survive", async ({createActor}) => {
        const [host, author, other] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create()
        const jr1 = await author.outings.joinRequest(outing.id)
        const jr2 = await other.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr1.id)
        await host.outings.acceptRequest(jr2.id)
        const parent = await author.comments.addComment(outing.id, {body: "My car is broken", parent_id: null})
        const reply1 = await author.comments.addComment(outing.id, {body: "Can someone pick me up?", parent_id: parent.id})
        const reply2 = await other.comments.addComment(outing.id, {body: "sure I can", parent_id: parent.id})

        await host.comments.deleteComment(outing.id, parent.id)

        const {comments} = await host.comments.listComments(outing.id)
        expect(byId(comments, parent.id)).toMatchObject({deleted: true, body: ""})
        expect(byId(comments, reply1.id)).toMatchObject({deleted: false, body: reply1.body})
        expect(byId(comments, reply2.id)).toMatchObject({deleted: false, body: reply2.body})
    })

    test("neither a stranger nor another member can delete a comment", async ({createActor}) => {
        const [host, member1, member2, stranger] =
            await Promise.all([createActor(), createActor(), createActor(), createActor()])
        const outing = await host.outings.create()
        const jr1 = await member1.outings.joinRequest(outing.id)
        const jr2 = await member2.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr1.id)
        await host.outings.acceptRequest(jr2.id)
        const top = await host.comments.addComment(outing.id, {body: "So cold tomorrow", parent_id: null})
        const byMember1 = await member1.comments.addComment(outing.id, {body: "bring thicker clothes", parent_id: top.id})
        const byMember2 = await member2.comments.addComment(outing.id, {body: "carry emergency clothing", parent_id: top.id})

        await expect(stranger.comments.deleteComment(outing.id, byMember1.id)).rejects.toMatchObject({httpStatus: 403})
        await expect(member1.comments.deleteComment(outing.id, byMember2.id)).rejects.toMatchObject({httpStatus: 403})
    })
})

test.describe("comments: likes", () => {

    test("the list carries like counts, whether the viewer liked it, and the author's name", async ({createActor}) => {
        const [host, requested, accepted] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create()
        await requested.outings.joinRequest(outing.id)
        const jr = await accepted.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr.id)
        const first = await requested.comments.addComment(outing.id, {body: "hello", parent_id: null})
        const reply = await accepted.comments.addComment(outing.id, {body: "hi there", parent_id: first.id})
        const hostComment = await host.comments.addComment(outing.id, {body: "I will cancel if the weather stays bad", parent_id: null})

        await accepted.comments.likeComment(outing.id, hostComment.id)
        await host.comments.likeComment(outing.id, hostComment.id)
        await requested.comments.likeComment(outing.id, reply.id)

        const {comments} = await accepted.comments.listComments(outing.id)
        expect(byId(comments, hostComment.id))
            .toMatchObject({like_count: 2, liked_by_me: true, author_name: host.hiker.name})
        expect(byId(comments, reply.id))
            .toMatchObject({like_count: 1, liked_by_me: false, author_name: accepted.hiker.name})
    })

    test("liking twice counts once, and unliking twice removes it once", async ({createActor}) => {
        const [host, member, requested] = await Promise.all([createActor(), createActor(), createActor()])
        const outing = await host.outings.create()
        const jr = await member.outings.joinRequest(outing.id)
        await requested.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr.id)
        const comment = await member.comments.addComment(outing.id, {body: "I love hiking", parent_id: null})
        const asHost = async () => byId((await host.comments.listComments(outing.id)).comments, comment.id)

        await host.comments.likeComment(outing.id, comment.id)
        await requested.comments.likeComment(outing.id, comment.id)
        expect(await asHost()).toMatchObject({like_count: 2, liked_by_me: true})

        await host.comments.likeComment(outing.id, comment.id)
        expect(await asHost()).toMatchObject({like_count: 2, liked_by_me: true})

        await host.comments.unlikeComment(outing.id, comment.id)
        expect(await asHost()).toMatchObject({like_count: 1, liked_by_me: false})

        await host.comments.unlikeComment(outing.id, comment.id)
        expect(await asHost()).toMatchObject({like_count: 1, liked_by_me: false})
    })

    test("a deleted comment cannot be liked", async ({createActor}) => {
        const [host, member] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()
        const jr = await member.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr.id)
        const comment = await member.comments.addComment(outing.id, {body: "I love hiking", parent_id: null})
        await member.comments.deleteComment(outing.id, comment.id)

        await expect(host.comments.likeComment(outing.id, comment.id)).rejects.toMatchObject({httpStatus: 409})
    })
})

test.describe("comments: body and removed parents", () => {

    test("a removed comment cannot be replied to", async ({createActor}) => {
        const [host, member] = await Promise.all([createActor(), createActor()])
        const outing = await host.outings.create()
        const jr = await member.outings.joinRequest(outing.id)
        await host.outings.acceptRequest(jr.id)
        const top = await host.comments.addComment(outing.id, {body: "meet at the upper lot", parent_id: null})
        await host.comments.deleteComment(outing.id, top.id)

        await expect(member.comments.addComment(outing.id, {body: "which one?", parent_id: top.id}))
            .rejects.toMatchObject({httpStatus: 409})
    })

    test("a comment body is 1 to 2000 characters", async ({createActor}) => {
        const host = await createActor()
        const outing = await host.outings.create()

        await expect(host.comments.addComment(outing.id, {body: "", parent_id: null}))
            .rejects.toMatchObject({httpStatus: 400})
        await expect(host.comments.addComment(outing.id, {body: "a".repeat(2001), parent_id: null}))
            .rejects.toMatchObject({httpStatus: 400})
        const longest = await host.comments.addComment(outing.id, {body: "a".repeat(2000), parent_id: null})
        expect(longest.body).toHaveLength(2000)
    })
})
