package outing

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/diagnosis/go-toolkit/v3/apperr"
	"github.com/diagnosis/go-toolkit/v3/logger"
	"github.com/diagnosis/go-toolkit/v3/validator"
	"github.com/diagnosis/muster/internal/events"
	"github.com/diagnosis/muster/internal/notification"
	"github.com/google/uuid"
)

// Storage is what the outing service needs from persistence.
// Implemented by postgres.OutingStore.
type Storage interface {
	CreateOuting(ctx context.Context, o *Outing) error
	GetOuting(ctx context.Context, id uuid.UUID) (*Outing, error)
	SetOutingStatus(ctx context.Context, id uuid.UUID, s Status) error
	ListUpcoming(ctx context.Context, now time.Time, cursor *Cursor, limit int) ([]Outing, error)
	ListForHiker(ctx context.Context, hikerID uuid.UUID) (*MyOutings, error)
	UpdateOuting(ctx context.Context, o *Outing) error

	CreateJoinRequest(ctx context.Context, r *JoinRequest) error
	GetJoinRequest(ctx context.Context, id uuid.UUID) (*JoinRequest, error)
	GetJoinRequestByHiker(ctx context.Context, outingID, hikerID uuid.UUID) (*JoinRequest, error)
	SetJoinRequestStatus(ctx context.Context, id uuid.UUID, s RequestStatus) error
	ListJoinRequests(ctx context.Context, outingID uuid.UUID, status RequestStatus) ([]JoinRequestView, error)
	UpdateJoinRequest(ctx context.Context, r *JoinRequest) error
	// AcceptIfCapacity flips a request from requested to accepted only if
	// it fits, atomically: a driver needs cap room (people + 1 + guests
	// <= max_size); a rider needs cap room AND seat room (people + 1 +
	// guests <= min(seat capacity, max_size)). Full => apperr.Conflict.
	AcceptIfCapacity(ctx context.Context, requestID uuid.UUID) error

	Roster(ctx context.Context, outingID uuid.UUID) ([]Member, error)
	HostMember(ctx context.Context, hikerID uuid.UUID) (*Member, error)

	// comments methods
	CreateComment(ctx context.Context, c *Comment) error
	ListComments(ctx context.Context, outingID, viewerID uuid.UUID) ([]*CommentView, error)
	GetComment(ctx context.Context, id uuid.UUID) (*Comment, error)
	SoftDeleteComment(ctx context.Context, id uuid.UUID) error
	LikeComment(ctx context.Context, commentID, hikerID uuid.UUID) error
	UnlikeComment(ctx context.Context, commentID, hikerID uuid.UUID) error

	WaitingNames(ctx context.Context, outingID uuid.UUID) ([]ListedHiker, error)
	WithdrawnNames(ctx context.Context, outingID uuid.UUID) ([]ListedHiker, error)

	CapacityStats(ctx context.Context, outingIDs []uuid.UUID) (map[uuid.UUID]CapacityStats, error)
}

const maxOutingDuration = 14 * 24 * time.Hour

// Service implements outing business rules over a Storage.
type Service struct {
	store         Storage
	notifications notification.Storage
	broadcaster   events.Broadcaster
}

// NewService returns a Service backed by store.
func NewService(store Storage, notifications notification.Storage, broadcaster events.Broadcaster) *Service {
	return &Service{store: store, notifications: notifications, broadcaster: broadcaster}
}

// minLeadTime is how far in advance an outing must be scheduled —
// people need time to muster. leadGrace absorbs clock skew and
// form-filling time.
const (
	minLeadTime       = 24 * time.Hour
	minUpdateLeadTime = 12 * time.Hour
	leadGrace         = 5 * time.Minute
)

// maxGuests caps the unregistered +1s one member may bring.
const maxGuests = 3

// CreateInput carries the fields required to schedule an outing.
type CreateInput struct {
	Title            string     `json:"title"`
	Destination      string     `json:"destination"`
	MeetLabel        string     `json:"meet_label"`
	HostSeats        int        `json:"host_seats"`
	CostPerSeatCents int        `json:"cost_per_seat_cents"`
	MeetLat          *float64   `json:"meet_lat"`
	MeetLng          *float64   `json:"meet_lng"`
	StartsAt         time.Time  `json:"starts_at"`
	MaxSize          int        `json:"max_size"`
	Difficulty       Difficulty `json:"difficulty"`
	Pace             Pace       `json:"pace"`
	Notes            *string    `json:"notes,omitempty"`
	EndsAt           *time.Time `json:"ends_at"`
}

// UpdateInput carries a partial patch for an outing; nil fields are left unchanged.
type UpdateInput struct {
	Title            *string     `json:"title"`
	Destination      *string     `json:"destination"`
	MeetLabel        *string     `json:"meet_label"`
	MeetLat          *float64    `json:"meet_lat"`
	MeetLng          *float64    `json:"meet_lng"`
	StartsAt         *time.Time  `json:"starts_at"`
	MaxSize          *int        `json:"max_size"`
	HostSeats        *int        `json:"host_seats"`
	CostPerSeatCents *int        `json:"cost_per_seat_cents"`
	Difficulty       *Difficulty `json:"difficulty"`
	Pace             *Pace       `json:"pace"`
	Notes            *string     `json:"notes"`
	EndsAt           *time.Time  `json:"ends_at"`
	ClearEndsAt      bool        `json:"clear_ends_at"`
}

