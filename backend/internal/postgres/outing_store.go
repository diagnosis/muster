package postgres

import (
	"context"
	"errors"
	"time"

	"github.com/diagnosis/go-toolkit/v3/apperr"
	"github.com/diagnosis/muster/internal/outing"
	"github.com/google/uuid"
	"github.com/jackc/pgerrcode"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// OutingStore implements outing.Storage against Postgres.
type OutingStore struct {
	pool *pgxpool.Pool
}

// CapacityStats returns raw accepted/driver/waiting sums per outing; outings with no requests are absent
func (s *OutingStore) CapacityStats(ctx context.Context, outingIDs []uuid.UUID) (map[uuid.UUID]outing.CapacityStats, error) {
	q := `SELECT outing_id,
      			COALESCE(SUM(1 + guests)    FILTER (WHERE status = 'accepted'), 0)                      AS accepted_people,
       			COALESCE(SUM(seats_offered) FILTER (WHERE status = 'accepted' AND role = 'driver'), 0)  AS driver_seats,
       			COUNT(*)                    FILTER (WHERE status = 'requested')                         AS waiting
		FROM join_requests
		WHERE outing_id = ANY($1)
		GROUP BY outing_id`
	rows, err := s.pool.Query(ctx, q, outingIDs)
	if err != nil {
		return nil, apperr.Database("failed to get capacity stats", "failed to select rows for capacity stats", err)
	}
	defer rows.Close()
	stats := make(map[uuid.UUID]outing.CapacityStats)

	for rows.Next() {
		id := uuid.UUID{}
		cs := outing.CapacityStats{}
		if err = rows.Scan(&id, &cs.AcceptedPeople, &cs.DriverSeats, &cs.Waiting); err != nil {
			return nil, apperr.Database("failed to get capacity stats", "failed to scan capacity stats", err)
		}
		stats[id] = cs
	}
	if err = rows.Err(); err != nil {
		return nil, apperr.Database("failed to get capacity stats", "iterate capacity stats failed", err)
	}
	return stats, nil
}

// CreateComment inserts comment into comments table.
func (s *OutingStore) CreateComment(ctx context.Context, c *outing.Comment) error {
	q := `
		INSERT INTO comments(id, outing_id, hiker_id, parent_id, body, created_at)
		VALUES ($1, $2, $3, $4, $5, $6)
		`
	if _, err := s.pool.Exec(ctx, q, c.ID, c.OutingID, c.HikerID, c.ParentID, c.Body, c.CreatedAt); err != nil {
		return apperr.Database("failed to create comment", "inserting comment failed", err)
	}
	return nil
}

// ListComments lists all comments for outing and displays like count along with if viewer likes them.
func (s *OutingStore) ListComments(ctx context.Context, outingID, viewerID uuid.UUID) ([]*outing.CommentView, error) {
	q := `
		SELECT c.id, c.outing_id, c.hiker_id, c.parent_id,
       		CASE WHEN c.deleted_at IS NULL THEN c.body ELSE '' END AS body,
       		c.created_at, c.deleted_at,
       		h.name AS author_name,
       		(SELECT count(*) FROM comment_likes l WHERE l.comment_id = c.id) AS like_count,
       		EXISTS(SELECT 1 FROM comment_likes l WHERE l.comment_id = c.id AND l.hiker_id = $2) AS liked_by_me
		FROM comments c
		JOIN hikers h ON h.id = c.hiker_id
		WHERE c.outing_id = $1
		ORDER BY c.created_at
`
	commentViews := []*outing.CommentView{}
	rows, err := s.pool.Query(ctx, q, outingID, viewerID)
	if err != nil {
		return nil, apperr.Database("failed to list comments", "select comments failed", err)
	}
	defer rows.Close()
	for rows.Next() {
		cv := &outing.CommentView{}
		if err = rows.Scan(&cv.ID, &cv.OutingID, &cv.HikerID, &cv.ParentID,
			&cv.Body, &cv.CreatedAt, &cv.DeletedAt, &cv.AuthorName, &cv.LikeCount, &cv.LikedByMe); err != nil {
			return nil, apperr.Database("failed to list comments", "scan comment failed", err)
		}
		cv.Deleted = cv.DeletedAt != nil
		commentViews = append(commentViews, cv)
	}

	if err = rows.Err(); err != nil {
		return nil, apperr.Database("failed to list comments", "iterate comments failed", err)
	}

	return commentViews, nil
}

// GetComment returns *outing.Comment by id.
func (s *OutingStore) GetComment(ctx context.Context, id uuid.UUID) (*outing.Comment, error) {
	q := `
		SELECT id, outing_id, hiker_id, parent_id, body, created_at, deleted_at
		FROM comments WHERE id = $1
`
	c := &outing.Comment{}
	if err := s.pool.QueryRow(ctx, q, id).Scan(&c.ID, &c.OutingID, &c.HikerID,
		&c.ParentID, &c.Body, &c.CreatedAt, &c.DeletedAt); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, apperr.NotFound("comment not found", "no row for id")
		}
		return nil, apperr.Database("could not fetch comment", "failed to scan comment", err)
	}
	return c, nil
}

