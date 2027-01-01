const pool = require("../config/database");

const {
    cancelExpiredMatches
} = require("../utils/matchStatus");

const {
    calculateRatingChange
} = require("../utils/elo");

const {
    getPhotoSignedUrl
} = require("../config/supabase");

const getRefereeDashboard = async (req, res) => {
    try {
        const refereeId = req.user.id;
        const clubId = req.user.clubId;

        // Validate club access
        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        // Cancel expired matches
        await cancelExpiredMatches();

        // ---------------------------------------
        // GET REFEREE INFORMATION
        // ---------------------------------------

        const refereeResult = await pool.query(
            `SELECT
                r.id,
                r.name,
                r.email,
                r.phone,
                r.gender,
                r.photo_url,
                r.is_active,
                r.is_available,
                r.club_id,
                c.name AS club_name,
                c.status AS club_status
             FROM public.referees r
             JOIN public.clubs c
                ON c.id = r.club_id
             WHERE r.id = $1
             AND r.club_id = $2`,
            [refereeId, clubId]
        );

        if (refereeResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Referee not found"
            });
        }

        const referee = refereeResult.rows[0];

        if (
            !referee.is_active ||
            referee.club_status !== "ACTIVE"
        ) {
            return res.status(403).json({
                success: false,
                message: "Referee or club is inactive"
            });
        }

        // ---------------------------------------
        // GET MATCH STATISTICS
        // ---------------------------------------

        const statsResult = await pool.query(
            `WITH referee_matches AS (

                SELECT
                    id,
                    status,
                    scheduled_at,
                    'SINGLES' AS match_type
                FROM public.matches
                WHERE referee_id = $1
                AND club_id = $2

                UNION ALL

                SELECT
                    id,
                    status,
                    scheduled_at AT TIME ZONE 'UTC'
                        AS scheduled_at,
                    'DOUBLES' AS match_type
                FROM public.doubles_matches
                WHERE referee_id = $1
                AND club_id = $2
            )

            SELECT
                COUNT(*) AS total_matches,

                COUNT(*) FILTER (
                    WHERE status = 'SCHEDULED'
                ) AS upcoming_matches,

                COUNT(*) FILTER (
                    WHERE status = 'LIVE'
                ) AS live_matches,

                COUNT(*) FILTER (
                    WHERE status = 'COMPLETED'
                ) AS completed_matches,

                COUNT(*) FILTER (
                    WHERE status = 'CANCELLED'
                ) AS cancelled_matches,

                COUNT(*) FILTER (
                    WHERE
                        (scheduled_at AT TIME ZONE
                            'Asia/Kolkata')::date =
                        (CURRENT_TIMESTAMP AT TIME ZONE
                            'Asia/Kolkata')::date
                    AND status <> 'CANCELLED'
                ) AS today_matches,

                COUNT(*) FILTER (
                    WHERE match_type = 'SINGLES'
                ) AS total_singles_matches,

                COUNT(*) FILTER (
                    WHERE match_type = 'DOUBLES'
                ) AS total_doubles_matches,

                COUNT(*) FILTER (
                    WHERE match_type = 'SINGLES'
                    AND status = 'COMPLETED'
                ) AS completed_singles_matches,

                COUNT(*) FILTER (
                    WHERE match_type = 'DOUBLES'
                    AND status = 'COMPLETED'
                ) AS completed_doubles_matches

            FROM referee_matches`,
            [refereeId, clubId]
        );

        const stats = statsResult.rows[0];

        // ---------------------------------------
        // GET SIGNED PROFILE PHOTO
        // ---------------------------------------

        const photoUrl = referee.photo_url
            ? await getPhotoSignedUrl(referee.photo_url)
            : null;

        // ---------------------------------------
        // RETURN DASHBOARD
        // ---------------------------------------

        return res.status(200).json({
            success: true,
            message: "Dashboard fetched successfully",

            referee: {
                id: referee.id,
                name: referee.name,
                email: referee.email,
                phone: referee.phone,
                gender: referee.gender,
                photoUrl,
                isActive: referee.is_active,
                isAvailable: referee.is_available,
                clubId: Number(referee.club_id),
                clubName: referee.club_name
            },

            stats: {
                totalMatches:
                    Number(stats.total_matches),

                upcomingMatches:
                    Number(stats.upcoming_matches),

                liveMatches:
                    Number(stats.live_matches),

                completedMatches:
                    Number(stats.completed_matches),

                cancelledMatches:
                    Number(stats.cancelled_matches),

                todayMatches:
                    Number(stats.today_matches),

                totalSinglesMatches:
                    Number(stats.total_singles_matches),

                totalDoublesMatches:
                    Number(stats.total_doubles_matches),

                completedSinglesMatches:
                    Number(stats.completed_singles_matches),

                completedDoublesMatches:
                    Number(stats.completed_doubles_matches)
            }
        });

    } catch (error) {

        console.error(
            "Get referee dashboard error:",
            error
        );

        return res.status(500).json({
            success: false,
            message: "Failed to fetch referee dashboard"
        });
    }
};

const getRefereeProfile = async (req, res) => {
    try {
        const refereeId = req.user.id;

        const result = await pool.query(
            `SELECT
                r.id,
                r.name,
                r.email,
                r.phone,
                r.gender,
                r.photo_url,
                r.is_active,
                r.is_available,
                r.club_id,
                r.created_at,
                r.updated_at,
                r.last_login_at,

                c.name AS club_name,
                c.status AS club_status

             FROM public.referees r

             JOIN public.clubs c
                ON c.id = r.club_id

             WHERE r.id = $1`,
            [refereeId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Referee not found"
            });
        }

        const referee = result.rows[0];

        // Check account status
        if (!referee.is_active) {
            return res.status(403).json({
                success: false,
                message: "Referee account is inactive"
            });
        }

        // Check club status
        if (referee.club_status !== "ACTIVE") {
            return res.status(403).json({
                success: false,
                message: "Your club is inactive or suspended"
            });
        }

        // Generate signed profile photo URL
        const photoUrl = referee.photo_url
            ? await getPhotoSignedUrl(referee.photo_url)
            : null;

        return res.status(200).json({
            success: true,

            referee: {
                id: referee.id,
                name: referee.name,
                email: referee.email,
                phone: referee.phone,
                gender: referee.gender || null,
                photoUrl,

                role: "REFEREE",

                isActive: referee.is_active,
                isAvailable: referee.is_available,

                clubId: Number(referee.club_id),
                clubName: referee.club_name,

                createdAt: referee.created_at,
                updatedAt: referee.updated_at,
                lastLoginAt: referee.last_login_at
            }
        });

    } catch (error) {
        console.error("Get referee profile error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to get referee profile"
        });
    }
};


const startMatch = async (req, res) => {
    try {
        const { matchId } = req.params;
        const refereeId = req.user.id;

        const result = await pool.query(
            `UPDATE matches
            SET
                status = 'LIVE',
                started_at = CURRENT_TIMESTAMP
            WHERE id = $1
            AND referee_id = $2
            AND status = 'SCHEDULED'
            AND scheduled_at >= CURRENT_TIMESTAMP - INTERVAL '15 minutes'
            RETURNING
                id,
                player1_id,
                player2_id,
                referee_id,
                court,
                scheduled_at,
                status,
                started_at`,
            [matchId, refereeId]
        );

        if (result.rows.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Match cannot be started"
            });
        }

        res.status(200).json({
            success: true,
            message: "Match started",
            match: result.rows[0]
        });

    } catch (error) {
        console.error("Start match error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to start match"
        });
    }
};