const (
	maxGroupSize  = 50
	maxTitleChars = 255
	maxNotesChars = 10_000
)

// validateOuting checks the row-shape rules shared by Create and Update:
// required text fields, lead time (24h for a new outing, 12h for an
// edited start), end-time bounds, size/seat/cost bounds, enum validity.
func validateOuting(o *Outing, isUpdate bool) error {

	v := validator.New()
	v.Required("title", o.Title)
	v.Required("destination", o.Destination)
	v.Required("meet_label", o.MeetLabel)
	if verr := v.Errors(); verr != nil {
		return verr
	}
	if isUpdate {
		if time.Until(o.StartsAt) < minUpdateLeadTime-leadGrace {
			return apperr.BadRequest("the new start time has to be at least 12 hours from now", "under 12h update lead time")
		}

	} else {
		if time.Until(o.StartsAt) < minLeadTime-leadGrace {
			return apperr.BadRequest("outing has to be at least 24 hours in advance", "under 24h lead time")
		}

	}

	if o.EndsAt != nil && !o.EndsAt.After(o.StartsAt) {
		return apperr.BadRequest("the end time has to be after the start time", "endsAt <= startsAt")
	}
	if o.EndsAt != nil && o.EndsAt.After(o.StartsAt.Add(maxOutingDuration)) {
		return apperr.BadRequest("max outing duration is 14 days", "max duration violation")
	}
	if o.MaxSize < 2 || o.MaxSize > maxGroupSize {
		return apperr.BadRequest("group size has to be between 2 and 50", "max_size out of range")
	}
	if o.HostSeats < 0 {
		return apperr.BadRequest("host seats cannot be negative", "negative host seats")
	}
	if !o.Pace.Valid() {
		return apperr.BadRequest("invalid pace input", "invalid pace input")
	}
	if !o.Difficulty.Valid() {
		return apperr.BadRequest("invalid difficulty input", "invalid difficulty")
	}
	if o.CostPerSeatCents < 0 {
		return apperr.BadRequest("invalid cost per seat input", "invalid seat cost")
	}
	if utf8.RuneCountInString(o.Title) > maxTitleChars {
		return apperr.BadRequest("title can be at most 255 characters", "title too long")
	}
	if o.Notes != nil && utf8.RuneCountInString(*o.Notes) > maxNotesChars {
		return apperr.BadRequest("notes can be at most 10,000 characters", "notes too long")
	}

	return nil
}

// Create schedules a new outing hosted by hostID. Outings must start at
// least 24 hours in the future so people have time to muster. MaxSize
// caps total headcount including the host; HostSeats may be 0 (the
// host needs a ride); cost is display-only in v0.
func (s *Service) Create(ctx context.Context, hostID uuid.UUID, in CreateInput) (*Outing, error) {
	title := strings.TrimSpace(in.Title)
	destination := strings.TrimSpace(in.Destination)
	meetLabel := strings.TrimSpace(in.MeetLabel)

	o := &Outing{
		ID:               uuid.New(),
		HostID:           hostID,
		Title:            title,
		Destination:      destination,
		MeetLabel:        meetLabel,
		MeetLat:          in.MeetLat,
		MeetLng:          in.MeetLng,
		StartsAt:         in.StartsAt,
		MaxSize:          in.MaxSize,
		HostSeats:        in.HostSeats,
		CostPerSeatCents: in.CostPerSeatCents,
		Difficulty:       in.Difficulty,
		Pace:             in.Pace,
		Notes:            in.Notes,
		Status:           StatusOpen,
		EndsAt:           in.EndsAt,
	}

	err := validateOuting(o, false)
	if err != nil {
		return nil, err
	}
	o.stamp(time.Now())

	if err = s.store.CreateOuting(ctx, o); err != nil {
		return nil, err
	}
	return o, nil
}

