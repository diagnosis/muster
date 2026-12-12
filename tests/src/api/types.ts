// src/api/types.ts

export type Difficulty = 'easy' | 'moderate' | 'hard'
export type Pace = 'relaxed' | 'moderate' | 'fast'
export type Phase = 'upcoming' | 'past' | 'in_progress'
export type OutingStatus = 'open' | 'cancelled'
export type Experience = 'beginner' | 'intermediate' | 'experienced'
export type HikerRole = 'rider' | 'driver'
export interface ApiEnvelope<T> {
    data: T
    correlation_id: string
    timestamp: string
}
export interface ApiErrorBody{
    error: ApiErrorDetails
}
export interface ApiErrorDetails{
    status:number
    code:string
    message:string
    correlation_id:string
    timestamp:string
}

export interface RegisterInput{
    email:string
    password:string
    name:string
    experience:Experience
    home_area?: string
    bio?: string
    gender?: string
}

export interface Hiker{
    id: string
    email: string
    name: string
    experience: Experience
    home_area?: string
    bio?: string
    gender?: string
    created_at: string
    updated_at: string
    verified_at: string | null
}

export interface ResponseMessage{
    message: string
}

export interface LoginInput{
    email: string
    password: string
}

export interface Page<T>{
    items: T[]
    next_cursor: string | null
}

export interface Outing{
    id: string
    host_id: string
    title: string
    destination: string
    meet_label: string
    meet_lat?: number
    meet_lng?: number
    starts_at: string
    max_size: number
    host_seats: number
    cost_per_seat_cents: number
    difficulty: Difficulty
    pace: Pace
    notes?: string
    status: OutingStatus
    created_at: string
    updated_at: string
    conversation_id: string | null
    ends_at: string | null
    phase: Phase
    is_discussion_open: boolean
    capacity?: Capacity
}

export interface Capacity{
    people_count: number
    seat_capacity: number
    seats_short: number
    spots_left: number
    waiting_count: number
}

export interface CreateOutingInput{
    title: string
    destination: string
    meet_label: string
    host_seats: number
    cost_per_seat_cents: number
    meet_lat?: number | null
    meet_lng?: number | null
    starts_at: string
    max_size: number
    difficulty: Difficulty
    pace: Pace
    notes?: string
    ends_at?: string | null
}

export type RequestStatus = 'requested' | 'accepted' | 'declined' | 'withdrawn'
export type JoinRequestInput = {
    role: HikerRole;
    seats_offered?: number; // Driver only
    guests?: number;
    note?: string;
};
export interface JoinRequest {
    id: string
    outing_id: string
    hiker_id: string
    status: RequestStatus
    role: HikerRole
    seats_offered: number
    guests: number
    note?: string
    created_at: string
    updated_at: string
}


export interface OutingComment {
    id: string
    outing_id: string
    hiker_id: string
    parent_id: string | null
    body: string
    created_at: string
}

export interface CommentView extends OutingComment {
    deleted: boolean
    author_name: string
    like_count: number
    liked_by_me: boolean
}
export interface ListCommentResponse{
    comments:CommentView[]
}

export type ConversationKind = "outing" | "dm"
export type DMStatus = "pending" | "accepted" | "declined"
export interface ConversationResponse{
    id: string
    kind: ConversationKind
    outing_id: string | null
    dma_a: string | null
    dm_b: string | null
    dm_initiator: string | null
    dm_status: DMStatus | null
    dm_declined_by: string | null
    created_at: string
}
export interface ListConversationsResponse{
    conversations: ConversationSummary[]
}
export interface ConversationSummary{
    id: string
    kind: ConversationKind
    title: string,
    dm_status: DMStatus | null
    dm_initiator: string | null
    dm_declined_by: string | null
    last_message_at: string | null
    last_preview: string
    unread_count: number
}

export interface Message{
    id: string
    conversation_id: string
    hiker_id: string
    seq: number
    body: string
    created_at: string
}