const startDoublesMatch = async (req, res) => {
    let client;

    try {
        const { matchId } = req.params;
        const refereeId = req.user.id;
        const clubId = req.user.clubId;

        // --------------------------------------------
        // Validate club access
        // --------------------------------------------

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        // --------------------------------------------
        // Validate match ID (PostgreSQL integer)
        // --------------------------------------------

        if (
            !/^[1-9]\d{0,9}$/.test(matchId) ||
            Number(matchId) > 2147483647
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid match ID"
            });
        }

        client = await pool.connect();

        await client.query("BEGIN");

        // --------------------------------------------
        // Start doubles match
        // --------------------------------------------

        const updateResult = await client.query(
            `UPDATE public.doubles_matches
             SET
                status = 'LIVE',
                started_at = CURRENT_TIMESTAMP
             WHERE id = $1
             AND referee_id = $2
             AND club_id = $3
             AND status = 'SCHEDULED'
             AND scheduled_at >=
                 CURRENT_TIMESTAMP - INTERVAL '15 minutes'
             AND scheduled_at <=
                 CURRENT_TIMESTAMP + INTERVAL '15 minutes'
             RETURNING id`,
            [matchId, refereeId, clubId]
        );

        if (updateResult.rows.length === 0) {

            await client.query("ROLLBACK");

            return res.status(400).json({
                success: false,
                message: "Doubles match cannot be started"
            });
        }

        // --------------------------------------------
        // Get doubles match details with club rankings
        // --------------------------------------------

        const matchResult = await client.query(
            `WITH ranked_players AS (
                SELECT
                    id,
                    ROW_NUMBER() OVER (
                        ORDER BY
                            rating DESC,
                            wins DESC,
                            losses ASC,
                            created_at ASC,
                            id ASC
                    ) AS rank
                FROM public.players
                WHERE approval_status = 'APPROVED'
                AND club_id = $2
            )

            SELECT
                dm.id,
                dm.club_id,
                dm.status,
                dm.court,
                dm.number_of_sets,
                dm.winning_team,
                dm.current_set,
                dm.current_team1_score,
                dm.current_team2_score,
                dm.scheduled_at,
                dm.started_at,
                dm.completed_at,
                dm.created_at,

                -- Team 1 Player 1
                t1p1.id AS team1_player1_id,
                t1p1.name AS team1_player1_name,
                t1p1.rating AS team1_player1_rating,
                rp1.rank AS team1_player1_rank,

                -- Team 1 Player 2
                t1p2.id AS team1_player2_id,
                t1p2.name AS team1_player2_name,
                t1p2.rating AS team1_player2_rating,
                rp2.rank AS team1_player2_rank,

                -- Team 2 Player 1
                t2p1.id AS team2_player1_id,
                t2p1.name AS team2_player1_name,
                t2p1.rating AS team2_player1_rating,
                rp3.rank AS team2_player1_rank,

                -- Team 2 Player 2
                t2p2.id AS team2_player2_id,
                t2p2.name AS team2_player2_name,
                t2p2.rating AS team2_player2_rating,
                rp4.rank AS team2_player2_rank,

                -- Referee
                r.id AS referee_id,
                r.name AS referee_name

            FROM public.doubles_matches dm

            JOIN public.players t1p1
                ON dm.team1_player1_id = t1p1.id

            JOIN public.players t1p2
                ON dm.team1_player2_id = t1p2.id

            JOIN public.players t2p1
                ON dm.team2_player1_id = t2p1.id

            JOIN public.players t2p2
                ON dm.team2_player2_id = t2p2.id

            LEFT JOIN ranked_players rp1
                ON t1p1.id = rp1.id

            LEFT JOIN ranked_players rp2
                ON t1p2.id = rp2.id

            LEFT JOIN ranked_players rp3
                ON t2p1.id = rp3.id

            LEFT JOIN ranked_players rp4
                ON t2p2.id = rp4.id

            LEFT JOIN public.referees r
                ON dm.referee_id = r.id
                AND r.club_id = dm.club_id

            WHERE dm.id = $1
            AND dm.club_id = $2
            AND dm.referee_id = $3`,

            [matchId, clubId, refereeId]
        );

        if (matchResult.rows.length === 0) {

            await client.query("ROLLBACK");

            return res.status(404).json({
                success: false,
                message: "Doubles match details not found"
            });
        }

        // Format response before committing
        const match = await formatDoublesMatch(
            matchResult.rows[0]
        );

        await client.query("COMMIT");

        return res.status(200).json({
            success: true,
            message: "Doubles match started",
            match
        });

    } catch (error) {

        if (client) {
            try {
                await client.query("ROLLBACK");
            } catch (rollbackError) {
                console.error(
                    "Rollback error:",
                    rollbackError
                );
            }
        }

        console.error(
            "Start doubles match error:",
            error
        );

        return res.status(500).json({
            success: false,
            message: "Failed to start doubles match"
        });

    } finally {

        if (client) {
            client.release();
        }
    }
};
const updateScore = async (req, res) => {
    let client;

    try {
        const { matchId } = req.params;
        const refereeId = req.user.id;
        const clubId = req.user.clubId;
        const { winner } = req.body || {};

        // ---------------------------------------
        // VALIDATE CLUB ACCESS
        // ---------------------------------------

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        // ---------------------------------------
        // VALIDATE MATCH ID
        // ---------------------------------------

        if (
            !/^[1-9]\d{0,18}$/.test(matchId) ||
            BigInt(matchId) > 9223372036854775807n
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid match ID"
            });
        }

        // ---------------------------------------
        // VALIDATE POINT WINNER
        // ---------------------------------------

        if (winner !== "PLAYER1" && winner !== "PLAYER2") {
            return res.status(400).json({
                success: false,
                message: "winner must be PLAYER1 or PLAYER2"
            });
        }

        client = await pool.connect();

        await client.query("BEGIN");

        // ---------------------------------------
        // GET AND LOCK MATCH
        // ---------------------------------------

        const matchResult = await client.query(
            `SELECT
                id,
                club_id,
                player1_id,
                player2_id,
                referee_id,
                current_set,
                current_player1_score,
                current_player2_score,
                status,
                number_of_sets,
                rating_processed_at
             FROM public.matches
             WHERE id = $1
             AND club_id = $2
             FOR UPDATE`,
            [matchId, clubId]
        );

        if (matchResult.rows.length === 0) {

            await client.query("ROLLBACK");

            return res.status(404).json({
                success: false,
                message: "Match not found"
            });
        }

        const match = matchResult.rows[0];

        const numberOfSets = Number(match.number_of_sets);

        const setsToWin = Math.ceil(numberOfSets / 2);

        const currentSet = Number(match.current_set);

        // ---------------------------------------
        // VALIDATE ASSIGNED REFEREE
        // ---------------------------------------

        if (String(match.referee_id) !== String(refereeId)) {

            await client.query("ROLLBACK");

            return res.status(403).json({
                success: false,
                message: "You are not the referee assigned to this match"
            });
        }

        // ---------------------------------------
        // VALIDATE MATCH STATUS
        // ---------------------------------------

        if (match.status === "COMPLETED") {

            await client.query("ROLLBACK");

            return res.status(409).json({
                success: false,
                message: "Match has already been completed"
            });
        }

        if (match.status !== "LIVE") {

            await client.query("ROLLBACK");

            return res.status(400).json({
                success: false,
                message: "Match is not live"
            });
        }

        // ---------------------------------------
        // PREVENT DUPLICATE RATING PROCESSING
        // ---------------------------------------

        if (match.rating_processed_at !== null) {

            await client.query("ROLLBACK");

            return res.status(409).json({
                success: false,
                message: "Match ratings have already been processed"
            });
        }

        // ---------------------------------------
        // VALIDATE SET CONFIGURATION
        // ---------------------------------------

        if (
            ![1, 3, 5].includes(numberOfSets) ||
            !Number.isInteger(currentSet) ||
            currentSet < 1 ||
            currentSet > numberOfSets
        ) {

            await client.query("ROLLBACK");

            return res.status(409).json({
                success: false,
                message: "Invalid match set configuration"
            });
        }

        // ---------------------------------------
        // GET CURRENT SCORES
        // ---------------------------------------

        let player1Score = Number(
            match.current_player1_score
        );

        let player2Score = Number(
            match.current_player2_score
        );

        // ---------------------------------------
        // VALIDATE EXISTING SCORES
        // ---------------------------------------

        const isSetFinished = (score1, score2) => {
            const maxScore = Math.max(score1, score2);
            const difference = Math.abs(score1 - score2);

            return (
                (maxScore >= 21 && difference >= 2) ||
                maxScore === 30
            );
        };

        if (
            !Number.isInteger(player1Score) ||
            !Number.isInteger(player2Score) ||
            player1Score < 0 ||
            player2Score < 0 ||
            player1Score > 30 ||
            player2Score > 30 ||
            isSetFinished(player1Score, player2Score)
        ) {

            await client.query("ROLLBACK");

            return res.status(409).json({
                success: false,
                message: "Invalid current match scores"
            });
        }

       // ---------------------------------------
// SAVE POINT HISTORY BEFORE ADDING POINT
// ---------------------------------------