// Update patches the host's open outing, up to 12 hours before it starts.
// unchanged; a "notes": null cannot clear notes in v0 (indistinguishable
// from omission). MaxSize is re-checked post-apply against committed
// people (host + accepted + guests): shrinking below that count is
// rejected with Conflict. Seat capacity may shrink freely — shortage
// surfaces as the seats-short state and the host resolves it.
func (s *Service) Update(ctx context.Context, hostID, outingID uuid.UUID, in UpdateInput) (*Outing, error) {
	o, err := s.store.GetOuting(ctx, outingID)
	if err != nil {
		return nil, err
	}
	if o.HostID != hostID {
		return nil, apperr.Forbidden("only the host can update this outing", "forbidden: host required")
	}
	if o.Status == StatusCancelled {
		return nil, apperr.Conflict("outing is cancelled", "update on cancelled outing")
	}
	if o.StartsAt.Before(time.Now()) {
		return nil, apperr.Conflict("this outing has already started, so it can't be edited", "outing already started")
	}
	if time.Until(o.StartsAt) < minUpdateLeadTime {
		return nil, apperr.Conflict("it's too late to edit this outing; you can still cancel it", "under 12h edit cutoff")
	}

	if in.Title != nil {
		o.Title = strings.TrimSpace(*in.Title)
	}
	if in.Destination != nil {
		o.Destination = strings.TrimSpace(*in.Destination)
	}
	if in.MeetLabel != nil {
		o.MeetLabel = strings.TrimSpace(*in.MeetLabel)
	}
	if in.MeetLat != nil {
		o.MeetLat = in.MeetLat
	}
	if in.MeetLng != nil {
		o.MeetLng = in.MeetLng
	}
	if in.StartsAt != nil {
		o.StartsAt = *in.StartsAt
	}

	if in.ClearEndsAt {
		o.EndsAt = nil
	} else if in.EndsAt != nil {
		o.EndsAt = in.EndsAt
	}
	if in.MaxSize != nil {
		o.MaxSize = *in.MaxSize
	}
	if in.HostSeats != nil {
		o.HostSeats = *in.HostSeats
	}
	if in.CostPerSeatCents != nil {
		o.CostPerSeatCents = *in.CostPerSeatCents
	}
	if in.Difficulty != nil {
		o.Difficulty = *in.Difficulty
	}
	if in.Pace != nil {
		o.Pace = *in.Pace
	}
	if in.Notes != nil {
		o.Notes = in.Notes
	}

	acceptedRequests, err := s.store.ListJoinRequests(ctx, outingID, RequestStatusAccepted)
	if err != nil {
		return nil, err
	}
	acceptedPeople, _ := acceptedSums(acceptedRequests)
	c := capacityOf(o, acceptedPeople, 0, 0)
	if o.MaxSize < c.PeopleCount {
		return nil, apperr.Conflict(
			"cannot reduce group size below current committed members",
			"update: max_size below people count",
		)
	}

	if verr := validateOuting(o, true); verr != nil {
		return nil, verr
	}
	if err = s.store.UpdateOuting(ctx, o); err != nil {
		return nil, err
	}

	o.stamp(time.Now())
	s.notifyOutingAudience(ctx, o, notification.KindOutingUpdated)
	s.broadcastOutingChanged(outingID)
	return o, nil
}

// Cancel marks an open, future outing as cancelled. Host-only. Past
// outings cannot be cancelled — they're history, not state.
func (s *Service) Cancel(ctx context.Context, hostID, outingID uuid.UUID) error {
	o, err := s.store.GetOuting(ctx, outingID)
	if err != nil {
		return err
	}
	if o.HostID != hostID {
		return apperr.Forbidden("only the host can cancel this outing", "forbidden: host required")
	}
	if o.Status == StatusCancelled {
		return apperr.Conflict("outing is already cancelled", "already cancelled")
	}
	if o.StartsAt.Before(time.Now()) {
		return apperr.Conflict("this outing has already started, so it can't be cancelled", "outing already started")
	}
	if err = s.store.SetOutingStatus(ctx, outingID, StatusCancelled); err != nil {
		return err
	}
	s.notifyOutingAudience(ctx, o, notification.KindOutingCancelled)
	s.broadcastOutingChanged(outingID)
	return nil
}

// JoinInput carries a hiker's request to join an outing.
type JoinInput struct {
	Role         Role    `json:"role"`
	SeatsOffered int     `json:"seats_offered"`
	Guests       int     `json:"guests"`
	Note         *string `json:"note"`
}

func validateJoinRequest(in JoinInput, o *Outing, hikerID uuid.UUID) error {
	if !in.Role.Valid() {
		return apperr.BadRequest("invalid role", "invalid role")
	}
	if in.Role == RoleRider && in.SeatsOffered != 0 {
		return apperr.BadRequest("rider cannot offer seats", "rider cannot offer seats")
	}

	if in.Guests < 0 || in.Guests > maxGuests {
		return apperr.BadRequest("number of guests should be between 0-3", "guest count violation")
	}
	if in.Role == RoleDriver && in.SeatsOffered < in.Guests+2 {
		return apperr.BadRequest(
			fmt.Sprintf("as a driver, offer at least %d seats: one for you, one per guest, and one for another hiker. Or join as a rider.", in.Guests+2),
			"driver seats do not cover own party plus one",
		)
	}

	if o.Status != StatusOpen {
		return apperr.Conflict("outing is not open", "outing closed or cancelled")
	}
	if time.Until(o.StartsAt) <= 0 {
		return apperr.Conflict("outing already started", "past outing")
	}
	if o.HostID == hikerID {
		return apperr.BadRequest("you can't join your own outing", "host self-join")
	}
	return nil
}