// SoftDeleteComment marks deleted_at.
func (s *OutingStore) SoftDeleteComment(ctx context.Context, id uuid.UUID) error {
	q := `UPDATE comments SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL`
	_, err := s.pool.Exec(ctx, q, id)
	if err != nil {
		return apperr.Database("failed delete comment", "failed to soft delete comment", err)
	}
	return nil
}

// LikeComment inserts like into comment_likes
func (s *OutingStore) LikeComment(ctx context.Context, commentID, hikerID uuid.UUID) error {
	q := `
		INSERT INTO comment_likes (comment_id, hiker_id)
		VALUES($1, $2) ON CONFLICT (comment_id, hiker_id) DO NOTHING
`
	if _, err := s.pool.Exec(ctx, q, commentID, hikerID); err != nil {
		return apperr.Database("failed to like comment", "failed to scan like", err)
	}
	return nil
}

// UnlikeComment removes like from db.
func (s *OutingStore) UnlikeComment(ctx context.Context, commentID, hikerID uuid.UUID) error {
	q := `DELETE FROM comment_likes WHERE comment_id = $1 AND hiker_id = $2`
	_, err := s.pool.Exec(ctx, q, commentID, hikerID)
	if err != nil {
		return apperr.Database("failed to unlike comment", "failed to delete like-comment", err)
	}
	return nil
}

// NewOutingStore returns a store backed by the given pool.
func NewOutingStore(pool *pgxpool.Pool) *OutingStore {
	return &OutingStore{pool: pool}
}

var _ outing.Storage = (*OutingStore)(nil)

// CreateOuting inserts a new outing, scanning DB-generated timestamps
// back into Outings
func (s *OutingStore) CreateOuting(ctx context.Context, o *outing.Outing) error {
	q := `	
	WITH o AS (
	INSERT INTO outings
		(id, host_id, title, destination, meet_label, meet_lat,
		 meet_lng, starts_at, max_size, host_seats, cost_per_seat_cents,
		 difficulty, pace, notes, status, ends_at)
	VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
	RETURNING id, created_at, updated_at),
	c AS (	
	INSERT INTO conversations (kind, outing_id) SELECT 'outing', id FROM o
	RETURNING id
	)
	SELECT o.created_at, o.updated_at, c.id FROM o, c;
`

	err := s.pool.QueryRow(ctx, q,
		o.ID, o.HostID, o.Title, o.Destination, o.MeetLabel,
		o.MeetLat, o.MeetLng, o.StartsAt, o.MaxSize, o.HostSeats,
		o.CostPerSeatCents, o.Difficulty, o.Pace, o.Notes, o.Status, o.EndsAt,
	).Scan(&o.CreatedAt, &o.UpdatedAt, &o.ConversationID)
	if err != nil {
		return apperr.Database("could not create outing", "insert outings failed", err)
	}
	return nil
}