await client.query(
    `INSERT INTO public.match_point_history
    (
        match_id,
        club_id,
        referee_id,
        set_number,
        previous_score1,
        previous_score2,
        point_winner
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
        matchId,
        clubId,
        refereeId,
        currentSet,
        player1Score,
        player2Score,
        winner
    ]
);

// ---------------------------------------
// ADD EXACTLY ONE POINT
// ---------------------------------------

if (winner === "PLAYER1") {
    player1Score++;
} else {
    player2Score++;
}

        if (player1Score > 30 || player2Score > 30) {

            await client.query("ROLLBACK");

            return res.status(400).json({
                success: false,
                message: "Score cannot exceed 30"
            });
        }

        // ---------------------------------------
        // CHECK IF SET IS FINISHED
        // ---------------------------------------

        let setWinner = null;

        if (isSetFinished(player1Score, player2Score)) {

            setWinner =
                player1Score > player2Score
                    ? "PLAYER1"
                    : "PLAYER2";
        }

        // ---------------------------------------
        // SET NOT FINISHED
        // ---------------------------------------

        if (!setWinner) {

            await client.query(
                `UPDATE public.matches
                 SET
                    current_player1_score = $1,
                    current_player2_score = $2
                 WHERE id = $3
                 AND club_id = $4`,
                [
                    player1Score,
                    player2Score,
                    matchId,
                    clubId
                ]
            );

            await client.query("COMMIT");

            return res.status(200).json({
                success: true,
                message: "Score updated",

                setFinished: false,

                score: {
                    set: currentSet,
                    player1Score,
                    player2Score
                }
            });
        }

        // ---------------------------------------
        // CHECK EXISTING SET RECORD
        // ---------------------------------------

        const existingSet = await client.query(
            `SELECT 1
             FROM public.match_sets
             WHERE match_id = $1
             AND set_number = $2`,
            [matchId, currentSet]
        );

        if (existingSet.rows.length > 0) {

            await client.query("ROLLBACK");

            return res.status(409).json({
                success: false,
                message: "This set has already been completed"
            });
        }

        // ---------------------------------------
        // SAVE COMPLETED SET
        // ---------------------------------------

        await client.query(
            `INSERT INTO public.match_sets
            (
                match_id,
                set_number,
                player1_score,
                player2_score
            )
            VALUES ($1, $2, $3, $4)`,
            [
                matchId,
                currentSet,
                player1Score,
                player2Score
            ]
        );

        // ---------------------------------------
        // COUNT SETS WON BY EACH PLAYER
        // ---------------------------------------

        const setResults = await client.query(
            `SELECT
                COUNT(*) FILTER (
                    WHERE player1_score > player2_score
                ) AS player1_sets,

                COUNT(*) FILTER (
                    WHERE player2_score > player1_score
                ) AS player2_sets

             FROM public.match_sets
             WHERE match_id = $1`,
            [matchId]
        );

        const player1Sets = Number(
            setResults.rows[0].player1_sets
        );

        const player2Sets = Number(
            setResults.rows[0].player2_sets
        );

        // ---------------------------------------
        // VALIDATE SET RESULTS
        // ---------------------------------------

        if (
            player1Sets + player2Sets !== currentSet ||
            player1Sets > setsToWin ||
            player2Sets > setsToWin ||
            (
                player1Sets === setsToWin &&
                player2Sets === setsToWin
            )
        ) {

            await client.query("ROLLBACK");

            return res.status(409).json({
                success: false,
                message: "Invalid match set results"
            });
        }

        // ---------------------------------------
        // MATCH FINISHED
        // ---------------------------------------

        if (
            player1Sets === setsToWin ||
            player2Sets === setsToWin
        ) {

            const winnerId =
                player1Sets === setsToWin
                    ? match.player1_id
                    : match.player2_id;

            const loserId =
                player1Sets === setsToWin
                    ? match.player2_id
                    : match.player1_id;

            // -----------------------------------
            // GET AND LOCK PLAYERS
            // -----------------------------------

            const playersResult = await client.query(
                `SELECT
                    id,
                    rating,
                    wins,
                    losses
                 FROM public.players
                 WHERE id IN ($1, $2)
                 AND club_id = $3
                 ORDER BY id
                 FOR UPDATE`,
                [
                    match.player1_id,
                    match.player2_id,
                    clubId
                ]
            );

            if (playersResult.rows.length !== 2) {

                await client.query("ROLLBACK");

                return res.status(409).json({
                    success: false,
                    message: "Match players are not valid members of this club"
                });
            }

            const winner = playersResult.rows.find(
                player =>
                    String(player.id) === String(winnerId)
            );

            const loser = playersResult.rows.find(
                player =>
                    String(player.id) === String(loserId)
            );

            if (!winner || !loser) {

                await client.query("ROLLBACK");

                return res.status(409).json({
                    success: false,
                    message: "Invalid match winner or loser"
                });
            }

            // -----------------------------------
            // CALCULATE ELO RATING
            // -----------------------------------

            const winnerRatingChange =
                calculateRatingChange(
                    Number(winner.rating),
                    Number(loser.rating),
                    1
                );

            const loserRatingChange =
                calculateRatingChange(
                    Number(loser.rating),
                    Number(winner.rating),
                    0
                );

            const newWinnerRating =
                Number(winner.rating) +
                winnerRatingChange;

            const newLoserRating =
                Number(loser.rating) +
                loserRatingChange;

            // -----------------------------------
            // UPDATE WINNER
            // -----------------------------------

            await client.query(
                `UPDATE public.players
                 SET
                    rating = $1,
                    wins = wins + 1
                 WHERE id = $2
                 AND club_id = $3`,
                [
                    newWinnerRating,
                    winner.id,
                    clubId
                ]
            );

            // -----------------------------------
            // UPDATE LOSER
            // -----------------------------------

            await client.query(
                `UPDATE public.players
                 SET
                    rating = $1,
                    losses = losses + 1
                 WHERE id = $2
                 AND club_id = $3`,
                [
                    newLoserRating,
                    loser.id,
                    clubId
                ]
            );

            // -----------------------------------
            // WINNER RATING HISTORY
            // -----------------------------------

            await client.query(
                `INSERT INTO public.rating_history
                (
                    player_id,
                    match_id,
                    old_rating,
                    new_rating,
                    rating_change
                )
                VALUES ($1, $2, $3, $4, $5)`,
                [
                    winner.id,
                    matchId,
                    winner.rating,
                    newWinnerRating,
                    winnerRatingChange
                ]
            );

            // -----------------------------------
            // LOSER RATING HISTORY
            // -----------------------------------

            await client.query(
                `INSERT INTO public.rating_history
                (
                    player_id,
                    match_id,
                    old_rating,
                    new_rating,
                    rating_change
                )
                VALUES ($1, $2, $3, $4, $5)`,
                [
                    loser.id,
                    matchId,
                    loser.rating,
                    newLoserRating,
                    loserRatingChange
                ]
            );

            // -----------------------------------
            // COMPLETE MATCH
            // -----------------------------------

            const completedMatch = await client.query(
                `UPDATE public.matches
                 SET
                    winner_id = $1,
                    status = 'COMPLETED',
                    completed_at = CURRENT_TIMESTAMP,
                    current_player1_score = $2,
                    current_player2_score = $3,
                    rating_processed_at = CURRENT_TIMESTAMP
                 WHERE id = $4
                 AND club_id = $5
                 AND status = 'LIVE'
                 AND rating_processed_at IS NULL
                 RETURNING *`,
                [
                    winnerId,
                    player1Score,
                    player2Score,
                    matchId,
                    clubId
                ]
            );

            if (completedMatch.rows.length === 0) {

                await client.query("ROLLBACK");

                return res.status(409).json({
                    success: false,
                    message: "Match cannot be completed"
                });
            }

            await client.query("COMMIT");

            // -----------------------------------
            // RETURN COMPLETED MATCH
            // -----------------------------------

            return res.status(200).json({
                success: true,
                message: "Match completed",

                match: completedMatch.rows[0],

                set: {
                    number: currentSet,
                    player1Score,
                    player2Score,
                    winner: setWinner
                },

                matchResult: {
                    winnerId,
                    player1Sets,
                    player2Sets
                },

                ratingChanges: {

                    winner: {
                        playerId: winner.id,
                        oldRating: Number(winner.rating),
                        newRating: newWinnerRating,
                        change: winnerRatingChange
                    },

                    loser: {
                        playerId: loser.id,
                        oldRating: Number(loser.rating),
                        newRating: newLoserRating,
                        change: loserRatingChange
                    }
                }
            });
        }

        // ---------------------------------------
        // VALIDATE NEXT SET
        // ---------------------------------------

        if (currentSet >= numberOfSets) {

            await client.query("ROLLBACK");

            return res.status(409).json({
                success: false,
                message: "Maximum number of sets reached"
            });
        }

        // ---------------------------------------
        // START NEXT SET
        // ---------------------------------------

        await client.query(
            `UPDATE public.matches
             SET
                current_set = current_set + 1,
                current_player1_score = 0,
                current_player2_score = 0
             WHERE id = $1
             AND club_id = $2`,
            [matchId, clubId]
        );

        await client.query("COMMIT");

        return res.status(200).json({
            success: true,
            message: "Set completed. Next set started.",

            set: {
                number: currentSet,
                player1Score,
                player2Score,
                winner: setWinner
            },

            matchScore: {
                player1Sets,
                player2Sets
            },

            nextSet: currentSet + 1,

            score: {
                player1Score: 0,
                player2Score: 0
            }
        });

    } catch (error) {

        if (client) {
            try {

                await client.query("ROLLBACK");

            } catch (rollbackError) {

                console.error(
                    "Rollback error:",
                    rollbackError
                );
            }
        }

        console.error(
            "Update live score error:",
            error
        );

        return res.status(500).json({
            success: false,
            message: "Failed to update score"
        });

    } finally {

        if (client) {
            client.release();
        }
    }
};


const updateDoublesScore = async (req, res) => {
    let client;

    try {
        const { matchId } = req.params;
        const refereeId = req.user.id;
        const clubId = req.user.clubId;
        const { winner } = req.body || {};

        // ---------------------------------------
        // VALIDATE CLUB ACCESS
        // ---------------------------------------

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        // ---------------------------------------
        // VALIDATE MATCH ID
        // ---------------------------------------

        if (
            !/^[1-9]\d{0,9}$/.test(matchId) ||
            Number(matchId) > 2147483647
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid match ID"
            });
        }

        // ---------------------------------------
        // VALIDATE POINT WINNER
        // ---------------------------------------

        if (winner !== "TEAM1" && winner !== "TEAM2") {
            return res.status(400).json({
                success: false,
                message: "winner must be TEAM1 or TEAM2"
            });
        }

        client = await pool.connect();

        await client.query("BEGIN");

        // ---------------------------------------
        // GET AND LOCK DOUBLES MATCH
        // ---------------------------------------

        const matchResult = await client.query(
            `SELECT
                id,
                club_id,
                team1_player1_id,
                team1_player2_id,
                team2_player1_id,
                team2_player2_id,
                referee_id,
                current_set,
                current_team1_score,
                current_team2_score,
                status,
                number_of_sets,
                rating_processed_at
             FROM public.doubles_matches
             WHERE id = $1
             AND club_id = $2
             FOR UPDATE`,
            [matchId, clubId]
        );

        if (matchResult.rows.length === 0) {

            await client.query("ROLLBACK");

            return res.status(404).json({
                success: false,
                message: "Doubles match not found"
            });
        }

        const match = matchResult.rows[0];

        const numberOfSets = Number(match.number_of_sets);
        const setsToWin = Math.ceil(numberOfSets / 2);
        const currentSet = Number(match.current_set);

        // ---------------------------------------
        // VALIDATE ASSIGNED REFEREE
        // ---------------------------------------

        if (String(match.referee_id) !== String(refereeId)) {

            await client.query("ROLLBACK");

            return res.status(403).json({
                success: false,
                message: "You are not the referee assigned to this match"
            });
        }

        // ---------------------------------------
        // VALIDATE MATCH STATUS
        // ---------------------------------------

        if (match.status === "COMPLETED") {

            await client.query("ROLLBACK");

            return res.status(409).json({
                success: false,
                message: "Match has already been completed"
            });
        }

        if (match.status !== "LIVE") {

            await client.query("ROLLBACK");

            return res.status(400).json({
                success: false,
                message: "Match is not live"
            });
        }

        // ---------------------------------------
        // PREVENT DUPLICATE RATING PROCESSING
        // ---------------------------------------

        if (match.rating_processed_at !== null) {

            await client.query("ROLLBACK");

            return res.status(409).json({
                success: false,
                message: "Match ratings have already been processed"
            });
        }

        // ---------------------------------------
        // VALIDATE SET CONFIGURATION
        // ---------------------------------------

        if (
            ![1, 3, 5].includes(numberOfSets) ||
            !Number.isInteger(currentSet) ||
            currentSet < 1 ||
            currentSet > numberOfSets
        ) {

            await client.query("ROLLBACK");

            return res.status(409).json({
                success: false,
                message: "Invalid match set configuration"
            });
        }

        // ---------------------------------------
        // VALIDATE FOUR UNIQUE PLAYERS
        // ---------------------------------------

        const playerIds = [
            match.team1_player1_id,
            match.team1_player2_id,
            match.team2_player1_id,
            match.team2_player2_id
        ];

        if (
            playerIds.some(id => id === null) ||
            new Set(playerIds.map(String)).size !== 4
        ) {

            await client.query("ROLLBACK");

            return res.status(409).json({
                success: false,
                message: "Doubles match must contain four unique players"
            });
        }

        // ---------------------------------------
        // GET CURRENT SCORES
        // ---------------------------------------

        let team1Score = Number(
            match.current_team1_score
        );

        let team2Score = Number(
            match.current_team2_score
        );

        // ---------------------------------------
        // SET COMPLETION HELPER
        // ---------------------------------------

        const isSetFinished = (score1, score2) => {

            const maxScore = Math.max(score1, score2);

            const difference = Math.abs(score1 - score2);

            return (
                (maxScore >= 21 && difference >= 2) ||
                maxScore === 30
            );
        };

        // ---------------------------------------
        // VALIDATE EXISTING SCORES
        // ---------------------------------------

        if (
            !Number.isInteger(team1Score) ||
            !Number.isInteger(team2Score) ||
            team1Score < 0 ||
            team2Score < 0 ||
            team1Score > 30 ||
            team2Score > 30 ||
            isSetFinished(team1Score, team2Score)
        ) {

            await client.query("ROLLBACK");

            return res.status(409).json({
                success: false,
                message: "Invalid current match scores"
            });
        }

      // ---------------------------------------
// SAVE DOUBLES POINT HISTORY
// ---------------------------------------

await client.query(
    `INSERT INTO public.match_point_history
    (
        doubles_match_id,
        club_id,
        referee_id,
        set_number,
        previous_score1,
        previous_score2,
        point_winner
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
        matchId,
        clubId,
        refereeId,
        currentSet,
        team1Score,
        team2Score,
        winner
    ]
);