// RequestJoin asks to join an outing. A first request creates a row in
// requested; a withdrawn request may re-request; declined is terminal;
// an active request conflicts. Hosts cannot join their own outing.
// Capacity is deliberately NOT checked here — it gates acceptance,
// not asking.
func (s *Service) RequestJoin(ctx context.Context, hikerID, outingID uuid.UUID, in JoinInput) (*JoinRequest, error) {
	o, err := s.store.GetOuting(ctx, outingID)
	if err != nil {
		return nil, err
	}
	if err = validateJoinRequest(in, o, hikerID); err != nil {
		return nil, err
	}
	joinRequest, err := s.store.GetJoinRequestByHiker(ctx, o.ID, hikerID)
	if err != nil {
		if se, ok := apperr.AsStatusErr(err); ok && se.Status == apperr.CodeNotFound {
			joinRequest = &JoinRequest{
				ID:           uuid.New(),
				OutingID:     o.ID,
				HikerID:      hikerID,
				Status:       RequestStatusRequested,
				Role:         in.Role,
				SeatsOffered: in.SeatsOffered,
				Guests:       in.Guests,
				Note:         in.Note,
				RequestedAt:  time.Now(),
			}
			if err = s.store.CreateJoinRequest(ctx, joinRequest); err != nil {
				return nil, err
			}
			s.notify(ctx, o.HostID, o, notification.KindJoinRequestCreated)
			s.broadcastOutingChanged(outingID)
			return joinRequest, nil
		}
		return nil, err
	}

	switch joinRequest.Status {
	case RequestStatusWithdrawn:
		// Re-requesting is legal and applies the NEW payload.
		joinRequest.Role = in.Role
		joinRequest.SeatsOffered = in.SeatsOffered
		joinRequest.Guests = in.Guests
		joinRequest.Note = in.Note
		joinRequest.Status = RequestStatusRequested
		joinRequest.RequestedAt = time.Now()
		if err = s.store.UpdateJoinRequest(ctx, joinRequest); err != nil {
			return nil, err
		}
		s.notify(ctx, o.HostID, o, notification.KindJoinRequestCreated)
		s.broadcastOutingChanged(outingID)
		return joinRequest, nil
	case RequestStatusDeclined:
		return nil, apperr.Conflict("your request to this outing was declined", "declined is terminal")
	case RequestStatusRemoved:
		return nil, apperr.Conflict("you were removed from this outing", "removal is terminal")
	default: // requested or accepted
		return nil, apperr.Conflict("you already have an active request", "duplicate request")
	}
}

// loadForHostAction fetches a request and its outing, verifying the
// caller is the host, the outing is open, and it has not started yet.
func (s *Service) loadForHostAction(ctx context.Context, hostID, requestID uuid.UUID) (*JoinRequest, *Outing, error) {
	joinRequest, err := s.store.GetJoinRequest(ctx, requestID)
	if err != nil {
		return nil, nil, err
	}
	o, err := s.store.GetOuting(ctx, joinRequest.OutingID)
	if err != nil {
		return nil, nil, err
	}
	if hostID != o.HostID {
		return nil, nil, apperr.Forbidden("only the host can do this", "forbidden: host required")
	}
	if o.Status != StatusOpen {
		return nil, nil, apperr.Conflict("this outing is closed", "event is closed")
	}

	if o.PhaseAt(time.Now()) != PhaseUpcoming {
		return nil, nil, apperr.Conflict("this outing has already started", "host action on started outing")
	}

	return joinRequest, o, nil
}

// Accept approves a pending join request. Host-only; capacity is
// checked atomically in the store — a rider needs a seat and cap room,
// a driver only cap room.
func (s *Service) Accept(ctx context.Context, hostID, requestID uuid.UUID) error {
	joinRequest, o, err := s.loadForHostAction(ctx, hostID, requestID)
	if err != nil {
		return err
	}
	if joinRequest.Status != RequestStatusRequested {
		return apperr.Conflict("request is not pending", "accept requires requested status")
	}
	if err = s.store.AcceptIfCapacity(ctx, requestID); err != nil {
		return err
	}
	s.notify(ctx, joinRequest.HikerID, o, notification.KindJoinRequestApproved)
	s.broadcastOutingChanged(o.ID)
	return nil
}

// Decline rejects a pending join request. Host-only; the host can
// undo it with RestoreRequest.
func (s *Service) Decline(ctx context.Context, hostID, requestID uuid.UUID) error {
	joinRequest, outing, err := s.loadForHostAction(ctx, hostID, requestID)
	if err != nil {
		return err
	}
	if joinRequest.Status != RequestStatusRequested {
		return apperr.Conflict("request is not pending", "decline requires requested status")
	}
	if err = s.store.SetJoinRequestStatus(ctx, requestID, RequestStatusDeclined); err != nil {
		return err
	}

	s.notify(ctx, joinRequest.HikerID, outing, notification.KindJoinRequestDeclined)
	s.broadcastOutingChanged(outing.ID)
	return nil
}

// Withdraw pulls the caller's own request, whether pending or already
// accepted, as long as the outing has not started. A withdrawing driver
// takes their seats — the shortage shows in Detail; the host resolves it.
func (s *Service) Withdraw(ctx context.Context, hikerID, outingID uuid.UUID) error {
	outing, err := s.store.GetOuting(ctx, outingID)
	if err != nil {
		return err
	}
	joinRequest, err := s.store.GetJoinRequestByHiker(ctx, outingID, hikerID)
	if err != nil {
		return err
	}
	if joinRequest.Status != RequestStatusRequested && joinRequest.Status != RequestStatusAccepted {
		return apperr.Conflict("nothing to withdraw", "withdraw requires requested or accepted")
	}
	if outing.PhaseAt(time.Now()) != PhaseUpcoming {
		return apperr.Conflict("this outing has already started", "withdraw on started outing")
	}
	if err = s.store.SetJoinRequestStatus(ctx, joinRequest.ID, RequestStatusWithdrawn); err != nil {
		return err
	}
	s.notify(ctx, outing.HostID, outing, notification.KindJoinRequestWithdrawn)
	s.broadcastOutingChanged(outing.ID)
	return nil
}

// RemoveMember removes an accepted member from the roster. Host-only; the host can
// undo it with RestoreRequest.
func (s *Service) RemoveMember(ctx context.Context, hostID, requestID uuid.UUID) error {
	joinRequest, o, err := s.loadForHostAction(ctx, hostID, requestID)
	if err != nil {
		return err
	}
	if joinRequest.Status != RequestStatusAccepted {
		return apperr.Conflict("member is not on the roster", "remove requires accepted status")
	}
	if err = s.store.SetJoinRequestStatus(ctx, requestID, RequestStatusRemoved); err != nil {
		return err
	}
	s.notify(ctx, joinRequest.HikerID, o, notification.KindMemberRemoved)
	s.broadcastOutingChanged(o.ID)
	return nil
}