// UpdateJoinRequest persists the full request row: role, seats, guests,
// note, status, and requested_at. The store writes what it's given;
// deciding which transitions are legal, and when requested_at moves,
// is the service's job.
func (s *OutingStore) UpdateJoinRequest(ctx context.Context, jr *outing.JoinRequest) error {
	q := ` 
	UPDATE join_requests
	SET role=$1,
	    seats_offered=$2, 
	    guests=$3,
	    note=$4,
	    status=$5,
	    updated_at=NOW(),
		requested_at=$7
	    WHERE
		id = $6
`
	cmTag, err := s.pool.Exec(ctx, q, jr.Role, jr.SeatsOffered, jr.Guests, jr.Note, jr.Status, jr.ID, jr.RequestedAt)
	if err != nil {
		return apperr.Database("could not update join request", "update_joinRequest: failed to execute statement", err)
	}
	if cmTag.RowsAffected() == 0 {
		return apperr.NotFound("joinRequest not found", "update_JoinRequest: no row matches id")
	}

	return nil

}

// GetOuting returns the outing with given id
func (s *OutingStore) GetOuting(ctx context.Context, id uuid.UUID) (*outing.Outing, error) {
	q := `
		SELECT o.id, o.host_id, o.title, o.destination, o.meet_label, o.meet_lat, o.meet_lng,
			o.starts_at, o.max_size, o.host_seats, o.cost_per_seat_cents, o.difficulty, o.pace, o.notes, o.status,
			o.created_at, o.updated_at, c.id AS conversation_id, o.ends_at
		FROM outings o LEFT JOIN conversations c ON c.outing_id = o.id
		WHERE o.id = $1
`
	o, err := scanOuting(s.pool.QueryRow(ctx, q, id))
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, apperr.NotFound("outing not found", "no row for id")
		}
		return nil, apperr.Database("could not load outing", "select outings by id failed", err)
	}
	return o, nil
}

// UpdateOuting persists the full outing row (12 patchable fields;
// status and host are deliberately not in the SET list). NotFound
// if the id matches no row.
func (s *OutingStore) UpdateOuting(ctx context.Context, o *outing.Outing) error {
	q := `
		UPDATE outings
		SET 
			title = $1, 
			destination = $2, 
			meet_label = $3, 
			meet_lat = $4, 
			meet_lng = $5,
			starts_at = $6, 
			max_size = $7, 
			host_seats = $8, 
			cost_per_seat_cents = $9, 
			difficulty = $10, 
			pace = $11, 
			notes = $12,
			updated_at = NOW(),
			ends_at = $13
		WHERE id = $14
	`

	cmdTag, err := s.pool.Exec(ctx, q,
		o.Title,
		o.Destination,
		o.MeetLabel,
		o.MeetLat,
		o.MeetLng,
		o.StartsAt,
		o.MaxSize,
		o.HostSeats,
		o.CostPerSeatCents,
		o.Difficulty,
		o.Pace,
		o.Notes,
		o.EndsAt,
		o.ID,
	)
	if err != nil {
		return apperr.Database("could not update outing", "update_outing: failed to execute statement", err)
	}

	if cmdTag.RowsAffected() == 0 {
		return apperr.NotFound("outing not found", "update_outing: no row matches id")
	}

	return nil
}