// ---------------------------------------
// ADD EXACTLY ONE POINT
// ---------------------------------------

if (winner === "TEAM1") {
    team1Score++;
} else {
    team2Score++;
}

        if (team1Score > 30 || team2Score > 30) {

            await client.query("ROLLBACK");

            return res.status(400).json({
                success: false,
                message: "Score cannot exceed 30"
            });
        }

        // ---------------------------------------
        // CHECK IF SET IS FINISHED
        // ---------------------------------------

        let setWinner = null;

        if (isSetFinished(team1Score, team2Score)) {

            setWinner =
                team1Score > team2Score
                    ? "TEAM1"
                    : "TEAM2";
        }

        // ---------------------------------------
        // SET NOT FINISHED
        // ---------------------------------------

        if (!setWinner) {

            await client.query(
                `UPDATE public.doubles_matches
                 SET
                    current_team1_score = $1,
                    current_team2_score = $2
                 WHERE id = $3
                 AND club_id = $4`,
                [
                    team1Score,
                    team2Score,
                    matchId,
                    clubId
                ]
            );

            await client.query("COMMIT");

            return res.status(200).json({
                success: true,
                message: "Score updated",

                setFinished: false,

                score: {
                    set: currentSet,
                    team1Score,
                    team2Score
                }
            });
        }

        // ---------------------------------------
        // PREVENT DUPLICATE SET RECORD
        // ---------------------------------------

        const existingSet = await client.query(
            `SELECT 1
             FROM public.doubles_match_sets
             WHERE doubles_match_id = $1
             AND set_number = $2`,
            [matchId, currentSet]
        );

        if (existingSet.rows.length > 0) {

            await client.query("ROLLBACK");

            return res.status(409).json({
                success: false,
                message: "This set has already been completed"
            });
        }

        // ---------------------------------------
        // SAVE COMPLETED SET
        // ---------------------------------------

        await client.query(
            `INSERT INTO public.doubles_match_sets
            (
                doubles_match_id,
                set_number,
                team1_score,
                team2_score
            )
            VALUES ($1, $2, $3, $4)`,
            [
                matchId,
                currentSet,
                team1Score,
                team2Score
            ]
        );

        // ---------------------------------------
        // COUNT SETS WON BY EACH TEAM
        // ---------------------------------------

        const setResults = await client.query(
            `SELECT
                COUNT(*) FILTER (
                    WHERE team1_score > team2_score
                ) AS team1_sets,

                COUNT(*) FILTER (
                    WHERE team2_score > team1_score
                ) AS team2_sets

             FROM public.doubles_match_sets
             WHERE doubles_match_id = $1`,
            [matchId]
        );

        const team1Sets = Number(
            setResults.rows[0].team1_sets
        );

        const team2Sets = Number(
            setResults.rows[0].team2_sets
        );

        // ---------------------------------------
        // VALIDATE SET RESULTS
        // ---------------------------------------

        if (
            team1Sets + team2Sets !== currentSet ||
            team1Sets > setsToWin ||
            team2Sets > setsToWin ||
            (
                team1Sets === setsToWin &&
                team2Sets === setsToWin
            )
        ) {

            await client.query("ROLLBACK");

            return res.status(409).json({
                success: false,
                message: "Invalid match set results"
            });
        }

        // ---------------------------------------
        // MATCH FINISHED
        // ---------------------------------------

        if (
            team1Sets === setsToWin ||
            team2Sets === setsToWin
        ) {

            const winningTeam =
                team1Sets === setsToWin ? 1 : 2;

            // -----------------------------------
            // GET AND LOCK ALL FOUR PLAYERS
            // -----------------------------------

            const playersResult = await client.query(
                `SELECT
                    id,
                    rating,
                    wins,
                    losses
                 FROM public.players
                 WHERE id IN ($1, $2, $3, $4)
                 AND club_id = $5
                 ORDER BY id
                 FOR UPDATE`,
                [
                    match.team1_player1_id,
                    match.team1_player2_id,
                    match.team2_player1_id,
                    match.team2_player2_id,
                    clubId
                ]
            );

            if (playersResult.rows.length !== 4) {

                await client.query("ROLLBACK");

                return res.status(409).json({
                    success: false,
                    message: "Match players are not valid members of this club"
                });
            }

            // -----------------------------------
            // MAP PLAYERS BY ID
            // -----------------------------------

            const playerMap = new Map(
                playersResult.rows.map(player => [
                    String(player.id),
                    player
                ])
            );

            const t1p1 = playerMap.get(
                String(match.team1_player1_id)
            );

            const t1p2 = playerMap.get(
                String(match.team1_player2_id)
            );

            const t2p1 = playerMap.get(
                String(match.team2_player1_id)
            );

            const t2p2 = playerMap.get(
                String(match.team2_player2_id)
            );

            if (!t1p1 || !t1p2 || !t2p1 || !t2p2) {

                await client.query("ROLLBACK");

                return res.status(409).json({
                    success: false,
                    message: "Invalid doubles match players"
                });
            }

            // -----------------------------------
            // CALCULATE AVERAGE TEAM RATINGS
            // -----------------------------------

            const team1AvgRating = (
                Number(t1p1.rating) +
                Number(t1p2.rating)
            ) / 2;

            const team2AvgRating = (
                Number(t2p1.rating) +
                Number(t2p2.rating)
            ) / 2;

            // -----------------------------------
            // DETERMINE WINNERS AND LOSERS
            // -----------------------------------

            const winners =
                winningTeam === 1
                    ? [t1p1, t1p2]
                    : [t2p1, t2p2];

            const losers =
                winningTeam === 1
                    ? [t2p1, t2p2]
                    : [t1p1, t1p2];

            const winnerTeamAvg =
                winningTeam === 1
                    ? team1AvgRating
                    : team2AvgRating;

            const loserTeamAvg =
                winningTeam === 1
                    ? team2AvgRating
                    : team1AvgRating;

            // -----------------------------------
            // CALCULATE ELO RATING CHANGES
            // -----------------------------------

            const winnerRatingChange = Math.round(
                calculateRatingChange(
                    winnerTeamAvg,
                    loserTeamAvg,
                    1
                )
            );

            const loserRatingChange = Math.round(
                calculateRatingChange(
                    loserTeamAvg,
                    winnerTeamAvg,
                    0
                )
            );

            // -----------------------------------
            // UPDATE BOTH WINNING PLAYERS
            // -----------------------------------

            for (const winner of winners) {

                const newRating =
                    Number(winner.rating) +
                    winnerRatingChange;

                await client.query(
                    `UPDATE public.players
                     SET
                        rating = $1,
                        wins = wins + 1
                     WHERE id = $2
                     AND club_id = $3`,
                    [
                        newRating,
                        winner.id,
                        clubId
                    ]
                );

                // Winner rating history

                await client.query(
                    `INSERT INTO public.rating_history
                    (
                        player_id,
                        match_id,
                        doubles_match_id,
                        old_rating,
                        new_rating,
                        rating_change
                    )
                    VALUES ($1, $2, $3, $4, $5, $6)`,
                    [
                        winner.id,
                        null,
                        matchId,
                        winner.rating,
                        newRating,
                        winnerRatingChange
                    ]
                );
            }

            // -----------------------------------
            // UPDATE BOTH LOSING PLAYERS
            // -----------------------------------

            for (const loser of losers) {

                const newRating =
                    Number(loser.rating) +
                    loserRatingChange;

                await client.query(
                    `UPDATE public.players
                     SET
                        rating = $1,
                        losses = losses + 1
                     WHERE id = $2
                     AND club_id = $3`,
                    [
                        newRating,
                        loser.id,
                        clubId
                    ]
                );

                // Loser rating history

                await client.query(
                    `INSERT INTO public.rating_history
                    (
                        player_id,
                        match_id,
                        doubles_match_id,
                        old_rating,
                        new_rating,
                        rating_change
                    )
                    VALUES ($1, $2, $3, $4, $5, $6)`,
                    [
                        loser.id,
                        null,
                        matchId,
                        loser.rating,
                        newRating,
                        loserRatingChange
                    ]
                );
            }

            // -----------------------------------
            // COMPLETE DOUBLES MATCH
            // -----------------------------------

            const completedMatch = await client.query(
                `UPDATE public.doubles_matches
                 SET
                    winning_team = $1,
                    status = 'COMPLETED',
                    completed_at = CURRENT_TIMESTAMP,
                    current_team1_score = $2,
                    current_team2_score = $3,
                    rating_processed_at = CURRENT_TIMESTAMP
                 WHERE id = $4
                 AND club_id = $5
                 AND status = 'LIVE'
                 AND rating_processed_at IS NULL
                 RETURNING *`,
                [
                    winningTeam,
                    team1Score,
                    team2Score,
                    matchId,
                    clubId
                ]
            );

            if (completedMatch.rows.length === 0) {

                await client.query("ROLLBACK");

                return res.status(409).json({
                    success: false,
                    message: "Doubles match cannot be completed"
                });
            }

            await client.query("COMMIT");

            // -----------------------------------
            // RETURN COMPLETED MATCH
            // -----------------------------------

            return res.status(200).json({
                success: true,
                message: "Doubles match completed",

                match: completedMatch.rows[0],

                set: {
                    number: currentSet,
                    team1Score,
                    team2Score,
                    winner: setWinner
                },

                matchResult: {
                    winningTeam,
                    team1Sets,
                    team2Sets
                },

                ratingChanges: {
                    winnerTeamRatingChange:
                        winnerRatingChange,

                    loserTeamRatingChange:
                        loserRatingChange
                }
            });
        }

        // ---------------------------------------
        // VALIDATE NEXT SET
        // ---------------------------------------

        if (currentSet >= numberOfSets) {

            await client.query("ROLLBACK");

            return res.status(409).json({
                success: false,
                message: "Maximum number of sets reached"
            });
        }

        // ---------------------------------------
        // START NEXT SET
        // ---------------------------------------

        await client.query(
            `UPDATE public.doubles_matches
             SET
                current_set = current_set + 1,
                current_team1_score = 0,
                current_team2_score = 0
             WHERE id = $1
             AND club_id = $2`,
            [matchId, clubId]
        );

        await client.query("COMMIT");

        return res.status(200).json({
            success: true,
            message: "Set completed. Next set started.",

            set: {
                number: currentSet,
                team1Score,
                team2Score,
                winner: setWinner
            },

            matchScore: {
                team1Sets,
                team2Sets
            },

            nextSet: currentSet + 1,

            score: {
                team1Score: 0,
                team2Score: 0
            }
        });

    } catch (error) {

        if (client) {
            try {

                await client.query("ROLLBACK");

            } catch (rollbackError) {

                console.error(
                    "Rollback doubles score error:",
                    rollbackError
                );
            }
        }

        console.error(
            "Update doubles score error:",
            error
        );

        return res.status(500).json({
            success: false,
            message: "Failed to update score"
        });

    } finally {

        if (client) {
            client.release();
        }
    }
};