// Browse page sizes. A request with no limit gets defaultPageSize; anything
// above maxPageSize is clamped, never an error, so a client can't ask for the
// whole table in one call.
const (
	defaultPageSize = 20
	maxPageSize     = 50
)

// ListUpcoming returns one page of open outings that start in the future,
// soonest first, ties broken by id. cursor is the NextCursor of the previous
// page, or "" for the first; a token that doesn't decode is a bad request.
// limit defaults to defaultPageSize and is capped at maxPageSize.
//
// The store is asked for limit+1 rows: the extra row only proves another page
// exists and is dropped, and NextCursor is built from the last row kept, so
// the dropped row is the first of the next page. NextCursor is nil on the
// last page. The service owns the clock; the store filters against the time
// it's given.
func (s *Service) ListUpcoming(ctx context.Context, cursor string, limit int) (*Page, error) {
	now := time.Now()

	var c *Cursor
	if cursor != "" {
		var cerr error
		c, cerr = decodeCursor(cursor)
		if cerr != nil {
			return nil, apperr.BadRequest("bad request", "failed decode cursor token", cerr)
		}
	}
	if c != nil {
		if c.StartsAt.IsZero() || c.ID == uuid.Nil {
			return nil, apperr.BadRequest("bad request", "cursor is empty")
		}
	}

	if limit < 1 {
		limit = defaultPageSize
	}
	if limit > maxPageSize {
		limit = maxPageSize
	}

	outings, err := s.store.ListUpcoming(ctx, now, c, limit+1)
	if err != nil {
		return nil, err
	}
	var nextCursor *string
	if len(outings) > limit {
		last := outings[limit-1]
		outings = outings[:limit]
		nc := Cursor{
			StartsAt: last.StartsAt,
			ID:       last.ID,
		}
		var t string
		t, err = encodeCursor(nc)
		if err != nil {
			return nil, apperr.Internal("internal error", "failed to encode cursor", err)
		}
		nextCursor = &t
	}
	page := &Page{
		Items:      outings,
		NextCursor: nextCursor,
	}

	if err = s.attachCapacity(ctx, outings); err != nil {
		return nil, err
	}
	stampAll(outings, now)

	return page, nil
}

// encodeCursor packs a list position into the opaque token clients send back
// as ?after=: JSON, then unpadded URL-safe base64. Clients must treat it as a
// string; its contents can change without changing the API.
func encodeCursor(c Cursor) (string, error) {
	b, err := json.Marshal(&c)
	if err != nil {
		return "", err
	}
	t := base64.RawURLEncoding.EncodeToString(b)
	return t, err
}

// decodeCursor is the inverse of encodeCursor. It returns an error for
// anything that isn't base64 or isn't a cursor inside; callers map that to a
// bad request, since the token only ever comes from a client.
func decodeCursor(token string) (*Cursor, error) {
	var c *Cursor
	b, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil {
		return nil, err
	}
	err = json.Unmarshal(b, &c)
	if err != nil {
		return nil, err
	}
	return c, nil
}

// attachCapacity sets Capacity on every outing in the given slices with one store call.
func (s *Service) attachCapacity(ctx context.Context, lists ...[]Outing) error {
	ids := []uuid.UUID{}
	for i := range lists {
		for j := range lists[i] {
			ids = append(ids, lists[i][j].ID)
		}
	}
	if len(ids) == 0 {
		return nil
	}

	stats, err := s.store.CapacityStats(ctx, ids)
	if err != nil {
		return err
	}
	for i := range lists {
		for j := range lists[i] {
			cs := stats[lists[i][j].ID]
			cc := capacityOf(&lists[i][j], cs.AcceptedPeople, cs.DriverSeats, cs.Waiting)
			lists[i][j].Capacity = &cc
		}
	}
	return nil
}

// JoinRequests returns the outing's join requests, filters by RequestStatus
// oldest first — the host's inbox, host-only. No outing-state gate: reads
// return history regardless of cancelled/past status.
func (s *Service) JoinRequests(ctx context.Context, hostID, outingID uuid.UUID, status RequestStatus) ([]JoinRequestView, error) {
	o, err := s.store.GetOuting(ctx, outingID)
	if err != nil {
		return nil, err
	}
	if o.HostID != hostID {
		return nil, apperr.Forbidden("only the host can view pending requests", "forbidden: non-host listing pending requests")
	}
	if !status.Valid() {
		return nil, apperr.BadRequest("invalid request status", "invalid request status")
	}
	return s.store.ListJoinRequests(ctx, outingID, status)
}

// MyOutings returns the outings the hiker hosts and the ones they've joined (accepted and requested), each soonest first.
func (s *Service) MyOutings(ctx context.Context, hikerID uuid.UUID) (*MyOutings, error) {
	mine, err := s.store.ListForHiker(ctx, hikerID)
	if err != nil {
		return nil, err
	}
	if err = s.attachCapacity(ctx, mine.Hosting, mine.Joined, mine.Requested); err != nil {
		return nil, err
	}

	now := time.Now()
	stampAll(mine.Joined, now)
	stampAll(mine.Hosting, now)
	stampAll(mine.Requested, now)
	return mine, nil
}