// ListUpcoming returns one page of open outings starting after now, ordered by
// (starts_at, id) so the order is total even when outings share a start time.
//
// after is the keyset cursor: nil means the first page; otherwise only rows
// strictly past (after.StartsAt, after.ID) in that order are returned. The row
// comparison and the ORDER BY both match the outings (starts_at, id) index, so
// every page is an index scan no matter how deep the caller has paged.
//
// limit is applied as given. The service decides page size and asks for one
// extra row to learn whether another page exists; the store does not know
// about either rule.
func (s *OutingStore) ListUpcoming(ctx context.Context, now time.Time, after *outing.Cursor, limit int) ([]outing.Outing, error) {

	const selectUpcoming = `
    SELECT o.id, o.host_id, o.title, o.destination, o.meet_label, o.meet_lat, o.meet_lng,
           o.starts_at, o.max_size, o.host_seats, o.cost_per_seat_cents, o.difficulty, o.pace, o.notes, o.status,
           o.created_at, o.updated_at, c.id AS conversation_id, o.ends_at
    FROM outings o LEFT JOIN conversations c ON c.outing_id = o.id
    WHERE o.status = 'open' AND o.starts_at > $1`

	var q string
	var args []any
	if after == nil {
		q = selectUpcoming + ` ORDER BY o.starts_at, o.id LIMIT $2`
		args = []any{now, limit}
	} else {
		q = selectUpcoming + ` AND (o.starts_at, o.id) > ($2, $3) ORDER BY o.starts_at, o.id LIMIT $4`
		args = []any{now, after.StartsAt, after.ID, limit}
	}

	rows, err := s.pool.Query(ctx, q, args...)
	if err != nil {
		return nil, apperr.Database("failed to list outings", "select upcoming outings failed", err)
	}
	defer rows.Close()

	outings := []outing.Outing{}
	for rows.Next() {
		o, nerr := scanOuting(rows)
		if nerr != nil {
			return nil, apperr.Database("failed to list outings", "scan upcoming outing failed", nerr)
		}
		outings = append(outings, *o)
	}
	if err = rows.Err(); err != nil {
		return nil, apperr.Database("failed to list outings", "iterate upcoming outings failed", err)
	}
	return outings, nil
}

// ListJoinRequests returns the outing's requests with the given status,
// in queue order: earliest requested_at first, id as the tiebreaker.
func (s *OutingStore) ListJoinRequests(ctx context.Context, outingID uuid.UUID, status outing.RequestStatus) ([]outing.JoinRequestView, error) {
	q := `
	SELECT jr.id, jr.outing_id, jr.hiker_id, jr.status, jr.role, jr.seats_offered, jr.guests, jr.note, jr.created_at, jr.updated_at, jr.requested_at,
	       h.name, h.experience
		FROM join_requests jr
		JOIN hikers h ON h.id = jr.hiker_id
		WHERE jr.outing_id = $1 AND jr.status = $2
	ORDER BY jr.role = 'driver' DESC, jr.requested_at, jr.id
`
	rows, err := s.pool.Query(ctx, q, outingID, status)
	if err != nil {
		return nil, apperr.Database("failed to list requests", "select join requests failed", err)
	}
	defer rows.Close()

	jrs := []outing.JoinRequestView{}

	for rows.Next() {
		jr, err := scanPendingRequest(rows)
		if err != nil {
			return nil, apperr.Database("failed to list requests", "scan join requests failed", err)
		}
		jrs = append(jrs, *jr)
	}
	if err := rows.Err(); err != nil {
		return nil, apperr.Database("failed to list requests", "iterate join requests failed", err)
	}
	return jrs, nil
}

// CreateJoinRequest inserts new join requests to table.
func (s *OutingStore) CreateJoinRequest(ctx context.Context, r *outing.JoinRequest) error {
	q := `
		INSERT INTO join_requests 
		(id, outing_id, hiker_id, status, role, seats_offered, guests, note, requested_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
		RETURNING created_at, updated_at
`
	row := s.pool.QueryRow(ctx, q, r.ID, r.OutingID, r.HikerID, r.Status, r.Role, r.SeatsOffered, r.Guests, r.Note, r.RequestedAt)
	err := row.Scan(&r.CreatedAt, &r.UpdatedAt)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == pgerrcode.UniqueViolation {
			return apperr.Conflict("request already exists for this outing", "unique violation on uq_outing_hiker")
		}
		return apperr.Database("could not create join request", "insert join_requests failed", err)
	}
	return nil
}

// GetJoinRequest returns the join request with the given id, regardless of status.
func (s *OutingStore) GetJoinRequest(ctx context.Context, id uuid.UUID) (*outing.JoinRequest, error) {
	q := `
		SELECT id, outing_id, hiker_id, status, role, seats_offered, guests, note, created_at, updated_at, requested_at	
		FROM join_requests WHERE id = $1
`
	row := s.pool.QueryRow(ctx, q, id)
	r, err := scanJoinRequest(row)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, apperr.NotFound("request not found", "no row for id")
		}
		return nil, apperr.Database("could not load join request", "select join_requests by id failed", err)
	}
	return r, nil
}