const getMyMatches = async (req, res) => {
    try {

        console.log("[REFEREE MATCHES] API called");

        console.log("[REFEREE MATCHES] User:", {
            id: req.user.id,
            role: req.user.role,
            clubId: req.user.clubId
        });

        console.log("[REFEREE MATCHES] Status:", req.query.status);

        const refereeId = req.user.id;
        const clubId = req.user.clubId;

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        // --------------------------------------------
        // Validate status filter
        // --------------------------------------------

        const allowedStatuses = [
            "SCHEDULED",
            "LIVE",
            "COMPLETED",
            "CANCELLED"
        ];

        const requestedStatus = req.query.status;

        let status;

        if (requestedStatus !== undefined) {

            if (typeof requestedStatus !== "string") {
                return res.status(400).json({
                    success: false,
                    message: `Status must be one of: ${allowedStatuses.join(", ")}`
                });
            }

            status = requestedStatus.trim().toUpperCase();

            if (!allowedStatuses.includes(status)) {
                return res.status(400).json({
                    success: false,
                    message: `Status must be one of: ${allowedStatuses.join(", ")}`
                });
            }
        }

        // Cancel expired matches
        await cancelExpiredMatches();

        // --------------------------------------------
        // Get assigned singles matches
        // --------------------------------------------

        const result = await pool.query(
            `WITH ranked_players AS (
                SELECT
                    id,
                    ROW_NUMBER() OVER (
                        ORDER BY
                            rating DESC,
                            wins DESC,
                            losses ASC,
                            created_at ASC,
                            id ASC
                    ) AS rank
                FROM public.players
                WHERE approval_status = 'APPROVED'
                AND club_id = $2
             )

             SELECT
                m.id,
                m.club_id,
                m.status,
                m.court,
                m.scheduled_at,
                m.started_at,
                m.completed_at,
                m.number_of_sets,
                m.current_set,
                m.current_player1_score,
                m.current_player2_score,
                m.winner_id,
                m.cancellation_reason,

                p1.id AS player1_id,
                p1.name AS player1_name,
                p1.rating AS player1_rating,
                p1.photo_url AS player1_photo_url,
                rp1.rank AS player1_rank,

                p2.id AS player2_id,
                p2.name AS player2_name,
                p2.rating AS player2_rating,
                p2.photo_url AS player2_photo_url,
                rp2.rank AS player2_rank

             FROM public.matches m

             JOIN public.players p1
                ON m.player1_id = p1.id

             JOIN public.players p2
                ON m.player2_id = p2.id

             LEFT JOIN ranked_players rp1
                ON p1.id = rp1.id

             LEFT JOIN ranked_players rp2
                ON p2.id = rp2.id

             WHERE m.referee_id = $1
             AND m.club_id = $2

             ${status ? "AND m.status = $3" : ""}

             ORDER BY
                CASE
                    WHEN m.status = 'LIVE' THEN 1
                    WHEN m.status = 'SCHEDULED' THEN 2
                    ELSE 3
                END,

                CASE
                    WHEN m.status = 'SCHEDULED'
                    THEN m.scheduled_at
                END ASC,

                CASE
                    WHEN m.status <> 'SCHEDULED'
                    THEN m.scheduled_at
                END DESC`,

            status
                ? [refereeId, clubId, status]
                : [refereeId, clubId]
        );

        // --------------------------------------------
        // Format match response
        // --------------------------------------------

        const matches = await Promise.all(
            result.rows.map(async match => {

                const [player1Photo, player2Photo] =
                    await Promise.all([
                        match.player1_photo_url
                            ? getPhotoSignedUrl(match.player1_photo_url)
                            : null,

                        match.player2_photo_url
                            ? getPhotoSignedUrl(match.player2_photo_url)
                            : null
                    ]);

                return {
                    id: match.id,
                    clubId: Number(match.club_id),
                    matchType: "SINGLES",

                    status: match.status,
                    court: match.court,

                    scheduled_at: match.scheduled_at,
                    started_at: match.started_at,
                    completed_at: match.completed_at,

                    numberOfSets: Number(match.number_of_sets),
                    currentSet: Number(match.current_set),

                    winnerId: match.winner_id,
                    cancellationReason: match.cancellation_reason,

                    player1: {
                        id: match.player1_id,
                        name: match.player1_name,
                        rating: match.player1_rating,

                        rank: match.player1_rank === null
                            ? null
                            : Number(match.player1_rank),

                        photoUrl: player1Photo,

                        score: Number(match.current_player1_score)
                    },

                    player2: {
                        id: match.player2_id,
                        name: match.player2_name,
                        rating: match.player2_rating,

                        rank: match.player2_rank === null
                            ? null
                            : Number(match.player2_rank),

                        photoUrl: player2Photo,

                        score: Number(match.current_player2_score)
                    }
                };
            })
        );

        return res.status(200).json({
            success: true,
            count: matches.length,
            matches
        });

    } catch (error) {

        console.error(
            "Get referee matches error:",
            error
        );

        return res.status(500).json({
            success: false,
            message: "Failed to get referee matches"
        });
    }
};