// EditJoinRequestInput is a partial update to a pending request. Every
// field is optional: nil means "leave as is", so a client may send only
// what changed. Validation runs on the merged result, not on this struct.
type EditJoinRequestInput struct {
	Role         *Role   `json:"role"`
	Guests       *int    `json:"guests"`
	SeatsOffered *int    `json:"seats_offered"`
	Note         *string `json:"note"`
}

// EditJoinRequest lets a hiker change their own pending request. Nil
// fields keep their current value; the merged result is validated
// exactly like a new request. An edit that asks the outing for more —
// more guests, fewer seats offered, or driver → rider — moves the
// request to the back of the queue (requested_at = now); anything else
// keeps its place. The host is notified when role, seats or guests
// change; a note-only edit is silent. Only pending requests on open,
// upcoming outings can be edited.
func (s *Service) EditJoinRequest(ctx context.Context, hikerID, joinRequestID uuid.UUID, editJoinRequestInput EditJoinRequestInput) (*JoinRequest, error) {
	now := time.Now()
	jr, err := s.store.GetJoinRequest(ctx, joinRequestID)
	if err != nil {
		return nil, err
	}
	if jr.HikerID != hikerID {
		return nil, apperr.Forbidden("forbidden", "forbidden")
	}
	if jr.Status != RequestStatusRequested {
		return nil, apperr.Conflict("status is not requested", "wrong status")
	}
	o, err := s.store.GetOuting(ctx, jr.OutingID)
	if err != nil {
		return nil, err
	}

	before := *jr

	if editJoinRequestInput.Role != nil {
		jr.Role = *editJoinRequestInput.Role

	}
	if editJoinRequestInput.Guests != nil {
		jr.Guests = *editJoinRequestInput.Guests
	}
	if editJoinRequestInput.SeatsOffered != nil {
		jr.SeatsOffered = *editJoinRequestInput.SeatsOffered
	}
	if editJoinRequestInput.Note != nil {
		jr.Note = editJoinRequestInput.Note
	}
	err = validateJoinRequest(JoinInput{
		Role:         jr.Role,
		SeatsOffered: jr.SeatsOffered,
		Guests:       jr.Guests,
		Note:         jr.Note,
	}, o, hikerID)
	if err != nil {
		return nil, err
	}

	askMore := (before.Role == RoleDriver && jr.Role == RoleRider) || jr.Guests > before.Guests || (jr.Role == RoleDriver && jr.SeatsOffered < before.SeatsOffered)

	if askMore {
		jr.RequestedAt = now
	}

	err = s.store.UpdateJoinRequest(ctx, jr)
	if err != nil {
		return nil, err
	}
	if before.Guests != jr.Guests || before.SeatsOffered != jr.SeatsOffered || before.Role != jr.Role {
		s.notify(ctx, o.HostID, o, notification.KindJoinRequestUpdated)
		s.broadcastOutingChanged(o.ID)
	}

	return jr, nil
}

// stamp fills the fields computed for the client as of now. They are
// never stored; every service method that returns an outing calls this.
func (o *Outing) stamp(now time.Time) {
	o.Phase = o.PhaseAt(now)
	o.IsDiscussionOpen = o.DiscussionOpen(now)
}

// stampAll stamps each outing as of now.
func stampAll(outings []Outing, now time.Time) {
	for i := range outings {
		outings[i].stamp(now)
	}
}

// viewerLevel is how much of an outing's people data a viewer may see.
// Levels are ordered: each one sees everything the one before it sees.
type viewerLevel int

const (
	viewerAnonymous viewerLevel = iota // not logged in
	viewerLoggedIn                     // logged in; not on the roster
	viewerMember                       // accepted on this outing
	viewerHost
)

func levelOf(o *Outing, viewerID *uuid.UUID, myReq *JoinRequest) viewerLevel {
	switch {
	case viewerID == nil:
		return viewerAnonymous
	case *viewerID == o.HostID:
		return viewerHost
	case myReq != nil && myReq.Status == RequestStatusAccepted:
		return viewerMember
	default:
		return viewerLoggedIn
	}
}