// GetJoinRequestByHiker returns the hiker's join request on the given
// outing, regardless of status. At most one row exists per pair
// (uq_outing_hiker).
func (s *OutingStore) GetJoinRequestByHiker(ctx context.Context, outingID, hikerID uuid.UUID) (*outing.JoinRequest, error) {
	q := `
		SELECT id, outing_id, hiker_id, status, role, seats_offered, guests, note, created_at, updated_at, requested_at	
		FROM join_requests WHERE outing_id = $1 AND hiker_id = $2
`
	row := s.pool.QueryRow(ctx, q, outingID, hikerID)
	r, err := scanJoinRequest(row)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, apperr.NotFound("request not found", "no row for outing+hiker")
		}
		return nil, apperr.Database("could not load join request", "select join_requests by outing+hiker failed", err)
	}
	return r, nil
}

// SetJoinRequestStatus sets the request's status unconditionally; transition validity is the service's responsibility.
func (s *OutingStore) SetJoinRequestStatus(ctx context.Context, id uuid.UUID, status outing.RequestStatus) error {
	q := `
		UPDATE join_requests 
		SET status = $2,
		    updated_at = now()
		WHERE id = $1
		RETURNING updated_at
`
	var updatedAt time.Time
	err := s.pool.QueryRow(ctx, q, id, status).Scan(&updatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.NotFound("request not found", "no row for id")
		}
		return apperr.Database("could not update join request", "update join_requests by id failed", err)
	}
	return nil
}

// AcceptIfCapacity flips a pending request to accepted iff the outing
// has room: headcount (host + accepted + candidate + guests) must fit
// max_size, and riders must additionally fit seat capacity (host_seats
// + accepted drivers' seats_offered). It first locks the outing row, so
// two accepts for one outing take turns and the second counts the
// first; the count and flip then run in the same transaction.
// Missing request → NotFound; full or not pending → Conflict.
func (s *OutingStore) AcceptIfCapacity(ctx context.Context, requestID uuid.UUID) error {
	q := `
		WITH accepted AS(
		UPDATE join_requests r
		SET status = 'accepted', 
    		updated_at = now()
		FROM outings o
		WHERE r.id = $1
  			AND r.status = 'requested'
  			AND o.id = r.outing_id
  		-- 1. Headcount constraint: Current accepted headcount + 1 (the host) + this request (1 + guests) <= max_size
  			AND (
   			 1 + 
    		COALESCE((
       			SELECT SUM(1 + jr.guests) 
        		FROM join_requests jr 
        		WHERE jr.outing_id = r.outing_id 
          			AND jr.status = 'accepted'
    		), 0) + 
    		1 + r.guests
  		) <= o.max_size
 		 -- 2. Vehicle seat capacity constraint: Only applies if the applicant is a passenger ('non-driver')
  		AND (
    		r.role = 'driver' 
    		OR 
    		(
        	1 + 
        	COALESCE((
            	SELECT SUM(1 + jr.guests) 
            	FROM join_requests jr 
            	WHERE jr.outing_id = r.outing_id 
              		AND jr.status = 'accepted'
        	), 0) + 
        1 + r.guests
    	) <= (
        o.host_seats + 
        	COALESCE((
            	SELECT SUM(jr.seats_offered) 
            	FROM join_requests jr 
            	WHERE jr.outing_id = r.outing_id 
              		AND jr.status = 'accepted' 
              		AND jr.role = 'driver'
        ), 0)
    )
  )
RETURNING r.outing_id, r.hiker_id, r.updated_at
), 
marker AS(
    INSERT INTO conversation_reads (conversation_id, hiker_id, last_read_seq)
    SELECT c.id,
           a.hiker_id,
           COALESCE((SELECT MAX(m.seq) FROM messages m WHERE m.conversation_id = c.id), 0)
    FROM accepted a
    JOIN conversations c ON c.outing_id = a.outing_id
    ON CONFLICT (conversation_id, hiker_id) DO UPDATE
    SET last_read_seq = GREATEST(conversation_reads.last_read_seq, EXCLUDED.last_read_seq),
        updated_at    = now()
)
SELECT updated_at FROM accepted;
`
	var updatedAt time.Time
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// Lock the outing so two accepts for it take turns. The lock has to be
		// its own statement: the UPDATE below then starts after the other accept
		// has committed, and its count sees that accept.
		lockQ := `
        SELECT 1 FROM outings
        WHERE id = (SELECT outing_id FROM join_requests WHERE id = $1)
        FOR UPDATE`
		if _, err := tx.Exec(ctx, lockQ, requestID); err != nil {
			return err
		}
		return tx.QueryRow(ctx, q, requestID).Scan(&updatedAt)
	})
	if err == nil {
		return nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return apperr.Database("could not accept request", "conditional update join_requests failed", err)
	}
	// Zero rows: either the request doesn't exist, or it exists but
	// isn't pending / capacity check failed. Distinguish for the caller.
	var exists bool
	checkQ := `SELECT EXISTS (SELECT 1 FROM join_requests WHERE id = $1)`
	if cerr := s.pool.QueryRow(ctx, checkQ, requestID).Scan(&exists); cerr != nil {
		return apperr.Database("could not accept request", "existence check after conditional update failed", cerr)
	}
	if !exists {
		return apperr.NotFound("request not found", "no row for id")
	}
	return apperr.Conflict("outing is full or request is not pending", "capacity or status condition failed")
}