const updateRefereeAvailability = async (req, res) => {
    try {
        const refereeId = req.user.id;

        const { isAvailable } = req.body || {};

        // Validate availability
        if (typeof isAvailable !== "boolean") {
            return res.status(400).json({
                success: false,
                message: "isAvailable must be a boolean"
            });
        }

        // Check referee account and club status
        const existingResult = await pool.query(
            `SELECT
                r.id,
                r.is_active,
                r.club_id,
                c.status AS club_status
             FROM public.referees r
             JOIN public.clubs c
                ON c.id = r.club_id
             WHERE r.id = $1`,
            [refereeId]
        );

        if (existingResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Referee not found"
            });
        }

        const referee = existingResult.rows[0];

        if (
            !referee.is_active ||
            referee.club_status !== "ACTIVE"
        ) {
            return res.status(403).json({
                success: false,
                message: "Referee account or club is inactive"
            });
        }

        // Update availability
        const result = await pool.query(
            `UPDATE public.referees r
             SET
                is_available = $1,
                updated_at = CURRENT_TIMESTAMP
             WHERE r.id = $2
             AND r.is_active = TRUE
             AND EXISTS (
                SELECT 1
                FROM public.clubs c
                WHERE c.id = r.club_id
                AND c.status = 'ACTIVE'
             )
             RETURNING
                r.id,
                r.is_active,
                r.is_available,
                r.updated_at`,
            [
                isAvailable,
                refereeId
            ]
        );

        if (result.rows.length === 0) {
            return res.status(403).json({
                success: false,
                message: "Referee account or club is inactive"
            });
        }

        const updatedReferee = result.rows[0];

        return res.status(200).json({
            success: true,

            message: isAvailable
                ? "You are now available for matches"
                : "You are now unavailable for matches",

            referee: {
                id: updatedReferee.id,
                isActive: updatedReferee.is_active,
                isAvailable: updatedReferee.is_available,
                updatedAt: updatedReferee.updated_at
            }
        });

    } catch (error) {

        console.error(
            "Update referee availability error:",
            error
        );

        return res.status(500).json({
            success: false,
            message: "Failed to update availability"
        });
    }
};

const getMyDoublesMatches = async (req, res) => {
    try {
        const refereeId = req.user.id;
        const clubId = req.user.clubId;

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        // --------------------------------------------
        // Validate status filter
        // --------------------------------------------

        const allowedStatuses = [
            "SCHEDULED",
            "LIVE",
            "COMPLETED",
            "CANCELLED"
        ];

        const requestedStatus = req.query.status;

        let status;

        if (requestedStatus !== undefined) {

            if (typeof requestedStatus !== "string") {
                return res.status(400).json({
                    success: false,
                    message: "Invalid match status"
                });
            }

            status = requestedStatus.trim().toUpperCase();

            if (!allowedStatuses.includes(status)) {
                return res.status(400).json({
                    success: false,
                    message: `Status must be one of: ${allowedStatuses.join(", ")}`
                });
            }
        }

        // Cancel expired matches
        await cancelExpiredMatches();

        // --------------------------------------------
        // Get assigned doubles matches
        // --------------------------------------------

        const result = await pool.query(
            `WITH ranked_players AS (
                SELECT
                    id,
                    ROW_NUMBER() OVER (
                        ORDER BY
                            rating DESC,
                            wins DESC,
                            losses ASC,
                            created_at ASC,
                            id ASC
                    ) AS rank
                FROM public.players
                WHERE approval_status = 'APPROVED'
                AND club_id = $2
            )

            SELECT
                dm.id,
                dm.club_id,
                dm.status,
                dm.court,
                dm.scheduled_at,
                dm.started_at,
                dm.completed_at,
                dm.number_of_sets,
                dm.current_set,
                dm.current_team1_score,
                dm.current_team2_score,
                dm.winning_team,
                dm.referee_assignment_status,
                dm.referee_assigned_at,

                -- Team 1 Player 1
                p1.id AS t1p1_id,
                p1.name AS t1p1_name,
                p1.rating AS t1p1_rating,
                p1.photo_url AS t1p1_photo_url,
                rp1.rank AS t1p1_rank,

                -- Team 1 Player 2
                p2.id AS t1p2_id,
                p2.name AS t1p2_name,
                p2.rating AS t1p2_rating,
                p2.photo_url AS t1p2_photo_url,
                rp2.rank AS t1p2_rank,

                -- Team 2 Player 1
                p3.id AS t2p1_id,
                p3.name AS t2p1_name,
                p3.rating AS t2p1_rating,
                p3.photo_url AS t2p1_photo_url,
                rp3.rank AS t2p1_rank,

                -- Team 2 Player 2
                p4.id AS t2p2_id,
                p4.name AS t2p2_name,
                p4.rating AS t2p2_rating,
                p4.photo_url AS t2p2_photo_url,
                rp4.rank AS t2p2_rank

            FROM public.doubles_matches dm

            JOIN public.players p1
                ON dm.team1_player1_id = p1.id

            JOIN public.players p2
                ON dm.team1_player2_id = p2.id

            JOIN public.players p3
                ON dm.team2_player1_id = p3.id

            JOIN public.players p4
                ON dm.team2_player2_id = p4.id

            LEFT JOIN ranked_players rp1
                ON p1.id = rp1.id

            LEFT JOIN ranked_players rp2
                ON p2.id = rp2.id

            LEFT JOIN ranked_players rp3
                ON p3.id = rp3.id

            LEFT JOIN ranked_players rp4
                ON p4.id = rp4.id

            WHERE dm.referee_id = $1
            AND dm.club_id = $2

            ${status ? "AND dm.status = $3" : ""}

            ORDER BY
                CASE
                    WHEN dm.status = 'LIVE' THEN 1
                    WHEN dm.status = 'SCHEDULED' THEN 2
                    ELSE 3
                END,

                CASE
                    WHEN dm.status = 'SCHEDULED'
                    THEN dm.scheduled_at
                END ASC,

                CASE
                    WHEN dm.status <> 'SCHEDULED'
                    THEN dm.scheduled_at
                END DESC`,

            status
                ? [refereeId, clubId, status]
                : [refereeId, clubId]
        );

        // --------------------------------------------
        // Format player details
        // --------------------------------------------

        const formatPlayer = async (
            id,
            name,
            rating,
            rank,
            photoPath
        ) => {
            return {
                id,
                name,
                rating: Number(rating),

                rank: rank === null
                    ? null
                    : Number(rank),

                photoUrl: photoPath
                    ? await getPhotoSignedUrl(photoPath)
                    : null
            };
        };

        // --------------------------------------------
        // Format doubles match response
        // --------------------------------------------

        const matches = await Promise.all(
            result.rows.map(async match => {

                const [
                    team1Player1,
                    team1Player2,
                    team2Player1,
                    team2Player2
                ] = await Promise.all([

                    formatPlayer(
                        match.t1p1_id,
                        match.t1p1_name,
                        match.t1p1_rating,
                        match.t1p1_rank,
                        match.t1p1_photo_url
                    ),

                    formatPlayer(
                        match.t1p2_id,
                        match.t1p2_name,
                        match.t1p2_rating,
                        match.t1p2_rank,
                        match.t1p2_photo_url
                    ),

                    formatPlayer(
                        match.t2p1_id,
                        match.t2p1_name,
                        match.t2p1_rating,
                        match.t2p1_rank,
                        match.t2p1_photo_url
                    ),

                    formatPlayer(
                        match.t2p2_id,
                        match.t2p2_name,
                        match.t2p2_rating,
                        match.t2p2_rank,
                        match.t2p2_photo_url
                    )
                ]);

                return {
                    id: match.id,
                    clubId: Number(match.club_id),

                    matchType: "DOUBLES",

                    status: match.status,
                    court: match.court,

                    scheduled_at: match.scheduled_at,
                    started_at: match.started_at,
                    completed_at: match.completed_at,

                    numberOfSets: Number(
                        match.number_of_sets
                    ),

                    currentSet: Number(
                        match.current_set
                    ),

                    winningTeam: match.winning_team === null
                        ? null
                        : Number(match.winning_team),

                    refereeAssignmentStatus:
                        match.referee_assignment_status,

                    refereeAssignedAt:
                        match.referee_assigned_at,

                    team1: {
                        player1: team1Player1,
                        player2: team1Player2,

                        score: Number(
                            match.current_team1_score
                        )
                    },

                    team2: {
                        player1: team2Player1,
                        player2: team2Player2,

                        score: Number(
                            match.current_team2_score
                        )
                    }
                };
            })
        );

        return res.status(200).json({
            success: true,
            count: matches.length,
            matches
        });

    } catch (error) {

        console.error(
            "Get referee doubles matches error:",
            error
        );

        return res.status(500).json({
            success: false,
            message: "Failed to get referee doubles matches"
        });
    }
};