// Detail assembles the view of one outing for one viewer: the outing,
// the host card, and the derived seat math for everyone. Logged-in
// viewers also get the going list and the waiting and withdrawn lists
// (names only); hiker ids are added for members and request ids for the
// host. A logged-out viewer gets empty lists. MyRequest is the viewer's
// own request, if any.
func (s *Service) Detail(ctx context.Context, outingID uuid.UUID, viewerID *uuid.UUID) (*Detail, error) {
	o, err := s.store.GetOuting(ctx, outingID)
	if err != nil {
		return nil, err
	}
	host, err := s.store.HostMember(ctx, o.HostID)
	if err != nil {
		return nil, err
	}
	roster, err := s.store.Roster(ctx, outingID)
	if err != nil {
		return nil, err
	}
	acceptedRequests, err := s.store.ListJoinRequests(ctx, outingID, RequestStatusAccepted)
	if err != nil {
		return nil, err
	}
	var myReq *JoinRequest
	if viewerID != nil {
		myReq, err = s.store.GetJoinRequestByHiker(ctx, outingID, *viewerID)
		if err != nil {
			if se, ok := apperr.AsStatusErr(err); !ok || se.Status != apperr.CodeNotFound {
				return nil, err
			}
			myReq = nil // no request — normal, page renders without it
		}
	}

	o.stamp(time.Now())

	acceptedPeople, driverSeats := acceptedSums(acceptedRequests)

	waiting, err := s.store.WaitingNames(ctx, outingID)
	if err != nil {
		return nil, err
	}
	detail := &Detail{
		Outing:    *o,
		Host:      *host,
		Roster:    []Member{},
		Waiting:   []ListedHiker{},
		Withdrawn: []ListedHiker{},
		MyRequest: myReq,
		Capacity:  capacityOf(o, acceptedPeople, driverSeats, len(waiting)),
	}
	level := levelOf(o, viewerID, myReq)
	if level >= viewerLoggedIn {
		detail.Waiting = waiting
		detail.Withdrawn, err = s.store.WithdrawnNames(ctx, outingID)
		if err != nil {
			return nil, err
		}
		if viewerID != nil {
			for i := range detail.Waiting {
				detail.Waiting[i].IsMe = detail.Waiting[i].HikerID == *viewerID
			}
			for i := range detail.Withdrawn {
				detail.Withdrawn[i].IsMe = detail.Withdrawn[i].HikerID == *viewerID
			}
		}
		for i := range roster {
			if level < viewerMember {
				roster[i].HikerID = nil
			}
			if level < viewerHost {
				roster[i].RequestID = nil
			}
		}
		detail.Roster = roster
	}

	return detail, nil
}

const maxCommentChars = 2_000

// AddComment creates a comment on an outing. Only the audience (host,
// roster, pending requesters) can comment. The outing must not be
// cancelled, and comments close discussionWindow after it ends.
// Max 2000 chars; replies go one level deep.
func (s *Service) AddComment(ctx context.Context, hikerID, outingID uuid.UUID, body string, parentID *uuid.UUID) (*Comment, error) {
	o, err := s.store.GetOuting(ctx, outingID)
	if err != nil {
		return nil, err
	}
	if o.Status == StatusCancelled {
		return nil, apperr.Conflict("outing has been cancelled", "failed to add comment on cancelled")
	}
	if !o.DiscussionOpen(time.Now()) {
		return nil, apperr.Conflict("comments closed 7 days after this outing ended", "comment after discussion window")
	}

	audience, err := s.isAudience(ctx, o, hikerID)
	if err != nil {
		return nil, err
	}
	if !audience {
		return nil, apperr.Forbidden("only the host and people who joined or asked to join can comment", "only audiences can comment")
	}
	v := validator.New()
	v.Required("body", body)
	v.MaxLength("body", body, maxCommentChars)
	verr := v.Errors()
	if verr != nil {
		return nil, verr
	}
	var parent *Comment
	if parentID != nil {
		parent, err = s.store.GetComment(ctx, *parentID)
		if err != nil {
			return nil, err
		}
		if parent.OutingID != o.ID {
			return nil, apperr.BadRequest("invalid parent comment", "parent comment is not part of this outing")
		}
		if parent.ParentID != nil {
			return nil, apperr.Conflict("you can't reply to a reply", "reply to a reply rejected: one level max")
		}
		if parent.DeletedAt != nil {
			return nil, apperr.Conflict("comment was removed", "parent comment was deleted")
		}
	}
	comment := &Comment{
		ID:        uuid.New(),
		OutingID:  outingID,
		HikerID:   hikerID,
		ParentID:  parentID,
		Body:      body,
		CreatedAt: time.Now(),
	}

	if err = s.store.CreateComment(ctx, comment); err != nil {
		return nil, err
	}
	return comment, nil
}

// DeleteComment marks deleted_at. Only owner or host can delete a comment. deleted_at must be nil.
// cancelled or past outing comments can be deleted.
func (s *Service) DeleteComment(ctx context.Context, outingID, commentID, hikerID uuid.UUID) error {
	o, err := s.store.GetOuting(ctx, outingID)
	if err != nil {
		return err
	}
	c, err := s.store.GetComment(ctx, commentID)
	if err != nil {
		return err
	}
	if c.OutingID != outingID {
		return apperr.BadRequest("comment does not belong to this outing", "cannot delete comment from different outing")
	}
	if c.HikerID != hikerID && hikerID != o.HostID {
		return apperr.Forbidden("only the host or the comment's author can delete it", "stranger cannot delete the comment")
	}
	if err = s.store.SoftDeleteComment(ctx, commentID); err != nil {
		return err
	}

	return nil
}

// LikeComment increases like count. Soft deleted comment cannot be liked.
// Comments of past and cancelled events can be liked.
// Only Audiences can like. (roster, host, pending)
func (s *Service) LikeComment(ctx context.Context, commentID, hikerID uuid.UUID) error {
	c, err := s.store.GetComment(ctx, commentID)
	if err != nil {
		return err
	}
	if c.DeletedAt != nil {
		return apperr.Conflict("comment was deleted", "failed to like deleted comment")
	}

	o, err := s.store.GetOuting(ctx, c.OutingID)
	if err != nil {
		return err
	}

	audience, err := s.isAudience(ctx, o, hikerID)
	if err != nil {
		return err
	}
	if !audience {
		return apperr.Forbidden("only the host and people who joined or asked to join can like comments", "only audiences can like")
	}
	if err = s.store.LikeComment(ctx, commentID, hikerID); err != nil {
		return err
	}
	return nil
}