// SetOutingStatus sets the outing's status unconditionally; transition
// validity is the service's responsibility.
func (s *OutingStore) SetOutingStatus(ctx context.Context, id uuid.UUID, status outing.Status) error {
	q := `
		UPDATE outings
		SET status = $2,
		    updated_at = now()
		WHERE id = $1
		RETURNING updated_at`

	var updatedAt time.Time
	err := s.pool.QueryRow(ctx, q, id, status).Scan(&updatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.NotFound("outing not found", "no row for id")
		}
		return apperr.Database("could not update outing", "update outings by id failed", err)
	}
	return nil
}

// ListForHiker returns the outings the hiker hosts and the ones they've joined (accepted and requested requests), each soonest first.
func (s *OutingStore) ListForHiker(ctx context.Context, hikerID uuid.UUID) (*outing.MyOutings, error) {
	hostingQuery := `
	SELECT o.id, o.host_id, o.title, o.destination, o.meet_label, o.meet_lat, o.meet_lng,
			o.starts_at, o.max_size, o.host_seats, o.cost_per_seat_cents, o.difficulty, o.pace, o.notes, o.status,
			o.created_at, o.updated_at, c.id AS conversation_id, o.ends_at
		FROM outings o LEFT JOIN conversations c ON c.outing_id = o.id
		WHERE host_id = $1 
		ORDER BY starts_at
`
	hikerQuery := `
	SELECT o.id, o.host_id, o.title, o.destination, o.meet_label, o.meet_lat, o.meet_lng,
			o.starts_at, o.max_size, o.host_seats, o.cost_per_seat_cents, o.difficulty, o.pace, o.notes, o.status,
			o.created_at, o.updated_at, c.id AS conversation_id, o.ends_at, jr.status AS request_status
		FROM outings o LEFT JOIN conversations c ON c.outing_id = o.id
		JOIN join_requests jr ON jr.outing_id = o.id
		WHERE jr.hiker_id = $1 AND jr.status IN ('accepted', 'requested')
		ORDER BY o.starts_at
`
	myOutings := &outing.MyOutings{
		Hosting:   []outing.Outing{},
		Joined:    []outing.Outing{},
		Requested: []outing.Outing{},
	}

	rowsHosting, err := s.pool.Query(ctx, hostingQuery, hikerID)
	if err != nil {
		return nil, apperr.Database("failed to list hosting outings", "my_outings: select hosting outings failed", err)
	}
	defer rowsHosting.Close()
	for rowsHosting.Next() {
		hostingOuting, scanErr := scanOuting(rowsHosting)
		if scanErr != nil {
			return nil, apperr.Database("failed to list hosting outings", "my_outings: scan hosting outings failed", scanErr)
		}
		myOutings.Hosting = append(myOutings.Hosting, *hostingOuting)
	}
	if err = rowsHosting.Err(); err != nil {
		return nil, apperr.Database("failed to list hosting outings", "my_outings: iterate hosting outings failed", err)
	}

	rowsHiker, err := s.pool.Query(ctx, hikerQuery, hikerID)
	if err != nil {
		return nil, apperr.Database("failed to list joined outings", "my_outings: select joined outings failed", err)
	}
	defer rowsHiker.Close()

	for rowsHiker.Next() {
		var status outing.RequestStatus
		o, scanErr := scanOuting(rowsHiker, &status)
		if scanErr != nil {
			return nil, apperr.Database("failed to list joined outings", "my_outings: scan joined outings failed", scanErr)
		}
		switch status {
		case outing.RequestStatusAccepted:
			myOutings.Joined = append(myOutings.Joined, *o)
		case outing.RequestStatusRequested:
			myOutings.Requested = append(myOutings.Requested, *o)
		}
	}
	if err = rowsHiker.Err(); err != nil {
		return nil, apperr.Database("failed to list joined outings", "my_outings: iterate joined outings failed", err)
	}

	return myOutings, nil
}