const undoSinglesScore = async (req, res) => {
    let client;

    try {
        const { matchId } = req.params;
        const refereeId = req.user.id;
        const clubId = req.user.clubId;

        // ---------------------------------------
        // VALIDATE CLUB ACCESS
        // ---------------------------------------

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        // ---------------------------------------
        // VALIDATE MATCH ID
        // ---------------------------------------

        if (
            !/^[1-9]\d{0,18}$/.test(matchId) ||
            BigInt(matchId) > 9223372036854775807n
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid match ID"
            });
        }

        client = await pool.connect();

        await client.query("BEGIN");

        // ---------------------------------------
        // GET AND LOCK MATCH
        // ---------------------------------------

        const matchResult = await client.query(
            `SELECT
                id,
                club_id,
                referee_id,
                status,
                current_set,
                current_player1_score,
                current_player2_score,
                rating_processed_at
             FROM public.matches
             WHERE id = $1
             AND club_id = $2
             FOR UPDATE`,
            [matchId, clubId]
        );

        if (matchResult.rows.length === 0) {

            await client.query("ROLLBACK");

            return res.status(404).json({
                success: false,
                message: "Match not found"
            });
        }

        const match = matchResult.rows[0];

        // ---------------------------------------
        // VALIDATE ASSIGNED REFEREE
        // ---------------------------------------

        if (
            String(match.referee_id) !== String(refereeId)
        ) {

            await client.query("ROLLBACK");

            return res.status(403).json({
                success: false,
                message: "You are not the assigned referee"
            });
        }

        // ---------------------------------------
        // VALIDATE MATCH STATUS
        // ---------------------------------------

        if (
            match.status === "COMPLETED" ||
            match.rating_processed_at !== null
        ) {

            await client.query("ROLLBACK");

            return res.status(409).json({
                success: false,
                message: "Cannot undo score after match completion"
            });
        }

        if (match.status !== "LIVE") {

            await client.query("ROLLBACK");

            return res.status(400).json({
                success: false,
                message: "Match is not live"
            });
        }

        // ---------------------------------------
        // GET LAST ACTIVE POINT
        // ---------------------------------------

        const historyResult = await client.query(
            `SELECT
                id,
                set_number,
                previous_score1,
                previous_score2,
                point_winner
             FROM public.match_point_history
             WHERE match_id = $1
             AND club_id = $2
             AND is_undone = FALSE
             ORDER BY id DESC
             LIMIT 1
             FOR UPDATE`,
            [matchId, clubId]
        );

        if (historyResult.rows.length === 0) {

            await client.query("ROLLBACK");

            return res.status(409).json({
                success: false,
                message: "No recorded point available to undo"
            });
        }

        const lastPoint = historyResult.rows[0];

        const previousSet = Number(
            lastPoint.set_number
        );

        const previousPlayer1Score = Number(
            lastPoint.previous_score1
        );

        const previousPlayer2Score = Number(
            lastPoint.previous_score2
        );

        const currentSet = Number(
            match.current_set
        );

        const currentPlayer1Score = Number(
            match.current_player1_score
        );

        const currentPlayer2Score = Number(
            match.current_player2_score
        );

        // ---------------------------------------
        // RECONSTRUCT LAST AWARDED POINT
        // ---------------------------------------

        const expectedPlayer1Score =
            previousPlayer1Score +
            (lastPoint.point_winner === "PLAYER1" ? 1 : 0);

        const expectedPlayer2Score =
            previousPlayer2Score +
            (lastPoint.point_winner === "PLAYER2" ? 1 : 0);

        const maxScore = Math.max(
            expectedPlayer1Score,
            expectedPlayer2Score
        );

        const scoreDifference = Math.abs(
            expectedPlayer1Score -
            expectedPlayer2Score
        );

        const pointCompletedSet =
            (maxScore >= 21 && scoreDifference >= 2) ||
            maxScore === 30;

        let setReopened = false;

        // ---------------------------------------
        // UNDO POINT IN CURRENT SET
        // ---------------------------------------

        if (previousSet === currentSet) {

            if (
                pointCompletedSet ||
                currentPlayer1Score !== expectedPlayer1Score ||
                currentPlayer2Score !== expectedPlayer2Score
            ) {

                await client.query("ROLLBACK");

                return res.status(409).json({
                    success: false,
                    message: "Point history does not match current score"
                });
            }

        }

        // ---------------------------------------
        // UNDO POINT FROM PREVIOUS SET
        // ---------------------------------------

        else if (
            previousSet === currentSet - 1 &&
            currentPlayer1Score === 0 &&
            currentPlayer2Score === 0 &&
            pointCompletedSet
        ) {

            // Verify completed set before deleting

            const completedSetResult = await client.query(
                `SELECT
                    player1_score,
                    player2_score
                 FROM public.match_sets
                 WHERE match_id = $1
                 AND set_number = $2
                 FOR UPDATE`,
                [matchId, previousSet]
            );

            if (
                completedSetResult.rows.length !== 1 ||
                Number(
                    completedSetResult.rows[0].player1_score
                ) !== expectedPlayer1Score ||
                Number(
                    completedSetResult.rows[0].player2_score
                ) !== expectedPlayer2Score
            ) {

                await client.query("ROLLBACK");

                return res.status(409).json({
                    success: false,
                    message: "Completed set does not match point history"
                });
            }

            // Remove completed set record

            await client.query(
                `DELETE FROM public.match_sets
                 WHERE match_id = $1
                 AND set_number = $2`,
                [matchId, previousSet]
            );

            setReopened = true;

        } else {

            await client.query("ROLLBACK");

            return res.status(409).json({
                success: false,
                message: "Cannot safely undo this point"
            });
        }

        // ---------------------------------------
        // RESTORE PREVIOUS SCORE
        // ---------------------------------------

        await client.query(
            `UPDATE public.matches
             SET
                current_set = $1,
                current_player1_score = $2,
                current_player2_score = $3
             WHERE id = $4
             AND club_id = $5`,
            [
                previousSet,
                previousPlayer1Score,
                previousPlayer2Score,
                matchId,
                clubId
            ]
        );

        // ---------------------------------------
        // MARK POINT AS UNDONE
        // ---------------------------------------

        await client.query(
            `UPDATE public.match_point_history
             SET
                is_undone = TRUE,
                undone_at = CURRENT_TIMESTAMP
             WHERE id = $1
             AND is_undone = FALSE`,
            [lastPoint.id]
        );

        // ---------------------------------------
        // RECALCULATE MATCH SET SCORE
        // ---------------------------------------

        const setResults = await client.query(
            `SELECT
                COUNT(*) FILTER (
                    WHERE player1_score > player2_score
                ) AS player1_sets,

                COUNT(*) FILTER (
                    WHERE player2_score > player1_score
                ) AS player2_sets

             FROM public.match_sets
             WHERE match_id = $1`,
            [matchId]
        );

        const player1Sets = Number(
            setResults.rows[0].player1_sets
        );

        const player2Sets = Number(
            setResults.rows[0].player2_sets
        );

        await client.query("COMMIT");

        // ---------------------------------------
        // RETURN UPDATED SCORE
        // ---------------------------------------

        return res.status(200).json({
            success: true,

            message: setReopened
                ? "Last point undone and previous set reopened"
                : "Last point undone successfully",

            matchId: match.id,

            undonePoint: lastPoint.point_winner,

            setReopened,

            score: {
                set: previousSet,
                player1Score: previousPlayer1Score,
                player2Score: previousPlayer2Score
            },

            matchScore: {
                player1Sets,
                player2Sets
            }
        });

    } catch (error) {

        if (client) {
            try {

                await client.query("ROLLBACK");

            } catch (rollbackError) {

                console.error(
                    "Undo score rollback error:",
                    rollbackError
                );
            }
        }

        console.error(
            "Undo singles score error:",
            error
        );

        return res.status(500).json({
            success: false,
            message: "Failed to undo score"
        });

    } finally {

        if (client) {
            client.release();
        }
    }
};