// UnlikeComment removes the caller's like. Audience-only, same as liking.
func (s *Service) UnlikeComment(ctx context.Context, commentID, hikerID uuid.UUID) error {
	c, err := s.store.GetComment(ctx, commentID)
	if err != nil {
		return err
	}
	o, err := s.store.GetOuting(ctx, c.OutingID)
	if err != nil {
		return err
	}
	audience, err := s.isAudience(ctx, o, hikerID)
	if err != nil {
		return err
	}
	if !audience {
		return apperr.Forbidden("only the host and people who joined or asked to join can like comments", "only audiences can like")
	}

	if err = s.store.UnlikeComment(ctx, commentID, hikerID); err != nil {
		return err
	}
	return nil

}

// ListComments returns the outing's comments for the viewer. Only the
// audience (host, roster, pending requesters) can read them.
func (s *Service) ListComments(ctx context.Context, outingID, hikerID uuid.UUID) ([]*CommentView, error) {
	o, err := s.store.GetOuting(ctx, outingID)
	if err != nil {
		return nil, err
	}
	audience, err := s.isAudience(ctx, o, hikerID)
	if err != nil {
		return nil, err
	}
	if !audience {
		return nil, apperr.Forbidden("only outing members can view comments", "non-audience list rejected")
	}
	cvs, err := s.store.ListComments(ctx, outingID, hikerID)
	if err != nil {
		return nil, err
	}
	return cvs, nil
}

// RestoreRequest puts a declined or removed request back in the queue
// as requested. Host-only, and only before the outing starts. The
// request keeps its original requested_at, so the hiker returns to
// their old place in the waiting order.
func (s *Service) RestoreRequest(ctx context.Context, hostID, requestID uuid.UUID) error {
	req, o, err := s.loadForHostAction(ctx, hostID, requestID)
	if err != nil {
		return err
	}
	if req.Status != RequestStatusDeclined && req.Status != RequestStatusRemoved {
		return apperr.Conflict("only declined or removed requests can be restored", "restore requires declined or removed status")
	}
	if err = s.store.SetJoinRequestStatus(ctx, requestID, RequestStatusRequested); err != nil {
		return err
	}
	s.notify(ctx, req.HikerID, o, notification.KindJoinRequestRestored)
	s.broadcastOutingChanged(o.ID)
	return nil
}

// MyJoinRequest returns the caller's own request on an outing, whatever
// its status. It is a plain lookup — no guards, no state change — so the
// handler can resolve "my request" to an id before calling EditJoinRequest.
// Returns 404 when the hiker has never asked to join.
func (s *Service) MyJoinRequest(ctx context.Context, outingID, hikerID uuid.UUID) (*JoinRequest, error) {
	return s.store.GetJoinRequestByHiker(ctx, outingID, hikerID)
}

// helpers
func (s *Service) notify(ctx context.Context, hikerID uuid.UUID, outing *Outing, kind notification.Kind) {
	if err := s.notifications.Insert(ctx, &notification.Event{
		HikerID: hikerID,
		Kind:    kind,
		Payload: map[string]any{"outing_id": outing.ID, "outing_title": outing.Title},
	}); err != nil {
		logger.Warn(ctx, "failed to send notification", "err", err, "hikerID:", hikerID)
	} else {
		data, _ := json.Marshal(map[string]any{"kind": kind, "outing_id": outing.ID})
		s.broadcaster.BroadcastToUser(hikerID, events.Event{Type: "notification.created", Data: string(data)})
	}
}
func (s *Service) broadcastOutingChanged(outingID uuid.UUID) {
	data, _ := json.Marshal(map[string]any{"outing_id": outingID})
	s.broadcaster.Broadcast(events.Event{Type: "outing.changed", Data: string(data)})
}
func (s *Service) notifyOutingAudience(ctx context.Context, outing *Outing, kind notification.Kind) {
	roster, err := s.store.Roster(ctx, outing.ID)
	if err != nil {
		logger.Warn(ctx, "failed to get roster for notification", "err", err)
	} else {
		for _, member := range roster {
			s.notify(ctx, *member.HikerID, outing, kind)
		}
	}
	pending, err := s.store.ListJoinRequests(ctx, outing.ID, RequestStatusRequested)
	if err != nil {
		logger.Warn(ctx, " failed to get pending request for notification", "err", err)
	} else {
		for _, r := range pending {
			s.notify(ctx, r.HikerID, outing, kind)
		}
	}
}

func (s *Service) isAudience(ctx context.Context, outing *Outing, hikerID uuid.UUID) (bool, error) {
	if outing.HostID == hikerID {
		return true, nil
	}
	pending, err := s.store.ListJoinRequests(ctx, outing.ID, RequestStatusRequested)
	if err != nil {
		return false, err
	}
	for _, r := range pending {
		if r.HikerID == hikerID {
			return true, nil
		}
	}
	roster, err := s.store.Roster(ctx, outing.ID)
	if err != nil {
		return false, err
	}
	for _, m := range roster {
		if *m.HikerID == hikerID {
			return true, nil
		}
	}

	return false, nil

}

// acceptedSums totals people (member + guests) and drivers' seats across accepted requests.
func acceptedSums(accepted []JoinRequestView) (people, driverSeats int) {
	for _, r := range accepted {
		people += 1 + r.Guests
		if r.Role == RoleDriver {
			driverSeats += r.SeatsOffered
		}
	}
	return people, driverSeats
}