// Roster returns the outing's accepted members, sorted by name.
func (s *OutingStore) Roster(ctx context.Context, outingID uuid.UUID) ([]outing.Member, error) {
	q := `SELECT jr.id, h.id, h.name, h.experience 
			FROM join_requests jr
			JOIN hikers h ON h.id = jr.hiker_id
			WHERE jr.outing_id = $1 AND jr.status = 'accepted'
			ORDER BY h.name
`
	members := []outing.Member{}
	rows, err := s.pool.Query(ctx, q, outingID)
	if err != nil {
		return nil, apperr.Database("failed to list Roster from Join request", "roster: select roster from join requests failed", err)
	}
	defer rows.Close()
	for rows.Next() {

		m, merr := scanMember(rows)
		if merr != nil {
			return nil, apperr.Database("failed to list Roster from Join request", "roster: scan member into roster failed", merr)
		}
		members = append(members, *m)
	}
	if rows.Err() != nil {
		return nil, apperr.Database("failed to list Roster from Join Request", "roster: iterate member for roster failed", rows.Err())
	}
	return members, nil
}

// HostMember returns the hiker's public member card.
func (s *OutingStore) HostMember(ctx context.Context, hikerID uuid.UUID) (*outing.Member, error) {
	q := `SELECT id, name, experience FROM hikers WHERE id = $1`

	host, err := scanMemberHost(s.pool.QueryRow(ctx, q, hikerID))
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, apperr.NotFound("hiker not found", "host_member: no row for id")
		}
		return nil, apperr.Database("failed to load host member", "host_member: select hikers by id failed", err)
	}
	return host, nil
}

// WaitingNames returns the names of hikers with a pending request, in queue order.
func (s *OutingStore) WaitingNames(ctx context.Context, outingID uuid.UUID) ([]outing.ListedHiker, error) {
	q := `
		SELECT jr.hiker_id, h.name, jr.role, jr.seats_offered, jr.guests FROM hikers h 
		    JOIN join_requests jr ON jr.hiker_id = h.id 
		    WHERE jr.outing_id = $1 AND jr.status = 'requested'
		ORDER BY jr.role = 'driver' DESC, jr.requested_at, jr.id
		    `

	rows, err := s.pool.Query(ctx, q, outingID)
	if err != nil {
		return nil, apperr.Database("failed to load waiting list", "failed to select hikers in waiting list", err)
	}
	defer rows.Close()

	listedHikers := []outing.ListedHiker{}
	for rows.Next() {
		var lh outing.ListedHiker
		lh, err = scanListed(rows)
		if err != nil {
			return nil, apperr.Database("failed to load waiting list", "failed to scan hiker name", err)
		}
		listedHikers = append(listedHikers, lh)
	}
	if err = rows.Err(); err != nil {
		return nil, apperr.Database("failed to load waiting list", "iterate waiting list failed", err)
	}

	return listedHikers, nil
}

