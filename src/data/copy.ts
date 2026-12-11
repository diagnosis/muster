// src/data/copy.ts


export const EMAIL_EXISTS = "email already registered"
export const SHORT_PASSWORD = "Password must be at least 8 characters"
export const INVALID_PASSWORD = "Password must contain at least one uppercase letter, one lowercase letter, and one number"
export const VALIDATION_FAILED = "validation failed"

export const VERIFY_SUCCESS = "Your email is verified."
export const VERIFY_EXPIRED_OR_USED = 'This link has expired or was already used.'
export const VERIFY_INVALID = 'This link is not valid.'

export const INVALID_CREDENTIALS = 'invalid login credentials'
export const VERIFY_EMAIL = 'email needs to be verified.'
export const RESEND_VERIFICATION_STATUS = "If email provided matches our record, you will receive a verification email"


export const RESET_EMAIL_TEXT = 'If email provided matches our record, you will receive a password reset email shortly.'
export const PASS_CHANGE_SUCCESS = 'Password was changed successfully!'
export const INVALID_TOKEN = "This reset link is invalid or has expired."

export const WEAK_PASSWORDS =
    [
        {name:"short", password:"Sh0rt", message:SHORT_PASSWORD},
        {name:"weak", password:"WeakPassword", message:INVALID_PASSWORD}
    ]


export const SLOT_MESSAGE = {
    requested: 'Requested — waiting on host',
    cancelled: "This outing was cancelled",
    accepted: "You're going! 🎉",
    declined: "The host declined this request.",
    removed: "The host removed you from this outing.",
    started: "This outing has already started.",
    hosting: "You're hosting"
} as const

export const SLOT_FULL_WARNING = "⚠️This outing is full — you can still request in case a spot opens."

export const MODAL_FULL_ERROR = "outing is full or request is not pending"
export const MODAL_FULL_WARNING = "⚠️ Looks like there isn't room for 1 right now."

export const CAPACITY_NOTE = {
    full: "This outing is full.",
    no_seats_left: "No seats left — a driver could open more spots. 🚗",
    seats_short_2: "⚠️ 2 more seats needed — join as a driver?",
    seats_short_1: "⚠️ 1 more seat needed — join as a driver?",
}

export const COMMENT_EMPTY = "No comments yet - start the conversation."
export const COMMENT_REMOVED = "[comment removed]"

export const MY_OUTINGS_EMPTY = "Nothing coming up. Host a hike or find one to join.Create outing"
export const OUTING_LABEL = {
    hosting: "You're hosting",
    going: "You're going",
    asked: "You asked",
    went: "You went"
}

export const NOTIFICATIONS_EMPTY = "You're all caught up."

export const DM_EMPTY = "No direct messages yet. Message someone from an outing's roster."
export const OUTING_EMPTY = "Join or host an outing to get its group chat."

export const INBOX_STATUS = {
    waiting: "Waiting",
    request: "Request",
    closed: "Closed",
} as const

export const INBOX_PREVIEW = {
    sent: "Request sent",
    received: "Wants to message you",
    closed: "Conversation closed",
    none: "No messages yet",
} as const

export const DM_REQUEST_NOTICE = "Accept to reply. If you decline, the request closes and they are not notified."

export const CONVERSATION = {
    notMember: "You're not part of this conversation.",
    youClosed: "You closed this conversation",
    hintAccept: "Accept the request to reply",
    hintClosed: "This conversation is closed",
    subtitleDM: "Direct message",
    subtitleRequest: "Message request",
    chatClosed: "This chat is closed",
} as const