const undoDoublesScore = async (req, res) => {
    let client;

    try {
        const { matchId } = req.params;
        const refereeId = req.user.id;
        const clubId = req.user.clubId;

        // ---------------------------------------
        // VALIDATE CLUB ACCESS
        // ---------------------------------------

        if (!clubId) {
            return res.status(403).json({
                success: false,
                message: "Club access denied"
            });
        }

        // ---------------------------------------
        // VALIDATE MATCH ID
        // ---------------------------------------

        if (
            !/^[1-9]\d{0,9}$/.test(matchId) ||
            Number(matchId) > 2147483647
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid match ID"
            });
        }

        client = await pool.connect();

        await client.query("BEGIN");

        // ---------------------------------------
        // GET AND LOCK DOUBLES MATCH
        // ---------------------------------------

        const matchResult = await client.query(
            `SELECT
                id,
                club_id,
                referee_id,
                status,
                current_set,
                current_team1_score,
                current_team2_score,
                rating_processed_at
             FROM public.doubles_matches
             WHERE id = $1
             AND club_id = $2
             FOR UPDATE`,
            [matchId, clubId]
        );

        if (matchResult.rows.length === 0) {

            await client.query("ROLLBACK");

            return res.status(404).json({
                success: false,
                message: "Doubles match not found"
            });
        }

        const match = matchResult.rows[0];

        // ---------------------------------------
        // VALIDATE ASSIGNED REFEREE
        // ---------------------------------------

        if (
            String(match.referee_id) !== String(refereeId)
        ) {

            await client.query("ROLLBACK");

            return res.status(403).json({
                success: false,
                message: "You are not the assigned referee"
            });
        }

        // ---------------------------------------
        // VALIDATE MATCH STATUS
        // ---------------------------------------

        if (
            match.status === "COMPLETED" ||
            match.rating_processed_at !== null
        ) {

            await client.query("ROLLBACK");

            return res.status(409).json({
                success: false,
                message: "Cannot undo score after match completion"
            });
        }

        if (match.status !== "LIVE") {

            await client.query("ROLLBACK");

            return res.status(400).json({
                success: false,
                message: "Match is not live"
            });
        }

        // ---------------------------------------
        // GET LAST ACTIVE POINT
        // ---------------------------------------

        const historyResult = await client.query(
            `SELECT
                id,
                set_number,
                previous_score1,
                previous_score2,
                point_winner
             FROM public.match_point_history
             WHERE doubles_match_id = $1
             AND club_id = $2
             AND is_undone = FALSE
             ORDER BY id DESC
             LIMIT 1
             FOR UPDATE`,
            [matchId, clubId]
        );

        if (historyResult.rows.length === 0) {

            await client.query("ROLLBACK");

            return res.status(409).json({
                success: false,
                message: "No recorded point available to undo"
            });
        }

        const lastPoint = historyResult.rows[0];

        // ---------------------------------------
        // GET PREVIOUS AND CURRENT SCORES
        // ---------------------------------------

        const previousSet = Number(
            lastPoint.set_number
        );

        const previousTeam1Score = Number(
            lastPoint.previous_score1
        );

        const previousTeam2Score = Number(
            lastPoint.previous_score2
        );

        const currentSet = Number(
            match.current_set
        );

        const currentTeam1Score = Number(
            match.current_team1_score
        );

        const currentTeam2Score = Number(
            match.current_team2_score
        );

        // ---------------------------------------
        // RECONSTRUCT LAST AWARDED POINT
        // ---------------------------------------

        const expectedTeam1Score =
            previousTeam1Score +
            (lastPoint.point_winner === "TEAM1" ? 1 : 0);

        const expectedTeam2Score =
            previousTeam2Score +
            (lastPoint.point_winner === "TEAM2" ? 1 : 0);

        const maxScore = Math.max(
            expectedTeam1Score,
            expectedTeam2Score
        );

        const scoreDifference = Math.abs(
            expectedTeam1Score -
            expectedTeam2Score
        );

        const pointCompletedSet =
            (maxScore >= 21 && scoreDifference >= 2) ||
            maxScore === 30;

        let setReopened = false;

        // ---------------------------------------
        // UNDO POINT IN CURRENT SET
        // ---------------------------------------

        if (previousSet === currentSet) {

            if (
                pointCompletedSet ||
                currentTeam1Score !== expectedTeam1Score ||
                currentTeam2Score !== expectedTeam2Score
            ) {

                await client.query("ROLLBACK");

                return res.status(409).json({
                    success: false,
                    message: "Point history does not match current score"
                });
            }

        }

        // ---------------------------------------
        // UNDO POINT FROM PREVIOUS SET
        // ---------------------------------------

        else if (
            previousSet === currentSet - 1 &&
            currentTeam1Score === 0 &&
            currentTeam2Score === 0 &&
            pointCompletedSet
        ) {

            // Verify completed set

            const completedSetResult = await client.query(
                `SELECT
                    team1_score,
                    team2_score
                 FROM public.doubles_match_sets
                 WHERE doubles_match_id = $1
                 AND set_number = $2
                 FOR UPDATE`,
                [matchId, previousSet]
            );

            if (
                completedSetResult.rows.length !== 1 ||
                Number(
                    completedSetResult.rows[0].team1_score
                ) !== expectedTeam1Score ||
                Number(
                    completedSetResult.rows[0].team2_score
                ) !== expectedTeam2Score
            ) {

                await client.query("ROLLBACK");

                return res.status(409).json({
                    success: false,
                    message: "Completed set does not match point history"
                });
            }

            // Remove completed set record

            await client.query(
                `DELETE FROM public.doubles_match_sets
                 WHERE doubles_match_id = $1
                 AND set_number = $2`,
                [matchId, previousSet]
            );

            setReopened = true;

        } else {

            await client.query("ROLLBACK");

            return res.status(409).json({
                success: false,
                message: "Cannot safely undo this point"
            });
        }

        // ---------------------------------------
        // RESTORE PREVIOUS SCORE
        // ---------------------------------------

        await client.query(
            `UPDATE public.doubles_matches
             SET
                current_set = $1,
                current_team1_score = $2,
                current_team2_score = $3
             WHERE id = $4
             AND club_id = $5`,
            [
                previousSet,
                previousTeam1Score,
                previousTeam2Score,
                matchId,
                clubId
            ]
        );

        // ---------------------------------------
        // MARK POINT AS UNDONE
        // ---------------------------------------

        await client.query(
            `UPDATE public.match_point_history
             SET
                is_undone = TRUE,
                undone_at = CURRENT_TIMESTAMP
             WHERE id = $1
             AND is_undone = FALSE`,
            [lastPoint.id]
        );

        // ---------------------------------------
        // RECALCULATE MATCH SET SCORE
        // ---------------------------------------

        const setResults = await client.query(
            `SELECT
                COUNT(*) FILTER (
                    WHERE team1_score > team2_score
                ) AS team1_sets,

                COUNT(*) FILTER (
                    WHERE team2_score > team1_score
                ) AS team2_sets

             FROM public.doubles_match_sets
             WHERE doubles_match_id = $1`,
            [matchId]
        );

        const team1Sets = Number(
            setResults.rows[0].team1_sets
        );

        const team2Sets = Number(
            setResults.rows[0].team2_sets
        );

        await client.query("COMMIT");

        // ---------------------------------------
        // RETURN UPDATED SCORE
        // ---------------------------------------

        return res.status(200).json({
            success: true,

            message: setReopened
                ? "Last point undone and previous set reopened"
                : "Last point undone successfully",

            matchId: match.id,

            undonePoint: lastPoint.point_winner,

            setReopened,

            score: {
                set: previousSet,
                team1Score: previousTeam1Score,
                team2Score: previousTeam2Score
            },

            matchScore: {
                team1Sets,
                team2Sets
            }
        });

    } catch (error) {

        if (client) {
            try {

                await client.query("ROLLBACK");

            } catch (rollbackError) {

                console.error(
                    "Undo doubles score rollback error:",
                    rollbackError
                );
            }
        }

        console.error(
            "Undo doubles score error:",
            error
        );

        return res.status(500).json({
            success: false,
            message: "Failed to undo doubles score"
        });

    } finally {

        if (client) {
            client.release();
        }
    }
};

module.exports = {
    getRefereeDashboard,
    getRefereeProfile,

    getMyMatches,
    startMatch,
    updateScore,
    undoSinglesScore,

    getMyDoublesMatches,
    startDoublesMatch,
    updateDoublesScore,
    undoDoublesScore,

    updateRefereeAvailability
};