// WithdrawnNames returns the names of hikers who withdrew, most recent first.
func (s *OutingStore) WithdrawnNames(ctx context.Context, outingID uuid.UUID) ([]outing.ListedHiker, error) {
	q := `
		SELECT jr.hiker_id, h.name, jr.role, jr.seats_offered, jr.guests FROM hikers h 
		    JOIN join_requests jr ON jr.hiker_id = h.id
		WHERE jr.outing_id = $1 AND jr.status = 'withdrawn'
		ORDER BY jr.updated_at DESC, jr.id
`
	rows, err := s.pool.Query(ctx, q, outingID)
	if err != nil {
		return nil, apperr.Database("failed to load withdrawn list", "failed to select hikers in withdrawn list", err)
	}
	defer rows.Close()

	listedHikers := []outing.ListedHiker{}
	for rows.Next() {
		var lh outing.ListedHiker
		lh, err = scanListed(rows)
		if err != nil {
			return nil, apperr.Database("failed to load withdrawn list", "failed to scan hiker name", err)
		}
		listedHikers = append(listedHikers, lh)
	}
	if err = rows.Err(); err != nil {
		return nil, apperr.Database("failed to load withdrawn list", "iterate withdrawn list failed", err)
	}

	return listedHikers, nil
}

func scanListed(row pgx.Row) (outing.ListedHiker, error) {
	l := outing.ListedHiker{}
	err := row.Scan(
		&l.HikerID,
		&l.Name,
		&l.Role,
		&l.SeatsOffered,
		&l.Guests,
	)
	return l, err
}

func scanMember(row pgx.Row) (*outing.Member, error) {
	m := &outing.Member{}
	var reqID uuid.UUID
	err := row.Scan(
		&reqID,
		&m.HikerID,
		&m.Name,
		&m.Experience,
	)
	m.RequestID = &reqID
	return m, err
}
func scanMemberHost(row pgx.Row) (*outing.Member, error) {
	m := &outing.Member{}
	err := row.Scan(
		&m.HikerID,
		&m.Name,
		&m.Experience,
	)
	return m, err
}
func scanOuting(row pgx.Row, extra ...any) (*outing.Outing, error) {
	o := &outing.Outing{}
	dest := []any{
		&o.ID, &o.HostID, &o.Title, &o.Destination, &o.MeetLabel, &o.MeetLat, &o.MeetLng,
		&o.StartsAt, &o.MaxSize, &o.HostSeats, &o.CostPerSeatCents, &o.Difficulty, &o.Pace,
		&o.Notes, &o.Status, &o.CreatedAt, &o.UpdatedAt, &o.ConversationID, &o.EndsAt,
	}
	dest = append(dest, extra...)
	err := row.Scan(dest...)
	return o, err
}

func scanPendingRequest(row pgx.Row) (*outing.JoinRequestView, error) {
	r := &outing.JoinRequestView{}
	err := row.Scan(
		&r.ID,
		&r.OutingID,
		&r.HikerID,
		&r.Status,
		&r.Role,
		&r.SeatsOffered,
		&r.Guests,
		&r.Note,
		&r.CreatedAt,
		&r.UpdatedAt,
		&r.RequestedAt,
		&r.HikerName,
		&r.HikerExperience,
	)
	return r, err
}

func scanJoinRequest(row pgx.Row) (*outing.JoinRequest, error) {
	r := &outing.JoinRequest{}

	err := row.Scan(
		&r.ID,
		&r.OutingID,
		&r.HikerID,
		&r.Status,
		&r.Role,
		&r.SeatsOffered,
		&r.Guests,
		&r.Note,
		&r.CreatedAt,
		&r.UpdatedAt,
		&r.RequestedAt,
	)
	return r, err
}
